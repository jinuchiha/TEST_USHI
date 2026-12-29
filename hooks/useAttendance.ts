import { useCallback, useEffect, useRef, useState } from 'react';
import { useFeedback } from '../src/contexts/FeedbackContext';
import type { AttendanceRecord, AttendanceStatus, LeaveType } from '../src/api/hr.api';

/** Shared by the attendance popup and the attendance page: both read the same HR endpoints. */

export const getErrorMessage = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : 'Unexpected error';

export interface ServerResource<T> {
  /** Null while loading and after a failure: a failed reload never leaves the previous answer on screen. */
  data: T | null;
  isLoading: boolean;
  error: string | null;
  reload: () => void;
  /** Replace the data with a fresher server answer (e.g. the row a POST just returned). */
  setData: (next: T) => void;
}

/**
 * Loads one server resource. On failure: error toast plus `error` for an inline retry.
 * `load` must be stable (useCallback); it re-runs when its identity changes.
 */
export function useServerResource<T>(load: () => Promise<T>, failureLabel: string, isEnabled = true): ServerResource<T> {
  const { showToast } = useFeedback();
  const [data, setDataState] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(isEnabled);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latestRequest = useRef(0);

  useEffect(() => {
    if (!isEnabled) return;
    const requestId = ++latestRequest.current;
    let isActive = true;
    const isCurrent = () => isActive && latestRequest.current === requestId;
    setIsLoading(true);
    setError(null);
    load()
      .then(result => {
        if (!isCurrent()) return;
        setDataState(result);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (!isCurrent()) return;
        const message = getErrorMessage(err);
        setDataState(null);
        setError(message);
        setIsLoading(false);
        showToast(`${failureLabel}: ${message}`, 'error');
      });
    return () => { isActive = false; };
  }, [load, failureLabel, isEnabled, attempt, showToast]);

  const reload = useCallback(() => setAttempt(n => n + 1), []);
  const setData = useCallback((next: T) => {
    latestRequest.current++;
    setDataState(next);
    setError(null);
    setIsLoading(false);
  }, []);

  return { data, isLoading, error, reload, setData };
}

// ── Display helpers ──────────────────────────────────────────────────────────

export const STATUS_LABEL: Record<AttendanceStatus, string> = {
  present: 'Present',
  late: 'Late',
  half_day: 'Half day',
  absent: 'Absent',
  leave: 'Leave',
  holiday: 'Holiday',
};

export const STATUS_PILL: Record<AttendanceStatus, string> = {
  present: 'pill-success',
  late: 'pill-warning',
  half_day: 'pill-secondary',
  absent: 'pill-danger',
  leave: 'pill-info',
  holiday: 'pill-secondary',
};

export const LEAVE_TYPES: ReadonlyArray<{ id: LeaveType; label: string }> = [
  { id: 'annual', label: 'Annual' },
  { id: 'sick', label: 'Sick' },
  { id: 'personal', label: 'Personal' },
  { id: 'emergency', label: 'Emergency' },
  { id: 'unpaid', label: 'Unpaid' },
];

/** A row only counts as a real check-in when the user actually clocked in (not an absent/leave/holiday marker). */
export const isWorkedStatus = (status: AttendanceStatus): boolean =>
  status === 'present' || status === 'late' || status === 'half_day';

export const formatTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

/** The server writes a placeholder checkIn on absent/leave rows; only show the time for worked rows. */
export const checkInTimeOf = (record: { status: AttendanceStatus; checkIn?: string | null }): string | null =>
  isWorkedStatus(record.status) && record.checkIn ? formatTime(record.checkIn) : null;

export const formatDay = (date: string): string =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export const formatHours = (hours: number | string | null | undefined): string => {
  const value = Number(hours);
  return hours === null || hours === undefined || !Number.isFinite(value) || value <= 0 ? '—' : `${value.toFixed(2)}h`;
};

export const toDateInputValue = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
