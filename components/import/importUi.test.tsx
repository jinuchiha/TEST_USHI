import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Switch, StatusDot, timeAgo, nextSyncLabel, formatAmount } from './importUi';

const NOW = new Date('2026-09-29T12:00:00Z');
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

describe('time helpers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  describe('timeAgo', () => {
    it('says never when there is no timestamp', () => {
      expect(timeAgo(null)).toBe('never');
    });

    it.each([
      [0, 'just now'],
      [0.4, 'just now'],
      [1, '1m ago'],
      [59, '59m ago'],
      [60, '1h ago'],
      [90, '2h ago'],
      [23 * 60, '23h ago'],
    ])('%d minutes ago -> %j', (minutes, label) => {
      expect(timeAgo(ago(minutes))).toBe(label);
    });

    it('shows a date after a day', () => {
      const iso = ago(3 * 24 * 60);
      expect(timeAgo(iso)).toBe(new Date(iso).toLocaleDateString());
    });
  });

  describe('nextSyncLabel', () => {
    it('is due within the next 5-minute tick when never synced or overdue', () => {
      expect(nextSyncLabel(null, 60)).toBe('within 5m');
      expect(nextSyncLabel(ago(60), 60)).toBe('within 5m');
      expect(nextSyncLabel(ago(500), 60)).toBe('within 5m');
    });

    it.each([
      [30, 60, 'in ~30m'],
      [0, 15, 'in ~15m'],
      [1, 60, 'in ~59m'],
      [0, 60, 'in ~1h'],
      [30, 180, 'in ~3h'], // 150 min rounds to 3h
      [0, 1440, 'in ~24h'],
    ])('synced %d min ago every %d min -> %j', (minutesAgo, interval, label) => {
      expect(nextSyncLabel(ago(minutesAgo), interval)).toBe(label);
    });
  });
});

describe('formatAmount', () => {
  it.each([
    [1234.567, '1,234.57'],
    [1000, '1,000'],
    [-200, '-200'],
    [0.5, '0.5'],
    [0, '0'],
  ])('%d -> %j', (n, s) => {
    expect(formatAmount(n)).toBe(s);
  });
});

describe('Switch', () => {
  it('exposes an accessible switch reflecting its state', () => {
    render(<Switch checked={false} onChange={() => undefined} label="Auto-sync" />);
    const sw = screen.getByRole('switch', { name: 'Auto-sync' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(sw).toHaveAttribute('type', 'button');
  });

  it('asks to turn on when off, and off when on', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(<Switch checked={false} onChange={onChange} label="Auto-sync" />);
    await user.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenLastCalledWith(true);

    rerender(<Switch checked onChange={onChange} label="Auto-sync" />);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('switch'));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it('toggles with the keyboard', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Auto-sync" />);
    await user.tab();
    expect(screen.getByRole('switch')).toHaveFocus();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('does nothing when disabled', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} disabled label="Auto-sync" />);
    expect(screen.getByRole('switch')).toBeDisabled();
    await user.click(screen.getByRole('switch'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('StatusDot', () => {
  it.each([
    ['ok', 'Healthy'],
    ['error', 'Needs attention'],
    ['syncing', 'Syncing'],
    ['idle', 'Not synced yet'],
  ] as const)('%s -> %s', (health, label) => {
    render(<StatusDot health={health} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});
