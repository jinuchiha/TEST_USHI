import { apiClient } from './client';

// Shapes below mirror server/src/modules/hr (entities + hr.service.ts return values).
// Dates arrive as JSON strings. Postgres decimal columns can arrive as strings, so read them with Number().

export type AttendanceStatus = 'present' | 'late' | 'half_day' | 'absent' | 'leave' | 'holiday';

export interface AttendanceRecord {
  id: string;
  userId: string;
  /** YYYY-MM-DD, the server's UTC date at check-in. */
  date: string;
  /** ISO timestamp. For 'leave' and 'absent' rows the server fills this with a placeholder, not a real check-in. */
  checkIn: string;
  checkOut: string | null;
  status: AttendanceStatus;
  hoursWorked: number | string | null;
  overtimeHours: number | string;
  notes: string | null;
  createdAt: string;
}

export interface CheckInStatus {
  checkedIn: boolean;
  record: AttendanceRecord | null;
}

export interface AttendanceLog {
  /** One page (30 rows), newest first. */
  records: AttendanceRecord[];
  /** Totals over the user's whole history, not just this page. */
  summary: { totalPresent: number; totalLate: number; totalAbsent: number; totalHours: number };
}

export interface MonthlyAttendance {
  records: AttendanceRecord[];
  summary: {
    workingDays: number;
    presentDays: number;
    absentDays: number;
    lateDays: number;
    leaveDays: number;
    attendancePct: number;
    totalHours: number;
    totalOvertime: number;
  };
}

export interface TodaySnapshotEmployee {
  id: string;
  name: string;
  role: string;
  status: AttendanceStatus;
  checkIn?: string;
}

export interface TodaySnapshot {
  totalEmployees: number;
  present: number;
  absent: number;
  onLeave: number;
  late: number;
  employees: TodaySnapshotEmployee[];
}

export interface AttendanceTrends {
  employees: Array<{
    id: string;
    name: string;
    role: string;
    attendancePct: number;
    lateDays: number;
    absentDays: number;
    leaveDays: number;
    totalHours: number;
    overtime: number;
    flags: string[];
  }>;
  exceptions: Array<{ name: string; issue: string; severity: 'warning' | 'critical' }>;
  /** Hardcoded sample figures on the server (hr.service.ts getAttendanceTrends). Do not present as real. */
  weeklyTrend: Array<{ week: string; presentPct: number; latePct: number }>;
}

export interface AttendanceCorrelationRow {
  officerName: string;
  attendancePct: number;
  /** Always 0 on the server today (not wired to collections). */
  collections: number;
  correlation: 'positive' | 'neutral' | 'negative';
}

export type LeaveType = 'annual' | 'sick' | 'personal' | 'emergency' | 'unpaid';
export type LeaveStatus = 'pending' | 'approved' | 'rejected';

export interface LeaveRequestInput {
  type: LeaveType;
  /** YYYY-MM-DD */
  startDate: string;
  /** YYYY-MM-DD */
  endDate: string;
  reason: string;
}

export interface LeaveRequest extends LeaveRequestInput {
  id: string;
  userId: string;
  /** Computed by the server from the date range (inclusive). */
  days: number;
  status: LeaveStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  approverNotes: string | null;
  createdAt: string;
  /** Present on the manager list (GET /api/hr/leave), absent on submit/approve responses. */
  user?: { id: string; name: string; role: string };
}

export interface LeaveAllowance {
  total: number;
  used: number;
  remaining: number;
}

export interface LeaveBalance {
  annual: LeaveAllowance;
  sick: LeaveAllowance;
  personal: LeaveAllowance;
  summary: {
    totalUsed: number;
    totalAllowed: number;
    excessLeaves: number;
    unpaidLeaves: number;
    salaryDeductionDays: number;
    salaryDeductionFlag: boolean;
    /** month is YYYY-MM. */
    monthlyBreakdown: Array<{ month: string; days: number; limit: number; excess: boolean }>;
  };
}

export interface UserSession {
  id: string;
  userId: string;
  loginTime: string;
  logoutTime: string | null;
  status: 'active' | 'idle_logout' | 'manual_logout' | 'expired';
  totalActiveMinutes: number | string | null;
  totalIdleMinutes: number | string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export const hrApi = {
  // Attendance — self-service
  /** Idempotent: returns today's existing row (including an 'absent' or 'leave' row) when there is one. */
  checkIn(): Promise<{ data: AttendanceRecord }> {
    return apiClient.post('/api/hr/attendance/check-in');
  },
  /** 404 when there is no row for today. */
  checkOut(): Promise<{ data: AttendanceRecord }> {
    return apiClient.post('/api/hr/attendance/check-out');
  },
  myCheckInStatus(): Promise<{ data: CheckInStatus }> {
    return apiClient.get('/api/hr/attendance/check-in-status');
  },
  myAttendanceLog(page = 1): Promise<{ data: AttendanceLog }> {
    return apiClient.get('/api/hr/attendance/my-log', { page });
  },

  // Attendance — manager/CEO
  todaySnapshot(): Promise<{ data: TodaySnapshot }> {
    return apiClient.get('/api/hr/attendance/today');
  },
  attendanceTrends(year: number, month: number): Promise<{ data: AttendanceTrends }> {
    return apiClient.get('/api/hr/attendance/trends', { year, month });
  },
  attendanceCorrelation(year: number, month: number): Promise<{ data: AttendanceCorrelationRow[] }> {
    return apiClient.get('/api/hr/attendance/correlation', { year, month });
  },
  monthlyAttendance(userId: string, year: number, month: number): Promise<{ data: MonthlyAttendance }> {
    return apiClient.get(`/api/hr/attendance/${userId}`, { year, month });
  },
  markAbsent(): Promise<{ data: { marked: number } }> {
    return apiClient.post('/api/hr/attendance/mark-absent');
  },

  // Leave
  submitLeave(body: LeaveRequestInput): Promise<{ data: LeaveRequest }> {
    return apiClient.post('/api/hr/leave', body);
  },
  /** Manager/CEO only. There is no endpoint for a user to list their own requests. */
  listLeave(status?: LeaveStatus): Promise<{ data: LeaveRequest[] }> {
    return apiClient.get('/api/hr/leave', { status });
  },
  /** Manager (and Admin) only. */
  approveLeave(id: string, approved: boolean, notes?: string): Promise<{ data: LeaveRequest }> {
    return apiClient.patch(`/api/hr/leave/${id}/approve`, { approved, notes });
  },
  myLeaveBalance(year?: number): Promise<{ data: LeaveBalance }> {
    return apiClient.get('/api/hr/leave/my-balance', { year });
  },
  leaveBalance(userId: string, year?: number): Promise<{ data: LeaveBalance }> {
    return apiClient.get(`/api/hr/leave/balance/${userId}`, { year });
  },

  // Sessions
  startSession(body: { ip?: string; userAgent?: string }): Promise<{ data: UserSession }> {
    return apiClient.post('/api/hr/sessions/start', body);
  },
  endSession(reason: 'manual_logout' | 'idle_logout'): Promise<{ message: string }> {
    return apiClient.post('/api/hr/sessions/end', { reason });
  },
  userSessions(userId: string): Promise<{ data: UserSession[] }> {
    return apiClient.get(`/api/hr/sessions/${userId}`);
  },
};
