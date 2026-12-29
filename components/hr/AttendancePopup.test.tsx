import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AttendanceRecord, LeaveBalance } from '../../src/api/hr.api';
import { Role, type User } from '../../types';
import AttendancePopup from './AttendancePopup';
import { FeedbackProvider } from '../../src/contexts/FeedbackContext';

const api = vi.hoisted(() => ({
  hrApi: {
    checkIn: vi.fn(), checkOut: vi.fn(), myCheckInStatus: vi.fn(), myAttendanceLog: vi.fn(),
    myLeaveBalance: vi.fn(), submitLeave: vi.fn(),
  },
}));

vi.mock('../../src/api/hr.api', () => api);

const { hrApi } = api;

const officer: User = { id: 'o1', name: 'Aleena Khan', role: Role.OFFICER };

const makeRecord = (over: Partial<AttendanceRecord> = {}): AttendanceRecord => ({
  id: 'a1', userId: 'o1', date: '2026-12-29', checkIn: '2026-12-29T08:05:00.000Z', checkOut: null,
  status: 'present', hoursWorked: null, overtimeHours: 0, notes: null, createdAt: '2026-12-29T08:05:00.000Z',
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

const renderPopup = (onCheckIn = vi.fn()) => {
  render(<FeedbackProvider><AttendancePopup currentUser={officer} onCheckIn={onCheckIn} /></FeedbackProvider>);
  return onCheckIn;
};

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  hrApi.myLeaveBalance.mockResolvedValue({ data: balance });
  hrApi.myAttendanceLog.mockResolvedValue({ data: emptyLog });
});

describe('AttendancePopup', () => {
  it('records the check-in on the server and then lets the officer in', async () => {
    hrApi.checkIn.mockResolvedValue({ data: makeRecord() });
    const onCheckIn = renderPopup();

    await userEvent.click(screen.getByRole('button', { name: 'Check in now' }));

    expect(await screen.findByText('Checked in')).toBeInTheDocument();
    expect(hrApi.checkIn).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(onCheckIn).toHaveBeenCalledWith(false), { timeout: 4000 });
  });

  it("passes the server's late verdict to the caller", async () => {
    hrApi.checkIn.mockResolvedValue({ data: makeRecord({ status: 'late' }) });
    const onCheckIn = renderPopup();

    await userEvent.click(screen.getByRole('button', { name: 'Check in now' }));

    expect(await screen.findByText('Checked in, recorded as late')).toBeInTheDocument();
    await waitFor(() => expect(onCheckIn).toHaveBeenCalledWith(true), { timeout: 4000 });
  });

  it('shows an error and does not mark the officer checked in when the server rejects the check-in', async () => {
    hrApi.checkIn.mockRejectedValue(new Error('Network error'));
    const onCheckIn = renderPopup();

    await userEvent.click(screen.getByRole('button', { name: 'Check in now' }));

    expect(await screen.findByText('You are not checked in. Network error')).toBeInTheDocument();
    expect(screen.getByText('Check-in failed: Network error')).toBeInTheDocument(); // toast
    expect(screen.queryByText('Checked in')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await new Promise(resolve => setTimeout(resolve, 1700));
    expect(onCheckIn).not.toHaveBeenCalled();
  });

  it('does not treat an absent row returned by the server as a check-in', async () => {
    hrApi.checkIn.mockResolvedValue({ data: makeRecord({ status: 'absent' }) });
    const onCheckIn = renderPopup();

    await userEvent.click(screen.getByRole('button', { name: 'Check in now' }));

    expect(await screen.findByText(/The server has today marked as absent/, { selector: '[role="alert"]' })).toBeInTheDocument();
    expect(screen.queryByText('Checked in')).not.toBeInTheDocument();
    expect(onCheckIn).not.toHaveBeenCalled();
  });

  it("shows the server's leave allowance, not a client policy", async () => {
    renderPopup();

    const panel = await screen.findByRole('region', { name: 'Leave balance' });
    await waitFor(() => expect(panel).toHaveTextContent('4/30 used'));
    expect(panel).toHaveTextContent('0/15 used');
    expect(panel).toHaveTextContent('1/5 used');
    expect(screen.queryByText(/Casual/)).not.toBeInTheDocument();
  });

  it('shows an empty state when there is no attendance history, and never reads old browser records', async () => {
    localStorage.setItem('rv_attendance_v2', JSON.stringify([{ id: 'x', officerId: 'o1', officerName: 'Aleena Khan', date: '2026-12-28', sessions: [], status: 'late' }]));
    renderPopup();

    expect(await screen.findByText('No attendance recorded yet.')).toBeInTheDocument();
    expect(screen.queryByText('Late')).not.toBeInTheDocument();
  });

  it('offers a retry when the leave balance fails to load', async () => {
    hrApi.myLeaveBalance.mockRejectedValueOnce(new Error('Forbidden'));
    renderPopup();

    const panel = await screen.findByRole('region', { name: 'Leave balance' });
    await waitFor(() => expect(panel).toHaveTextContent('Leave balance could not be loaded. Forbidden'));
    await userEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0]);

    await waitFor(() => expect(panel).toHaveTextContent('4/30 used'));
    expect(hrApi.myLeaveBalance).toHaveBeenCalledTimes(2);
  });

  it('submits a leave request to the server', async () => {
    hrApi.submitLeave.mockResolvedValue({
      data: {
        id: 'l1', userId: 'o1', type: 'sick', startDate: '2027-01-04', endDate: '2027-01-05', days: 2, reason: 'Flu',
        status: 'pending', approvedBy: null, approvedAt: null, approverNotes: null, createdAt: '2026-12-29T09:00:00.000Z',
      },
    });
    const user = userEvent.setup();
    renderPopup();

    await user.click(screen.getByRole('button', { name: 'Apply for leave' }));
    const dialog = screen.getByRole('dialog', { name: 'Apply for leave' });
    await user.selectOptions(screen.getByLabelText('Leave type'), 'sick');
    await user.type(screen.getByLabelText('First day'), '2027-01-04');
    await user.type(screen.getByLabelText('Last day'), '2027-01-05');
    await user.type(screen.getByLabelText('Reason'), 'Flu');
    await user.click(screen.getByRole('button', { name: 'Submit request' }));

    await waitFor(() => expect(dialog).toHaveTextContent('Your manager will review the request.'));
    expect(hrApi.submitLeave).toHaveBeenCalledWith({ type: 'sick', startDate: '2027-01-04', endDate: '2027-01-05', reason: 'Flu' });
    expect(localStorage.getItem('rv_leave_requests')).toBeNull();
  });

  it('keeps the form open with an error when the leave request fails', async () => {
    hrApi.submitLeave.mockRejectedValue(new Error('Server down'));
    const user = userEvent.setup();
    renderPopup();

    await user.click(screen.getByRole('button', { name: 'Apply for leave' }));
    await user.type(screen.getByLabelText('First day'), '2027-01-04');
    await user.type(screen.getByLabelText('Last day'), '2027-01-04');
    await user.type(screen.getByLabelText('Reason'), 'Family');
    await user.click(screen.getByRole('button', { name: 'Submit request' }));

    expect(await screen.findByText('The request was not submitted. Server down')).toBeInTheDocument();
    expect(screen.queryByText('Leave request submitted')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Reason')).toHaveValue('Family');
  });
});
