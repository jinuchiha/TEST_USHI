import React, { useState, useEffect, useRef, useCallback } from 'react';
import { User } from '../../types';
import { HeaderButton } from '../shared/PageHeader';

interface CaseDocument {
  id: string;
  name: string;
  type: string;
  dataUrl: string;
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: string;
  category: DocCategory;
}

type DocCategory = 'ID Document' | 'Settlement Letter' | 'Payment Receipt' | 'Legal Notice' | 'Authority Letter' | 'Other';

const CATEGORIES: DocCategory[] = ['ID Document', 'Settlement Letter', 'Payment Receipt', 'Legal Notice', 'Authority Letter', 'Other'];
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.gif,.bmp,.doc,.docx';
const MAX_SIZE = 5 * 1024 * 1024;

interface DocumentAttachmentsProps {
  caseId: string;
  debtorName: string;
  currentUser: User;
}

const getStorageKey = (caseId: string) => `rv_case_docs_${caseId}`;

const fileKind = (type: string) => {
  if (type.includes('pdf')) return 'PDF';
  if (type.startsWith('image/')) return 'IMG';
  return 'DOC';
};

const FIELD = 'rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary';
const ROW_BTN = 'rounded-md border border-[var(--color-border)] px-2 py-1 text-[12px] font-medium text-text-secondary hover:bg-[var(--color-bg-tertiary)] hover:text-text-primary';
const ROW_BTN_DANGER = 'rounded-md border border-[var(--color-border)] px-2 py-1 text-[12px] font-medium text-[var(--color-danger)] hover:bg-[var(--color-danger-light)]';

const truncate = (str: string, max = 28) => str.length > max ? str.slice(0, max) + '...' : str;

const DocumentAttachments: React.FC<DocumentAttachmentsProps> = ({ caseId, debtorName, currentUser }) => {
  const [docs, setDocs] = useState<CaseDocument[]>([]);
  const [filterCat, setFilterCat] = useState<DocCategory | 'All'>('All');
  const [uploadCat, setUploadCat] = useState<DocCategory>('Other');
  const [error, setError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadDocs = useCallback(() => {
    try {
      const raw = localStorage.getItem(getStorageKey(caseId));
      setDocs(raw ? JSON.parse(raw) : []);
    } catch { setDocs([]); }
  }, [caseId]);

  useEffect(() => { loadDocs(); }, [loadDocs]);

  const saveDocs = (updated: CaseDocument[]) => {
    try {
      localStorage.setItem(getStorageKey(caseId), JSON.stringify(updated));
      setDocs(updated);
    } catch {
      setError('Could not save. Browser storage is full or unavailable.');
    }
  };

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_SIZE) { setError('File exceeds the 5 MB limit.'); e.target.value = ''; return; }

    const reader = new FileReader();
    reader.onload = () => {
      const newDoc: CaseDocument = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        name: file.name,
        type: file.type,
        dataUrl: reader.result as string,
        uploadedBy: currentUser.id,
        uploadedByName: currentUser.name,
        uploadedAt: new Date().toISOString(),
        category: uploadCat,
      };
      saveDocs([newDoc, ...docs]);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDelete = (id: string) => {
    saveDocs(docs.filter(d => d.id !== id));
    setConfirmDeleteId(null);
  };

  const handleDownload = (doc: CaseDocument) => {
    const a = document.createElement('a');
    a.href = doc.dataUrl;
    a.download = doc.name;
    a.click();
  };

  const filtered = filterCat === 'All' ? docs : docs.filter(d => d.category === filterCat);

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-4">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h4 className="text-[13px] font-semibold text-text-primary">Documents: {debtorName}</h4>
        <span className="text-[12px] text-text-tertiary">
          <span className="font-mono text-text-primary">{docs.length}</span> file{docs.length !== 1 ? 's' : ''}
        </span>
      </div>
      <p className="mb-3 text-[12px] text-[var(--color-warning)]">
        Saved in this browser only. Not shared with your team and lost if browser data is cleared.
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="Category for the next upload"
          value={uploadCat}
          onChange={e => setUploadCat(e.target.value as DocCategory)}
          className={FIELD}
        >
          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <HeaderButton primary onClick={() => fileRef.current?.click()}>Upload</HeaderButton>
        <input ref={fileRef} type="file" accept={ACCEPT} onChange={handleUpload} className="hidden" />
      </div>

      {error && (
        <div role="alert" className="mb-3 rounded-md bg-[var(--color-danger-light)] px-3 py-1.5 text-[12px] text-[var(--color-danger)]">
          {error}
        </div>
      )}

      {docs.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {(['All', ...CATEGORIES] as const).map(cat => (
            <button
              key={cat}
              type="button"
              aria-pressed={filterCat === cat}
              onClick={() => setFilterCat(cat)}
              className={`rounded-md border px-2 py-1 text-[12px] ${
                filterCat === cat
                  ? 'border-[var(--color-border-strong)] bg-[var(--color-bg-tertiary)] font-medium text-text-primary'
                  : 'border-[var(--color-border)] text-text-secondary hover:bg-[var(--color-bg-tertiary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="px-3 py-6 text-center text-[13px] text-text-tertiary">
          {docs.length === 0 ? 'No documents attached.' : 'No documents in this category.'}
        </p>
      ) : (
        <div className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
          {filtered.map(doc => {
            const isConfirming = confirmDeleteId === doc.id;
            return (
              <div key={doc.id} className="flex items-center gap-3 px-3 py-2">
                <span className="w-9 shrink-0 rounded-sm bg-[var(--color-bg-tertiary)] py-0.5 text-center font-mono text-[10px] text-text-secondary">
                  {fileKind(doc.type)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-text-primary" title={doc.name}>
                    {truncate(doc.name)}
                  </div>
                  <div className="mt-0.5 text-[12px] text-text-tertiary">
                    {doc.category} &middot; {doc.uploadedByName} &middot; {new Date(doc.uploadedAt).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button type="button" className={ROW_BTN} onClick={() => { const w = window.open(''); w?.document.write(`<iframe src="${doc.dataUrl}" style="width:100%;height:100%;border:none"></iframe>`); }}>View</button>
                  <button type="button" className={ROW_BTN} onClick={() => handleDownload(doc)}>Download</button>
                  {isConfirming ? (
                    <>
                      <button type="button" className={ROW_BTN_DANGER} onClick={() => handleDelete(doc.id)}>Confirm delete</button>
                      <button type="button" className={ROW_BTN} onClick={() => setConfirmDeleteId(null)}>Cancel</button>
                    </>
                  ) : (
                    <button type="button" className={ROW_BTN_DANGER} onClick={() => setConfirmDeleteId(doc.id)}>Delete</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default DocumentAttachments;
