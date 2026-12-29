import { apiClient } from './client';

/**
 * Types mirror server/src/modules/automation (controller, service, DTO, entity).
 *
 * What the server really does with a stored rule:
 * - `POST rules/:id/run` looks only at `trigger`. Four triggers map to a fixed built-in check
 *   (see RUNNABLE_WORKFLOW_TRIGGERS); any other trigger does nothing except bump `runCount`.
 * - `triggerParams`, `conditions` and `actions` are stored but never read.
 * - `enabled` is stored but nothing on the server checks it, and no scheduler runs stored rules.
 * - No run log is kept: only `runCount` and `lastRun` on the rule itself.
 */

/** Triggers `POST rules/:id/run` executes. Thresholds are fixed in the server code. */
export const RUNNABLE_WORKFLOW_TRIGGERS = ['ptp_broken', 'no_contact_days', 'high_value', 'officer_overloaded'] as const;
export type RunnableWorkflowTrigger = (typeof RUNNABLE_WORKFLOW_TRIGGERS)[number];

export interface WorkflowCondition {
  field: string;
  operator: string;
  value: string;
}

export interface WorkflowAction {
  type: string;
  params: Record<string, string>;
}

/** WorkflowRule entity as serialised to JSON (dates arrive as ISO strings). */
export interface WorkflowRule {
  id: string;
  name: string;
  description: string | null;
  /** Free text on the server; only RUNNABLE_WORKFLOW_TRIGGERS values do anything when run. */
  trigger: string;
  triggerParams: Record<string, string>;
  conditions: WorkflowCondition[];
  actions: WorkflowAction[];
  enabled: boolean;
  runCount: number;
  lastRun: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** CreateWorkflowRuleDto. The server rejects unknown fields (forbidNonWhitelisted). */
export interface CreateWorkflowRuleDto {
  name: string;
  description?: string;
  trigger: string;
  triggerParams?: Record<string, string>;
  conditions?: WorkflowCondition[];
  /** Required by the DTO (must be an array) even though the server never reads it. */
  actions: WorkflowAction[];
  enabled?: boolean;
}

export type UpdateWorkflowRuleDto = Partial<CreateWorkflowRuleDto>;

/** `POST rules/:id/run`. For `officer_overloaded`, `casesAffected` counts officers, not cases. */
export interface WorkflowRuleRunResult {
  casesAffected: number;
  /** Server text. A missing rule answers 200 with `detail: 'Rule not found'`. */
  detail: string;
}

/** One built-in check from `POST run`. A check that throws on the server is left out of the list. */
export interface AutomationResult {
  ruleName: string;
  casesAffected: number;
  actionsCreated: number;
  details: string[];
}

export interface WithdrawalPrediction {
  caseId: string;
  debtorName: string;
  probability: number;
  reasons: string[];
}

export const automationApi = {
  /** Admin, Manager. Runs the five built-in checks, not the stored rules. */
  runAll(): Promise<{ data: AutomationResult[] }> {
    return apiClient.post('/api/automation/run');
  },
  predictWithdrawals(): Promise<{ data: WithdrawalPrediction[] }> {
    return apiClient.get('/api/automation/predict-withdrawals');
  },
  /** Manager, Admin, CEO. */
  getRules(): Promise<{ data: WorkflowRule[] }> {
    return apiClient.get('/api/automation/rules');
  },
  /** Manager, Admin. */
  createRule(dto: CreateWorkflowRuleDto): Promise<{ data: WorkflowRule }> {
    return apiClient.post('/api/automation/rules', dto);
  },
  /** Manager, Admin. `data` is null when the rule no longer exists. */
  updateRule(id: string, dto: UpdateWorkflowRuleDto): Promise<{ data: WorkflowRule | null }> {
    return apiClient.put(`/api/automation/rules/${id}`, dto);
  },
  /** Manager, Admin. `data` is null when the rule no longer exists. */
  toggleRule(id: string): Promise<{ data: WorkflowRule | null }> {
    return apiClient.patch(`/api/automation/rules/${id}/toggle`);
  },
  /** Manager, Admin. */
  runRule(id: string): Promise<{ data: WorkflowRuleRunResult }> {
    return apiClient.post(`/api/automation/rules/${id}/run`);
  },
  /** Manager, Admin. */
  deleteRule(id: string): Promise<{ message: string }> {
    return apiClient.delete(`/api/automation/rules/${id}`);
  },
};
