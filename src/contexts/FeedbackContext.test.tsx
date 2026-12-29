import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FeedbackProvider, useFeedback } from './FeedbackContext';

function Harness({ onResult }: { onResult: (isConfirmed: boolean) => void }) {
  const { showToast, confirm, reset } = useFeedback();
  return (
    <>
      <button onClick={() => showToast('Payment logged')}>toast</button>
      <button onClick={() => showToast('Server rejected the change', 'error')}>error</button>
      <button onClick={() => confirm({ title: 'Delete this rule?', isDestructive: true, confirmText: 'Delete' }).then(onResult)}>
        ask
      </button>
      <button onClick={reset}>end session</button>
    </>
  );
}

const setup = () => {
  const onResult = vi.fn();
  render(<FeedbackProvider><Harness onResult={onResult} /></FeedbackProvider>);
  return onResult;
};

afterEach(() => vi.useRealTimers());

describe('FeedbackProvider', () => {
  it('shows a success toast as a status message and lets the user dismiss it', async () => {
    setup();
    await userEvent.click(screen.getByText('toast'));
    expect(screen.getByRole('status')).toHaveTextContent('Payment logged');

    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('announces error toasts as alerts and keeps them longer than successes', () => {
    vi.useFakeTimers();
    setup();
    act(() => { screen.getByText('error').click(); screen.getByText('toast').click(); });

    act(() => { vi.advanceTimersByTime(3500); });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Server rejected the change');

    act(() => { vi.advanceTimersByTime(4000); });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('resolves confirm() with true when the user confirms', async () => {
    const onResult = setup();
    await userEvent.click(screen.getByText('ask'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Delete this rule?');

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onResult).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('resolves confirm() with false on Cancel and on Escape', async () => {
    const onResult = setup();
    await userEvent.click(screen.getByText('ask'));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onResult).toHaveBeenLastCalledWith(false);

    await userEvent.click(screen.getByText('ask'));
    await userEvent.keyboard('{Escape}');
    expect(onResult).toHaveBeenCalledTimes(2);
    expect(onResult).toHaveBeenLastCalledWith(false);
  });

  it('keeps Tab and Shift+Tab inside the open confirm dialog', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByText('ask'));
    const confirmButton = screen.getByRole('button', { name: 'Delete' });
    const cancelButton = screen.getByRole('button', { name: 'Cancel' });
    expect(confirmButton).toHaveFocus();

    await user.tab();
    expect(cancelButton).toHaveFocus();
    await user.tab();
    expect(confirmButton).toHaveFocus();
    await user.tab({ shift: true });
    expect(cancelButton).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirmButton).toHaveFocus();
  });

  it('pulls focus back into the dialog when Tab is pressed from outside it', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByText('ask'));
    act(() => { screen.getByText('toast').focus(); });

    await user.tab();

    expect(screen.getByRole('alertdialog')).toContainElement(document.activeElement as HTMLElement);
  });

  it('closes on Escape even when focus is outside the dialog', async () => {
    const user = userEvent.setup();
    const onResult = setup();
    await user.click(screen.getByText('ask'));
    act(() => { screen.getByText('toast').focus(); });

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onResult).toHaveBeenCalledWith(false);
  });

  it('returns focus to the control that opened the dialog', async () => {
    const user = userEvent.setup();
    setup();
    const opener = screen.getByText('ask');
    await user.click(opener);
    expect(opener).not.toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(opener).toHaveFocus();
  });

  it('throws a clear error when used outside the provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Harness onResult={() => {}} />)).toThrow(/FeedbackProvider/);
    spy.mockRestore();
  });

  it('cancels an open confirm and clears toasts when the session ends', async () => {
    const user = userEvent.setup();
    const onResult = setup();
    await user.click(screen.getByText('toast'));
    await user.click(screen.getByText('ask'));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    act(() => { screen.getByText('end session').click(); });

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
  });
});
