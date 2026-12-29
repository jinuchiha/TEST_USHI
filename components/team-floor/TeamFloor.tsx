import React, { useState, useEffect, useMemo, useRef } from 'react';
import { User, Role, EnrichedCase } from '../../types';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

// Presence (rv_presence), the WFH flag (rv_wfh) and chat (rv_team_chat) are written to this browser's
// localStorage only. Nothing is sent to the server, so one person's status and messages never reach
// another person's device. The screen says so and shows no presence for colleagues.
// The case counts and actions-today figures come from the case data loaded from the server.

// ── Types ────────────────────────────────────────────────────────────────────
type PresenceStatus = 'available' | 'on_call' | 'in_meeting' | 'away' | 'offline';

interface PresenceRecord {
  userId: string;
  status: PresenceStatus;
  currentView?: string;
  lastActivity: string; // ISO
  isWfh: boolean;
}

interface TeamFloorProps {
  users: User[];
  cases: EnrichedCase[];
  currentUser: User;
  activeView: string;
  onSelectCase: (caseId: string) => void;
}

const PRESENCE_KEY = 'rv_presence';
const HEARTBEAT_MS = 15_000;
const ONLINE_THRESHOLD_MS = 60_000;

const loadPresence = (): Record<string, PresenceRecord> => {
  try { return JSON.parse(localStorage.getItem(PRESENCE_KEY) || '{}'); } catch { return {}; }
};
const savePresence = (data: Record<string, PresenceRecord>) => {
  try { localStorage.setItem(PRESENCE_KEY, JSON.stringify(data)); } catch {}
};

const STATUS_LABEL: Record<PresenceStatus, string> = {
  available: 'Available',
  on_call: 'On call',
  in_meeting: 'In meeting',
  away: 'Away',
  offline: 'Offline',
};

const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';
const FIELD_CLASS =
  'rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-input)] px-3 py-2 text-[13px] text-text-primary focus:border-[var(--color-accent)] focus:outline-none';

const TeamFloor: React.FC<TeamFloorProps> = ({ users, cases, currentUser, activeView, onSelectCase }) => {
  const [presence, setPresence] = useState<Record<string, PresenceRecord>>(loadPresence);
  const [myStatus, setMyStatus] = useState<PresenceStatus>('available');
  const [myWfh, setMyWfh] = useState<boolean>(() => localStorage.getItem('rv_wfh') === 'true');
  const [showVideo, setShowVideo] = useState(false);
  const [roomName, setRoomName] = useState('recovantage-team-' + (new Date().toISOString().split('T')[0]));
  const [chatMsg, setChatMsg] = useState('');
  const [chat, setChat] = useState<{ id: string; userName: string; msg: string; ts: string }[]>(() => {
    try { return JSON.parse(localStorage.getItem('rv_team_chat') || '[]'); } catch { return []; }
  });
  const chatEndRef = useRef<HTMLDivElement>(null);

  // ── Heartbeat: write own presence ─────────────────────────────────────────
  useEffect(() => {
    const beat = () => {
      const cur = loadPresence();
      cur[currentUser.id] = {
        userId: currentUser.id,
        status: myStatus,
        currentView: activeView,
        lastActivity: new Date().toISOString(),
        isWfh: myWfh,
      };
      savePresence(cur);
      setPresence(cur);
    };
    beat();
    const h = setInterval(beat, HEARTBEAT_MS);
    const onUnload = () => {
      const cur = loadPresence();
      if (cur[currentUser.id]) { cur[currentUser.id].status = 'offline'; savePresence(cur); }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => { clearInterval(h); window.removeEventListener('beforeunload', onUnload); };
  }, [currentUser.id, myStatus, myWfh, activeView]);

  // ── Refresh other users' presence ─────────────────────────────────────────
  useEffect(() => {
    const refresh = () => setPresence(loadPresence());
    const h = setInterval(refresh, HEARTBEAT_MS);
    return () => clearInterval(h);
  }, []);

  // ── Refresh chat ──────────────────────────────────────────────────────────
  useEffect(() => {
    const refresh = () => {
      try {
        const c = JSON.parse(localStorage.getItem('rv_team_chat') || '[]');
        setChat(c);
      } catch {}
    };
    refresh();
    const h = setInterval(refresh, 5000);
    return () => clearInterval(h);
  }, []);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chat.length]);

  const sendChat = () => {
    if (!chatMsg.trim()) return;
    const newMsg = { id: `m-${Date.now()}`, userName: currentUser.name, msg: chatMsg, ts: new Date().toISOString() };
    const updated = [...chat, newMsg].slice(-100);
    setChat(updated);
    localStorage.setItem('rv_team_chat', JSON.stringify(updated));
    setChatMsg('');
  };

  const getUserStatus = (userId: string): PresenceStatus => {
    const p = presence[userId];
    if (!p) return 'offline';
    const age = Date.now() - new Date(p.lastActivity).getTime();
    if (age > ONLINE_THRESHOLD_MS) return 'offline';
    return p.status;
  };

  const officers = useMemo(() => users.filter(u => u.role === Role.OFFICER), [users]);
  const team = useMemo(() => users.filter(u => u.role !== Role.ADMIN), [users]);

  const assignedCaseCount = cases.filter(c => officers.some(o => o.id === c.assignedOfficerId)).length;

  const officerCaseCount = (officerId: string) => cases.filter(c => c.assignedOfficerId === officerId).length;
  const officerActionsToday = (officerId: string) => {
    const today = new Date().toISOString().split('T')[0];
    return cases.reduce((s, c) => s + (c.history || []).filter(h => h.officerId === officerId && h.timestamp.startsWith(today)).length, 0);
  };

  const toggleWfh = () => {
    const next = !myWfh;
    setMyWfh(next);
    localStorage.setItem('rv_wfh', next ? 'true' : 'false');
  };

  const totalActionsToday = officers.reduce((sum, o) => sum + officerActionsToday(o.id), 0);
  const myLiveStatus = getUserStatus(currentUser.id);

  return (
    <div className="space-y-5 animate-page-enter">
      <PageHeader
        title="Team floor"
        meta="Officer workload from case data, a conference room link, and personal status and notes."
        actions={
          <HeaderButton primary onClick={() => setShowVideo(!showVideo)}>
            {showVideo ? 'Hide conference room' : 'Open conference room'}
          </HeaderButton>
        }
      />

      <p className="text-[12px] text-[var(--color-warning)]">
        Status, WFH flag and chat are saved in this browser only. Not shared with your team and lost if browser data is cleared.
        Colleagues on other devices cannot see them, so this screen does not show who is online.
      </p>

      <div className={`${KPI_GRID_CLASS} grid-cols-2 sm:grid-cols-4`}>
        <KpiCell label="Team members" value={team.length} />
        <KpiCell label="Officers" value={officers.length} />
        <KpiCell label="Cases assigned to officers" value={assignedCaseCount} />
        <KpiCell label="Actions logged today" value={totalActionsToday} />
      </div>

      {showVideo && (
        <section className={`${PANEL_CLASS} space-y-3 p-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-text-primary">Conference room</h2>
            <div className="flex items-center gap-2">
              <input
                value={roomName}
                onChange={e => setRoomName(e.target.value.replace(/[^a-zA-Z0-9-]/g, ''))}
                aria-label="Room name"
                placeholder="Room name"
                className={`${FIELD_CLASS} w-64 font-mono`}
              />
              <a href={`https://meet.jit.si/${roomName}`} target="_blank" rel="noopener noreferrer" className="text-[13px] text-text-primary underline underline-offset-2 hover:text-[var(--color-accent)]">
                Open in new tab
              </a>
            </div>
          </div>
          <div className="aspect-video overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]">
            <iframe
              key={roomName}
              src={`https://meet.jit.si/${roomName}#userInfo.displayName="${encodeURIComponent(currentUser.name)}"&config.prejoinPageEnabled=false`}
              allow="camera; microphone; fullscreen; display-capture; autoplay"
              className="h-full w-full border-0"
              title="Team conference"
            />
          </div>
          <p className="text-[12px] text-text-tertiary">
            Public Jitsi Meet room hosted by meet.jit.si, outside RecoVantage. Anyone who knows the room name can join, so do not discuss debtor details unless you trust everyone present.
          </p>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className={`${PANEL_CLASS} overflow-hidden lg:col-span-2`}>
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
            <h2 className="text-[14px] font-semibold text-text-primary">
              Officers <span className="font-mono font-normal text-text-tertiary">{officers.length}</span>
            </h2>
            <p className="text-[12px] text-text-tertiary">From case data</p>
          </div>
          {officers.length === 0 ? (
            <p className="px-4 py-10 text-center text-[13px] text-text-secondary">No officers to show.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="bg-[var(--color-bg-tertiary)]">
                  <th className="px-4 py-2.5 text-left text-[12px] font-medium text-text-tertiary">Officer</th>
                  <th className="px-4 py-2.5 text-right text-[12px] font-medium text-text-tertiary">Cases assigned</th>
                  <th className="px-4 py-2.5 text-right text-[12px] font-medium text-text-tertiary">Actions today</th>
                </tr>
              </thead>
              <tbody>
                {officers.map(o => (
                  <tr key={o.id} className="border-t border-[var(--color-border)]">
                    <td className="px-4 py-2.5 text-text-primary">
                      {o.name}
                      {o.id === currentUser.id && <span className="ml-2 text-[12px] text-text-tertiary">You</span>}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-text-primary">{officerCaseCount(o.id)}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-text-primary">{officerActionsToday(o.id)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <div className="space-y-4">
          <section className={`${PANEL_CLASS} space-y-3 p-4`}>
            <div>
              <h2 className="text-[14px] font-semibold text-text-primary">Your status</h2>
              <p className="text-[12px] text-text-tertiary">This browser only. Currently: {STATUS_LABEL[myLiveStatus]}.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={myStatus} onChange={e => setMyStatus(e.target.value as PresenceStatus)} aria-label="Your status" className={FIELD_CLASS}>
                <option value="available">{STATUS_LABEL.available}</option>
                <option value="on_call">{STATUS_LABEL.on_call}</option>
                <option value="in_meeting">{STATUS_LABEL.in_meeting}</option>
                <option value="away">{STATUS_LABEL.away}</option>
              </select>
              <HeaderButton onClick={toggleWfh} aria-pressed={myWfh}>
                {myWfh ? 'Working from home: on' : 'Working from home: off'}
              </HeaderButton>
            </div>
          </section>

          <section className={`${PANEL_CLASS} flex h-[420px] flex-col`}>
            <div className="border-b border-[var(--color-border)] px-4 py-3">
              <h2 className="text-[14px] font-semibold text-text-primary">Chat (this browser only)</h2>
              <p className="text-[12px] text-text-tertiary">Not a shared chat. Messages stay on this device; the last 100 are kept.</p>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {chat.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-text-tertiary">No messages in this browser.</p>
              ) : chat.map(m => {
                const isMe = m.userName === currentUser.name;
                return (
                  <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`max-w-[80%] rounded-lg border px-3 py-2 ${
                        isMe ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)]' : 'border-transparent bg-[var(--color-bg-tertiary)]'
                      }`}
                    >
                      {!isMe && <p className="text-[12px] font-medium text-text-secondary">{m.userName}</p>}
                      <p className="text-[13px] text-text-primary">{m.msg}</p>
                      <p className="mt-1 font-mono text-[11px] text-text-tertiary">
                        {new Date(m.ts).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  </div>
                );
              })}
              <div ref={chatEndRef} />
            </div>
            <div className="flex gap-2 border-t border-[var(--color-border)] p-3">
              <input
                value={chatMsg}
                onChange={e => setChatMsg(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendChat()}
                placeholder="Type a message"
                aria-label="Message"
                className={`${FIELD_CLASS} min-w-0 flex-1`}
              />
              <HeaderButton onClick={sendChat}>Send</HeaderButton>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default TeamFloor;
