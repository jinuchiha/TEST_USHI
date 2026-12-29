import React, { useCallback, useEffect, useState } from 'react';
import { User, Role } from '../../types';
import { importApi, sheetSourcesApi, ImportPreview, ImportResult, SheetSource } from '../../src/api';
import { ImportResultView, MappingEditor, PreviewTable, Stepper } from './ImportParts';
import { SheetSourceCard, SYNC_INTERVALS } from './SheetSourceCard';
import { Icon, Switch } from './importUi';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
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

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS =
  'rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none disabled:opacity-50';
const SECTION_LABEL_CLASS = 'text-[12px] font-medium text-text-tertiary';

const HOW_IT_WORKS: { title: string; text: string }[] = [
  { title: 'Share the sheet', text: 'In Google Sheets: Share, Anyone with the link, Viewer.' },
  { title: 'Paste the link', text: 'Columns are detected automatically. Fix any wrong match once.' },
  { title: 'It stays in sync', text: 'New rows become cases on schedule. Accounts already in the CRM are skipped.' },
];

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
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-4 py-12 text-center">
        <p className="text-[13px] text-text-secondary">Only Manager / Admin / CEO can import cases.</p>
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
      setBanner({ tone: 'error', text: 'Only .csv files. In Excel use Save As, then CSV UTF-8.' });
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
        setBanner({ tone: 'info', text: `"${source.name}" is up to date. Nothing changed since the last sync.` });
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
      ? { tone: 'error', text: `${failed} of ${sources.length} sheets failed to sync. See the cards marked with an error.` }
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

  const healthValue = !sources.length ? '—' : errorCount ? `${errorCount} issue${errorCount > 1 ? 's' : ''}` : 'No errors';
  const healthSub = !sources.length ? 'No sheets linked' : errorCount ? 'See the cards with an error' : 'Last sync of every sheet succeeded';

  const headerAction = step === 'sources'
    ? sources.length > 1 && (
        <HeaderButton onClick={handleSyncAll} disabled={!!busySourceId || loading}>
          <Icon.sync className={`h-4 w-4 ${busySourceId ? 'animate-spin' : ''}`} /> Sync all
        </HeaderButton>
      )
    : step !== 'importing' && (
        <HeaderButton onClick={reset}>
          <Icon.arrowLeft className="h-4 w-4" /> Back to sources
        </HeaderButton>
      );

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Import center"
        meta="Link bank sheets once. New accounts are imported on schedule, accounts already in the CRM are skipped, and balance differences are listed."
        actions={headerAction || undefined}
      >
        {step !== 'sources' && (
          <div className="pb-4">
            <Stepper current={stepIndex} />
          </div>
        )}
      </PageHeader>

      {step === 'sources' && (
        <div className={`${KPI_GRID_CLASS} grid-cols-2 lg:grid-cols-4`}>
          <KpiCell label="Linked sheets" value={sources.length} />
          <KpiCell label="On auto-sync" value={autoCount} sub="Runs on the server" />
          <KpiCell label="New cases in last syncs" value={sources.length ? lastImported.toLocaleString() : '—'} />
          <KpiCell label="Sync errors" value={healthValue} sub={healthSub} tone={errorCount ? 'bad' : undefined} />
        </div>
      )}

      {banner && (
        <div
          role={banner.tone === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-3 rounded-lg border bg-[var(--color-bg-secondary)] px-4 py-3 ${
            banner.tone === 'error' ? 'border-[var(--color-danger)] text-[var(--color-danger)]' : 'border-[var(--color-border-strong)] text-text-primary'
          }`}
        >
          {banner.tone === 'error' ? <Icon.alert className="mt-0.5 h-4 w-4 shrink-0" /> : <Icon.check className="mt-0.5 h-4 w-4 shrink-0" />}
          <p className="flex-1 text-[13px]">{banner.text}</p>
          <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss" className="text-text-secondary hover:text-text-primary"><Icon.x className="h-4 w-4" /></button>
        </div>
      )}

      {/* ── Sources ──────────────────────────────────────────────────── */}
      {step === 'sources' && (
        <>
          <section className={`${PANEL_CLASS} space-y-3 p-5`}>
            <h2 className="text-[14px] font-semibold text-text-primary">Link a Google Sheet</h2>
            <div className="flex flex-col gap-2 lg:flex-row">
              <input
                type="url"
                value={sheetUrl}
                onChange={e => setSheetUrl(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && !loading && handleLinkSheet()}
                placeholder="https://docs.google.com/spreadsheets/d/…/edit#gid=0"
                aria-label="Google Sheet link"
                aria-describedby="sheet-link-hint"
                className={`${FIELD_CLASS} h-10 flex-1 font-mono`}
                disabled={loading}
              />
              <input
                type="text"
                value={sheetName}
                onChange={e => setSheetName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && !loading && handleLinkSheet()}
                placeholder="Name for this sheet"
                aria-label="Sheet name"
                className={`${FIELD_CLASS} h-10 lg:w-56`}
                disabled={loading}
              />
              <HeaderButton primary onClick={handleLinkSheet} disabled={loading || !linkHint?.ok} className="h-10 justify-center px-5">
                {loading ? <><Icon.sync className="h-4 w-4 animate-spin" /> Reading sheet</> : 'Preview'}
              </HeaderButton>
            </div>
            <p id="sheet-link-hint" className="min-h-[1rem] text-[12px]">
              {linkHint ? (
                <span className={`inline-flex items-center gap-1.5 ${linkHint.ok ? 'text-[var(--color-success)]' : 'text-text-tertiary'}`}>
                  {linkHint.ok && <Icon.check className="h-3.5 w-3.5" />} {linkHint.text}
                </span>
              ) : (
                <span className="text-text-tertiary">The sheet must be shared as <span className="font-medium text-text-secondary">Anyone with the link, Viewer</span>. Open the tab you want, then copy the address bar.</span>
              )}
            </p>
          </section>

          {!sourcesLoaded ? (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {[0, 1].map(i => <div key={i} className="h-52 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]" />)}
            </div>
          ) : sources.length > 0 ? (
            <section className="space-y-3">
              <p className={SECTION_LABEL_CLASS}>Connected sources · {sources.length}</p>
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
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
            <section className={`${PANEL_CLASS} p-5`}>
              <p className={SECTION_LABEL_CLASS}>How it works</p>
              <ol className="mt-3 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-border)] md:grid-cols-3">
                {HOW_IT_WORKS.map((s, i) => (
                  <li key={s.title} className="bg-[var(--color-bg-secondary)] p-4">
                    <span className="font-mono text-[12px] text-text-tertiary">{i + 1}</span>
                    <p className="mt-1 text-[14px] font-medium text-text-primary">{s.title}</p>
                    <p className="mt-1 text-[13px] text-text-secondary">{s.text}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <label
            onDragOver={e => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex cursor-pointer items-center gap-4 rounded-lg border border-dashed px-5 py-4 ${
              isDragging ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)]' : 'border-[var(--color-border-strong)] hover:bg-[var(--color-bg-secondary)]'
            }`}
          >
            <Icon.upload className="h-5 w-5 shrink-0 text-text-secondary" />
            <span className="flex-1">
              <span className="block text-[14px] font-medium text-text-primary">{loading ? 'Reading file' : 'One-time CSV import'}</span>
              <span className="block text-[13px] text-text-secondary">Drop a .csv here or click to browse. Same column detection and duplicate checks. Max 20 MB.</span>
            </span>
            <input type="file" accept=".csv,.txt" onChange={handleFile} className="sr-only" disabled={loading} />
          </label>
        </>
      )}

      {/* ── Preview & map ────────────────────────────────────────────── */}
      {step === 'preview' && preview && target && (
        <div className="space-y-4 pb-24">
          <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-4`}>
            <KpiCell label={target.kind === 'file' ? 'File' : 'Google Sheet'} value={<span className="font-sans text-[14px]" title={targetLabel}>{targetLabel}</span>} />
            <KpiCell label="Rows" value={preview.rowCount.toLocaleString()} />
            <KpiCell label="Columns" value={preview.headers.filter(Boolean).length} />
            <KpiCell
              label="Status"
              value={<span className="font-sans text-[14px]">{missingRequired.length ? `${missingRequired.length} required missing` : 'Ready to import'}</span>}
              tone={missingRequired.length ? 'bad' : undefined}
            />
          </div>

          <MappingEditor preview={preview} mapping={mapping} onChange={setMapping} />
          <PreviewTable preview={preview} mapping={mapping} />

          <section className={`${PANEL_CLASS} grid grid-cols-1 gap-5 p-5 md:grid-cols-2`}>
            <div className="space-y-2">
              <p className={SECTION_LABEL_CLASS}>Assign new cases</p>
              <select value={assignedOfficerId} onChange={e => setAssignedOfficerId(e.target.value)} aria-label="Assign new cases" className={`${FIELD_CLASS} h-10 w-full`}>
                <option value="">Sheet's Officer / Agent column (else the importer)</option>
                {officers.map(o => (
                  <option key={o.id} value={o.id}>{o.agentCode ? `${o.agentCode} · ` : ''}{o.name}</option>
                ))}
              </select>
              <p className="text-[12px] text-text-tertiary">An Officer / Agent column with agent codes or names always wins.</p>
            </div>
            {target.kind === 'newSheet' && (
              <div className="space-y-2">
                <p className={SECTION_LABEL_CLASS}>Keep in sync</p>
                <div className="flex h-10 items-center gap-3">
                  <Switch checked={autoSync} onChange={setAutoSync} label="Auto-sync new rows" />
                  <span className="text-[13px] text-text-primary">Auto-sync every</span>
                  <select value={intervalMinutes} onChange={e => setIntervalMinutes(Number(e.target.value))} disabled={!autoSync} aria-label="Sync interval" className={`${FIELD_CLASS} h-9`}>
                    {SYNC_INTERVALS.map(i => <option key={i.minutes} value={i.minutes}>{i.label}</option>)}
                  </select>
                </div>
                <p className="text-[12px] text-text-tertiary">Runs on the server. Sheets that have not changed are skipped.</p>
              </div>
            )}
          </section>

          {/* Sticky action bar keeps the decision in view on long mappings. */}
          <div className="sticky bottom-4 z-10">
            <div className="flex items-center gap-3 rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-4 py-3">
              <p className={`flex-1 text-[13px] ${missingRequired.length ? 'text-[var(--color-danger)]' : 'text-text-secondary'}`}>
                {missingRequired.length
                  ? 'Map the required (*) columns to continue.'
                  : `${Object.keys(mapping).length} fields mapped · accounts already in the CRM will be skipped`}
              </p>
              <HeaderButton onClick={reset}>Cancel</HeaderButton>
              <HeaderButton primary onClick={handleImport} disabled={missingRequired.length > 0}>{confirmLabel}</HeaderButton>
            </div>
          </div>
        </div>
      )}

      {step === 'importing' && (
        <div className={`${PANEL_CLASS} flex flex-col items-center gap-3 px-4 py-12 text-center`}>
          <Icon.sync className="h-6 w-6 animate-spin text-text-secondary" />
          <div>
            <p className="text-[14px] font-medium text-text-primary">Importing {targetLabel}</p>
            <p className="mt-1 text-[13px] text-text-tertiary">Checking duplicates, creating debtors, loans and cases. Large sheets can take up to a minute.</p>
          </div>
        </div>
      )}

      {step === 'done' && result && (
        <>
          <ImportResultView result={result} />
          <div className="flex justify-end">
            <HeaderButton primary onClick={reset}>
              <Icon.arrowLeft className="h-4 w-4" /> Back to sources
            </HeaderButton>
          </div>
        </>
      )}
    </div>
  );
};

export default ImportCenter;
