import React, { useMemo, useState } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { formatCurrency } from '../../utils';
import { PageHeader } from '../shared/PageHeader';

// ── Network graph: nodes (debtors) + edges (shared CNIC/phone/email/address) ─
type LinkType = 'cnic' | 'phone' | 'email' | 'address';

interface Node {
  id: string;
  case: EnrichedCase;
  x: number;
  y: number;
}

interface Edge {
  source: string;
  target: string;
  type: LinkType;
  label: string;
}

const normalize = (s: string) => (s || '').toLowerCase().trim().replace(/\s+/g, ' ');
const normalizePhone = (s: string) => (s || '').replace(/\D/g, '').replace(/^(0092|92|0)/, '');

/**
 * One highlighted series: a shared CNIC (the same person) is drawn in the accent.
 * The other link types share the ink colour and are told apart by dash pattern and label.
 */
const LINK_STYLE: Record<LinkType, { stroke: string; dash?: string; label: string }> = {
  cnic: { stroke: 'var(--color-accent)', label: 'Same CNIC' },
  phone: { stroke: 'var(--color-primary)', label: 'Phone' },
  email: { stroke: 'var(--color-primary)', dash: '7 4', label: 'Email' },
  address: { stroke: 'var(--color-primary)', dash: '2 4', label: 'Address' },
};
const LINK_NOUN: Record<LinkType, string> = { cnic: 'CNIC', phone: 'phone', email: 'email', address: 'address' };
const LINK_TYPES: LinkType[] = ['cnic', 'phone', 'email', 'address'];
const PANEL_CLASS = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]';

interface FamilyNetworkProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

const FamilyNetwork: React.FC<FamilyNetworkProps> = ({ cases, currentUser, onSelectCase }) => {
  const [seedCaseId, setSeedCaseId] = useState<string>('');
  const [search, setSearch] = useState('');

  const myCases = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? cases.filter(c => c.assignedOfficerId === currentUser.id)
      : cases;
  }, [cases, currentUser]);

  const filteredCaseList = useMemo(() => {
    if (!search) return myCases.slice(0, 200);
    const q = search.toLowerCase();
    return myCases.filter(c =>
      c.debtor.name.toLowerCase().includes(q) ||
      (c.debtor.cnic || '').toLowerCase().includes(q) ||
      c.loan.accountNumber.toLowerCase().includes(q),
    ).slice(0, 200);
  }, [myCases, search]);

  // ── Build graph from seed case ────────────────────────────────────────
  const graph = useMemo(() => {
    if (!seedCaseId) return { nodes: [] as Node[], edges: [] as Edge[], maxConnections: 0, totalLinkedBalance: 0 };

    const seed = cases.find(c => c.id === seedCaseId);
    if (!seed) return { nodes: [] as Node[], edges: [] as Edge[], maxConnections: 0, totalLinkedBalance: 0 };

    // BFS up to 2 hops to find related cases
    const visited = new Set<string>([seed.id]);
    const queue: { id: string; depth: number }[] = [{ id: seed.id, depth: 0 }];
    const edges: Edge[] = [];

    while (queue.length > 0) {
      const { id: currentId, depth } = queue.shift()!;
      if (depth >= 2) continue;
      const current = cases.find(c => c.id === currentId);
      if (!current) continue;

      // Find all related cases
      cases.forEach(other => {
        if (other.id === currentId || visited.has(other.id)) return;

        // Same CNIC
        if (current.debtor.cnic && other.debtor.cnic && normalize(current.debtor.cnic) === normalize(other.debtor.cnic)) {
          edges.push({ source: currentId, target: other.id, type: 'cnic', label: 'Same CNIC' });
          if (!visited.has(other.id)) { visited.add(other.id); queue.push({ id: other.id, depth: depth + 1 }); }
          return;
        }

        // Same phone
        const myPhones = (current.debtor.phones || []).map(normalizePhone).filter(p => p.length >= 8);
        const otherPhones = (other.debtor.phones || []).map(normalizePhone).filter(p => p.length >= 8);
        const sharedPhone = myPhones.find(p => otherPhones.includes(p));
        if (sharedPhone) {
          edges.push({ source: currentId, target: other.id, type: 'phone', label: `Phone: ${sharedPhone}` });
          if (!visited.has(other.id)) { visited.add(other.id); queue.push({ id: other.id, depth: depth + 1 }); }
          return;
        }

        // Same email
        const myEmails = (current.debtor.emails || []).map(normalize);
        const otherEmails = (other.debtor.emails || []).map(normalize);
        const sharedEmail = myEmails.find(e => otherEmails.includes(e) && e.includes('@'));
        if (sharedEmail) {
          edges.push({ source: currentId, target: other.id, type: 'email', label: `Email: ${sharedEmail}` });
          if (!visited.has(other.id)) { visited.add(other.id); queue.push({ id: other.id, depth: depth + 1 }); }
          return;
        }

        // Same address (long enough to avoid trivial)
        if (current.debtor.address && other.debtor.address && normalize(current.debtor.address) === normalize(other.debtor.address) && current.debtor.address.length >= 15) {
          edges.push({ source: currentId, target: other.id, type: 'address', label: 'Same address' });
          if (!visited.has(other.id)) { visited.add(other.id); queue.push({ id: other.id, depth: depth + 1 }); }
        }
      });
    }

    // Layout: seed in center, others around in concentric circles
    const ids = Array.from(visited);
    const W = 800, H = 500, cx = W / 2, cy = H / 2;
    const nodes: Node[] = ids.map(id => {
      if (id === seed.id) {
        return { id, case: cases.find(c => c.id === id)!, x: cx, y: cy };
      }
      const ringIdx = ids.indexOf(id) - 1;
      const total = ids.length - 1;
      const angle = (ringIdx / total) * Math.PI * 2;
      const radius = 180;
      return { id, case: cases.find(c => c.id === id)!, x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
    });

    const totalLinkedBalance = nodes.reduce((s, n) => s + n.case.loan.currentBalance, 0);
    const maxConnections = Math.max(0, ...ids.map(id => edges.filter(e => e.source === id || e.target === id).length));

    return { nodes, edges, maxConnections, totalLinkedBalance };
  }, [seedCaseId, cases]);

  const nodeMap = useMemo(() => new Map(graph.nodes.map(n => [n.id, n])), [graph.nodes]);

  const linkedCurrencies = new Set(graph.nodes.map(n => n.case.loan.currency));

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Tracing"
        title="Linked cases"
        meta="Cases that share a CNIC, phone, email or address with a case you pick, up to two links away. Exact matches on the case records, nothing inferred."
      />

      <div className="grid flex-1 grid-cols-1 gap-4 pt-5 lg:grid-cols-4">
        <section className={`${PANEL_CLASS} flex max-h-[calc(100vh-220px)] flex-col overflow-hidden`} aria-label="Cases">
          <div className="border-b border-[var(--color-border)] p-3">
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by name, CNIC or account"
              aria-label="Search cases"
              className="h-9 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-3 text-[13px] text-text-primary placeholder:text-text-tertiary"
            />
          </div>
          <div className="flex-1 divide-y divide-[var(--color-border)] overflow-y-auto">
            {filteredCaseList.length === 0 ? (
              <p className="p-4 text-[13px] text-text-secondary">No cases match.</p>
            ) : filteredCaseList.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSeedCaseId(c.id)}
                aria-pressed={seedCaseId === c.id}
                className={`w-full border-l-2 p-3 text-left hover:bg-[var(--color-bg-tertiary)] ${seedCaseId === c.id ? 'border-[var(--color-accent)] bg-[var(--color-bg-tertiary)]' : 'border-transparent'}`}
              >
                <p className="truncate text-[13px] font-medium text-text-primary">{c.debtor.name}</p>
                <p className="truncate text-[12px] text-text-tertiary">{c.loan.bank} · <span className="font-mono">{c.loan.accountNumber}</span></p>
                {c.debtor.cnic && <p className="truncate text-[12px] text-text-tertiary">CNIC <span className="font-mono">{c.debtor.cnic}</span></p>}
              </button>
            ))}
          </div>
        </section>

        <div className="space-y-3 lg:col-span-3">
          {!seedCaseId || graph.nodes.length === 0 ? (
            <div className={`${PANEL_CLASS} p-6`}>
              <p className="text-[13px] text-text-secondary">Pick a case to see the cases linked to it.</p>
            </div>
          ) : graph.nodes.length === 1 ? (
            <div className={`${PANEL_CLASS} p-6`}>
              <p className="text-[13px] text-text-secondary">No other case shares a CNIC, phone, email or address with this one.</p>
            </div>
          ) : (
            <>
              <div className={`${PANEL_CLASS} flex flex-wrap items-center justify-between gap-3 p-3`}>
                <p className="text-[13px] text-text-secondary">
                  <span className="font-mono text-text-primary">{graph.nodes.length}</span> cases
                  {' · '}
                  <span className="font-mono text-text-primary">{graph.edges.length}</span> links
                  {' · '}
                  {linkedCurrencies.size > 1 ? (
                    <span>balances are in {linkedCurrencies.size} currencies, so no combined total is shown</span>
                  ) : (
                    <span><span className="font-mono text-text-primary">{formatCurrency(graph.totalLinkedBalance, graph.nodes[0].case.loan.currency)}</span> combined balance</span>
                  )}
                </p>
                <ul className="flex flex-wrap items-center gap-3 text-[12px] text-text-tertiary">
                  {LINK_TYPES.map(type => (
                    <li key={type} className="flex items-center gap-1.5">
                      <svg width="20" height="4" aria-hidden="true">
                        <line x1="0" y1="2" x2="20" y2="2" strokeWidth={2} strokeDasharray={LINK_STYLE[type].dash} style={{ stroke: LINK_STYLE[type].stroke }} />
                      </svg>
                      {LINK_STYLE[type].label}
                    </li>
                  ))}
                </ul>
              </div>

              <div className={`${PANEL_CLASS} p-4`}>
                <svg viewBox="0 0 800 500" className="h-auto max-h-[600px] w-full" role="img" aria-label={`${graph.nodes.length} linked cases. The same cases are listed below.`}>
                  {graph.edges.map((e, i) => {
                    const s = nodeMap.get(e.source);
                    const t = nodeMap.get(e.target);
                    if (!s || !t) return null;
                    return (
                      <g key={i}>
                        <line x1={s.x} y1={s.y} x2={t.x} y2={t.y} strokeWidth={e.type === 'cnic' ? 2 : 1.5} strokeDasharray={LINK_STYLE[e.type].dash} style={{ stroke: LINK_STYLE[e.type].stroke }} />
                        <text
                          x={(s.x + t.x) / 2}
                          y={(s.y + t.y) / 2 - 4}
                          fontSize="10"
                          textAnchor="middle"
                          style={{ fill: 'var(--color-text-secondary)' }}
                        >
                          {e.label}
                        </text>
                      </g>
                    );
                  })}
                  {graph.nodes.map(n => {
                    const isSeed = n.id === seedCaseId;
                    const c = n.case;
                    return (
                      <g key={n.id} onClick={() => onSelectCase(n.id)} className="cursor-pointer">
                        <circle
                          cx={n.x}
                          cy={n.y}
                          r={isSeed ? 40 : 34}
                          strokeWidth={isSeed ? 2.5 : 1.5}
                          style={{ fill: 'var(--color-bg-secondary)', stroke: isSeed ? 'var(--color-accent)' : 'var(--color-primary)' }}
                        />
                        <text x={n.x} y={n.y - 4} fontSize="10" fontWeight="600" textAnchor="middle" style={{ fill: 'var(--color-text-primary)' }}>
                          {c.debtor.name.slice(0, 12)}
                        </text>
                        <text x={n.x} y={n.y + 8} fontSize="8" textAnchor="middle" style={{ fill: 'var(--color-text-secondary)' }}>
                          {c.loan.bank.slice(0, 14)}
                        </text>
                        <text x={n.x} y={n.y + 19} fontSize="8" textAnchor="middle" style={{ fill: 'var(--color-text-secondary)' }}>
                          {formatCurrency(c.loan.currentBalance, c.loan.currency)}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              <section className={`${PANEL_CLASS} overflow-hidden`} aria-labelledby="linked-cases-title">
                <h2 id="linked-cases-title" className="border-b border-[var(--color-border)] bg-[var(--color-bg-tertiary)] px-3 py-2 text-[12px] font-medium text-text-tertiary">
                  Linked cases ({graph.nodes.length})
                </h2>
                <div className="divide-y divide-[var(--color-border)]">
                  {graph.nodes.map(n => {
                    const isSeed = n.id === seedCaseId;
                    const linkTypes = Array.from(new Set(graph.edges.filter(e => e.target === n.id || e.source === n.id).map(e => e.type)));
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => onSelectCase(n.id)}
                        className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-[var(--color-bg-tertiary)]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-text-primary">{n.case.debtor.name}</p>
                          <p className="truncate text-[12px] text-text-tertiary">
                            {n.case.loan.bank} · <span className="font-mono">{n.case.loan.accountNumber}</span>
                            {' · '}
                            {isSeed ? 'Selected case' : `Linked by ${linkTypes.map(t => LINK_NOUN[t]).join(', ')}`}
                          </p>
                        </div>
                        <span className="flex-shrink-0 font-mono text-[13px] text-text-primary">{formatCurrency(n.case.loan.currentBalance, n.case.loan.currency)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default FamilyNetwork;
