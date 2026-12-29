import React, { useCallback, useEffect, useState } from 'react';
import { User, Role } from '../../types';
import { importApi, sheetSourcesApi, ImportPreview, ImportResult, SheetSource } from '../../src/api';
import { ImportResultView, MappingEditor, PreviewTable, Stepper } from './ImportParts';
import { SheetSourceCard, SYNC_INTERVALS } from './SheetSourceCard';
import { Icon, Eyebrow, Switch } from './importUi';
import { useFeedback } from '../../src/contexts/FeedbackContext';

interface ImportCenterProps {
  users: User[];
  currentUser: User;
  onImported?: () => void;
}

type Step = 'sources' | 'preview' | 'importing' | 'done';

/** What the preview step will import when confirmed. */
type Target =
  | { kind: 'file'; file: File }
  | { kind: 'newSheet'; url: string; name: string }
  | { kind: 'existingSheet'; source: SheetSource };

type Banner = { tone: 'error' | 'info'; text: string } | null;

const ALLOWED_ROLES = [Role.MANAGER, Role.ADMIN, Role.CEO];
const DEFAULT_INTERVAL = 60;
const SHEETS_LINK = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/(e\/)?[\w-]+/;

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message) || fallback;

/** Instant feedback while typing a link; the server re-validates. */
function describeLink(url: string): { ok: boolean; text: string } | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (!SHEETS_LINK.test(trimmed)) return { ok: false, text: 'Not a Google Sheets link yet' };
  const gid = trimmed.match(/[#?&]gid=(\d+)/)?.[1];
  return { ok: true, text: gid ? `Tab gid ${gid} detected` : 'First tab (no #gid in link)' };
}

function KpiTile({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 backdrop-blur-sm">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/50">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums leading-none ${tone ?? 'text-white'}`}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-white/50 truncate">{hint}</p>}
    </div>
  );
}

const ImportCenter: React.FC<ImportCenterProps> = ({ users, currentUser, onImported }) => {
  const [step, setStep] = useState<Step>('sources');
  const [target, setTarget] = useState<Target | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [assignedOfficerId, setAssignedOfficerId] = useState('');
  const [autoSync, setAutoSync] = useState(true);
  const [intervalMinutes, setIntervalMinutes] = useState(DEFAULT_INTERVAL);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [loading, setLoading] = useState(false);
  const { confirm } = useFeedback();
  const [isDragging, setIsDragging] = useState(false);
  const [sources, setSources] = useState<SheetSource[]>([]);
  const [sourcesLoaded, setSourcesLoaded] = useState(false);
  const [busySourceId, setBusySourceId] = useState<string | null>(null);
  const [sheetUrl, setSheetUrl] = useState('');
  const [sheetName, setSheetName] = useState('');

  const officers = users.filter(u => u.role === Role.OFFICER);
  const canImport = ALLOWED_ROLES.includes(currentUser.role);

  const loadSources = useCallback(async () => {
    try {
      setSources((await sheetSourcesApi.list()).data);
    } catch (err) {
      setBanner({ tone: 'error', text: errorMessage(err, 'Could not load linked sheets') });
    } finally {
      setSourcesLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (canImport) loadSources();
  }, [canImport, loadSources]);

  if (!canImport) {
    return (
      <div className="panel p-12 text-center">
        <p className="text-text-secondary">Only Manager / Admin / CEO can import cases.</p>
      </div>
    );
  }

  const fail = (err: unknown, fallback: string) => setBanner({ tone: 'error', text: errorMessage(err, fallback) });
  const replaceSource = (next: SheetSource) => setSources(list => list.map(s => (s.id === next.id ? next : s)));

  const showPreview = async (nextTarget: Target, load: () => Promise<{ data: ImportPreview }>) => {
    setBanner(null);
    setLoading(true);
    try {
      const { data } = await load();
      setTarget(nextTarget);
      setPreview(data);
      setMapping(data.mapping);
      setAssignedOfficerId(nextTarget.kind === 'existingSheet' ? nextTarget.source.assignedOfficerId ?? '' : '');
      setStep('preview');
    } catch (err) {
      fail(err, 'Could not read the data');
    } finally {
      setLoading(false);
    }
  };

  const previewFile = (file: File) => {
    if (!/\.(csv|txt)$/i.test(file.name)) {
      setBanner({ tone: 'error', text: 'Only .csv files. In Excel use Save As → CSV UTF-8.' });
      return;
    }
    showPreview({ kind: 'file', file }, () => importApi.preview(file));
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file after going back
    if (file) previewFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && !loading) previewFile(file);
  };

  const handleLinkSheet = () => {
    const url = sheetUrl.trim();
    if (!SHEETS_LINK.test(url)) {
      setBanner({ tone: 'error', text: 'Paste the Google Sheets link from the browser address bar (https://docs.google.com/spreadsheets/...).' });
      return;
    }
    const name = sheetName.trim() || `Sheet ${sources.length + 1}`;
    showPreview({ kind: 'newSheet', url, name }, () => sheetSourcesApi.preview(url));
  };

  const handleSync = async (source: SheetSource) => {
    setBanner(null);
    setBusySourceId(source.id);
    try {
      const { data } = await sheetSourcesApi.sync(source.id);
      replaceSource(data.source);
      if (data.result) {
        setResult(data.result);
        setStep('done');
        onImported?.();
      } else {
        setBanner({ tone: 'info', text: `"${source.name}" is up to date — nothing changed since the last sync.` });
      }
    } catch (err) {
      fail(err, 'Sync failed');
      loadSources(); // the server stored the error status on the source
    } finally {
      setBusySourceId(null);
    }
  };

  const handleSyncAll = async () => {
    setBanner(null);
    let failed = 0;
    for (const s of sources) {
      setBusySourceId(s.id);
      try {
        replaceSource((await sheetSourcesApi.sync(s.id)).data.source);
      } catch {
        failed++; // the per-sheet error is stored on the source and shown on its card
      }
    }
    setBusySourceId(null);
    await loadSources();
    onImported?.();
    setBanner(failed
      ? { tone: 'error', text: `${failed} of ${sources.length} sheets failed to sync — see the red cards.` }
      : { tone: 'info', text: `All ${sources.length} sheets synced.` });
  };

  const handleSourceChange = async (source: SheetSource, patch: Partial<SheetSource>) => {
    setBanner(null);
    replaceSource({ ...source, ...patch });
    try {
      replaceSource((await sheetSourcesApi.update(source.id, patch)).data);
    } catch (err) {
      replaceSource(source);
      fail(err, 'Could not save the change');
    }
  };

  const handleRemove = async (source: SheetSource) => {
    if (!(await confirm({ title: `Unlink "${source.name}"?`, message: 'Cases already imported stay in the CRM. The Google Sheet is not touched.', confirmText: 'Unlink', isDestructive: true }))) return;
    try {
      await sheetSourcesApi.remove(source.id);
      setSources(list => list.filter(s => s.id !== source.id));
    } catch (err) {
      fail(err, 'Could not unlink the sheet');
    }
  };

  const runImport = async (t: Target): Promise<ImportResult | null> => {
    if (t.kind === 'file') {
      return (await importApi.importCases(t.file, assignedOfficerId || undefined, mapping)).data;
    }
    const settings = { mapping, assignedOfficerId: assignedOfficerId || null };
    const source = t.kind === 'newSheet'
      ? (await sheetSourcesApi.create({ name: t.name, url: t.url, autoSync, intervalMinutes, ...settings })).data
      : (await sheetSourcesApi.update(t.source.id, settings)).data;
    setSources(list => [source, ...list.filter(s => s.id !== source.id)]);
    setSheetUrl('');
    setSheetName('');
    const { data } = await sheetSourcesApi.sync(source.id);
    replaceSource(data.source);
    return data.result;
  };

  const handleImport = async () => {
    if (!target || !preview) return;
    setStep('importing');
    setBanner(null);
    try {
      const res = await runImport(target);
      if (res) {
        setResult(res);
        setStep('done');
        onImported?.();
      } else {
        reset();
        setBanner({ tone: 'info', text: 'Mapping saved. The sheet has not changed since the last sync.' });
      }
    } catch (err) {
      fail(err, 'Import failed');
      setStep('preview');
      loadSources();
    }
  };

  function reset() {
    setStep('sources');
    setTarget(null);
    setPreview(null);
    setResult(null);
    setMapping({});
    setAssignedOfficerId('');
    setBanner(null);
  }

  const linkHint = describeLink(sheetUrl);
  const autoCount = sources.filter(s => s.autoSync).length;
  const errorCount = sources.filter(s => s.lastStatus === 'error').length;
  const lastImported = sources.reduce((sum, s) => sum + (s.lastResult?.unchanged ? 0 : s.lastResult?.imported ?? 0), 0);
  const missingRequired = preview ? preview.requiredFields.filter(f => !mapping[f]) : [];
  const targetLabel = !target ? '' : target.kind === 'file' ? target.file.name : target.kind === 'newSheet' ? target.name : target.source.name;
  const confirmLabel = target?.kind === 'file'
    ? `Import ${preview?.rowCount.toLocaleString() ?? 0} rows`
    : target?.kind === 'newSheet' ? 'Link sheet & import' : 'Save mapping & sync';
  const stepIndex: 0 | 1 | 2 = step === 'preview' ? 1 : step === 'sources' ? 0 : 2;

  return (
    <div className="space-y-6 animate-page-enter">
      {/* ── Hero ─────────────────────────────────────────────────────── */}
      <header className="relative overflow-hidden rounded-2xl bg-[var(--color-sidebar-bg)] px-6 py-6 text-white shadow-floating">
        <div className="pointer-events-none absolute inset-0 opacity-[0.15] bg-[radial-gradient(circle,rgba(255,255,255,0.5)_1px,transparent_1px)] [background-size:18px_18px]" aria-hidden="true" />
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-[var(--color-accent)] opacity-25 blur-3xl" aria-hidden="true" />
        <div className="relative flex items-start justify-between gap-4 flex-wrap">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--color-accent-light)]">Data operations</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">Import Center</h1>
            <p className="mt-1 text-sm text-white/60 max-w-xl">Link bank sheets once. New accounts flow into the CRM on schedule, duplicates are skipped and balance changes are flagged.</p>
          </div>
          {step === 'sources' ? (
            sources.length > 1 && (
              <button onClick={handleSyncAll} disabled={!!busySourceId || loading} className="btn-accent px-4 py-2 text-xs inline-flex items-center gap-2 disabled:opacity-50">
                <Icon.sync className={`w-4 h-4 ${busySourceId ? 'animate-spin' : ''}`} /> Sync all
              </button>
            )
          ) : step !== 'importing' && (
            <button onClick={reset} className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold hover:bg-white/10">
              <Icon.arrowLeft className="w-4 h-4" /> Back to sources
            </button>
          )}
        </div>
        {step === 'sources' ? (
          <div className="relative mt-5 grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiTile label="Linked sheets" value={sources.length} hint={sources.length ? `${autoCount} on auto-sync` : 'none yet'} />
            <KpiTile label="Auto-sync" value={autoCount} hint="server-side, no login needed" tone="text-[var(--color-accent-light)]" />
            <KpiTile label="New in last syncs" value={lastImported.toLocaleString()} hint="cases added" tone="text-emerald-300" />
            <KpiTile label="Health" value={!sources.length ? '—' : errorCount ? `${errorCount} issue${errorCount > 1 ? 's' : ''}` : 'All good'} hint={!sources.length ? 'link a sheet to start' : errorCount ? 'see red cards below' : 'every sheet healthy'} tone={errorCount ? 'text-red-300' : sources.length ? 'text-emerald-300' : undefined} />
          </div>
        ) : (
          <div className="relative mt-5 rounded-xl bg-white/[0.06] px-4 py-3">
            <Stepper current={stepIndex} />
          </div>
        )}
      </header>

      {banner && (
        <div role={banner.tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${banner.tone === 'error' ? 'border-[var(--color-danger)]/30 bg-[var(--color-danger-light)] text-[var(--color-danger)]' : 'border-[var(--color-info)]/30 bg-[var(--color-info-light)] text-[var(--color-info)]'}`}>
          {banner.tone === 'error' ? <Icon.alert className="w-4 h-4 mt-0.5 shrink-0" /> : <Icon.check className="w-4 h-4 mt-0.5 shrink-0" />}
          <p className="text-xs font-semibold flex-1">{banner.text}</p>
          <button onClick={() => setBanner(null)} aria-label="Dismiss" className="opacity-70 hover:opacity-100"><Icon.x className="w-4 h-4" /></button>
        </div>
      )}

      {/* ── Sources ──────────────────────────────────────────────────── */}
      {step === 'sources' && (
        <>
          <section className="panel p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Icon.link className="w-4 h-4 text-[var(--color-accent)]" />
              <h2 className="text-sm font-bold text-text-primary">Link a Google Sheet</h2>
            </div>
            <div className="flex flex-col lg:flex-row gap-2">
              <div className="relative flex-1">
                <Icon.sheet className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" />
                <input
                  type="url"
                  value={sheetUrl}
                  onChange={e => setSheetUrl(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && !loading && handleLinkSheet()}
                  placeholder="https://docs.google.com/spreadsheets/d/…/edit#gid=0"
                  aria-label="Google Sheet link"
                  aria-describedby="sheet-link-hint"
                  className="w-full h-11 pl-9 pr-3 text-sm rounded-xl font-mono"
                  disabled={loading}
                />
              </div>
              <input
                type="text"
                value={sheetName}
                onChange={e => setSheetName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && !loading && handleLinkSheet()}
                placeholder="Name, e.g. ENBD · May"
                aria-label="Sheet name"
                className="lg:w-56 h-11 px-3 text-sm rounded-xl"
                disabled={loading}
              />
              <button onClick={handleLinkSheet} disabled={loading || !linkHint?.ok} className="btn-primary h-11 px-5 text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50">
                {loading ? <><Icon.sync className="w-4 h-4 animate-spin" /> Reading sheet…</> : <>Preview <span aria-hidden="true">→</span></>}
              </button>
            </div>
            <p id="sheet-link-hint" className="text-[11px] min-h-[1rem]">
              {linkHint ? (
                <span className={`inline-flex items-center gap-1.5 font-semibold ${linkHint.ok ? 'text-[var(--color-success)]' : 'text-text-tertiary'}`}>
                  {linkHint.ok && <Icon.check className="w-3.5 h-3.5" />} {linkHint.text}
                </span>
              ) : (
                <span className="text-text-tertiary">Sheet must be shared as <strong className="text-text-secondary">Anyone with the link → Viewer</strong>. Open the tab you want, then copy the address bar.</span>
              )}
            </p>
          </section>

          {!sourcesLoaded ? (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {[0, 1].map(i => <div key={i} className="skeleton h-52 rounded-2xl" />)}
            </div>
          ) : sources.length > 0 ? (
            <section className="space-y-3">
              <div className="flex items-baseline justify-between">
                <Eyebrow>Connected sources · {sources.length}</Eyebrow>
              </div>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {sources.map(s => (
                  <SheetSourceCard
                    key={s.id}
                    source={s}
                    officers={officers}
                    isSyncing={busySourceId === s.id}
                    isDisabled={!!busySourceId || loading}
                    onSync={() => handleSync(s)}
                    onEditMapping={() => showPreview({ kind: 'existingSheet', source: s }, () => sheetSourcesApi.preview(s.url, s.mapping))}
                    onRemove={() => handleRemove(s)}
                    onChange={patch => handleSourceChange(s, patch)}
                  />
                ))}
              </div>
            </section>
          ) : (
            <section className="panel p-6">
              <Eyebrow>How it works</Eyebrow>
              <ol className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  { icon: <Icon.users className="w-5 h-5" />, title: 'Share the sheet', text: 'In Google Sheets: Share → Anyone with the link → Viewer.' },
                  { icon: <Icon.link className="w-5 h-5" />, title: 'Paste the link', text: 'Columns are detected automatically. Fix any wrong match once.' },
                  { icon: <Icon.sync className="w-5 h-5" />, title: 'It stays in sync', text: 'New rows become cases on schedule. Duplicates are skipped.' },
                ].map((s, i) => (
                  <li key={s.title} className="rounded-xl border border-dashed border-[var(--color-border-strong)] p-4">
                    <div className="flex items-center gap-2">
                      <span className="h-9 w-9 rounded-lg bg-[var(--color-accent-glow)] text-[var(--color-accent)] flex items-center justify-center">{s.icon}</span>
                      <span className="font-mono text-[10px] text-text-tertiary">0{i + 1}</span>
                    </div>
                    <p className="mt-3 text-sm font-bold text-text-primary">{s.title}</p>
                    <p className="mt-1 text-xs text-text-secondary">{s.text}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <label
            onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`group flex items-center gap-4 rounded-2xl border-2 border-dashed px-6 py-5 cursor-pointer transition-colors ${isDragging ? 'border-[var(--color-accent)] bg-[var(--color-accent-glow)]' : 'border-[var(--color-border-strong)] hover:border-[var(--color-accent)] hover:bg-[var(--color-bg-muted)]'}`}
          >
            <span className="h-11 w-11 shrink-0 rounded-xl bg-[var(--color-bg-tertiary)] text-text-secondary group-hover:text-[var(--color-accent)] flex items-center justify-center transition-colors">
              <Icon.upload className="w-5 h-5" />
            </span>
            <span className="flex-1">
              <span className="block text-sm font-bold text-text-primary">{loading ? 'Reading file…' : 'One-time CSV import'}</span>
              <span className="block text-xs text-text-secondary">Drop a .csv here or click to browse. Same column detection and duplicate checks. Max 20 MB.</span>
            </span>
            <input type="file" accept=".csv,.txt" onChange={handleFile} className="sr-only" disabled={loading} />
          </label>
        </>
      )}

      {/* ── Preview & map ────────────────────────────────────────────── */}
      {step === 'preview' && preview && target && (
        <div className="space-y-4 pb-24">
          <div className="panel p-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="min-w-0">
              <Eyebrow>{target.kind === 'file' ? 'File' : 'Google Sheet'}</Eyebrow>
              <p className="text-sm font-bold truncate mt-0.5" title={targetLabel}>{targetLabel}</p>
            </div>
            <div>
              <Eyebrow>Rows</Eyebrow>
              <p className="text-sm font-bold tabular-nums mt-0.5">{preview.rowCount.toLocaleString()}</p>
            </div>
            <div>
              <Eyebrow>Columns</Eyebrow>
              <p className="text-sm font-bold tabular-nums mt-0.5">{preview.headers.filter(Boolean).length}</p>
            </div>
            <div>
              <Eyebrow>Status</Eyebrow>
              <p className={`text-sm font-bold mt-0.5 ${missingRequired.length ? 'text-[var(--color-danger)]' : 'text-[var(--color-success)]'}`}>
                {missingRequired.length ? `${missingRequired.length} required missing` : 'Ready to import'}
              </p>
            </div>
          </div>

          <MappingEditor preview={preview} mapping={mapping} onChange={setMapping} />
          <PreviewTable preview={preview} mapping={mapping} />

          <section className="panel p-5 grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <Eyebrow>Assign new cases</Eyebrow>
              <select value={assignedOfficerId} onChange={e => setAssignedOfficerId(e.target.value)} className="w-full h-10 px-3 text-sm rounded-lg">
                <option value="">Sheet's Officer / Agent column (else the importer)</option>
                {officers.map(o => (
                  <option key={o.id} value={o.id}>{o.agentCode ? `${o.agentCode} · ` : ''}{o.name}</option>
                ))}
              </select>
              <p className="text-[11px] text-text-tertiary">An Officer / Agent column with codes (AM, HI, MB, GS, MG) or names always wins.</p>
            </div>
            {target.kind === 'newSheet' && (
              <div className="space-y-2">
                <Eyebrow>Keep in sync</Eyebrow>
                <div className="flex items-center gap-3 h-10">
                  <Switch checked={autoSync} onChange={setAutoSync} label="Auto-sync new rows" />
                  <span className="text-sm text-text-primary">Auto-sync every</span>
                  <select value={intervalMinutes} onChange={e => setIntervalMinutes(Number(e.target.value))} disabled={!autoSync} aria-label="Sync interval" className="h-9 px-2 text-sm rounded-lg disabled:opacity-50">
                    {SYNC_INTERVALS.map(i => <option key={i.minutes} value={i.minutes}>{i.label}</option>)}
                  </select>
                </div>
                <p className="text-[11px] text-text-tertiary">Runs on the server. Unchanged sheets are skipped instantly.</p>
              </div>
            )}
          </section>

          {/* Sticky action bar keeps the decision in view on long mappings. */}
          <div className="sticky bottom-4 z-10">
            <div className="panel-glass rounded-2xl px-4 py-3 flex items-center gap-3 shadow-floating">
              <p className={`text-xs font-semibold flex-1 ${missingRequired.length ? 'text-[var(--color-danger)]' : 'text-text-secondary'}`}>
                {missingRequired.length
                  ? 'Map the required (*) columns to continue.'
                  : `${Object.keys(mapping).length} fields mapped · accounts already in the CRM will be skipped`}
              </p>
              <button onClick={reset} className="btn-secondary px-4 py-2 text-sm">Cancel</button>
              <button onClick={handleImport} disabled={missingRequired.length > 0} className="btn-accent px-5 py-2 text-sm inline-flex items-center gap-2 disabled:opacity-50">
                {confirmLabel} <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {step === 'importing' && (
        <div className="panel p-12 flex flex-col items-center text-center gap-4">
          <div className="relative h-14 w-14">
            <div className="absolute inset-0 rounded-full border-4 border-[var(--color-bg-tertiary)]" />
            <div className="absolute inset-0 rounded-full border-4 border-[var(--color-accent)] border-t-transparent animate-spin" />
            <Icon.sheet className="absolute inset-0 m-auto w-5 h-5 text-[var(--color-accent)]" />
          </div>
          <div>
            <p className="text-sm font-bold text-text-primary">Importing {targetLabel}…</p>
            <p className="text-xs text-text-tertiary mt-1">Checking duplicates, creating debtors, loans and cases. Large sheets take up to a minute.</p>
          </div>
        </div>
      )}

      {step === 'done' && result && (
        <>
          <ImportResultView result={result} />
          <div className="flex justify-end">
            <button onClick={reset} className="btn-primary px-5 py-2.5 text-sm inline-flex items-center gap-2">
              <Icon.arrowLeft className="w-4 h-4" /> Back to sources
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default ImportCenter;
