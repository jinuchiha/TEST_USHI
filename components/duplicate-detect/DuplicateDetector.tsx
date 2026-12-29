import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { formatCurrency } from '../../utils';
import { PageHeader } from '../shared/PageHeader';
import { KpiCell, KPI_GRID_CLASS } from '../shared/KpiCell';

const FIELD = 'rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary';
const NAME_MATCH_LIMIT = 500;
const TYPE_LABEL: Record<LinkType, string> = {
  cnic: 'Same CNIC', phone: 'Same phone', email: 'Same email', address: 'Same address', name: 'Similar names', employer: 'Same employer',
};

/** A total only means something when every case is in the same currency. */
const sumIfOneCurrency = (cases: EnrichedCase[]): string | null => {
  if (cases.length === 0) return null;
  const currency = cases[0].loan.currency;
  if (cases.some(c => c.loan.currency !== currency)) return null;
  return formatCurrency(cases.reduce((sum, c) => sum + c.loan.currentBalance, 0), currency);
};

// ── Types ────────────────────────────────────────────────────────────────────
type LinkType = 'cnic' | 'phone' | 'email' | 'address' | 'name' | 'employer';

interface ConnectionGroup {
  key: string;
  type: LinkType;
  label: string;
  cases: EnrichedCase[];
  totalBalance: number;
  totalRecovered: number;
}

const normalize = (s: string) => (s || '').toLowerCase().trim().replace(/\s+/g, ' ').replace(/[^\w\s+@-]/g, '');
const normalizePhone = (s: string) => (s || '').replace(/\D/g, '').replace(/^(0092|92|0)/, '');

// Simple Levenshtein for fuzzy name match
function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const longer = a.length > b.length ? a : b;
  const shorter = a.length > b.length ? b : a;
  if (longer.length === 0) return 1;
  const editDistance = (() => {
    const costs: number[] = [];
    for (let i = 0; i <= longer.length; i++) {
      let lastValue = i;
      for (let j = 0; j <= shorter.length; j++) {
        if (i === 0) costs[j] = j;
        else if (j > 0) {
          let newValue = costs[j - 1];
          if (longer.charAt(i - 1) !== shorter.charAt(j - 1)) newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
          costs[j - 1] = lastValue;
          lastValue = newValue;
        }
      }
      if (i > 0) costs[shorter.length] = lastValue;
    }
    return costs[shorter.length];
  })();
  return (longer.length - editDistance) / longer.length;
}

interface DuplicateDetectorProps {
  cases: EnrichedCase[];
  currentUser: User;
  onSelectCase: (caseId: string) => void;
}

const DuplicateDetector: React.FC<DuplicateDetectorProps> = ({ cases, currentUser, onSelectCase }) => {
  const [filterType, setFilterType] = useState<'all' | LinkType>('all');
  const [minCases, setMinCases] = useState(2);
  const [search, setSearch] = useState('');

  const myCases = useMemo(() => {
    return currentUser.role === Role.OFFICER
      ? cases.filter(c => c.assignedOfficerId === currentUser.id)
      : cases;
  }, [cases, currentUser]);

  const groups = useMemo<ConnectionGroup[]>(() => {
    const result: ConnectionGroup[] = [];

    // ── CNIC duplicates (same person, multiple cases — highest signal) ────
    const byCnic = new Map<string, EnrichedCase[]>();
    myCases.forEach(c => {
      const k = normalize(c.debtor.cnic);
      if (!k || k.length < 5) return;
      if (!byCnic.has(k)) byCnic.set(k, []);
      byCnic.get(k)!.push(c);
    });
    byCnic.forEach((cs, k) => {
      if (cs.length >= 2) result.push({
        key: `cnic-${k}`, type: 'cnic',
        label: `Same CNIC: ${cs[0].debtor.cnic}`,
        cases: cs,
        totalBalance: cs.reduce((s, c) => s + c.loan.currentBalance, 0),
        totalRecovered: 0,
      });
    });

    // ── Phone overlap ─────────────────────────────────────────────────────
    const byPhone = new Map<string, EnrichedCase[]>();
    myCases.forEach(c => {
      (c.debtor.phones || []).forEach(p => {
        const k = normalizePhone(p);
        if (!k || k.length < 8) return;
        if (!byPhone.has(k)) byPhone.set(k, []);
        if (!byPhone.get(k)!.find(x => x.id === c.id)) byPhone.get(k)!.push(c);
      });
    });
    byPhone.forEach((cs, k) => {
      if (cs.length >= 2 && !result.some(r => cs.every(c => r.cases.find(x => x.id === c.id)))) {
        result.push({
          key: `phone-${k}`, type: 'phone',
          label: `Same phone: ${k}`,
          cases: cs,
          totalBalance: cs.reduce((s, c) => s + c.loan.currentBalance, 0),
          totalRecovered: 0,
        });
      }
    });

    // ── Email overlap ─────────────────────────────────────────────────────
    const byEmail = new Map<string, EnrichedCase[]>();
    myCases.forEach(c => {
      (c.debtor.emails || []).forEach(e => {
        const k = normalize(e);
        if (!k || !k.includes('@')) return;
        if (!byEmail.has(k)) byEmail.set(k, []);
        if (!byEmail.get(k)!.find(x => x.id === c.id)) byEmail.get(k)!.push(c);
      });
    });
    byEmail.forEach((cs, k) => {
      if (cs.length >= 2) result.push({
        key: `email-${k}`, type: 'email',
        label: `Same email: ${k}`,
        cases: cs,
        totalBalance: cs.reduce((s, c) => s + c.loan.currentBalance, 0),
        totalRecovered: 0,
      });
    });

    // ── Address overlap (exact normalized match, min 15 chars to avoid false hits) ─
    const byAddress = new Map<string, EnrichedCase[]>();
    myCases.forEach(c => {
      const k = normalize(c.debtor.address);
      if (!k || k.length < 15) return;
      if (!byAddress.has(k)) byAddress.set(k, []);
      byAddress.get(k)!.push(c);
    });
    byAddress.forEach((cs, k) => {
      if (cs.length >= 2) result.push({
        key: `address-${k.slice(0, 30)}`, type: 'address',
        label: `Same address: ${cs[0].debtor.address.slice(0, 60)}`,
        cases: cs,
        totalBalance: cs.reduce((s, c) => s + c.loan.currentBalance, 0),
        totalRecovered: 0,
      });
    });

    // ── Fuzzy name match (different CNIC/phone but similar name) ─────────
    // Limit comparison to avoid O(n²) explosion — only top 500 cases, only same bank
    const byBank = new Map<string, EnrichedCase[]>();
    myCases.slice(0, NAME_MATCH_LIMIT).forEach(c => {
      if (!byBank.has(c.loan.bank)) byBank.set(c.loan.bank, []);
      byBank.get(c.loan.bank)!.push(c);
    });
    const seenPairs = new Set<string>();
    byBank.forEach(bankCases => {
      for (let i = 0; i < bankCases.length; i++) {
        for (let j = i + 1; j < bankCases.length; j++) {
          const a = bankCases[i], b = bankCases[j];
          if (a.debtor.cnic && b.debtor.cnic && a.debtor.cnic === b.debtor.cnic) continue; // already in CNIC group
          const sim = similarity(normalize(a.debtor.name), normalize(b.debtor.name));
          if (sim > 0.85) {
            const pairKey = [a.id, b.id].sort().join('|');
            if (seenPairs.has(pairKey)) continue;
            seenPairs.add(pairKey);
            const existing = result.find(r => r.type === 'name' && r.cases.find(x => x.id === a.id));
            if (existing) {
              if (!existing.cases.find(x => x.id === b.id)) existing.cases.push(b);
              existing.totalBalance += b.loan.currentBalance;
            } else {
              result.push({
                key: `name-${a.id}-${b.id}`, type: 'name',
                label: `Similar names at ${a.loan.bank}: ${a.debtor.name} / ${b.debtor.name}`,
                cases: [a, b],
                totalBalance: a.loan.currentBalance + b.loan.currentBalance,
                totalRecovered: 0,
              });
            }
          }
        }
      }
    });

    return result.sort((a, b) => b.cases.length - a.cases.length || b.totalBalance - a.totalBalance);
  }, [myCases]);

  const filtered = useMemo(() => {
    return groups.filter(g => {
      if (filterType !== 'all' && g.type !== filterType) return false;
      if (g.cases.length < minCases) return false;
      if (search) {
        const q = search.toLowerCase();
        if (!g.label.toLowerCase().includes(q) &&
            !g.cases.some(c => c.debtor.name.toLowerCase().includes(q))) return false;
      }
      return true;
    });
  }, [groups, filterType, minCases, search]);

  const stats = useMemo(() => {
    const linkedCases = new Map<string, EnrichedCase>();
    groups.forEach(g => g.cases.forEach(c => linkedCases.set(c.id, c)));
    return {
      groups: groups.length,
      cnic: groups.filter(g => g.type === 'cnic').length,
      phone: groups.filter(g => g.type === 'phone').length,
      email: groups.filter(g => g.type === 'email').length,
      address: groups.filter(g => g.type === 'address').length,
      name: groups.filter(g => g.type === 'name').length,
      uniqueCasesInvolved: linkedCases.size,
      linkedBalance: sumIfOneCurrency([...linkedCases.values()]),
    };
  }, [groups]);

  const isFiltering = filterType !== 'all' || minCases > 2 || search !== '';

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        eyebrow="Cases"
        title="Connected debtors"
        meta={
          <>
            Cases that share a CNIC, phone, email or address, or have similar debtor names at the same bank. A match is a lead to check, not proof.
            {myCases.length > NAME_MATCH_LIMIT && ` Name matching covers the first ${NAME_MATCH_LIMIT} of ${myCases.length.toLocaleString()} cases.`}
          </>
        }
      >
        <div className={`${KPI_GRID_CLASS} mb-4 grid-cols-2 sm:grid-cols-4 lg:grid-cols-8`}>
          <KpiCell label="Groups" value={stats.groups} />
          <KpiCell label="Same CNIC" value={stats.cnic} />
          <KpiCell label="Same phone" value={stats.phone} />
          <KpiCell label="Same email" value={stats.email} />
          <KpiCell label="Same address" value={stats.address} />
          <KpiCell label="Similar names" value={stats.name} />
          <KpiCell label="Cases involved" value={stats.uniqueCasesInvolved} />
          <KpiCell
            label="Linked balance"
            value={stats.linkedBalance ?? '—'}
            sub={stats.uniqueCasesInvolved > 0 && !stats.linkedBalance ? 'Mixed currencies' : undefined}
          />
        </div>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 pt-5">
        <input aria-label="Search debtor or link" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search debtor or link" className={`${FIELD} min-w-[200px] flex-1`} />
        <select aria-label="Link type" value={filterType} onChange={e => setFilterType(e.target.value as 'all' | LinkType)} className={FIELD}>
          <option value="all">All types</option>
          <option value="cnic">Same CNIC</option>
          <option value="phone">Same phone</option>
          <option value="email">Same email</option>
          <option value="address">Same address</option>
          <option value="name">Similar names</option>
        </select>
        <select aria-label="Minimum cases per group" value={minCases} onChange={e => setMinCases(Number(e.target.value))} className={FIELD}>
          <option value={2}>2+ cases per group</option>
          <option value={3}>3+ cases per group</option>
          <option value={5}>5+ cases per group</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <p className="mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-12 text-center text-[13px] text-text-tertiary">
          {isFiltering ? 'No groups match these filters.' : 'No shared identifiers found in these cases.'}
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {filtered.slice(0, 50).map(g => (
            <div key={g.key} className="overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--color-bg-tertiary)] px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-text-primary">{g.label}</p>
                  <p className="text-[12px] text-text-tertiary">
                    {TYPE_LABEL[g.type]} · <span className="font-mono">{g.cases.length}</span> linked cases
                  </p>
                </div>
                <span className="font-mono text-[13px] text-text-primary">{sumIfOneCurrency(g.cases) ?? 'Mixed currencies'}</span>
              </div>
              <div className="divide-y divide-[var(--color-border)]">
                {g.cases.map(c => (
                  <button key={c.id} type="button" onClick={() => onSelectCase(c.id)} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[var(--color-bg-tertiary)]">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-text-primary">{c.debtor.name}</p>
                      <p className="truncate text-[12px] text-text-tertiary">{c.loan.bank} · <span className="font-mono">{c.loan.accountNumber}</span> · {c.crmStatus}/{c.subStatus || '—'}</p>
                    </div>
                    <span className="flex-shrink-0 font-mono text-[13px] text-text-primary">{formatCurrency(c.loan.currentBalance, c.loan.currency)}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
          {filtered.length > 50 && <p className="text-center text-[12px] text-text-tertiary">Showing 50 of {filtered.length} groups</p>}
        </div>
      )}
    </div>
  );
};

export default DuplicateDetector;
