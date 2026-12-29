import React, { useState } from 'react';
import { HelpRequest, User } from '../../types';
import PageHeader from '../shared/PageHeader';
import { TABLE_HEAD_CLASS } from '../shared/KpiCell';

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const BUTTON_CLASS = 'h-9 rounded-md px-3 text-[13px] font-medium';

interface HelpRequestsViewProps {
  helpRequests: HelpRequest[];
  onResolveHelpRequest: (userId: string) => void;
  users: User[];
  onAdminReply: (userId: string, message: string) => void;
}

const RequestCard: React.FC<{
    req: HelpRequest;
    onResolveHelpRequest: (userId: string) => void;
    onAdminReply: (userId: string, message: string) => void;
}> = ({ req, onResolveHelpRequest, onAdminReply }) => {
    const [reply, setReply] = useState('');

    const handleReply = () => {
        if (reply.trim()) {
            onAdminReply(req.userId, reply.trim());
            setReply('');
        }
    };
    
    return (
        <div className={`${PANEL_CLASS} flex flex-col`}>
            <div className="p-4 border-b border-[var(--color-border)]">
                <p className="text-[13px] font-medium text-text-primary">{req.userName}</p>
                <p className="text-[12px] text-text-tertiary">{req.userRole} · requested {new Date(req.timestamp).toLocaleString()}</p>
            </div>
            <div className="p-4 flex-grow overflow-y-auto space-y-3">
                <div>
                    <p className="text-[12px] text-text-tertiary">Query</p>
                    <p className="mt-1 text-[13px] text-text-primary whitespace-pre-wrap">{req.query}</p>
                </div>
                {req.adminReplies && req.adminReplies.length > 0 && (
                    <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
                        <p className="text-[12px] text-text-tertiary">Replies</p>
                        {req.adminReplies.map((adminReply, index) => (
                            <div key={index} className="rounded-md bg-[var(--color-bg-tertiary)] p-3 text-[13px] text-text-primary">
                                <p><span className="font-medium">{adminReply.adminName}:</span> {adminReply.message}</p>
                                <p className="mt-1 text-[12px] text-text-tertiary">{new Date(adminReply.timestamp).toLocaleTimeString()}</p>
                            </div>
                        ))}
                    </div>
                )}
            </div>
            <div className="p-4 border-t border-[var(--color-border)] space-y-2">
                <textarea
                    value={reply}
                    onChange={e => setReply(e.target.value)}
                    aria-label={`Reply to ${req.userName}`}
                    placeholder="Reply to the user"
                    rows={2}
                    className="w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] p-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none"
                />
                <div className="flex gap-2">
                    <button type="button" onClick={handleReply} className={`${BUTTON_CLASS} flex-1 border border-[var(--color-border-strong)] text-text-primary hover:bg-[var(--color-bg-tertiary)]`}>
                        Send reply
                    </button>
                    <button type="button" onClick={() => onResolveHelpRequest(req.userId)} className={`${BUTTON_CLASS} flex-1 bg-[var(--color-action)] text-[var(--color-on-action)] hover:bg-[var(--color-action-hover)]`}>
                        Mark as resolved
                    </button>
                </div>
            </div>
        </div>
    )
}

const HelpRequestsView: React.FC<HelpRequestsViewProps> = ({ helpRequests, onResolveHelpRequest, users, onAdminReply }) => {
  const pendingRequests = helpRequests.filter(req => req.status === 'pending');
  const resolvedRequests = helpRequests
    .filter(req => req.status === 'resolved')
    .sort((a, b) => new Date(b.resolvedAt!).getTime() - new Date(a.resolvedAt!).getTime());

  const TD_CLASS = 'px-3 py-2.5 whitespace-nowrap text-[13px] text-text-primary';

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader title="Help requests" meta="Requests for assistance from users." />

      <section className="space-y-3">
        <h2 className="text-[13px] font-semibold text-text-primary">Pending <span className="font-mono font-normal text-text-tertiary">· {pendingRequests.length}</span></h2>
        {pendingRequests.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pendingRequests.map(req => (
              <RequestCard
                key={req.userId}
                req={req}
                onResolveHelpRequest={onResolveHelpRequest}
                onAdminReply={onAdminReply}
              />
            ))}
          </div>
        ) : (
          <p className={`${PANEL_CLASS} p-6 text-[13px] text-text-tertiary`}>No pending help requests.</p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-[13px] font-semibold text-text-primary">Resolved</h2>
        <div className={`${PANEL_CLASS} overflow-x-auto`}>
          <table className="min-w-full">
            <thead>
              <tr>
                <th scope="col" className={TABLE_HEAD_CLASS}>Requester</th>
                <th scope="col" className={TABLE_HEAD_CLASS}>Query</th>
                <th scope="col" className={TABLE_HEAD_CLASS}>Requested at</th>
                <th scope="col" className={TABLE_HEAD_CLASS}>Resolved by</th>
                <th scope="col" className={TABLE_HEAD_CLASS}>Resolved at</th>
              </tr>
            </thead>
            <tbody>
              {resolvedRequests.map(req => {
                const resolver = users.find(u => u.id === req.resolvedBy);
                return (
                  <tr key={req.userId + req.timestamp} className="border-t border-[var(--color-border)]">
                    <td className={TD_CLASS}>
                      <div className="font-medium">{req.userName}</div>
                      <div className="text-[12px] text-text-tertiary">{req.userRole}</div>
                    </td>
                    <td className={`${TD_CLASS} whitespace-normal max-w-sm`}>{req.query}</td>
                    <td className={TD_CLASS}>{new Date(req.timestamp).toLocaleString()}</td>
                    <td className={TD_CLASS}>{resolver?.name || '—'}</td>
                    <td className={TD_CLASS}>{req.resolvedAt ? new Date(req.resolvedAt).toLocaleString() : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {resolvedRequests.length === 0 && <p className="p-6 text-[13px] text-text-tertiary">No resolved requests yet.</p>}
        </div>
      </section>
    </div>
  );
};

export default HelpRequestsView;
