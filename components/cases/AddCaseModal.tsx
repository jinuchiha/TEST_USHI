import React, { useState, useMemo } from 'react';
import { useEscKey } from '../../hooks/useEscKey';
import { Debtor, Loan, User, EnrichedCase, CRMStatus, Role } from '../../types';
import { ICONS } from '../../constants';
import { HeaderButton } from '../shared/PageHeader';

const FIELD = 'mt-1 block w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-input)] px-2.5 py-1.5 text-[13px] text-text-primary';
const LABEL = 'block text-[12px] text-text-tertiary';
const SECTION = 'rounded-lg border border-[var(--color-border)] p-4';
const SECTION_TITLE = 'mb-3 text-[13px] font-semibold text-text-primary';

interface AddCaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: {
    debtor: Omit<Debtor, 'id'>;
    loan: Omit<Loan, 'id' | 'debtorId'>;
    caseInfo: { assignedOfficerId: string };
  }) => boolean;
  coordinators: User[];
  allCases: EnrichedCase[];
  currentUser: User;
}

const InputField: React.FC<{
  label: string;
  name: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
  required?: boolean;
  type?: string;
  options?: { value: string; label: string }[];
  className?: string;
}> = ({ label, name, value, onChange, required = false, type = 'text', options, className = '' }) => (
  <div>
    <label htmlFor={name} className={LABEL}>
      {label}
    </label>
    {type === 'select' ? (
      <select
        id={name}
        name={name}
        value={value}
        onChange={onChange}
        required={required}
        className={`${FIELD} ${className}`}
      >
        <option value="" disabled>Select</option>
        {options?.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
      </select>
    ) : (
      <input
        type={type}
        id={name}
        name={name}
        value={value}
        onChange={onChange}
        required={required}
        className={`${FIELD} ${className}`}
      />
    )}
  </div>
);

const AddCaseModal: React.FC<AddCaseModalProps> = ({ isOpen, onClose, onSubmit, coordinators, allCases, currentUser }) => {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    address: '',
    passport: '',
    cnic: '',
    eid: '',
    dob: '',
    accountNumber: '',
    originalAmount: '',
    currentBalance: '',
    product: '',
    bank: '',
    subProduct: '',
    bucket: 'Recovery',
    assignedOfficerId: '',
  });
  const [formError, setFormError] = useState('');

  useEscKey(onClose, isOpen);
  
  const isOfficer = currentUser.role === Role.OFFICER;

  const coordinatorsWithWorkload = useMemo(() => {
    return coordinators
        .map(coordinator => {
            const caseCount = allCases.filter(c => c.assignedOfficerId === coordinator.id && c.crmStatus !== CRMStatus.CLOSED && c.crmStatus !== CRMStatus.WITHDRAWN).length;
            return { ...coordinator, caseCount };
        })
        .sort((a, b) => a.caseCount - b.caseCount);
  }, [coordinators, allCases]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const existingCase = allCases.find(c => c.loan.accountNumber === formData.accountNumber);
    if (existingCase) {
        setFormError('A case with this account number already exists.');
        return;
    }

    const assignedOfficerId = isOfficer ? currentUser.id : formData.assignedOfficerId;

    if (!assignedOfficerId) {
        setFormError("An officer must be assigned to the case.");
        return;
    }

    const bankCurrencyMap: Record<string, 'AED' | 'SAR' | 'BHD' | 'KWD'> = {
        'ALAB': 'AED',
        'DIB': 'AED',
        'SAB': 'SAR',
        'SNB': 'SAR',
        'AL-RAJHI': 'SAR',
        'ALSALAM-BAH': 'BHD',
        'CrediMax': 'BHD',
    };
    const currency: 'AED' | 'SAR' | 'BHD' | 'KWD' = bankCurrencyMap[formData.bank as keyof typeof bankCurrencyMap] || 'AED';

    const submissionData = {
        // FIX: Replaced `email` and `phone` with `emails` and `phones` arrays, and added `tracingHistory` to match the Debtor type.
        debtor: {
            name: formData.name,
            emails: [formData.email],
            phones: [formData.phone],
            address: formData.address,
            passport: formData.passport,
            cnic: formData.cnic,
            eid: formData.eid,
            dob: formData.dob,
            tracingHistory: [],
        },
        loan: {
            accountNumber: formData.accountNumber,
            originalAmount: parseFloat(formData.originalAmount),
            currentBalance: parseFloat(formData.currentBalance),
            product: formData.product,
            bank: formData.bank,
            subProduct: formData.subProduct,
            bucket: formData.bucket,
            currency,
        },
        caseInfo: {
            assignedOfficerId,
        },
    };
    
    if(onSubmit(submissionData)) {
        // Reset form on successful submission if needed
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-10">
      <div role="dialog" aria-modal="true" aria-labelledby="add-case-title"
        className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-elevated)] shadow-floating" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-3">
          <h2 id="add-case-title" className="text-[17px] font-semibold text-text-primary">Add case</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-text-tertiary hover:text-text-primary">
            {ICONS.close('h-5 w-5')}
          </button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto p-5">
          <div className={SECTION}>
            <h3 className={SECTION_TITLE}>Debtor information</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <InputField label="Full name" name="name" value={formData.name} onChange={handleChange} />
                <InputField label="Email" name="email" value={formData.email} onChange={handleChange} type="email" />
                <InputField label="Phone number" name="phone" value={formData.phone} onChange={handleChange} className="font-mono" />
                <InputField label="Date of birth" name="dob" value={formData.dob} onChange={handleChange} type="date" />
                <InputField label="Passport" name="passport" value={formData.passport} onChange={handleChange} />
                <InputField label="Emirates ID" name="eid" value={formData.eid} onChange={handleChange} />
                <InputField label="CNIC" name="cnic" value={formData.cnic} onChange={handleChange} />
                <div className="md:col-span-2">
                    <InputField label="Address" name="address" value={formData.address} onChange={handleChange} />
                </div>
            </div>
          </div>

          <div className={SECTION}>
            <h3 className={SECTION_TITLE}>Loan information</h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <InputField label="Account number" name="accountNumber" value={formData.accountNumber} onChange={handleChange} required className="font-mono" />
                <InputField label="Bank" name="bank" value={formData.bank} onChange={handleChange} required />
                <InputField label="Original amount" name="originalAmount" value={formData.originalAmount} onChange={handleChange} type="number" required className="font-mono" />
                <InputField label="Current balance (outstanding)" name="currentBalance" value={formData.currentBalance} onChange={handleChange} type="number" required className="font-mono" />
                <InputField label="Product" name="product" value={formData.product} onChange={handleChange} />
                <InputField label="Sub product" name="subProduct" value={formData.subProduct} onChange={handleChange} />
            </div>
          </div>

          {!isOfficer && (
              <div className={SECTION}>
                 <h3 className={SECTION_TITLE}>Case assignment</h3>
                 <InputField
                    label="Assign to coordinator"
                    name="assignedOfficerId"
                    value={formData.assignedOfficerId}
                    onChange={handleChange}
                    required
                    type="select"
                    options={coordinatorsWithWorkload.map(o => ({ value: o.id, label: `${o.name} (${o.caseCount} active cases)` }))}
                />
              </div>
          )}

          {formError && (
            <div role="alert" className="rounded-md bg-[var(--color-danger-light)] px-3 py-2 text-[13px] text-[var(--color-danger)]">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-3">
            <HeaderButton onClick={onClose}>Cancel</HeaderButton>
            <HeaderButton primary type="submit">Create case</HeaderButton>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AddCaseModal;
