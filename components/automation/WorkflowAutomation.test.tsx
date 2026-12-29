import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WorkflowRule } from '../../src/api/automation.api';
import { Role } from '../../types';
import WorkflowAutomation from './WorkflowAutomation';
import { FeedbackProvider } from '../../src/contexts/FeedbackContext';

const api = vi.hoisted(() => ({
  RUNNABLE_WORKFLOW_TRIGGERS: ['ptp_broken', 'no_contact_days', 'high_value', 'officer_overloaded'] as const,
  automationApi: {
    runAll: vi.fn(), predictWithdrawals: vi.fn(), getRules: vi.fn(), createRule: vi.fn(),
    updateRule: vi.fn(), toggleRule: vi.fn(), runRule: vi.fn(), deleteRule: vi.fn(),
  },
}));

vi.mock('../../src/api/automation.api', () => api);

const { automationApi } = api;

const makeRule = (over: Partial<WorkflowRule> = {}): WorkflowRule => ({
  id: 'r1', name: 'Chase broken promises', description: 'Weekly manager check', trigger: 'ptp_broken',
  triggerParams: {}, conditions: [], actions: [], enabled: true, runCount: 4, lastRun: '2026-12-01T09:30:00.000Z',
  createdBy: 'm1', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-12-01T09:30:00.000Z',
  ...over,
});

const renderScreen = (role: Role = Role.MANAGER) =>
  render(<FeedbackProvider><WorkflowAutomation currentUserRole={role} /></FeedbackProvider>);

const confirmDialog = () => screen.findByRole('alertdialog');

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  automationApi.getRules.mockResolvedValue({ data: [] });
});

describe('WorkflowAutomation', () => {
  it('loads rules from the server and shows their recorded run figures', async () => {
    automationApi.getRules.mockResolvedValue({
      data: [makeRule(), makeRule({ id: 'r2', name: 'Big balances', trigger: 'high_value', enabled: false, runCount: 0, lastRun: null })],
    });
    renderScreen();

    expect(screen.getByRole('status')).toHaveTextContent('Loading rules from the server');
    expect(await screen.findByText('Chase broken promises')).toBeInTheDocument();
    expect(screen.getByText('Big balances')).toBeInTheDocument();
    expect(screen.getByText('Broken PTPs')).toBeInTheDocument();
    expect(screen.getByText('High-value cases')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Chase broken promises enabled' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Big balances enabled' })).not.toBeChecked();
    const [ranRow, neverRanRow] = screen.getAllByRole('listitem');
    expect(ranRow).toHaveTextContent('Run 4 times');
    expect(neverRanRow).toHaveTextContent('Run 0 times');
    expect(neverRanRow).toHaveTextContent('Last run: never');
    // KPI strip: 2 rules, 1 enabled, 4 runs recorded by the server.
    expect(screen.getByText('Runs recorded').nextElementSibling).toHaveTextContent('4');
    expect(screen.getByText('Enabled').nextElementSibling).toHaveTextContent('1');
  });

  it('never reads or writes the old browser-only rule storage', async () => {
    localStorage.setItem('rv_workflow_rules', JSON.stringify([{ id: 'old', name: 'Browser rule', trigger: 'ptp_broken', actions: [] }]));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    renderScreen();

    expect(await screen.findByText('No workflow rules yet')).toBeInTheDocument();
    expect(screen.queryByText('Browser rule')).not.toBeInTheDocument();
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('shows an empty state with a create action when the server has no rules', async () => {
    const user = userEvent.setup();
    renderScreen();

    expect(await screen.findByText('No workflow rules yet')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Create a rule' }));
    expect(screen.getByRole('dialog', { name: 'New workflow rule' })).toBeInTheDocument();
  });

  it('shows the server error and retries on request', async () => {
    const user = userEvent.setup();
    automationApi.getRules.mockRejectedValueOnce(new Error('Forbidden resource'));
    renderScreen();

    expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden resource');
    automationApi.getRules.mockResolvedValue({ data: [makeRule()] });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Chase broken promises')).toBeInTheDocument();
  });

  it('creates a rule with exactly the fields the server DTO accepts', async () => {
    const user = userEvent.setup();
    automationApi.createRule.mockResolvedValue({ data: makeRule({ id: 'r9', name: 'Stale follow-ups', trigger: 'no_contact_days', runCount: 0, lastRun: null }) });
    renderScreen();
    await screen.findByText('No workflow rules yet');

    await user.click(screen.getByRole('button', { name: 'New rule' }));
    const dialog = screen.getByRole('dialog', { name: 'New workflow rule' });
    await user.type(within(dialog).getByLabelText('Rule name'), 'Stale follow-ups');
    await user.selectOptions(within(dialog).getByLabelText('Server check'), 'no_contact_days');
    await user.click(within(dialog).getByRole('button', { name: 'Create rule' }));

    await waitFor(() => expect(automationApi.createRule).toHaveBeenCalledTimes(1));
    expect(automationApi.createRule).toHaveBeenCalledWith({
      name: 'Stale follow-ups', trigger: 'no_contact_days', actions: [], enabled: true,
    });
    expect(await screen.findByRole('switch', { name: 'Stale follow-ups enabled' })).toBeEnabled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('offers only the triggers the server can run', async () => {
    const user = userEvent.setup();
    renderScreen();
    await screen.findByText('No workflow rules yet');

    await user.click(screen.getByRole('button', { name: 'New rule' }));
    const options = within(screen.getByLabelText('Server check')).getAllByRole('option').map(option => option.getAttribute('value'));
    expect(options).toEqual(['ptp_broken', 'no_contact_days', 'high_value', 'officer_overloaded']);
  });

  it('removes the optimistic row and reopens the form when create fails', async () => {
    const user = userEvent.setup();
    automationApi.createRule.mockRejectedValue(new Error('name must be longer than or equal to 2 characters'));
    renderScreen();
    await screen.findByText('No workflow rules yet');

    await user.click(screen.getByRole('button', { name: 'New rule' }));
    await user.type(screen.getByLabelText('Rule name'), 'Overload watch');
    await user.click(screen.getByRole('button', { name: 'Create rule' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not create Overload watch. name must be longer');
    expect(screen.queryByRole('switch', { name: 'Overload watch enabled' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Rule name')).toHaveValue('Overload watch');
  });

  it('saves an edit through the API without sending fields the form does not own', async () => {
    const user = userEvent.setup();
    const stored = makeRule({ actions: [{ type: 'send_notification', params: { recipient: 'manager' } }] });
    automationApi.getRules.mockResolvedValue({ data: [stored] });
    automationApi.updateRule.mockResolvedValue({ data: { ...stored, name: 'Chase promises' } });
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Edit Chase broken promises' }));
    const nameField = screen.getByLabelText('Rule name');
    await user.clear(nameField);
    await user.type(nameField, 'Chase promises');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(automationApi.updateRule).toHaveBeenCalledWith('r1', {
      name: 'Chase promises', description: 'Weekly manager check', trigger: 'ptp_broken', enabled: true,
    }));
    expect(await screen.findByText('Chase promises')).toBeInTheDocument();
  });

  it('rolls the switch back and reports the error when toggling fails', async () => {
    const user = userEvent.setup();
    automationApi.getRules.mockResolvedValue({ data: [makeRule()] });
    let rejectToggle: (error: Error) => void = () => undefined;
    automationApi.toggleRule.mockReturnValue(new Promise((_resolve, reject) => { rejectToggle = reject; }));
    renderScreen();

    const toggle = await screen.findByRole('switch', { name: 'Chase broken promises enabled' });
    await user.click(toggle);
    // Optimistic: off straight away, before the server answers.
    expect(toggle).not.toBeChecked();
    expect(automationApi.toggleRule).toHaveBeenCalledWith('r1');

    rejectToggle(new Error('Internal server error'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not disable Chase broken promises. Internal server error');
    expect(toggle).toBeChecked();
  });

  it('keeps the server answer after a successful toggle', async () => {
    const user = userEvent.setup();
    automationApi.getRules.mockResolvedValue({ data: [makeRule()] });
    automationApi.toggleRule.mockResolvedValue({ data: makeRule({ enabled: false }) });
    renderScreen();

    const toggle = await screen.findByRole('switch', { name: 'Chase broken promises enabled' });
    await user.click(toggle);
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Run Chase broken promises' })).toBeDisabled();
  });

  it('restores a rule when the server refuses to delete it', async () => {
    const user = userEvent.setup();
    automationApi.getRules.mockResolvedValue({ data: [makeRule()] });
    automationApi.deleteRule.mockRejectedValue(new Error('Forbidden resource'));
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Delete Chase broken promises' }));
    await user.click(within(await confirmDialog()).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete Chase broken promises. Forbidden resource');
    expect(automationApi.deleteRule).toHaveBeenCalledWith('r1');
    expect(screen.getByText('Chase broken promises')).toBeInTheDocument();
  });

  it('does not run a rule until the user confirms', async () => {
    const user = userEvent.setup();
    automationApi.getRules.mockResolvedValue({ data: [makeRule()] });
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Run Chase broken promises' }));
    const dialog = await confirmDialog();
    expect(dialog).toHaveTextContent('Run Chase broken promises now?');
    expect(dialog).toHaveTextContent('This runs on live cases straight away.');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(automationApi.runRule).not.toHaveBeenCalled();
  });

  it('runs a rule after confirmation and reports what the server returned', async () => {
    const user = userEvent.setup();
    automationApi.getRules.mockResolvedValueOnce({ data: [makeRule()] });
    automationApi.getRules.mockResolvedValue({ data: [makeRule({ runCount: 5, lastRun: '2026-12-29T10:00:00.000Z' })] });
    automationApi.runRule.mockResolvedValue({ data: { casesAffected: 3, detail: 'Case 1a2b3c4d: 2 broken PTPs; Case 9f8e7d6c: 3 broken PTPs' } });
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Run Chase broken promises' }));
    await user.click(within(await confirmDialog()).getByRole('button', { name: 'Run now' }));

    const result = await screen.findByRole('region', { name: 'Result of running Chase broken promises' });
    expect(automationApi.runRule).toHaveBeenCalledWith('r1');
    expect(result).toHaveTextContent('3 cases matched');
    expect(result).toHaveTextContent('Case 1a2b3c4d: 2 broken PTPs; Case 9f8e7d6c: 3 broken PTPs');
    expect(screen.getByRole('status')).toHaveTextContent('Chase broken promises: the server reported 3 cases matched.');
    // Run count comes from a fresh read of the server, not from a local increment.
    await waitFor(() => expect(automationApi.getRules).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('5', { selector: 'li span' })).toBeInTheDocument();
  });

  it('treats the server "Rule not found" answer as a failure', async () => {
    const user = userEvent.setup();
    automationApi.getRules.mockResolvedValueOnce({ data: [makeRule()] });
    automationApi.runRule.mockResolvedValue({ data: { casesAffected: 0, detail: 'Rule not found' } });
    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Run Chase broken promises' }));
    await user.click(within(await confirmDialog()).getByRole('button', { name: 'Run now' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not run Chase broken promises. This rule no longer exists on the server.');
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('cannot run a rule whose trigger the server has no check for', async () => {
    automationApi.getRules.mockResolvedValue({ data: [makeRule({ trigger: 'dpd_threshold' })] });
    renderScreen();

    expect(await screen.findByText('No server check: dpd_threshold')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run Chase broken promises' })).toBeDisabled();
  });

  it('runs the built-in checks after confirmation and lists every server result', async () => {
    const user = userEvent.setup();
    automationApi.runAll.mockResolvedValue({
      data: [
        { ruleName: 'No Contact 3-Day Reminder', casesAffected: 12, actionsCreated: 3, details: ['Officer 1a2b3c4d: 12 stale cases'] },
        { ruleName: 'Stale CB → NCC', casesAffected: 2, actionsCreated: 2, details: ['2 cases moved to NCC'] },
      ],
    });
    renderScreen();
    await screen.findByText('No workflow rules yet');

    await user.click(screen.getByRole('button', { name: 'Run built-in checks' }));
    expect(automationApi.runAll).not.toHaveBeenCalled();
    const dialog = await confirmDialog();
    expect(dialog).toHaveTextContent('moves non-contact CB cases older than 30 days to NCC');
    await user.click(within(dialog).getByRole('button', { name: 'Run now' }));

    const result = await screen.findByRole('region', { name: 'Result of the built-in checks' });
    expect(automationApi.runAll).toHaveBeenCalledTimes(1);
    const rows = within(result).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('No Contact 3-Day Reminder123Officer 1a2b3c4d: 12 stale cases');
    expect(rows[2]).toHaveTextContent('Stale CB → NCC222 cases moved to NCC');
    expect(screen.getByRole('status')).toHaveTextContent('Built-in checks: the server returned 2 results, 14 cases affected.');
  });

  it('lets the CEO read rules but not change or run them', async () => {
    automationApi.getRules.mockResolvedValue({ data: [makeRule()] });
    renderScreen(Role.CEO);

    expect(await screen.findByText('Chase broken promises')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Chase broken promises enabled' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'New rule' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run built-in checks' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run Chase broken promises' })).not.toBeInTheDocument();
  });

  it('does not call the server for roles the API rejects', () => {
    renderScreen(Role.OFFICER);

    expect(screen.getByText('Only managers, admins and the CEO can see workflow rules.')).toBeInTheDocument();
    expect(automationApi.getRules).not.toHaveBeenCalled();
  });
});
