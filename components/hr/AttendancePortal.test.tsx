import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AttendanceRecord, LeaveBalance, LeaveRequest, TodaySnapshot } from '../../src/api/hr.api';
import { Role, type User } from '../../types';
import AttendancePortal from './AttendancePortal';
import { FeedbackProvider } from '../../src/contexts/FeedbackContext';

const api = vi.hoisted(() => ({
  hrApi: {
    checkIn: vi.fn(), checkOut: vi.fn(), myCheckInStatus: vi.fn(), myAttendanceLog: vi.fn(),
    todaySnapshot: vi.fn(), monthlyAttendance: vi.fn(),
    submitLeave: vi.fn(), listLeave: vi.fn(), approveLeave: vi.fn(), myLeaveBalance: vi.fn(),
  },
}));

vi.mock('../../src/api/hr.api', () => api);

const { hrApi } = api;

const officer: User = { id: 'o1', name: 'Aleena Khan', role: Role.OFFICER };
const manager: User = { id: 'm1', name: 'Mona', role: Role.MANAGER };
const ceo: User = { id: 'c1', name: 'Zed', role: Role.CEO };

const makeRecord = (over: Partial<AttendanceRecord> = {}): AttendanceRecord => ({
  id: 'a1', userId: 'o1', date: '2026-12-29', checkIn: '2026-12-29T08:05:00.000Z', checkOut: null,
  status: 'present', hoursWorked: null, overtimeHours: 0, notes: null, createdAt: '2026-12-29T08:05:00.000Z',
  ...over,
});

const makeLeave = (over: Partial<LeaveRequest> = {}): LeaveRequest => ({
  id: 'l1', userId: 'o1', type: 'annual', startDate: '2027-01-04', endDate: '2027-01-06', days: 3, reason: 'Family visit',
  status: 'pending', approvedBy: null, approvedAt: null, approverNotes: null, createdAt: '2026-12-29T09:00:00.000Z',
  user: { id: 'o1', name: 'Aleena Khan', role: 'Officer' },
  ...over,
});

const balance: LeaveBalance = {
  annual: { total: 30, used: 4, remaining: 26 },
  sick: { total: 15, used: 0, remaining: 15 },
  personal: { total: 5, used: 1, remaining: 4 },
  summary: {
    totalUsed: 5, totalAllowed: 50, excessLeaves: 0, unpaidLeaves: 0, salaryDeductionDays: 0,
    salaryDeductionFlag: false, monthlyBreakdown: [],
  },
};

const emptyLog = { records: [], summary: { totalPresent: 0, totalLate: 0, totalAbsent: 0, totalHours: 0 } };

const snapshot: TodaySnapshot = {
  totalEmployees: 2, present: 1, absent: 1, onLeave: 0, late: 1,
  employees: [
    { id: 'o1', name: 'Aleena Khan', role: 'Officer', status: 'late', checkIn: '2026-12-29T10:20:00.000Z' },
    { id: 'o2', name: 'Bilal Raza', role: 'Officer', status: 'absent' },
  ],
};

const renderPortal = (currentUser: User = officer) =>
  render(<FeedbackProvider><AttendancePortal currentUser={currentUser} allUsers={[officer, manager]} /></FeedbackProvider>);

const today = () => screen.getByRole('region', { name: 'Today' });

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  hrApi.myCheckInStatus.mockResolvedValue({ data: { checkedIn: false, record: null } });
  hrApi.myAttendanceLog.mockResolvedValue({ data: emptyLog });
  hrApi.myLeaveBalance.mockResolvedValue({ data: balance });
  hrApi.listLeave.mockResolvedValue({ data: [] });
  hrApi.todaySnapshot.mockResolvedValue({ data: snapshot });
});

describe('AttendancePortal', () => {
  it('shows empty states from the server and ignores old browser-only attendance', async () => {
    localStorage.setItem('rv_attendance_v2', JSON.stringify([{ id: 'x', officerId: 'o1', officerName: 'Aleena Khan', date: '2026-12-28', sessions: [], status: 'late', totalHours: 7, remarks: '', tracingNotes: [], attachments: [] }]));
    renderPortal();

    expect(await screen.findByText('You have not checked in today.')).toBeInTheDocument();
    expect(await screen.findByText('No attendance recorded yet.')).toBeInTheDocument();
    expect(screen.queryByText('Late')).not.toBeInTheDocument();
    expect(hrApi.checkIn).not.toHaveBeenCalled(); // opening the page no longer checks in by itself
  });

  it('checks in through the server and shows the recorded time', async () => {
    hrApi.checkIn.mockResolvedValue({ data: makeRecord() });
    renderPortal();

    await userEvent.click(await screen.findByRole('button', { name: 'Check in' }));

    await waitFor(() => expect(today()).toHaveTextContent('In 08:05 AM'));
    expect(within(today()).getByRole('button', { name: 'Check out' })).toBeInTheDocument();
    expect(localStorage.getItem('rv_attendance_v2')).toBeNull();
  });

  it('shows an error and stays not checked in when check-in fails', async () => {
    hrApi.checkIn.mockRejectedValue(new Error('Request timed out'));
    renderPortal();

    await userEvent.click(await screen.findByRole('button', { name: 'Check in' }));

    expect(await within(today()).findByRole('alert')).toHaveTextContent('Check-in failed. Request timed out');
    expect(screen.getByText('You have not checked in today.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check out' })).not.toBeInTheDocument();
  });

  it('checks out through the server and shows the hours the server computed', async () => {
    hrApi.myCheckInStatus.mockResolvedValue({ data: { checkedIn: true, record: makeRecord() } });
    hrApi.checkOut.mockResolvedValue({ data: makeRecord({ checkOut: '2026-12-29T16:35:00.000Z', hoursWorked: 8.5, overtimeHours: 0.5 }) });
    renderPortal();

    await userEvent.click(await screen.findByRole('button', { name: 'Check out' }));

    await waitFor(() => expect(today()).toHaveTextContent('Hours worked 8.50h'));
    expect(today()).toHaveTextContent('Out 04:35 PM');
  });

  it('offers a retry when today\'s status cannot be loaded and shows nothing invented', async () => {
    hrApi.myCheckInStatus.mockRejectedValueOnce(new Error('Forbidden resource'));
    renderPortal();

    expect(await within(today()).findByRole('alert')).toHaveTextContent("Today's attendance could not be loaded. Forbidden resource");
    expect(screen.queryByRole('button', { name: 'Check in' })).not.toBeInTheDocument();

    await userEvent.click(within(today()).getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('button', { name: 'Check in' })).toBeInTheDocument();
  });

  it('lists server attendance rows without a check-in time for leave rows', async () => {
    hrApi.myAttendanceLog.mockResolvedValue({
      data: {
        records: [
          makeRecord({ id: 'a2', date: '2026-12-28', checkOut: '2026-12-28T16:05:00.000Z', hoursWorked: '8.00', status: 'late' }),
          makeRecord({ id: 'a3', date: '2026-12-25', checkIn: '2026-12-25T00:00:00.000Z', status: 'leave' }),
        ],
        summary: { totalPresent: 1, totalLate: 1, totalAbsent: 0, totalHours: 8 },
      },
    });
    renderPortal();

    const history = screen.getByRole('region', { name: 'My attendance history' });
    const rows = await within(history).findAllByRole('row');
    expect(rows[1]).toHaveTextContent('2026-12-28');
    expect(rows[1]).toHaveTextContent('Late');
    expect(rows[1]).toHaveTextContent('8.00h');
    expect(rows[2]).toHaveTextContent('Leave');
    expect(rows[2]).not.toHaveTextContent('12:00 AM');
  });

  it('submits a leave request from the page', async () => {
    hrApi.submitLeave.mockResolvedValue({ data: makeLeave({ user: undefined }) });
    const user = userEvent.setup();
    renderPortal();

    await user.click(screen.getByRole('button', { name: 'Apply for leave' }));
    await user.type(screen.getByLabelText('First day'), '2027-01-04');
    await user.type(screen.getByLabelText('Last day'), '2027-01-06');
    await user.type(screen.getByLabelText('Reason'), 'Family visit');
    await user.click(screen.getByRole('button', { name: 'Submit request' }));

    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('3 days'));
    expect(hrApi.submitLeave).toHaveBeenCalledWith({ type: 'annual', startDate: '2027-01-04', endDate: '2027-01-06', reason: 'Family visit' });
  });

  it('does not offer team data to an officer', async () => {
    const user = userEvent.setup();
    renderPortal();

    expect(screen.queryByRole('tab', { name: 'Team' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Leave' }));

    expect(await screen.findByText(/Your own requests cannot be listed here yet/)).toBeInTheDocument();
    expect(hrApi.listLeave).not.toHaveBeenCalled();
    expect(hrApi.todaySnapshot).not.toHaveBeenCalled();
  });

  it('lets a manager approve a pending leave request', async () => {
    hrApi.listLeave.mockResolvedValueOnce({ data: [makeLeave()] }).mockResolvedValue({ data: [] });
    hrApi.approveLeave.mockResolvedValue({ data: makeLeave({ status: 'approved' }) });
    const user = userEvent.setup();
    renderPortal(manager);

    await user.click(screen.getByRole('tab', { name: 'Leave' }));
    await user.click(await screen.findByRole('button', { name: 'Approve leave for Aleena Khan' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Approve' }));

    await waitFor(() => expect(hrApi.approveLeave).toHaveBeenCalledWith('l1', true));
    expect(hrApi.listLeave).toHaveBeenCalledWith('pending');
    expect(await screen.findByText('No pending leave requests.')).toBeInTheDocument();
    expect(screen.getByText('Leave approved')).toBeInTheDocument();
  });

  it('keeps the request listed and reports the failure when approval is not saved', async () => {
    hrApi.listLeave.mockResolvedValue({ data: [makeLeave()] });
    hrApi.approveLeave.mockRejectedValue(new Error('Forbidden resource'));
    const user = userEvent.setup();
    renderPortal(manager);

    await user.click(screen.getByRole('tab', { name: 'Leave' }));
    await user.click(await screen.findByRole('button', { name: 'Reject leave for Aleena Khan' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reject' }));

    expect(await screen.findByText('Decision was not saved: Forbidden resource')).toBeInTheDocument();
    expect(hrApi.approveLeave).toHaveBeenCalledWith('l1', false);
    expect(screen.getByText('Family visit')).toBeInTheDocument();
  });

  it('shows the CEO the requests without decision buttons', async () => {
    hrApi.listLeave.mockResolvedValue({ data: [makeLeave()] });
    const user = userEvent.setup();
    renderPortal(ceo);

    await user.click(screen.getByRole('tab', { name: 'Leave' }));

    expect(await screen.findByText('Family visit')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve leave/ })).not.toBeInTheDocument();
  });

  it("shows a manager today's team attendance from the server", async () => {
    const user = userEvent.setup();
    renderPortal(manager);

    await user.click(screen.getByRole('tab', { name: 'Team' }));

    const team = await screen.findByRole('region', { name: 'Team today' });
    const rows = await within(team).findAllByRole('row');
    expect(rows[1]).toHaveTextContent('Aleena Khan');
    expect(rows[1]).toHaveTextContent('10:20 AM');
    expect(rows[2]).toHaveTextContent('Bilal Raza');
    expect(rows[2]).toHaveTextContent('Absent');
  });
});
