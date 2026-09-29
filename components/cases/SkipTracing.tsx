import React, { useState, useEffect } from 'react';
import { EnrichedCase, User } from '../../types';
import { tracingApi } from '../../src/api/tracing.api';

interface SkipTracingProps {
  caseData: EnrichedCase;
  currentUser: User;
}

interface ContactRecord {
  id: string;
  type: 'phone' | 'email' | 'employer' | 'address' | 'social';
  value: string;
  label: string | null;
  status: string;
  source: string | null;
  createdAt: string;
}

// Legacy key: earlier builds stored locally generated (fabricated) trace results here.
// They are never displayed and are purged on load.
const LEGACY_STORAGE_KEY = (caseId: string) => `rv_skip_trace_${caseId}`;

const SkipTracing: React.FC<SkipTracingProps> = ({ caseData }) => {
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const debtor = caseData.debtor;

  useEffect(() => {
    try { localStorage.removeItem(LEGACY_STORAGE_KEY(caseData.id)); } catch { /* storage unavailable */ }
  }, [caseData.id]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    tracingApi.getContacts(debtor.id)
      .then(res => { if (!cancelled) setContacts(Array.isArray(res.data) ? res.data : []); })
      .catch(() => { if (!cancelled) setError('Could not load traced contacts from the server.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [debtor.id]);

  const sectionCard: React.CSSProperties = {
    background: 'var(--color-bg-secondary)', borderRadius: 12, padding: 16,
    border: '1px solid var(--color-border)', marginBottom: 14,
  };
  const sectionHead: React.CSSProperties = {
    fontSize: 13, fontWeight: 700, color: 'var(--color-text-primary)',
    marginBottom: 10, paddingBottom: 6, borderBottom: '1px solid var(--color-border)',
  };
  const rowStyle: React.CSSProperties = {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    padding: '8px 0', borderBottom: '1px solid var(--color-border)',
  };
  const muted: React.CSSProperties = { fontSize: 12, color: 'var(--color-text-tertiary)' };

  const onFile = [
    ...(debtor.phones || []).filter(Boolean).map(v => ({ kind: 'Phone', value: v })),
    ...(debtor.emails || []).filter(Boolean).map(v => ({ kind: 'Email', value: v })),
    ...(debtor.address ? [{ kind: 'Address', value: debtor.address }] : []),
  ];
  const history = [...(debtor.tracingHistory || [])].sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return (
    <div style={{ padding: 24 }}>
      <div style={{ maxWidth: 860, margin: '0 auto' }}>
        <div style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: 'var(--color-text-primary)', margin: 0 }}>Skip Tracing</h2>
          <p style={{ fontSize: 12, color: 'var(--color-text-tertiary)', margin: '4px 0 0' }}>
            Case: {caseData.loan.accountNumber} | Debtor: {debtor.name}
          </p>
          <p style={{ ...muted, margin: '8px 0 0', padding: '8px 12px', borderRadius: 8, background: 'var(--color-bg-tertiary)', border: '1px solid var(--color-border)' }}>
            No external bureau integration (AECB, MOHRE, RTA, ICA/GDRFA) is connected. Only data on file and contacts recorded by officers are shown below.
          </p>
        </div>

        <div style={sectionCard}>
          <div style={sectionHead}>Contact Details on File ({onFile.length})</div>
          {onFile.length === 0 ? (
            <p style={muted}>No contact details on file for this debtor.</p>
          ) : onFile.map((c, i) => (
            <div key={`${c.kind}_${i}`} style={rowStyle}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-primary)', fontFamily: c.kind === 'Phone' ? 'monospace' : undefined }}>{c.value}</span>
              <span style={muted}>{c.kind} | Source: case record</span>
            </div>
          ))}
        </div>

        <div style={sectionCard}>
          <div style={sectionHead}>Traced Contacts ({contacts.length})</div>
          {loading ? (
            <p style={muted}>Loading traced contacts...</p>
          ) : error ? (
            <p style={{ fontSize: 12, color: 'var(--color-danger)' }}>{error}</p>
          ) : contacts.length === 0 ? (
            <p style={muted}>No tracing results yet. Record contacts found through a real trace (bureau report, field visit, debtor-provided) and they will appear here.</p>
          ) : contacts.map(c => (
            <div key={c.id} style={rowStyle}>
              <div style={{ flex: 1 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-text-primary)' }}>{c.value}</span>
                <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)', marginTop: 2 }}>
                  {c.type}{c.label ? ` (${c.label})` : ''} | Source: {c.source || 'Not recorded'} | Added: {new Date(c.createdAt).toLocaleDateString()}
                </div>
              </div>
              <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: 'var(--color-bg-tertiary)', color: 'var(--color-text-secondary)', textTransform: 'uppercase' }}>
                {c.status.replace(/_/g, ' ')}
              </span>
            </div>
          ))}
        </div>

        <div style={sectionCard}>
          <div style={sectionHead}>Tracing Log ({history.length})</div>
          {history.length === 0 ? (
            <p style={muted}>No tracing notes logged for this debtor.</p>
          ) : history.map((h, i) => (
            <div key={`${h.timestamp}_${i}`} style={rowStyle}>
              <span style={{ fontSize: 13, color: 'var(--color-text-primary)', flex: 1 }}>{h.note}</span>
              <span style={muted}>{new Date(h.timestamp).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default SkipTracing;
