import React, { useState, useCallback, useMemo } from 'react';
import { Role } from '../../types';
import { useFeedback } from '../../src/contexts/FeedbackContext';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';
import { TabBar, type TabItem } from '../shared/TabBar';

// ─── Types ───────────────────────────────────────────────────────────────────

type TriggerType =
  | 'ptp_broken'
  | 'case_stale'
  | 'dpd_threshold'
  | 'status_changed'
  | 'payment_received'
  | 'high_value'
  | 'no_contact_days'
  | 'officer_overloaded';

type ActionType =
  | 'change_status'
  | 'send_notification'
  | 'reassign_manager'
  | 'add_remark'
  | 'escalate_legal'
  | 'flag_high_priority'
  | 'create_task';

type ConditionOperator = 'equals' | 'gt' | 'lt' | 'contains' | 'not_equals';

interface Condition {
  field: string;
  operator: ConditionOperator;
  value: string;
}

interface RuleAction {
  type: ActionType;
  params: Record<string, string>;
}

export interface WorkflowRule {
  id: string;
  name: string;
  description: string;
  trigger: TriggerType;
  triggerParams: Record<string, string>;
  conditions: Condition[];
  actions: RuleAction[];
  enabled: boolean;
  runCount: number;
  lastRun?: string;
  createdAt: string;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const TRIGGER_LABELS: Record<TriggerType, string> = {
  ptp_broken: 'PTP broken',
  case_stale: 'Case stale (N days)',
  dpd_threshold: 'DPD threshold crossed',
  status_changed: 'Status changed',
  payment_received: 'Payment received',
  high_value: 'High-value case (>100K)',
  no_contact_days: 'No contact (N days)',
  officer_overloaded: 'Officer overloaded (>N cases)',
};

const ACTION_LABELS: Record<ActionType, string> = {
  change_status: 'Change CRM status',
  send_notification: 'Send notification',
  reassign_manager: 'Escalate to manager',
  add_remark: 'Add remark',
  escalate_legal: 'Escalate to legal',
  flag_high_priority: 'Flag as high priority',
  create_task: 'Create task',
};

const LS_KEY = 'rv_workflow_rules';
const LS_LOG_KEY = 'rv_workflow_log';

function loadRules(): WorkflowRule[] {
  try {
    const s = localStorage.getItem(LS_KEY);
    if (!s) return defaultRules();
    // Rules are never executed, so any stored run history is not real: drop it on load.
    return (JSON.parse(s) as WorkflowRule[]).map(rule => ({ ...rule, runCount: 0, lastRun: undefined }));
  } catch { return defaultRules(); }
}

function saveRules(rules: WorkflowRule[]) {
  localStorage.setItem(LS_KEY, JSON.stringify(rules));
}

interface RunLogEntry {
  id: string;
  ruleName: string;
  triggeredAt: string;
  casesAffected: number;
  status: 'success' | 'failed' | 'skipped';
  detail: string;
}

function loadLog(): RunLogEntry[] {
  try {
    const s = localStorage.getItem(LS_LOG_KEY);
    return s ? JSON.parse(s) : [];
  } catch { return []; }
}

function defaultRules(): WorkflowRule[] {
  return [
    {
      id: 'rule-001',
      name: 'PTP Broken Escalation',
      description: 'When a PTP is broken 2+ times, notify manager immediately',
      trigger: 'ptp_broken',
      triggerParams: { count: '2' },
      conditions: [],
      actions: [
        { type: 'send_notification', params: { recipient: 'manager', message: 'PTP broken 2+ times. Review case urgently.' } },
        { type: 'flag_high_priority', params: {} },
      ],
      enabled: true,
      runCount: 0,
      createdAt: new Date(Date.now() - 7 * 86400000).toISOString(),
    },
    {
      id: 'rule-002',
      name: 'Stale Case Auto-Move',
      description: 'Cases with no contact in 30 days and CB status move to NCC',
      trigger: 'no_contact_days',
      triggerParams: { days: '30' },
      conditions: [{ field: 'crmStatus', operator: 'equals', value: 'CB' }],
      actions: [
        { type: 'change_status', params: { crmStatus: 'NCC' } },
        { type: 'add_remark', params: { remark: 'Auto-moved to NCC: No contact in 30+ days.' } },
      ],
      enabled: true,
      runCount: 0,
      createdAt: new Date(Date.now() - 14 * 86400000).toISOString(),
    },
    {
      id: 'rule-003',
      name: 'High-Value Alert',
      description: 'Notify manager when a high-value case (>100K AED) is logged',
      trigger: 'high_value',
      triggerParams: { threshold: '100000' },
      conditions: [],
      actions: [
        { type: 'send_notification', params: { recipient: 'manager', message: 'High-value case flagged for review.' } },
        { type: 'flag_high_priority', params: {} },
      ],
      enabled: true,
      runCount: 0,
      createdAt: new Date(Date.now() - 10 * 86400000).toISOString(),
    },
    {
      id: 'rule-004',
      name: 'Officer Overload Alert',
      description: 'Alert manager when any officer has 100+ active cases',
      trigger: 'officer_overloaded',
      triggerParams: { caseCount: '100' },
      conditions: [],
      actions: [
        { type: 'send_notification', params: { recipient: 'manager', message: 'Officer overloaded — consider rebalancing.' } },
      ],
      enabled: false,
      runCount: 0,
      createdAt: new Date(Date.now() - 5 * 86400000).toISOString(),
    },
  ];
}

// ─── Sub-components ───────────────────────────────────────────────────────────

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS =
  'rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none';
const SECTION_LABEL_CLASS = 'block text-[12px] font-medium text-text-secondary';
const ICON_BUTTON_CLASS =
  'grid h-8 w-8 place-items-center rounded-md text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary';

const TriggerBadge: React.FC<{ trigger: TriggerType }> = ({ trigger }) => (
  <span className="inline-flex items-center rounded-sm bg-[var(--color-bg-tertiary)] px-1.5 py-0.5 text-[12px] text-text-secondary">
    {TRIGGER_LABELS[trigger]}
  </span>
);

/** On or off is a real state: enabled rules draw in the success tone, disabled ones in the rule colour. */
const StatusDot: React.FC<{ enabled: boolean }> = ({ enabled }) => (
  <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${enabled ? 'bg-[var(--color-success)]' : 'bg-[var(--color-border-strong)]'}`} />
);

const Switch: React.FC<{ checked: boolean; onClick: () => void; label: string; className?: string }> = ({ checked, onClick, label, className = '' }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onClick}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full ${checked ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-border-strong)]'} ${className}`}
  >
    <span className={`inline-block h-3.5 w-3.5 rounded-full bg-[var(--color-bg-elevated)] transition-transform ${checked ? 'translate-x-4' : 'translate-x-1'}`} />
  </button>
);

const CloseIcon: React.FC<{ className: string }> = ({ className }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

type TabId = 'rules' | 'log' | 'stats';

const WORKFLOW_TABS: readonly TabItem<TabId>[] = [
  { id: 'rules', label: 'Rules' },
  { id: 'log', label: 'Run history' },
  { id: 'stats', label: 'Analytics' },
];

const RUN_STATUS_LABEL: Record<RunLogEntry['status'], string> = {
  success: 'Succeeded',
  failed: 'Failed',
  skipped: 'Skipped',
};

const RUN_STATUS_CLASS: Record<RunLogEntry['status'], string> = {
  success: 'text-[var(--color-success)]',
  failed: 'text-[var(--color-danger)]',
  skipped: 'text-text-secondary',
};

// ─── Rule Builder Modal ───────────────────────────────────────────────────────

const EMPTY_RULE: Omit<WorkflowRule, 'id' | 'runCount' | 'lastRun' | 'createdAt'> = {
  name: '',
  description: '',
  trigger: 'ptp_broken',
  triggerParams: {},
  conditions: [],
  actions: [{ type: 'send_notification', params: { recipient: 'manager', message: '' } }],
  enabled: true,
};

interface BuilderModalProps {
  initial?: WorkflowRule;
  onSave: (rule: Omit<WorkflowRule, 'id' | 'runCount' | 'lastRun' | 'createdAt'>) => void;
  onClose: () => void;
}

const BuilderModal: React.FC<BuilderModalProps> = ({ initial, onSave, onClose }) => {
  const [draft, setDraft] = useState<Omit<WorkflowRule, 'id' | 'runCount' | 'lastRun' | 'createdAt'>>(
    initial ? {
      name: initial.name,
      description: initial.description,
      trigger: initial.trigger,
      triggerParams: { ...initial.triggerParams },
      conditions: [...initial.conditions],
      actions: initial.actions.map(a => ({ ...a, params: { ...a.params } })),
      enabled: initial.enabled,
    } : { ...EMPTY_RULE }
  );

  const addCondition = () => setDraft(d => ({
    ...d,
    conditions: [...d.conditions, { field: 'crmStatus', operator: 'equals', value: '' }],
  }));

  const removeCondition = (i: number) => setDraft(d => ({
    ...d,
    conditions: d.conditions.filter((_, idx) => idx !== i),
  }));

  const updateCondition = (i: number, patch: Partial<Condition>) => setDraft(d => ({
    ...d,
    conditions: d.conditions.map((c, idx) => idx === i ? { ...c, ...patch } : c),
  }));

  const addAction = () => setDraft(d => ({
    ...d,
    actions: [...d.actions, { type: 'send_notification', params: { recipient: 'manager', message: '' } }],
  }));

  const removeAction = (i: number) => setDraft(d => ({
    ...d,
    actions: d.actions.filter((_, idx) => idx !== i),
  }));

  const updateAction = (i: number, patch: Partial<RuleAction>) => setDraft(d => ({
    ...d,
    actions: d.actions.map((a, idx) => idx === i ? { ...a, ...patch } : a),
  }));

  const setTriggerParam = (key: string, val: string) => setDraft(d => ({
    ...d,
    triggerParams: { ...d.triggerParams, [key]: val },
  }));

  const setActionParam = (actionIdx: number, key: string, val: string) => setDraft(d => ({
    ...d,
    actions: d.actions.map((a, idx) => idx === actionIdx ? { ...a, params: { ...a.params, [key]: val } } : a),
  }));

  const isValid = draft.name.trim().length > 0 && draft.actions.length > 0;

  const numberField = (key: string, fallback: string, width = 'w-24') => (
    <input
      type="number"
      value={draft.triggerParams[key] || fallback}
      onChange={e => setTriggerParam(key, e.target.value)}
      className={`${FIELD_CLASS} ${width} font-mono`}
    />
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rule-builder-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] shadow-[var(--shadow-xl)]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--color-border)] px-5 py-3.5">
          <h2 id="rule-builder-title" className="text-[17px] font-semibold text-text-primary">{initial ? 'Edit rule' : 'New workflow rule'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className={ICON_BUTTON_CLASS}>
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-6 overflow-y-auto p-5">
          {/* Basic info */}
          <section className="space-y-2">
            <label htmlFor="rule-name" className={SECTION_LABEL_CLASS}>Rule</label>
            <input
              id="rule-name"
              type="text"
              placeholder="Rule name"
              value={draft.name}
              onChange={e => setDraft(d => ({ ...d, name: e.target.value }))}
              className={`${FIELD_CLASS} w-full`}
            />
            <input
              type="text"
              aria-label="Description"
              placeholder="Short description (optional)"
              value={draft.description}
              onChange={e => setDraft(d => ({ ...d, description: e.target.value }))}
              className={`${FIELD_CLASS} w-full`}
            />
          </section>

          {/* Trigger */}
          <section className="space-y-2">
            <label htmlFor="rule-trigger" className={SECTION_LABEL_CLASS}>When</label>
            <select
              id="rule-trigger"
              value={draft.trigger}
              onChange={e => setDraft(d => ({ ...d, trigger: e.target.value as TriggerType, triggerParams: {} }))}
              className={`${FIELD_CLASS} w-full`}
            >
              {Object.entries(TRIGGER_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            {/* Trigger params */}
            {draft.trigger === 'case_stale' && (
              <div className="flex items-center gap-3 text-[13px] text-text-secondary">
                <span>After</span>
                {numberField('days', '7')}
                <span>days without update</span>
              </div>
            )}
            {draft.trigger === 'no_contact_days' && (
              <div className="flex items-center gap-3 text-[13px] text-text-secondary">
                <span>No contact for</span>
                {numberField('days', '3')}
                <span>days</span>
              </div>
            )}
            {draft.trigger === 'dpd_threshold' && (
              <div className="flex items-center gap-3 text-[13px] text-text-secondary">
                <span>DPD ≥</span>
                {numberField('dpd', '90')}
                <span>days</span>
              </div>
            )}
            {draft.trigger === 'ptp_broken' && (
              <div className="flex items-center gap-3 text-[13px] text-text-secondary">
                <span>After</span>
                {numberField('count', '2')}
                <span>broken PTPs</span>
              </div>
            )}
            {draft.trigger === 'high_value' && (
              <div className="flex items-center gap-3 text-[13px] text-text-secondary">
                <span>Balance ≥ AED</span>
                {numberField('threshold', '100000', 'w-36')}
              </div>
            )}
            {draft.trigger === 'officer_overloaded' && (
              <div className="flex items-center gap-3 text-[13px] text-text-secondary">
                <span>Officer has &gt;</span>
                {numberField('caseCount', '100')}
                <span>active cases</span>
              </div>
            )}
          </section>

          {/* Conditions */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className={SECTION_LABEL_CLASS}>Only if</span>
              <button type="button" onClick={addCondition} className="text-[13px] font-medium text-[var(--color-text-accent)] hover:underline">Add condition</button>
            </div>
            {draft.conditions.length === 0 && (
              <p className="text-[13px] text-text-tertiary">No conditions. The rule applies to every matching case.</p>
            )}
            {draft.conditions.map((cond, i) => (
              <div key={i} className="flex items-center gap-2 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-2">
                <select aria-label="Field" value={cond.field} onChange={e => updateCondition(i, { field: e.target.value })} className={FIELD_CLASS}>
                  <option value="crmStatus">CRM status</option>
                  <option value="dpd">DPD</option>
                  <option value="balance">Balance</option>
                  <option value="bank">Bank</option>
                </select>
                <select aria-label="Operator" value={cond.operator} onChange={e => updateCondition(i, { operator: e.target.value as ConditionOperator })} className={FIELD_CLASS}>
                  <option value="equals">equals</option>
                  <option value="not_equals">not equals</option>
                  <option value="gt">greater than</option>
                  <option value="lt">less than</option>
                  <option value="contains">contains</option>
                </select>
                <input
                  type="text"
                  aria-label="Value"
                  value={cond.value}
                  onChange={e => updateCondition(i, { value: e.target.value })}
                  placeholder="Value"
                  className={`${FIELD_CLASS} min-w-0 flex-1`}
                />
                <button type="button" onClick={() => removeCondition(i)} aria-label="Remove condition" className={ICON_BUTTON_CLASS}>
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </section>

          {/* Actions */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <span className={SECTION_LABEL_CLASS}>Then</span>
              <button type="button" onClick={addAction} className="text-[13px] font-medium text-[var(--color-text-accent)] hover:underline">Add action</button>
            </div>
            {draft.actions.map((action, i) => (
              <div key={i} className="space-y-2 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-2">
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Action"
                    value={action.type}
                    onChange={e => updateAction(i, { type: e.target.value as ActionType, params: {} })}
                    className={`${FIELD_CLASS} min-w-0 flex-1`}
                  >
                    {Object.entries(ACTION_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => removeAction(i)}
                    disabled={draft.actions.length === 1}
                    aria-label="Remove action"
                    className={`${ICON_BUTTON_CLASS} disabled:cursor-not-allowed disabled:opacity-30`}
                  >
                    <CloseIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
                {/* Action-specific params */}
                {action.type === 'send_notification' && (
                  <>
                    <select aria-label="Recipient" value={action.params.recipient || 'manager'} onChange={e => setActionParam(i, 'recipient', e.target.value)} className={`${FIELD_CLASS} w-full`}>
                      <option value="manager">Manager</option>
                      <option value="officer">Assigned officer</option>
                      <option value="all_managers">All managers</option>
                    </select>
                    <input
                      type="text"
                      aria-label="Notification message"
                      value={action.params.message || ''}
                      onChange={e => setActionParam(i, 'message', e.target.value)}
                      placeholder="Notification message"
                      className={`${FIELD_CLASS} w-full`}
                    />
                  </>
                )}
                {action.type === 'change_status' && (
                  <select aria-label="New CRM status" value={action.params.crmStatus || 'NCC'} onChange={e => setActionParam(i, 'crmStatus', e.target.value)} className={`${FIELD_CLASS} w-full`}>
                    {['CB','PTP','NCC','FIP','UNDER NEGO','WIP','DXB','UTR','NITP','Closed','Withdrawn'].map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                )}
                {action.type === 'add_remark' && (
                  <input
                    type="text"
                    aria-label="Remark text"
                    value={action.params.remark || ''}
                    onChange={e => setActionParam(i, 'remark', e.target.value)}
                    placeholder="Remark text"
                    className={`${FIELD_CLASS} w-full`}
                  />
                )}
                {action.type === 'create_task' && (
                  <input
                    type="text"
                    aria-label="Task description"
                    value={action.params.taskText || ''}
                    onChange={e => setActionParam(i, 'taskText', e.target.value)}
                    placeholder="Task description"
                    className={`${FIELD_CLASS} w-full`}
                  />
                )}
              </div>
            ))}
          </section>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between border-t border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Switch
              checked={draft.enabled}
              onClick={() => setDraft(d => ({ ...d, enabled: !d.enabled }))}
              label="Rule enabled"
            />
            <span className="text-[13px] text-text-secondary">{draft.enabled ? 'Enabled' : 'Disabled'}</span>
          </div>
          <div className="flex gap-2">
            <HeaderButton onClick={onClose}>Cancel</HeaderButton>
            <HeaderButton primary onClick={() => isValid && onSave(draft)} disabled={!isValid}>
              {initial ? 'Save changes' : 'Create rule'}
            </HeaderButton>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────

interface WorkflowAutomationProps {
  currentUserRole: Role;
}

const WorkflowAutomation: React.FC<WorkflowAutomationProps> = ({ currentUserRole }) => {
  const [rules, setRules] = useState<WorkflowRule[]>(loadRules);
  const [log] = useState<RunLogEntry[]>(loadLog);
  const [showBuilder, setShowBuilder] = useState(false);
  const [editingRule, setEditingRule] = useState<WorkflowRule | undefined>();
  const [activeTab, setActiveTab] = useState<TabId>('rules');
  const { confirm } = useFeedback();

  const persist = useCallback((r: WorkflowRule[]) => {
    setRules(r);
    saveRules(r);
  }, []);

  const handleToggle = (id: string) => {
    persist(rules.map(r => r.id === id ? { ...r, enabled: !r.enabled } : r));
  };

  const handleDelete = async (id: string) => {
    if (!(await confirm({ title: 'Delete this rule?', message: 'It stops running immediately. This cannot be undone.', confirmText: 'Delete', isDestructive: true }))) return;
    persist(rules.filter(r => r.id !== id));
  };

  const handleSave = (draft: Omit<WorkflowRule, 'id' | 'runCount' | 'lastRun' | 'createdAt'>) => {
    if (editingRule) {
      persist(rules.map(r => r.id === editingRule.id ? { ...r, ...draft } : r));
    } else {
      const newRule: WorkflowRule = {
        ...draft,
        id: `rule-${Date.now()}`,
        runCount: 0,
        createdAt: new Date().toISOString(),
      };
      persist([...rules, newRule]);
    }
    setShowBuilder(false);
    setEditingRule(undefined);
  };

  const stats = useMemo(() => ({
    total: rules.length,
    enabled: rules.filter(r => r.enabled).length,
    totalRuns: rules.reduce((s, r) => s + r.runCount, 0),
  }), [rules]);

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Automation"
        title="Workflow automation"
        meta="Rules are saved in this browser only. They are not yet run by the server, so nothing here acts on cases."
        actions={
          <>
            <HeaderButton primary onClick={() => { setEditingRule(undefined); setShowBuilder(true); }}>
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              New rule
            </HeaderButton>
          </>
        }
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-3`}>
          <KpiCell label="Rules" value={stats.total} />
          <KpiCell label="Active" value={stats.enabled} />
          <KpiCell label="Executions" value={stats.totalRuns} />
        </div>
        <TabBar<TabId> label="Workflow sections" tabs={WORKFLOW_TABS} active={activeTab} onChange={setActiveTab} />
      </PageHeader>

      <div className="flex-1 space-y-4 pt-5">
        {/* Rules list */}
        {activeTab === 'rules' && rules.length === 0 && (
          <div className="rounded-lg border border-dashed border-[var(--color-border-strong)] px-6 py-14 text-center">
            <p className="text-[15px] font-medium text-text-primary">No workflow rules yet</p>
            <p className="mt-1 text-[13px] text-text-secondary">Use New rule to create the first one.</p>
          </div>
        )}
        {activeTab === 'rules' && rules.length > 0 && (
          <ul className={`${PANEL_CLASS} divide-y divide-[var(--color-border)]`}>
            {rules.map(rule => (
              <li key={rule.id} className="flex items-start justify-between gap-4 px-4 py-3.5">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Switch
                    checked={rule.enabled}
                    onClick={() => handleToggle(rule.id)}
                    label={`${rule.name} enabled`}
                    className="mt-0.5"
                  />
                  <div className={`min-w-0 flex-1 ${rule.enabled ? '' : 'opacity-60'}`}>
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-medium text-text-primary">{rule.name}</span>
                      <TriggerBadge trigger={rule.trigger} />
                    </div>
                    {rule.description && <p className="mb-1.5 text-[13px] text-text-secondary">{rule.description}</p>}
                    <p className="text-[12px] text-text-tertiary">
                      Then: {rule.actions.map(a => ACTION_LABELS[a.type]).join(', ')}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => { setEditingRule(rule); setShowBuilder(true); }}
                      className={ICON_BUTTON_CLASS}
                      title="Edit"
                      aria-label={`Edit ${rule.name}`}
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(rule.id)}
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
                  <div className="text-right text-[12px] text-text-tertiary">
                    <p>Ran <span className="font-mono text-text-primary">{rule.runCount}</span> times</p>
                    {rule.lastRun && (
                      <p>
                        Last: <span className="font-mono">{new Date(rule.lastRun).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                      </p>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Run log */}
        {activeTab === 'log' && (
          <section className={`${PANEL_CLASS} overflow-hidden`} aria-labelledby="run-history-title">
            <div className="border-b border-[var(--color-border)] px-4 py-3">
              <h2 id="run-history-title" className="text-[15px] font-semibold text-text-primary">Recent executions</h2>
            </div>
            {log.length === 0 ? (
              <p className="px-4 py-12 text-center text-[13px] text-text-secondary">No execution history yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead className="bg-[var(--color-bg-tertiary)] text-[12px] text-text-tertiary">
                    <tr>
                      <th scope="col" className="px-4 py-2 text-left font-medium">Rule</th>
                      <th scope="col" className="px-4 py-2 text-left font-medium">Result</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Cases</th>
                      <th scope="col" className="px-4 py-2 text-right font-medium">Triggered</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border)]">
                    {log.slice(0, 20).map(entry => (
                      <tr key={entry.id}>
                        <td className="max-w-[28rem] px-4 py-2.5">
                          <p className="text-text-primary">{entry.ruleName}</p>
                          <p className="truncate text-[12px] text-text-secondary">{entry.detail}</p>
                        </td>
                        <td className={`px-4 py-2.5 ${RUN_STATUS_CLASS[entry.status]}`}>{RUN_STATUS_LABEL[entry.status]}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-text-primary">{entry.casesAffected}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[12px] text-text-secondary">{new Date(entry.triggeredAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* Analytics */}
        {activeTab === 'stats' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <section className={`${PANEL_CLASS} space-y-3 p-4`} aria-labelledby="by-trigger-title">
              <h2 id="by-trigger-title" className="text-[15px] font-semibold text-text-primary">Rules by trigger</h2>
              {(Object.keys(TRIGGER_LABELS) as TriggerType[]).map(k => {
                const count = rules.filter(r => r.trigger === k).length;
                if (count === 0) return null;
                return (
                  <div key={k} className="flex items-center gap-3">
                    <span className="w-44 shrink-0 truncate text-[13px] text-text-secondary">{TRIGGER_LABELS[k]}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-[var(--color-bg-tertiary)]">
                      <div className="h-full bg-[var(--color-primary)]" style={{ width: `${(count / rules.length) * 100}%` }} />
                    </div>
                    <span className="w-6 text-right font-mono text-[13px] text-text-primary">{count}</span>
                  </div>
                );
              })}
            </section>
            <section className={`${PANEL_CLASS} space-y-3 p-4`} aria-labelledby="top-rules-title">
              <h2 id="top-rules-title" className="text-[15px] font-semibold text-text-primary">Most executed rules</h2>
              {[...rules].sort((a, b) => b.runCount - a.runCount).slice(0, 5).map(r => (
                <div key={r.id} className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <StatusDot enabled={r.enabled} />
                    <span className="truncate text-[13px] text-text-primary">{r.name}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[13px] text-text-primary">{r.runCount}</span>
                </div>
              ))}
            </section>
          </div>
        )}
      </div>

      {/* Builder Modal */}
      {showBuilder && (
        <BuilderModal
          initial={editingRule}
          onSave={handleSave}
          onClose={() => { setShowBuilder(false); setEditingRule(undefined); }}
        />
      )}
    </div>
  );
};

export default WorkflowAutomation;
