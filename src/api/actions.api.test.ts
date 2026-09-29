import { describe, expect, it } from 'vitest';
import { buildPaymentForm } from './actions.api';

describe('buildPaymentForm', () => {
  it('sends only the fields the server DTO accepts, as strings', () => {
    const fd = buildPaymentForm({ amountPaid: 1500.5, paymentType: 'Installment', confirmationMethod: 'Slip', notes: 'at branch' });
    expect([...fd.keys()].sort()).toEqual(['amountPaid', 'confirmationMethod', 'notes', 'paymentType']);
    expect(fd.get('amountPaid')).toBe('1500.5');
  });

  it('omits empty optional fields', () => {
    const fd = buildPaymentForm({ amountPaid: 1, paymentType: 'Settlement', confirmationMethod: 'Bank Confirmation', notes: '' });
    expect(fd.has('notes')).toBe(false);
    expect(fd.has('receipt')).toBe(false);
  });

  it('turns the modal data-URL attachments back into files with their names and types', () => {
    const dataUrl = `data:application/pdf;base64,${btoa('%PDF-1.4 hi')}`;
    const fd = buildPaymentForm({
      amountPaid: 1, paymentType: 'Installment', confirmationMethod: 'Slip',
      receipt: { name: 'slip.pdf', dataUrl }, settlementLetter: { name: 'letter.pdf', dataUrl },
    });
    const receipt = fd.get('receipt') as File;
    expect(receipt.name).toBe('slip.pdf');
    expect(receipt.type).toBe('application/pdf');
    expect(receipt.size).toBe('%PDF-1.4 hi'.length);
    expect((fd.get('settlementLetter') as File).name).toBe('letter.pdf');
  });
});
