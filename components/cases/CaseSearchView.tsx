import React, { useState, useMemo } from 'react';
import { EnrichedCase, User, Role } from '../../types';
import { PageHeader, HeaderButton } from '../shared/PageHeader';
import { formatCurrency, convertToAED, formatDate, getAge } from '../../utils';

interface CaseSearchViewProps {
  allCases: EnrichedCase[];
  coordinators: User[];
  onSelectCase: (caseId: string) => void;
  currentUser: User;
}

const initialSearchParams = {
    caseName: '',
    passportNo: '',
    accountNo: '',
    osAedValue: '',
    osAedOperator: '>=',
    assignedTo: 'all',
    onlyMyItems: false,
    mobile: '',
};

const FIELD = 'block w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary';
const LABEL = 'mb-1 block text-[12px] text-text-tertiary';
const TH_CLASS = 'bg-[var(--color-bg-tertiary)] px-4 py-2 text-left text-[12px] font-medium text-text-tertiary';
const TD_CLASS = 'whitespace-nowrap px-4 py-2.5 text-[13px] text-text-primary';
const PAGE_BTN = 'rounded-md border border-[var(--color-border-strong)] px-2.5 py-1 text-[13px] text-text-primary hover:bg-[var(--color-bg-tertiary)] disabled:opacity-50';

const FormInput: React.FC<{label: string, name: string, value: string, onChange: (e: React.ChangeEvent<HTMLInputElement>) => void, type?: string, className?: string}> = ({ label, name, value, onChange, type = "text", className = '' }) => (
    <div>
        <label htmlFor={name} className={LABEL}>{label}</label>
        <input id={name} name={name} value={value} onChange={onChange} type={type} className={`${FIELD} ${className}`} />
    </div>
);

const CaseSearchView: React.FC<CaseSearchViewProps> = ({ allCases, coordinators, onSelectCase, currentUser }) => {
    const [searchParams, setSearchParams] = useState(initialSearchParams);
    const [filteredCases, setFilteredCases] = useState<EnrichedCase[]>([]);
    const [hasSearched, setHasSearched] = useState(false);
    
    const [currentPage, setCurrentPage] = useState(1);
    const [casesPerPage] = useState(20);

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value, type } = e.target;
        if (type === 'checkbox') {
            const { checked } = e.target as HTMLInputElement;
            setSearchParams(prev => ({ ...prev, [name]: checked }));
        } else {
            setSearchParams(prev => ({ ...prev, [name]: value }));
        }
    };
    
    const handleSearch = () => {
        let results = [...allCases];
        
        if (searchParams.caseName) {
            results = results.filter(c => c.debtor.name.toLowerCase().includes(searchParams.caseName.toLowerCase()));
        }
        if (searchParams.passportNo) {
             results = results.filter(c => c.debtor.passport?.toLowerCase().includes(searchParams.passportNo.toLowerCase()));
        }
        if (searchParams.accountNo) {
             results = results.filter(c => c.loan.accountNumber.toLowerCase().includes(searchParams.accountNo.toLowerCase()));
        }
        if (searchParams.mobile) {
             // FIX: Changed to search the `phones` array instead of the non-existent `phone` property.
             results = results.filter(c => c.debtor.phones?.some(phone => phone.includes(searchParams.mobile)));
        }
         if (currentUser.role !== Role.OFFICER && searchParams.assignedTo !== 'all') {
             results = results.filter(c => c.assignedOfficerId === searchParams.assignedTo);
        }
        if (searchParams.onlyMyItems || currentUser.role === Role.OFFICER) {
            results = results.filter(c => c.assignedOfficerId === currentUser.id);
        }
        if (searchParams.osAedValue) {
            const val = parseFloat(searchParams.osAedValue);
            if (!isNaN(val)) {
                results = results.filter(c => {
                    const balance = convertToAED(c.loan.currentBalance, c.loan.currency);
                    switch (searchParams.osAedOperator) {
                        case '>=': return balance >= val;
                        case '<=': return balance <= val;
                        case '=': return balance === val;
                        default: return true;
                    }
                });
            }
        }

        setFilteredCases(results);
        setHasSearched(true);
        setCurrentPage(1);
    };

    const handleClear = () => {
        setSearchParams(initialSearchParams);
        setFilteredCases([]);
        setHasSearched(false);
        setCurrentPage(1);
    };
    
    const totalSumAED = useMemo(() => {
        return filteredCases.reduce((sum, c) => sum + convertToAED(c.loan.currentBalance, c.loan.currency), 0);
    }, [filteredCases]);

    const paginatedCases = useMemo(() => {
        const startIndex = (currentPage - 1) * casesPerPage;
        return filteredCases.slice(startIndex, startIndex + casesPerPage);
    }, [filteredCases, currentPage, casesPerPage]);

    const totalPages = Math.ceil(filteredCases.length / casesPerPage);

    const isOfficer = currentUser.role === Role.OFFICER;
    const firstShown = filteredCases.length === 0 ? 0 : (currentPage - 1) * casesPerPage + 1;

    return (
        <div className="flex min-h-full flex-col">
            <PageHeader
                eyebrow="Cases"
                title="Case search"
                meta={isOfficer ? 'Searches the cases assigned to you. Text fields match any part of the value.' : 'Text fields match any part of the value.'}
            />

            <form
                className="mt-5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]"
                onSubmit={e => { e.preventDefault(); handleSearch(); }}
            >
                <div className="grid grid-cols-1 gap-x-5 gap-y-3 p-4 md:grid-cols-3">
                    <FormInput label="Debtor name" name="caseName" value={searchParams.caseName} onChange={handleInputChange} />
                    <FormInput label="Passport no." name="passportNo" value={searchParams.passportNo} onChange={handleInputChange} />
                    <FormInput label="Account no." name="accountNo" value={searchParams.accountNo} onChange={handleInputChange} className="font-mono" />
                    <FormInput label="Mobile" name="mobile" value={searchParams.mobile} onChange={handleInputChange} className="font-mono" />
                    <div>
                        <label htmlFor="osAedValue" className={LABEL}>Outstanding in AED</label>
                        <div className="flex gap-1.5">
                            <select name="osAedOperator" aria-label="Comparison" value={searchParams.osAedOperator} onChange={handleInputChange} className={`${FIELD} !w-16 font-mono`}>
                                <option>{'>='}</option><option>{'<='}</option><option>=</option>
                            </select>
                            <input id="osAedValue" name="osAedValue" value={searchParams.osAedValue} onChange={handleInputChange} type="number" className={`${FIELD} font-mono`} />
                        </div>
                    </div>
                    {!isOfficer && (
                        <div>
                            <label htmlFor="assignedTo" className={LABEL}>Assigned to</label>
                            <select id="assignedTo" name="assignedTo" value={searchParams.assignedTo} onChange={handleInputChange} className={FIELD}>
                                <option value="all">Anyone</option>
                                {coordinators.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                        </div>
                    )}
                    {!isOfficer && (
                        <label htmlFor="onlyMyItems" className="flex items-center gap-2 text-[13px] text-text-primary md:col-span-3">
                            <input id="onlyMyItems" name="onlyMyItems" type="checkbox" checked={searchParams.onlyMyItems} onChange={handleInputChange} className="h-4 w-4 rounded border-[var(--color-border-strong)]" />
                            Only cases assigned to me
                        </label>
                    )}
                </div>
                <div className="flex gap-2 border-t border-[var(--color-border)] px-4 py-3">
                    <HeaderButton primary type="submit">Search</HeaderButton>
                    <HeaderButton onClick={handleClear}>Clear</HeaderButton>
                </div>
            </form>

            {hasSearched && (
                <div className="mt-4 overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
                    <h2 className="px-4 py-2.5 text-[13px] font-semibold text-text-primary">
                        Results <span className="font-mono font-normal text-text-secondary">{filteredCases.length}</span>
                    </h2>
                    <div className="overflow-x-auto border-t border-[var(--color-border)]">
                        <table className="min-w-full">
                            <thead>
                                <tr>
                                    <th className={TH_CLASS}>Debtor</th>
                                    <th className={TH_CLASS}>Account</th>
                                    <th className={TH_CLASS}>Bank</th>
                                    <th className={`${TH_CLASS} text-right`}>Outstanding (AED)</th>
                                    <th className={TH_CLASS}>Coordinator</th>
                                    <th className={TH_CLASS}>Date added</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--color-border)]">
                                {paginatedCases.map(c => {
                                    const age = getAge(c.debtor.dob);
                                    return (
                                        <tr key={c.id} onClick={() => onSelectCase(c.id)} className="cursor-pointer hover:bg-[var(--color-bg-tertiary)]">
                                            <td className={TD_CLASS}>
                                                <div className="font-medium">{c.debtor.name}</div>
                                                {typeof age === 'number' && <div className="text-[12px] text-text-tertiary">{age} years old</div>}
                                            </td>
                                            <td className={TD_CLASS}>
                                                <div className="font-mono">{c.loan.accountNumber}</div>
                                                <div className="font-mono text-[12px] text-text-tertiary">{c.debtor.passport}</div>
                                            </td>
                                            <td className={TD_CLASS}>
                                                <div>{c.loan.bank}</div>
                                                <div className="text-[12px] text-text-tertiary">{c.loan.product}</div>
                                            </td>
                                            <td className={`${TD_CLASS} text-right font-mono`}>{formatCurrency(convertToAED(c.loan.currentBalance, c.loan.currency), 'AED')}</td>
                                            <td className={TD_CLASS}>{c.officer.name}</td>
                                            <td className={TD_CLASS}>{formatDate(c.creationDate)}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        {paginatedCases.length === 0 && <p className="p-8 text-center text-[13px] text-text-tertiary">No cases match these criteria.</p>}
                    </div>

                    {filteredCases.length > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] px-4 py-2.5">
                            <div className="text-[13px] text-text-secondary">
                                Total outstanding <span className="font-mono text-text-primary">{formatCurrency(totalSumAED, 'AED')}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="text-[12px] text-text-tertiary">
                                    <span className="font-mono text-text-primary">{firstShown}</span> to <span className="font-mono text-text-primary">{Math.min(currentPage * casesPerPage, filteredCases.length)}</span> of <span className="font-mono text-text-primary">{filteredCases.length}</span>
                                </div>
                                <button type="button" aria-label="Previous page" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className={PAGE_BTN}>
                                    {'<'}
                                </button>
                                <button type="button" aria-label="Next page" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages || totalPages === 0} className={PAGE_BTN}>
                                    {'>'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default CaseSearchView;
