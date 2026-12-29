import React, { useState, useEffect, useMemo } from 'react';
import { useFeedback } from '../../../src/contexts/FeedbackContext';
import { apiClient } from '../../../src/api/client';
import { EnrichedCase, User } from '../../../types';
import { HeaderButton } from '../../shared/PageHeader';
import { TabBar, TabItem } from '../../shared/TabBar';

interface ContactSlot {
  id: string;
  category: 'ctd' | 'home' | 'mobile' | 'reference' | 'employer' | 'social' | 'email' | 'address';
  label: string;
  countryCode: string;
  number: string;
  fullValue: string;
  status: 'valid' | 'invalid' | 'switched_off' | 'rnr' | 'new_found' | 'unverified' | 'disconnected';
  source: string;
  attempts: number;
  lastAttempt: string | null;
  notes: string;
}

interface SkipTrace {
  id: string;
  type: string;
  siteName: string;
  url: string;
  documentFlag: boolean;
  notes: string;
  addedBy: string;
  addedAt: string;
}

interface ReferenceContact {
  id: string;
  name: string;
  countryCode: string;
  number: string;
  relation: string;
  status: string;
}

interface Props {
  caseData: EnrichedCase;
  currentUser: User;
  allCases?: EnrichedCase[];
}

type TracingTab = 'contacts' | 'skip' | 'ai';

const TONE_OK = 'bg-[var(--color-success-light)] text-[var(--color-success)]';
const TONE_BAD = 'bg-[var(--color-danger-light)] text-[var(--color-danger)]';
const TONE_WARN = 'bg-[var(--color-warning-light)] text-[var(--color-warning)]';
const TONE_NEUTRAL = 'bg-[var(--color-bg-tertiary)] text-text-secondary';
const STATUS_COLORS: Record<string, string> = {
  valid: TONE_OK,
  invalid: TONE_BAD,
  switched_off: TONE_WARN,
  rnr: TONE_WARN,
  new_found: TONE_NEUTRAL,
  unverified: TONE_NEUTRAL,
  disconnected: TONE_BAD,
};

const PHONE_CATEGORIES = ['ctd', 'home', 'mobile', 'reference'];
const FIELD = 'rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2 py-1 text-[12px] text-text-primary';
const QUIET_BTN = 'inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-elevated)] px-2.5 text-[12px] font-medium text-text-primary hover:bg-[var(--color-bg-tertiary)]';
const ROW_BTN = 'rounded-md border border-[var(--color-border)] px-1.5 py-0.5 text-[11px] font-medium text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary';
const CLOSE_BTN = 'text-[11px] text-text-tertiary hover:text-text-primary';
const FORM_BOX = 'space-y-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-2.5';
const BOX = 'rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-2.5';
const BOX_TITLE = 'text-[12px] font-semibold text-text-primary';
const GROUP_TITLE = 'mb-1 text-[12px] font-medium text-text-tertiary';
const EMPTY_TEXT = 'py-4 text-center text-[12px] text-text-tertiary';
const TH_CLASS = 'bg-[var(--color-bg-tertiary)] px-2 py-1.5 text-left text-[12px] font-medium text-text-tertiary';
const UNSAVED_NOTE = 'rounded-sm border-l-2 border-[var(--color-warning)] bg-[var(--color-warning-light)] px-2 py-1.5 text-[11px] text-[var(--color-warning)]';

const TracingPanel: React.FC<Props> = ({ caseData, currentUser, allCases = [] }) => {
  const { showToast } = useFeedback();
  const [activeTab, setActiveTab] = useState<TracingTab>('contacts');
  const [searchResult, setSearchResult] = useState<{ tool: string; result: string; matches: number } | null>(null);
  const [dedupResults, setDedupResults] = useState<EnrichedCase[] | null>(null);
  const [socialDorks, setSocialDorks] = useState<{ label: string; url: string }[] | null>(null);
  const [contacts, setContacts] = useState<ContactSlot[]>([]);
  const [references, setReferences] = useState<ReferenceContact[]>([]);
  const [skipTraces, setSkipTraces] = useState<SkipTrace[]>([]);
  const [showAddContact, setShowAddContact] = useState(false);
  const [showAddSkip, setShowAddSkip] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<string[]>([]);
  const [newContact, setNewContact] = useState({ category: 'mobile', countryCode: '', number: '', label: '', source: 'Manual' });
  const [newSkip, setNewSkip] = useState({ type: 'Social Media', siteName: '', url: '', notes: '' });
  const [newRef, setNewRef] = useState({ name: '', countryCode: '', number: '', relation: '' });
  const [showAddRef, setShowAddRef] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    apiClient.get<any>(`/api/tracing/contacts/${caseData.debtorId}`).then(r => {
      if (!isCurrent) return;
      const data = (r.data || []).map((c: any) => ({
        ...c, category: c.type || 'mobile', countryCode: '', number: c.value, fullValue: c.value, attempts: c.attemptCount || 0, lastAttempt: c.lastAttemptAt, notes: c.notes || '',
      }));
      setContacts(data);
    }).catch(() => {
      if (!isCurrent) return;
      // Server contacts unavailable: fall back to what is on the case record, and say so.
      loadContactsFromCase();
      showToast('Saved contacts could not be loaded. Showing the case record only.', 'error');
    });
    generateAiSuggestions();
    return () => { isCurrent = false; };
  }, [caseData.id]);

  const loadContactsFromCase = () => {
    // Offline: only contact details actually on the case record. No invented numbers,
    // attempt counts, verification statuses, references or skip traces.
    const c: ContactSlot[] = [];
    // Mobile
    caseData.debtor.phones?.forEach((p, i) => c.push({ id: `mob${i}`, category: 'mobile', label: `Mobile ${i+1}`, countryCode: '', number: p, fullValue: p, status: 'unverified', source: 'Case record', attempts: 0, lastAttempt: null, notes: '' }));
    // Emails
    caseData.debtor.emails?.forEach((e, i) => c.push({ id: `em${i}`, category: 'email', label: 'Email', countryCode: '', number: e, fullValue: e, status: 'unverified', source: 'Case record', attempts: 0, lastAttempt: null, notes: '' }));
    // Address
    if (caseData.debtor.address) c.push({ id: 'addr1', category: 'address', label: 'Address', countryCode: '', number: caseData.debtor.address, fullValue: caseData.debtor.address, status: 'unverified', source: 'Case record', attempts: 0, lastAttempt: null, notes: '' });

    setContacts(c);
    setReferences([]);
    setSkipTraces([]);
  };

  const generateAiSuggestions = () => {
    const s: string[] = [];
    if (caseData.contactStatus === 'Non Contact') s.push('Try alternate country codes — debtor may have a Pakistan number active');
    if (caseData.debtor.phones?.length === 1) s.push('Only 1 phone number on file. Run social media trace to find alternate contacts');
    s.push('General guidance (not case-specific data): evening calls often reach salaried debtors after work hours');
    if (caseData.crmStatus === 'NCC') s.push('Non-contactable case — consider employer tracing via MOL records');
    s.push('Search LinkedIn/Facebook for debtor name to find updated contact info');
    setAiSuggestions(s);
  };

  const handleAddContact = () => {
    // The country code only belongs in front of phone numbers, never emails, links or addresses.
    const countryCode = PHONE_CATEGORIES.includes(newContact.category) ? newContact.countryCode : '';
    const full = countryCode + newContact.number;
    const c: ContactSlot = { id: `new-${Date.now()}`, category: newContact.category as ContactSlot['category'], label: newContact.label || `${newContact.category} ${contacts.filter(x => x.category === newContact.category).length + 1}`, countryCode, number: newContact.number, fullValue: full, status: 'unverified', source: newContact.source, attempts: 0, lastAttempt: null, notes: '' };
    setContacts(prev => [...prev, c]);
    apiClient.post('/api/tracing/contacts', { debtorId: caseData.debtorId, caseId: caseData.id, type: newContact.category, value: full, label: newContact.label, source: newContact.source }).catch(() => {
      setContacts(prev => prev.filter(x => x.id !== c.id));
      showToast('The contact was not saved. Try again.', 'error');
    });
    setNewContact({ category: 'mobile', countryCode: '', number: '', label: '', source: 'Manual' });
    setShowAddContact(false);
  };

  const handleAddRef = () => {
    setReferences(prev => [...prev, { id: `ref-${Date.now()}`, ...newRef, status: 'unverified' }]);
    setNewRef({ name: '', countryCode: '', number: '', relation: '' });
    setShowAddRef(false);
  };

  const handleAddSkipTrace = () => {
    setSkipTraces(prev => [...prev, { id: `sk-${Date.now()}`, ...newSkip, documentFlag: false, addedBy: currentUser.name, addedAt: new Date().toISOString().split('T')[0] }]);
    setNewSkip({ type: 'Social Media', siteName: '', url: '', notes: '' });
    setShowAddSkip(false);
  };

  const updateContactStatus = (id: string, status: ContactSlot['status']) => {
    setContacts(prev => prev.map(c => c.id === id ? { ...c, status } : c));
    apiClient.patch(`/api/tracing/contacts/${id}/status`, { status }).catch(() => {
      showToast('The contact status was not saved.', 'error');
    });
  };

  const logAttempt = (id: string, success: boolean) => {
    setContacts(prev => prev.map(c => c.id === id ? { ...c, attempts: c.attempts + 1, lastAttempt: new Date().toISOString() } : c));
    apiClient.post(`/api/tracing/contacts/${id}/attempt`, { success }).catch(() => {
      showToast('The call attempt was not recorded.', 'error');
    });
  };

  const getLink = (cat: string, val: string) => {
    if (PHONE_CATEGORIES.includes(cat)) return `tel:+${val.replace(/[^0-9]/g, '')}`;
    if (cat === 'email') return `mailto:${val}`;
    if (cat === 'social') return val.startsWith('http') ? val : `https://${val}`;
    return null;
  };

  const grouped = useMemo(() => {
    const g: Record<string, ContactSlot[]> = {};
    contacts.forEach(c => { (g[c.category] = g[c.category] || []).push(c); });
    return g;
  }, [contacts]);

  const categoryLabels: Record<string, string> = { ctd: 'CTD numbers', home: 'Home numbers', mobile: 'Mobile numbers', email: 'Email addresses', employer: 'Employer info', social: 'Social media', address: 'Addresses' };

  const tabs: TabItem<TracingTab>[] = [
    { id: 'contacts', label: 'Contacts', count: contacts.length },
    { id: 'skip', label: 'Skip trace log', count: skipTraces.length },
    { id: 'ai', label: 'Search tools' },
  ];

  const searchTools: { label: string; desc: string; action: () => void }[] = [
    { label: 'Linked cases', desc: 'Same name, ID or phone in this CRM', action: () => {
      const { name, eid, passport, cnic, phones } = caseData.debtor;
      const matches = allCases.filter(c =>
        c.id !== caseData.id && (
          (name && c.debtor.name === name) ||
          (eid && c.debtor.eid === eid) ||
          (passport && c.debtor.passport === passport) ||
          (cnic && c.debtor.cnic === cnic) ||
          phones?.some(p => c.debtor.phones?.includes(p))
        )
      );
      setDedupResults(matches);
      setSocialDorks(null);
      setSearchResult(null);
    }},
    { label: 'Passport', desc: 'Other cases with this passport', action: () => {
      const pp = caseData.debtor.passport;
      if (!pp) { setSearchResult({ tool: 'Passport search', result: 'No passport number on file', matches: 0 }); return; }
      const found = allCases.filter(c => c.id !== caseData.id && c.debtor.passport === pp).length;
      setSearchResult({ tool: 'Passport search', result: found > 0 ? `Passport ${pp} is on ${found} other case(s)` : `No other cases found for passport ${pp}`, matches: found });
    }},
    { label: 'Phone', desc: 'Other cases with the first phone', action: () => {
      const phone = caseData.debtor.phones?.[0];
      if (!phone) { setSearchResult({ tool: 'Phone search', result: 'No phone number to search', matches: 0 }); return; }
      const found = allCases.filter(c => c.id !== caseData.id && c.debtor.phones?.some(p => p === phone)).length;
      setSearchResult({ tool: 'Phone search', result: found > 0 ? `Phone ${phone} is on ${found} other case(s)` : `Phone ${phone} is not on any other case`, matches: found });
    }},
    { label: 'MOL flag', desc: 'Reads the case sub-status only', action: () => {
      const molActive = caseData.subStatus?.includes('MOL-A') || caseData.subStatus?.includes('MOL Active');
      setSearchResult({ tool: 'MOL flag', result: molActive ? 'Case sub-status marks MOL as active (not a live MOL registry lookup)' : 'No MOL-active flag on case sub-status (not a live MOL registry lookup)', matches: molActive ? 1 : 0 });
    }},
    { label: 'Web searches', desc: 'Builds Google searches to open', action: () => {
      const { name, phones, emails, eid, passport, cnic } = caseData.debtor;
      const dorks: { label: string; url: string }[] = [];
      const q = (query: string) => `https://www.google.com/search?q=${encodeURIComponent(query)}`;
      const empContacts = contacts.filter(c => c.category === 'employer');
      if (name) {
        dorks.push({ label: `LinkedIn: ${name}`, url: q(`"${name}" site:linkedin.com`) });
        dorks.push({ label: `Facebook: ${name}`, url: q(`"${name}" site:facebook.com`) });
        dorks.push({ label: `Instagram: ${name}`, url: q(`"${name}" site:instagram.com`) });
        dorks.push({ label: `TikTok: ${name}`, url: q(`"${name}" site:tiktok.com`) });
        dorks.push({ label: `Web mentions: ${name}`, url: q(`"${name}" Dubai OR UAE`) });
      }
      phones?.forEach(p => dorks.push({ label: `Phone: ${p}`, url: q(`"${p}"`) }));
      emails?.forEach(e => dorks.push({ label: `Email: ${e}`, url: q(`"${e}"`) }));
      if (eid) dorks.push({ label: `Emirates ID: ${eid}`, url: q(`"${eid}"`) });
      if (passport) dorks.push({ label: `Passport: ${passport}`, url: q(`"${passport}"`) });
      if (cnic) dorks.push({ label: `CNIC: ${cnic}`, url: q(`"${cnic}"`) });
      empContacts.forEach(ec => dorks.push({ label: `Employer: ${ec.fullValue}`, url: q(`"${name || ''}" "${ec.fullValue}"`) }));
      setSocialDorks(dorks);
      setDedupResults(null);
      setSearchResult(null);
    }},
    { label: 'Other banks', desc: 'Same name or Emirates ID in this CRM', action: () => {
      const banks = new Set(allCases.filter(c => c.debtor.name === caseData.debtor.name || (!!caseData.debtor.eid && c.debtor.eid === caseData.debtor.eid)).map(c => c.loan?.bank).filter(Boolean));
      setSearchResult({ tool: 'Other banks', result: banks.size > 1 ? `Cases in this CRM with ${banks.size} banks: ${Array.from(banks).join(', ')}` : 'No case with another bank found in this CRM', matches: 0 });
    }},
  ];

  return (
    <div className="space-y-3">
      <h3 className="text-[13px] font-semibold text-text-primary">Tracing tools</h3>

      <div className="border-b border-[var(--color-border)]">
        <TabBar<TracingTab> tabs={tabs} active={activeTab} onChange={setActiveTab} label="Tracing sections" />
      </div>

      {activeTab === 'contacts' && (
        <div className="space-y-3">
          <button type="button" onClick={() => setShowAddContact(!showAddContact)} className={`${QUIET_BTN} w-full justify-center`}>Add contact</button>

          {showAddContact && (
            <div className={FORM_BOX}>
              <div className="grid grid-cols-3 gap-1.5">
                <select aria-label="Contact type" value={newContact.category} onChange={e => setNewContact(p => ({ ...p, category: e.target.value }))} className={FIELD}>
                  <option value="ctd">CTD</option><option value="home">Home</option><option value="mobile">Mobile</option><option value="email">Email</option><option value="employer">Employer</option><option value="social">Social</option><option value="address">Address</option>
                </select>
                <input aria-label="Country code" value={newContact.countryCode} onChange={e => setNewContact(p => ({ ...p, countryCode: e.target.value }))} placeholder="Country code" disabled={!PHONE_CATEGORIES.includes(newContact.category)} className={`${FIELD} font-mono disabled:opacity-50`} />
                <input aria-label="Number or value" value={newContact.number} onChange={e => setNewContact(p => ({ ...p, number: e.target.value }))} placeholder="Number or value" className={`${FIELD} font-mono`} />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <select aria-label="Source" value={newContact.source} onChange={e => setNewContact(p => ({ ...p, source: e.target.value }))} className={FIELD}>
                  <option>Manual</option><option>Bank Data</option><option>Debtor</option><option>Third Party</option><option>Credit Bureau</option><option>Social Media</option><option>MOL Records</option><option>Employer</option>
                </select>
                <HeaderButton primary onClick={handleAddContact} className="!h-8 justify-center">Save</HeaderButton>
              </div>
            </div>
          )}

          {contacts.length === 0 && <p className={EMPTY_TEXT}>No contacts on this case.</p>}

          {Object.entries(grouped).map(([cat, items]) => (
            <div key={cat}>
              <h5 className={GROUP_TITLE}>{categoryLabels[cat] || cat} (<span className="font-mono">{items.length}</span>)</h5>
              <div className="divide-y divide-[var(--color-border)] rounded-md border border-[var(--color-border)]">
                {items.map(c => {
                  const link = getLink(c.category, c.fullValue);
                  const isDead = c.status === 'invalid' || c.status === 'disconnected';
                  const isPhone = PHONE_CATEGORIES.includes(c.category);
                  return (
                    <div key={c.id} className="flex flex-wrap items-center gap-2 px-2 py-1.5 text-[12px]">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="w-16 flex-shrink-0 text-text-tertiary">{c.label}</span>
                          {c.countryCode && <span className="font-mono text-text-tertiary">{c.countryCode}</span>}
                          {link ? (
                            <a href={link} target={c.category === 'social' ? '_blank' : undefined} rel="noopener noreferrer" className={`font-mono font-medium text-text-primary hover:underline ${isDead ? 'line-through' : ''}`}>{c.number}</a>
                          ) : (
                            <span className="font-mono text-text-primary">{c.number}</span>
                          )}
                          <span className={`rounded-sm px-1 text-[11px] font-medium ${STATUS_COLORS[c.status] || STATUS_COLORS.unverified}`}>{c.status.replace('_', ' ')}</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-text-tertiary">
                          <span>via {c.source}</span>
                          <span><span className="font-mono">{c.attempts}</span> attempts</span>
                          {c.lastAttempt && <span>last <span className="font-mono">{c.lastAttempt.split('T')[0]}</span></span>}
                        </div>
                      </div>
                      <div className="flex flex-shrink-0 items-center gap-1">
                        {isPhone && (
                          <a href={`https://wa.me/${c.fullValue.replace(/[^0-9]/g, '')}`} target="_blank" rel="noopener noreferrer" className={ROW_BTN}>WhatsApp</a>
                        )}
                        <button type="button" onClick={() => logAttempt(c.id, true)} className={ROW_BTN} title="Log a successful attempt">Reached</button>
                        <button type="button" onClick={() => logAttempt(c.id, false)} className={ROW_BTN} title="Log a failed attempt">Not reached</button>
                        <select aria-label={`Status of ${c.label}`} value={c.status} onChange={e => updateContactStatus(c.id, e.target.value as ContactSlot['status'])} className={`${FIELD} !px-1 !py-0.5 !text-[11px]`}>
                          <option value="valid">Valid</option><option value="invalid">Invalid</option><option value="switched_off">Switched off</option><option value="rnr">RNR</option><option value="disconnected">Disconnected</option><option value="new_found">New found</option><option value="unverified">Unverified</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          <div>
            <p role="note" className={UNSAVED_NOTE}>
              Not saved to the server yet. Entries here are lost when you leave this case.
            </p>
            <div className="mb-1 mt-2 flex items-center justify-between">
              <h5 className={GROUP_TITLE}>Reference contacts (<span className="font-mono">{references.length}</span>)</h5>
              <button type="button" onClick={() => setShowAddRef(!showAddRef)} className="text-[12px] font-medium text-text-secondary hover:text-text-primary hover:underline">Add</button>
            </div>
            {showAddRef && (
              <div className={`${FORM_BOX} mb-2 grid grid-cols-2 gap-1.5 space-y-0 sm:grid-cols-5`}>
                <input aria-label="Reference name" value={newRef.name} onChange={e => setNewRef(p => ({ ...p, name: e.target.value }))} placeholder="Name" className={FIELD} />
                <input aria-label="Country code" value={newRef.countryCode} onChange={e => setNewRef(p => ({ ...p, countryCode: e.target.value }))} placeholder="Country code" className={`${FIELD} font-mono`} />
                <input aria-label="Reference number" value={newRef.number} onChange={e => setNewRef(p => ({ ...p, number: e.target.value }))} placeholder="Number" className={`${FIELD} font-mono`} />
                <input aria-label="Relation" value={newRef.relation} onChange={e => setNewRef(p => ({ ...p, relation: e.target.value }))} placeholder="Relation" className={FIELD} />
                <HeaderButton primary onClick={handleAddRef} className="!h-8 justify-center">Add</HeaderButton>
              </div>
            )}
            {references.map(r => (
              <div key={r.id} className="flex items-center gap-2 border-b border-[var(--color-border)] py-1.5 text-[12px]">
                <span className="w-24 font-medium text-text-primary">{r.name}</span>
                <a href={`tel:+${r.countryCode}${r.number}`} className="font-mono text-text-primary hover:underline">{r.countryCode}{r.number}</a>
                <span className="text-text-tertiary">({r.relation})</span>
                <a href={`https://wa.me/${r.countryCode}${r.number}`} target="_blank" rel="noopener noreferrer" className={`${ROW_BTN} ml-auto`}>WhatsApp</a>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'skip' && (
        <div className="space-y-2">
          <p role="note" className={UNSAVED_NOTE}>
            Not saved to the server yet. Entries here are lost when you leave this case.
          </p>
          <button type="button" onClick={() => setShowAddSkip(!showAddSkip)} className={`${QUIET_BTN} w-full justify-center`}>Add skip trace entry</button>
          {showAddSkip && (
            <div className={FORM_BOX}>
              <select aria-label="Source type" value={newSkip.type} onChange={e => setNewSkip(p => ({ ...p, type: e.target.value }))} className={`${FIELD} w-full`}>
                <option>Social Media</option><option>LinkedIn</option><option>Facebook</option><option>Instagram</option><option>Twitter/X</option><option>TikTok</option><option>WhatsApp Group</option><option>Phone Directory</option><option>Credit Bureau</option><option>MOL Portal</option><option>EID Lookup</option><option>Employer Database</option><option>Untraced</option><option>Other</option>
              </select>
              <input aria-label="Site or platform name" value={newSkip.siteName} onChange={e => setNewSkip(p => ({ ...p, siteName: e.target.value }))} placeholder="Site or platform name" className={`${FIELD} w-full`} />
              <input aria-label="URL or profile link" value={newSkip.url} onChange={e => setNewSkip(p => ({ ...p, url: e.target.value }))} placeholder="URL or profile link" className={`${FIELD} w-full`} />
              <textarea aria-label="Notes" value={newSkip.notes} onChange={e => setNewSkip(p => ({ ...p, notes: e.target.value }))} placeholder="Notes" rows={2} className={`${FIELD} w-full`} />
              <HeaderButton primary onClick={handleAddSkipTrace} className="!h-8 w-full justify-center">Add entry</HeaderButton>
            </div>
          )}
          <table className="w-full text-[12px]">
            <thead>
              <tr>
                {['Type', 'Site', 'By'].map(h => <th key={h} className={TH_CLASS}>{h}</th>)}
                <th className={TH_CLASS}><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-border)]">
              {skipTraces.map(s => (
                <tr key={s.id}>
                  <td className="px-2 py-1.5 text-text-primary">{s.notes || s.type}</td>
                  <td className="px-2 py-1.5">{s.url ? <a href={s.url.startsWith('http') ? s.url : `https://${s.url}`} target="_blank" rel="noopener noreferrer" className="text-text-primary underline">{s.siteName || s.url}</a> : s.siteName || '—'}</td>
                  <td className="px-2 py-1.5 text-text-tertiary">{s.addedBy}</td>
                  <td className="px-2 py-1.5 text-right">
                    <button type="button" onClick={() => setSkipTraces(prev => prev.filter(x => x.id !== s.id))} className="text-[12px] text-[var(--color-danger)] hover:underline">Remove</button>
                  </td>
                </tr>
              ))}
              {skipTraces.length === 0 && <tr><td colSpan={4} className={EMPTY_TEXT}>No skip trace entries.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'ai' && (
        <div className="space-y-3">
          <div className={BOX}>
            <h4 className={BOX_TITLE}>General tracing suggestions</h4>
            <p className="mb-1.5 text-[11px] text-text-tertiary">Fixed rules based on this case&apos;s status and phone count. Not generated by a model.</p>
            <ul className="list-disc space-y-1 pl-4 text-[12px] text-text-secondary">
              {aiSuggestions.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          </div>

          <div className={BOX}>
            <h4 className={BOX_TITLE}>Search tools</h4>
            {searchResult && (
              <div className="mb-2 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-2 text-[12px]">
                <div className="mb-0.5 flex items-center justify-between">
                  <span className="font-medium text-text-primary">{searchResult.tool}</span>
                  <button type="button" aria-label="Dismiss result" onClick={() => setSearchResult(null)} className={CLOSE_BTN}>Close</button>
                </div>
                <p className="text-text-secondary">{searchResult.result}</p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              {searchTools.map(tool => (
                <button key={tool.label} type="button" onClick={tool.action} className="rounded-md border border-[var(--color-border)] p-2 text-left hover:bg-[var(--color-bg-tertiary)]">
                  <div className="text-[12px] font-medium text-text-primary">{tool.label}</div>
                  <div className="text-[11px] text-text-tertiary">{tool.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {dedupResults !== null && (
            <div className={BOX}>
              <div className="mb-2 flex items-center justify-between">
                <span className={BOX_TITLE}>Linked cases (<span className="font-mono">{dedupResults.length}</span>)</span>
                <button type="button" aria-label="Dismiss linked cases" onClick={() => setDedupResults(null)} className={CLOSE_BTN}>Close</button>
              </div>
              {dedupResults.length === 0 ? (
                <p className={EMPTY_TEXT}>No linked cases found in this CRM.</p>
              ) : (
                <div className="divide-y divide-[var(--color-border)]">
                  {dedupResults.map(c => {
                    const matchReasons = [
                      caseData.debtor.name && c.debtor.name === caseData.debtor.name && 'Name',
                      caseData.debtor.eid && c.debtor.eid === caseData.debtor.eid && 'EID',
                      caseData.debtor.passport && c.debtor.passport === caseData.debtor.passport && 'Passport',
                      caseData.debtor.cnic && c.debtor.cnic === caseData.debtor.cnic && 'CNIC',
                      caseData.debtor.phones?.some(p => c.debtor.phones?.includes(p)) && 'Phone',
                    ].filter(Boolean) as string[];
                    return (
                      <button
                        key={c.id}
                        type="button"
                        title="Opens in a new tab"
                        onClick={() => window.open(`${window.location.origin}${window.location.pathname}?caseId=${c.id}`, '_blank')}
                        className="w-full px-1 py-1.5 text-left hover:bg-[var(--color-bg-tertiary)]"
                      >
                        <div className="flex items-center justify-between gap-2 text-[12px]">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="font-mono font-medium text-text-primary">{c.loan?.accountNumber}</span>
                            <span className="truncate text-text-secondary">{c.debtor.name}</span>
                          </div>
                          <span className="flex-shrink-0 text-[11px] text-text-tertiary">{c.crmStatus} · {c.loan?.bank}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-text-tertiary">Matched by {matchReasons.join(', ')}</div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {socialDorks !== null && (
            <div className={BOX}>
              <div className="mb-2 flex items-center justify-between">
                <span className={BOX_TITLE}>Web searches (<span className="font-mono">{socialDorks.length}</span>)</span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => socialDorks.forEach(d => window.open(d.url, '_blank'))} className={ROW_BTN}>Open all</button>
                  <button type="button" aria-label="Dismiss web searches" onClick={() => setSocialDorks(null)} className={CLOSE_BTN}>Close</button>
                </div>
              </div>
              <div className="max-h-56 divide-y divide-[var(--color-border)] overflow-y-auto">
                {socialDorks.map((d, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 py-1">
                    <span className="truncate text-[12px] text-text-secondary">{d.label}</span>
                    <button type="button" onClick={() => window.open(d.url, '_blank')} className={`${ROW_BTN} flex-shrink-0`}>Open</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className={BOX}>
            <h4 className={BOX_TITLE}>Identifiers on file</h4>
            <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 text-[12px]">
              <dt className="text-text-tertiary">Bucket</dt><dd className="font-mono text-text-primary">{caseData.loan?.bucket || '—'}</dd>
              <dt className="text-text-tertiary">Passport</dt><dd className="font-mono text-text-primary">{caseData.debtor.passport || '—'}</dd>
              <dt className="text-text-tertiary">Emirates ID</dt><dd className="font-mono text-text-primary">{caseData.debtor.eid || '—'}</dd>
              <dt className="text-text-tertiary">CNIC</dt><dd className="font-mono text-text-primary">{caseData.debtor.cnic || '—'}</dd>
              <dt className="text-text-tertiary">Date of birth</dt><dd className="font-mono text-text-primary">{caseData.debtor.dob || '—'}</dd>
            </dl>
          </div>
        </div>
      )}
    </div>
  );
};

export default TracingPanel;
