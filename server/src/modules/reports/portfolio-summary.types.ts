import type { Money } from './exchange-rates';

export interface PortfolioScope {
  /** Restricts to cases assigned to this officer (always the caller for OFFICER). */
  officerId: string | null;
  /** Restricts to loans of this bank. */
  bank: string | null;
}

export interface CollectionTotals {
  /** Every PAYMENT_RECEIVED with amountPaid > 0 (what officers logged). */
  logged: Money;
  /** Subset Finance has verified (paymentVerifiedByFinanceAt set) — the balance-moving amount. */
  verified: Money;
  loggedCount: number;
  verifiedCount: number;
}

export interface PtpBucket {
  count: number;
  amount: Money;
}

export interface OfficerSummaryRow {
  officerId: string;
  cases: number;
  activeCases: number;
  outstanding: Money;
  periodLogged: Money;
  periodVerified: Money;
  todayLogged: Money;
}

export interface BankSummaryRow {
  bank: string | null;
  cases: number;
  activeCases: number;
  outstanding: Money;
  periodLogged: Money;
  periodVerified: Money;
}

export interface PortfolioSummary {
  generatedAt: string;
  timezone: string;
  period: { from: string; to: string; startUtc: string; endUtc: string };
  today: { date: string; startUtc: string; endUtc: string };
  scope: PortfolioScope;
  exchangeRates: Readonly<Record<string, number>>;
  cases: {
    total: number;
    /** Not Closed / Withdrawn. */
    active: number;
    closed: number;
    withdrawn: number;
    /** crmStatus = PTP. */
    ptp: number;
    /** Active and contactStatus = Contact. */
    contacted: number;
    /** Active and workStatus = Work. */
    worked: number;
    /** Closed now, and the case's latest Status Update falls inside the period. */
    closedInPeriod: number;
    /** PTP cases with a payment attributed to the period. */
    ptpWithPaymentInPeriod: number;
  };
  /** Active cases excluding statusCode NEW / RE-ASSIGN — the officer's worklist ("All Cases" tab). */
  workable: { cases: number; contacted: number; worked: number; outstanding: Money };
  /** currentBalance of active cases. */
  outstanding: Money;
  /** originalAmount of all cases (recovery-rate denominator). */
  originalAmount: Money;
  collections: { period: CollectionTotals; today: CollectionTotals; allTime: CollectionTotals };
  /** Latest promise on each case currently in PTP, bucketed against today's local date. */
  ptp: { dueToday: PtpBucket; overdue: PtpBucket; upcoming: PtpBucket; pending: PtpBucket };
  /** Percentages, one decimal (same formula as the dashboards' pct()). */
  rates: {
    contactRate: number;
    /** period logged AED / outstanding AED. */
    collectionRate: number;
    /** all-time logged AED / original AED. */
    recoveryRate: number;
    ptpConversion: number;
  };
  statusDistribution: { status: string; count: number }[];
  subStatusDistribution: { status: string; subStatus: string; count: number }[];
  officers: OfficerSummaryRow[];
  banks: BankSummaryRow[];
}
