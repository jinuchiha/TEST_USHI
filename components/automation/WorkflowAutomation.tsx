import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Role } from '../../types';
import { useFeedback } from '../../src/contexts/FeedbackContext';
import {
  automationApi,
  RUNNABLE_WORKFLOW_TRIGGERS,
  type AutomationResult,
  type CreateWorkflowRuleDto,
  type RunnableWorkflowTrigger,
  type UpdateWorkflowRuleDto,
  type WorkflowRule,
} from '../../src/api/automation.api';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// ─── Server contract ─────────────────────────────────────────────────────────
// The server runs one fixed check per trigger. The limits below are hardcoded in
// server/src/modules/automation/automation.service.ts and cannot be set per rule, so this
// screen describes them instead of offering fields the server would ignore.

interface TriggerInfo {
  label: string;
  /** Which records the server check picks up. */
  finds: string;
  /** What the server does with them. */
  does: string;
  /** What the count in the server's answer measures. */
  unit: { one: string; many: string };
}

const TRIGGER_INFO: Record<RunnableWorkflowTrigger, TriggerInfo> = {
  ptp_broken: {
    label: 'Broken PTPs',
    finds: 'Cases in PTP status with 2 or more promised dates already past.',
    does: 'Sends every active manager an urgent notification for each case.',
    unit: { one: 'case', many: 'cases' },
  },
  no_contact_days: {
    label: 'No contact for 3 days',
    finds: 'Cases in CB, PTP, FIP, UNDER NEGO or WIP with no contact in the last 3 days.',
    does: 'Sends each assigned officer one reminder with their count.',
    unit: { one: 'case', many: 'cases' },
  },
  high_value: {
    label: 'High-value cases',
    finds: 'Open cases with a balance above 100,000 that are not flagged yet.',
    does: 'Sets the status code of each case to HIGH_VALUE and sends every active manager an urgent notification.',
    unit: { one: 'case', many: 'cases' },
  },
  officer_overloaded: {
    label: 'Overloaded officers',
    finds: 'Active officers with more than 100 active cases.',
    does: 'Sends every active manager a notification for each officer.',
    unit: { one: 'officer', many: 'officers' },
  },
};

const DEFAULT_TRIGGER: RunnableWorkflowTrigger = 'ptp_broken';
/** The server answers 200 with this text when the rule id is unknown. */
const RULE_NOT_FOUND_DETAIL = 'Rule not found';
const RULE_GONE_MESSAGE = 'This rule no longer exists on the server.';
const MIN_NAME_LENGTH = 2;
const NO_VALUE = '—';

const VIEW_ROLES: readonly Role[] = [Role.MANAGER, Role.ADMIN, Role.CEO];
const MANAGE_ROLES: readonly Role[] = [Role.MANAGER, Role.ADMIN];

const isRunnableTrigger = (trigger: string): trigger is RunnableWorkflowTrigger =>
  (RUNNABLE_WORKFLOW_TRIGGERS as readonly string[]).includes(trigger);

const errorMessage = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : 'Unexpected error';

const formatCount = (count: number, unit: { one: string; many: string }): string =>
  `${count} ${count === 1 ? unit.one : unit.many}`;

const formatRunTime = (iso: string): string =>
  new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

// ─── Types ───────────────────────────────────────────────────────────────────

/** The fields this screen edits. Everything else on a rule is ignored by the server when it runs. */
interface RuleDraft {
  name: string;
  description: string;
  trigger: string;
  enabled: boolean;
}

interface BuilderState {
  /** Present when editing an existing rule. */
  editing?: WorkflowRule;
  /** Restores what the user typed after a failed save. */
  draft?: RuleDraft;
}

type RunOutcome =
  | { kind: 'rule'; ruleName: string; trigger: RunnableWorkflowTrigger; casesAffected: number; detail: string }
  | { kind: 'built-in'; results: AutomationResult[] };

type LoadState = 'loading' | 'ready' | 'error';

// ─── Sub-components ───────────────────────────────────────────────────────────

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS =
  'rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none';
const SECTION_LABEL_CLASS = 'block text-[12px] font-medium text-text-secondary';
const ICON_BUTTON_CLASS =
  'grid h-8 w-8 place-items-center rounded-md text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40';
const TABLE_HEAD_CLASS = 'px-4 py-2 text-[12px] font-medium text-text-tertiary';

function TriggerBadge({ trigger }: { trigger: string }) {
  const label = isRunnableTrigger(trigger) ? TRIGGER_INFO[trigger].label : `No server check: ${trigger}`;
  return (
    <span className="inline-flex items-center rounded-sm bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 text-[12px] text-text-secondary">
      {label}
    </span>
  );
}

type SwitchProps = { checked: boolean; onClick: () => void; label: string; disabled?: boolean; className?: string };

function Switch({ checked, onClick, label, disabled = false, className = '' }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full disabled:cursor-not-allowed disabled:opacity-50 ${checked ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-border-strong)]'} ${className}`}
    >
      <span className={`inline-block h-3.5 w-3.5 rounded-full bg-[var(--color-bg-elevated)] transition-transform ${checked ? 'translate-x-4' : 'translate-x-1'}`} />
    </button>
  );
}

function CloseIcon({ className }: { className: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  );
}

/** What the server check behind a trigger does, or a plain statement that there is none. */
function TriggerExplanation({ trigger }: { trigger: string }) {
  if (!isRunnableTrigger(trigger)) {
    return <p className="text-[12px] text-[var(--color-warning)]">The server has no check for this trigger, so the rule cannot be run.</p>;
  }
  const info = TRIGGER_INFO[trigger];
  return (
    <p className="text-[12px] text-text-tertiary">
      Finds: {info.finds} Then: {info.does}
    </p>
  );
}

// ─── Rule builder ─────────────────────────────────────────────────────────────

const draftFromRule = (rule: WorkflowRule): RuleDraft => ({
  name: rule.name,
  description: rule.description ?? '',
  trigger: rule.trigger,
  enabled: rule.enabled,
});

const EMPTY_DRAFT: RuleDraft = { name: '', description: '', trigger: DEFAULT_TRIGGER, enabled: true };

type BuilderModalProps = {
  state: BuilderState;
  onSave: (draft: RuleDraft) => void;
  onClose: () => void;
};

function BuilderModal({ state, onSave, onClose }: BuilderModalProps) {
  const { editing } = state;
  const [draft, setDraft] = useState<RuleDraft>(state.draft ?? (editing ? draftFromRule(editing) : EMPTY_DRAFT));
  const isValid = draft.name.trim().length >= MIN_NAME_LENGTH;
  /** A stored trigger the server cannot run stays selectable only so the form shows the truth. */
  const storedUnsupportedTrigger = editing && !isRunnableTrigger(editing.trigger) ? editing.trigger : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rule-builder-title"
        className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] shadow-[var(--shadow-xl)]"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--color-border)] px-5 py-3.5">
          <h2 id="rule-builder-title" className="text-[17px] font-semibold text-text-primary">{editing ? 'Edit rule' : 'New workflow rule'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={ICON_BUTTON_CLASS}>
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-6 overflow-y-auto p-5">
          <section className="space-y-2">
            <label htmlFor="rule-name" className={SECTION_LABEL_CLASS}>Rule name</label>
            <input
              id="rule-name"
              type="text"
              placeholder="Rule name"
              value={draft.name}
              onChange={event => setDraft(current => ({ ...current, name: event.target.value }))}
              className={`${FIELD_CLASS} w-full`}
            />
            <input
              type="text"
              aria-label="Description"
              placeholder="Short description (optional)"
              value={draft.description}
              onChange={event => setDraft(current => ({ ...current, description: event.target.value }))}
              className={`${FIELD_CLASS} w-full`}
            />
          </section>

          <section className="space-y-2">
            <label htmlFor="rule-trigger" className={SECTION_LABEL_CLASS}>Server check</label>
            <select
              id="rule-trigger"
              value={draft.trigger}
              onChange={event => setDraft(current => ({ ...current, trigger: event.target.value }))}
              className={`${FIELD_CLASS} w-full`}
            >
              {RUNNABLE_WORKFLOW_TRIGGERS.map(trigger => (
                <option key={trigger} value={trigger}>{TRIGGER_INFO[trigger].label}</option>
              ))}
              {storedUnsupportedTrigger && (
                <option value={storedUnsupportedTrigger}>{storedUnsupportedTrigger} (no server check)</option>
              )}
            </select>
            <TriggerExplanation trigger={draft.trigger} />
            <p className="text-[12px] text-text-tertiary">
              The limits and the action of each check are fixed on the server. They cannot be changed per rule.
            </p>
          </section>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Switch
              checked={draft.enabled}
              onClick={() => setDraft(current => ({ ...current, enabled: !current.enabled }))}
              label="Rule enabled"
            />
            <span className="text-[13px] text-text-secondary">
              {draft.enabled ? 'Enabled' : 'Disabled: cannot be run from this screen'}
            </span>
          </div>
          <div className="flex gap-2">
            <HeaderButton onClick={onClose}>Cancel</HeaderButton>
            <HeaderButton primary onClick={() => isValid && onSave({ ...draft, name: draft.name.trim(), description: draft.description.trim() })} disabled={!isValid}>
              {editing ? 'Save changes' : 'Create rule'}
            </HeaderButton>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Run result ───────────────────────────────────────────────────────────────

function RunOutcomePanel({ outcome, onDismiss }: { outcome: RunOutcome; onDismiss: () => void }) {
  return (
    <section className={`${PANEL_CLASS} overflow-hidden`} aria-labelledby="run-result-title">
      <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] px-4 py-3">
        <div>
          <h2 id="run-result-title" className="text-[15px] font-semibold text-text-primary">
            {outcome.kind === 'rule' ? `Result of running ${outcome.ruleName}` : 'Result of the built-in checks'}
          </h2>
          <p className="mt-0.5 text-[12px] text-text-tertiary">
            As returned by the server for this run. The server keeps no run history, so this is not shown again after you leave the page.
          </p>
        </div>
        <button type="button" onClick={onDismiss} aria-label="Dismiss result" className={ICON_BUTTON_CLASS}>
          <CloseIcon className="h-4 w-4" />
        </button>
      </div>
      {outcome.kind === 'rule' && (
        <div className="px-4 py-3 text-[13px]">
          <p className="font-mono text-text-primary">{formatCount(outcome.casesAffected, TRIGGER_INFO[outcome.trigger].unit)} matched</p>
          <p className="mt-1 break-words text-text-secondary">{outcome.detail}</p>
        </div>
      )}
      {outcome.kind === 'built-in' && outcome.results.length === 0 && (
        <p className="px-4 py-6 text-[13px] text-text-secondary">The server returned no results for this run.</p>
      )}
      {outcome.kind === 'built-in' && outcome.results.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-[var(--color-bg-tertiary)]">
              <tr>
                <th scope="col" className={`${TABLE_HEAD_CLASS} text-left`}>Check</th>
                <th scope="col" className={`${TABLE_HEAD_CLASS} text-right`}>Cases affected</th>
                <th scope="col" className={`${TABLE_HEAD_CLASS} text-right`}>Actions created</th>
                <th scope="col" className={`${TABLE_HEAD_CLASS} text-left`}>Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {outcome.results.map(result => (
                <tr key={result.ruleName}>
                  <td className="whitespace-nowrap px-4 py-2.5 text-text-primary">{result.ruleName}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-text-primary">{result.casesAffected}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-text-primary">{result.actionsCreated}</td>
                  <td className="max-w-[28rem] break-words px-4 py-2.5 text-[12px] text-text-secondary">
                    {result.details.length > 0 ? result.details.join('; ') : NO_VALUE}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ─── Rule row ─────────────────────────────────────────────────────────────────

type RuleRowProps = {
  rule: WorkflowRule;
  canManage: boolean;
  isBusy: boolean;
  onToggle: (rule: WorkflowRule) => void;
  onRun: (rule: WorkflowRule) => void;
  onEdit: (rule: WorkflowRule) => void;
  onDelete: (rule: WorkflowRule) => void;
};

function RuleRow({ rule, canManage, isBusy, onToggle, onRun, onEdit, onDelete }: RuleRowProps) {
  const isRunnable = isRunnableTrigger(rule.trigger);
  let runBlockedReason: string | undefined;
  if (!isRunnable) runBlockedReason = 'The server has no check for this trigger';
  else if (!rule.enabled) runBlockedReason = 'Enable the rule to run it';

  return (
    <li className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Switch
          checked={rule.enabled}
          onClick={() => onToggle(rule)}
          disabled={!canManage || isBusy}
          label={`${rule.name} enabled`}
          className="mt-0.5"
        />
        <div className={`min-w-0 flex-1 ${rule.enabled ? '' : 'opacity-60'}`}>
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-medium text-text-primary">{rule.name}</span>
            <TriggerBadge trigger={rule.trigger} />
          </div>
          {rule.description && <p className="mb-1.5 text-[13px] text-text-secondary">{rule.description}</p>}
          <TriggerExplanation trigger={rule.trigger} />
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
        {canManage && (
          <div className="flex items-center gap-1">
            <HeaderButton onClick={() => onRun(rule)} disabled={isBusy || Boolean(runBlockedReason)} title={runBlockedReason} aria-label={`Run ${rule.name}`}>
              Run
            </HeaderButton>
            <button type="button" onClick={() => onEdit(rule)} disabled={isBusy} className={ICON_BUTTON_CLASS} title="Edit" aria-label={`Edit ${rule.name}`}>
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => onDelete(rule)}
              disabled={isBusy}
              className={`${ICON_BUTTON_CLASS} hover:text-[var(--color-danger)]`}
              title="Delete"
              aria-label={`Delete ${rule.name}`}
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <polyline points="3 6 5 6 21 6" />
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
            </button>
          </div>
        )}
        <div className="text-[12px] text-text-tertiary sm:text-right">
          <p>Run <span className="font-mono text-text-primary">{rule.runCount}</span> {rule.runCount === 1 ? 'time' : 'times'}</p>
          <p>Last run: <span className="font-mono">{rule.lastRun ? formatRunTime(rule.lastRun) : 'never'}</span></p>
        </div>
      </div>
    </li>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

type WorkflowAutomationProps = {
  currentUserRole: Role;
};

function WorkflowAutomation({ currentUserRole }: WorkflowAutomationProps) {
  const canView = VIEW_ROLES.includes(currentUserRole);
  const canManage = MANAGE_ROLES.includes(currentUserRole);
  const { confirm, showToast } = useFeedback();

  const [rules, setRules] = useState<WorkflowRule[]>([]);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState('');
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [isRunningBuiltIn, setIsRunningBuiltIn] = useState(false);
  const [builder, setBuilder] = useState<BuilderState | null>(null);
  const [outcome, setOutcome] = useState<RunOutcome | null>(null);
  const pendingIdRef = useRef(0);

  const loadRules = useCallback(async () => {
    try {
      const { data } = await automationApi.getRules();
      setRules(data);
      setLoadState('ready');
    } catch (error: unknown) {
      setLoadError(errorMessage(error));
      setLoadState('error');
    }
  }, []);

  useEffect(() => {
    if (canView) void loadRules();
  }, [canView, loadRules]);

  /** Re-read counts and last-run times after the server changed them. Keeps the list on failure. */
  const refreshRules = useCallback(async () => {
    try {
      const { data } = await automationApi.getRules();
      setRules(data);
    } catch (error: unknown) {
      showToast(`Could not refresh the rule list. ${errorMessage(error)}`, 'error');
    }
  }, [showToast]);

  const setBusy = (id: string, isBusy: boolean) => setBusyIds(current => {
    const next = new Set(current);
    if (isBusy) next.add(id); else next.delete(id);
    return next;
  });

  const replaceRule = (id: string, next: WorkflowRule) =>
    setRules(current => current.map(rule => (rule.id === id ? next : rule)));

  const handleRetry = () => {
    setLoadState('loading');
    void loadRules();
  };

  const handleToggle = async (rule: WorkflowRule) => {
    const nextEnabled = !rule.enabled;
    setBusy(rule.id, true);
    replaceRule(rule.id, { ...rule, enabled: nextEnabled });
    try {
      const { data } = await automationApi.toggleRule(rule.id);
      if (!data) throw new Error(RULE_GONE_MESSAGE);
      replaceRule(rule.id, data);
    } catch (error: unknown) {
      replaceRule(rule.id, rule);
      showToast(`Could not ${nextEnabled ? 'enable' : 'disable'} ${rule.name}. ${errorMessage(error)}`, 'error');
    } finally {
      setBusy(rule.id, false);
    }
  };

  const handleDelete = async (rule: WorkflowRule) => {
    const isConfirmed = await confirm({
      title: `Delete ${rule.name}?`,
      message: 'The rule is removed from the server for everyone. This cannot be undone.',
      confirmText: 'Delete',
      isDestructive: true,
    });
    if (!isConfirmed) return;
    const index = rules.findIndex(candidate => candidate.id === rule.id);
    setRules(current => current.filter(candidate => candidate.id !== rule.id));
    try {
      await automationApi.deleteRule(rule.id);
    } catch (error: unknown) {
      setRules(current => [...current.slice(0, index), rule, ...current.slice(index)]);
      showToast(`Could not delete ${rule.name}. ${errorMessage(error)}`, 'error');
    }
  };

  const createRule = async (draft: RuleDraft) => {
    pendingIdRef.current += 1;
    const pendingId = `pending-${pendingIdRef.current}`;
    const placeholder: WorkflowRule = {
      id: pendingId,
      name: draft.name,
      description: draft.description || null,
      trigger: draft.trigger,
      triggerParams: {},
      conditions: [],
      actions: [],
      enabled: draft.enabled,
      runCount: 0,
      lastRun: null,
      createdBy: null,
      createdAt: '',
      updatedAt: '',
    };
    // `actions` is required by the DTO but never read by the server, so it is sent empty.
    const dto: CreateWorkflowRuleDto = {
      name: draft.name,
      ...(draft.description ? { description: draft.description } : {}),
      trigger: draft.trigger,
      actions: [],
      enabled: draft.enabled,
    };
    setBusy(pendingId, true);
    setRules(current => [placeholder, ...current]);
    try {
      const { data } = await automationApi.createRule(dto);
      replaceRule(pendingId, data);
    } catch (error: unknown) {
      setRules(current => current.filter(rule => rule.id !== pendingId));
      showToast(`Could not create ${draft.name}. ${errorMessage(error)}`, 'error');
      setBuilder({ draft });
    } finally {
      setBusy(pendingId, false);
    }
  };

  const updateRule = async (original: WorkflowRule, draft: RuleDraft) => {
    const dto: UpdateWorkflowRuleDto = {
      name: draft.name,
      description: draft.description,
      trigger: draft.trigger,
      enabled: draft.enabled,
    };
    setBusy(original.id, true);
    replaceRule(original.id, { ...original, ...draft, description: draft.description || null });
    try {
      const { data } = await automationApi.updateRule(original.id, dto);
      if (!data) throw new Error(RULE_GONE_MESSAGE);
      replaceRule(original.id, data);
    } catch (error: unknown) {
      replaceRule(original.id, original);
      showToast(`Could not save ${original.name}. ${errorMessage(error)}`, 'error');
      setBuilder({ editing: original, draft });
    } finally {
      setBusy(original.id, false);
    }
  };

  const handleSave = (draft: RuleDraft) => {
    const editing = builder?.editing;
    setBuilder(null);
    if (editing) void updateRule(editing, draft);
    else void createRule(draft);
  };

  const handleRun = async (rule: WorkflowRule) => {
    if (!isRunnableTrigger(rule.trigger)) return;
    const { trigger } = rule;
    const info = TRIGGER_INFO[trigger];
    const isConfirmed = await confirm({
      title: `Run ${rule.name} now?`,
      message: `This runs on live cases straight away. Finds: ${info.finds} Then: ${info.does}`,
      confirmText: 'Run now',
    });
    if (!isConfirmed) return;
    setBusy(rule.id, true);
    try {
      const { data } = await automationApi.runRule(rule.id);
      if (data.detail === RULE_NOT_FOUND_DETAIL) throw new Error(RULE_GONE_MESSAGE);
      setOutcome({ kind: 'rule', ruleName: rule.name, trigger, casesAffected: data.casesAffected, detail: data.detail });
      showToast(`${rule.name}: the server reported ${formatCount(data.casesAffected, info.unit)} matched.`, 'success');
    } catch (error: unknown) {
      showToast(`Could not run ${rule.name}. ${errorMessage(error)}`, 'error');
    } finally {
      setBusy(rule.id, false);
    }
    await refreshRules();
  };

  const handleRunBuiltIn = async () => {
    const isConfirmed = await confirm({
      title: 'Run the built-in checks now?',
      message:
        'This runs on live cases straight away. The server runs every built-in check: the four listed for rules, plus one that moves non-contact CB cases older than 30 days to NCC. It does not run the rules in this list. The server already runs the same checks by itself every hour.',
      confirmText: 'Run now',
    });
    if (!isConfirmed) return;
    setIsRunningBuiltIn(true);
    try {
      const { data } = await automationApi.runAll();
      const casesAffected = data.reduce((sum, result) => sum + result.casesAffected, 0);
      setOutcome({ kind: 'built-in', results: data });
      showToast(`Built-in checks: the server returned ${data.length} ${data.length === 1 ? 'result' : 'results'}, ${formatCount(casesAffected, { one: 'case', many: 'cases' })} affected.`, 'success');
    } catch (error: unknown) {
      showToast(`Could not run the built-in checks. ${errorMessage(error)}`, 'error');
    } finally {
      setIsRunningBuiltIn(false);
    }
  };

  const openNewRule = () => setBuilder({});
  const isReady = loadState === 'ready';
  const enabledCount = rules.filter(rule => rule.enabled).length;
  const totalRuns = rules.reduce((sum, rule) => sum + rule.runCount, 0);

  if (!canView) {
    return (
      <div className="flex min-h-full flex-col">
        <PageHeader eyebrow="Automation" title="Workflow automation" meta="Only managers, admins and the CEO can see workflow rules." />
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Automation"
        title="Workflow automation"
        meta={
          <>
            Rules are saved on the server and shared with your team. A rule runs only when a manager or admin presses Run: the server does
            not run saved rules on a schedule. It records a run count and the last run time for each rule, and no other history.
            {!canManage && ' Your role can view rules but not change or run them.'}
          </>
        }
        actions={canManage && (
          <>
            <HeaderButton onClick={handleRunBuiltIn} disabled={isRunningBuiltIn}>
              {isRunningBuiltIn ? 'Running' : 'Run built-in checks'}
            </HeaderButton>
            <HeaderButton primary onClick={openNewRule}>
              <PlusIcon />
              New rule
            </HeaderButton>
          </>
        )}
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-3`}>
          <KpiCell label="Rules" value={isReady ? rules.length : NO_VALUE} />
          <KpiCell label="Enabled" value={isReady ? enabledCount : NO_VALUE} />
          <KpiCell label="Runs recorded" value={isReady ? totalRuns : NO_VALUE} />
        </div>
      </PageHeader>

      <div className="flex-1 space-y-4 pt-5">
        {outcome && <RunOutcomePanel outcome={outcome} onDismiss={() => setOutcome(null)} />}

        {loadState === 'loading' && (
          <p role="status" className="px-4 py-12 text-center text-[13px] text-text-secondary">Loading rules from the server</p>
        )}

        {loadState === 'error' && (
          <div role="alert" className={`${PANEL_CLASS} px-6 py-10 text-center`}>
            <p className="text-[15px] font-medium text-[var(--color-danger)]">Could not load workflow rules</p>
            <p className="mt-1 break-words text-[13px] text-text-secondary">{loadError}</p>
            <HeaderButton className="mt-4" onClick={handleRetry}>Try again</HeaderButton>
          </div>
        )}

        {isReady && rules.length === 0 && (
          <div className="rounded-lg border border-dashed border-[var(--color-border-strong)] px-6 py-14 text-center">
            <p className="text-[15px] font-medium text-text-primary">No workflow rules yet</p>
            <p className="mt-1 text-[13px] text-text-secondary">
              {canManage ? 'Create the first rule to choose which server check it runs.' : 'A manager or admin has not created any rules.'}
            </p>
            {canManage && (
              <HeaderButton primary className="mt-4" onClick={openNewRule}>
                <PlusIcon />
                Create a rule
              </HeaderButton>
            )}
          </div>
        )}

        {isReady && rules.length > 0 && (
          <ul className={`${PANEL_CLASS} divide-y divide-[var(--color-border)]`}>
            {rules.map(rule => (
              <RuleRow
                key={rule.id}
                rule={rule}
                canManage={canManage}
                isBusy={busyIds.has(rule.id)}
                onToggle={handleToggle}
                onRun={handleRun}
                onEdit={editing => setBuilder({ editing })}
                onDelete={handleDelete}
              />
            ))}
          </ul>
        )}
      </div>

      {builder && <BuilderModal state={builder} onSave={handleSave} onClose={() => setBuilder(null)} />}
    </div>
  );
}

export default WorkflowAutomation;
