import { apiClient } from './client';

/** Mirrors server/src/modules/productivity/entities/task.entity.ts (dates arrive as JSON strings). */
export type OfficerTaskStatus = 'pending' | 'in_progress' | 'completed' | 'skipped';
export type OfficerTaskPriority = 'high' | 'medium' | 'low';
export type OfficerTaskSource = 'ai_generated' | 'manager_assigned' | 'system' | 'self';
/** The statuses PATCH tasks/:id/:status accepts. */
export type OfficerTaskUpdateStatus = Exclude<OfficerTaskStatus, 'pending'>;

export interface OfficerTask {
  id: string;
  officerId: string;
  caseId: string | null;
  title: string;
  description: string | null;
  status: OfficerTaskStatus;
  priority: OfficerTaskPriority;
  source: OfficerTaskSource;
  /** YYYY-MM-DD, the server's UTC date. */
  dueDate: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Mirrors server/src/modules/productivity/entities/badge.entity.ts. */
export type BadgeType =
  | 'top_collector' | 'streak_7' | 'streak_30' | 'first_payment'
  | 'case_closer' | 'perfect_attendance' | 'ptp_king' | 'early_bird';

export interface Badge {
  id: string;
  userId: string;
  type: BadgeType;
  title: string;
  description: string | null;
  /** e.g. '2025-03' for monthly badges. */
  period: string | null;
  earnedAt: string;
}

export type LeaderboardPeriod = 'week' | 'month' | 'all';

/** One row of ProductivityService.getLeaderboard. */
export interface LeaderboardEntry {
  rank: number;
  officerId: string;
  officerName: string;
  agentCode: string | null;
  /** Sum of amountPaid on 'Payment Received' actions in the period. */
  totalCollected: number;
  /** Despite the name, the server counts 'Payment Received' actions in the period, not closed cases. */
  casesClosed: number;
  /** All-time count: the server does not apply the period to tasks. */
  tasksCompleted: number;
  /** All-time badge count. */
  badges: number;
  /** Server composite: collected/1000 + payments*10 + tasks*5 + badges*20. */
  score: number;
}

/**
 * ProductivityService.getPerformanceReview. avgResponseTime, ptpConversionRate and attendancePct are
 * hardcoded placeholders on the server (24, 35, 95): do not present them as measured figures.
 */
export interface PerformanceReview {
  collections: number;
  casesClosed: number;
  avgResponseTime: number;
  tasksCompletionRate: number;
  ptpConversionRate: number;
  attendancePct: number;
  badges: Badge[];
  strengths: string[];
  improvements: string[];
}

export const productivityApi = {
  /** Officer role only. Returns today's generated tasks, creating them on the first call of the day. */
  generateTasks(): Promise<{ data: OfficerTask[] }> {
    return apiClient.post('/api/productivity/tasks/generate');
  },
  /** Every task of the signed-in user, all dates, optionally filtered by status. */
  getMyTasks(status?: OfficerTaskStatus): Promise<{ data: OfficerTask[] }> {
    return apiClient.get('/api/productivity/tasks', { status });
  },
  updateTask(id: string, status: OfficerTaskUpdateStatus): Promise<{ data: OfficerTask }> {
    return apiClient.patch(`/api/productivity/tasks/${id}/${status}`);
  },
  leaderboard(period: LeaderboardPeriod = 'month'): Promise<{ data: LeaderboardEntry[] }> {
    return apiClient.get('/api/productivity/leaderboard', { period });
  },
  myBadges(): Promise<{ data: Badge[] }> {
    return apiClient.get('/api/productivity/badges');
  },
  /** Manager, Admin and CEO only. */
  officerBadges(userId: string): Promise<{ data: Badge[] }> {
    return apiClient.get(`/api/productivity/badges/${userId}`);
  },
  /** Manager, Admin and CEO only. */
  performanceReview(officerId: string, year?: number, month?: number): Promise<{ data: PerformanceReview }> {
    return apiClient.get(`/api/productivity/review/${officerId}`, { year, month });
  },
};
