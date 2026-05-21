-- Run this script once against production CockroachDB
-- CockroachDB builds indexes online — no table locks

CREATE INDEX IF NOT EXISTS idx_cases_assigned_officer ON cases ("assignedOfficerId");
CREATE INDEX IF NOT EXISTS idx_cases_crm_status ON cases ("crmStatus");
CREATE INDEX IF NOT EXISTS idx_cases_debtor ON cases ("debtorId");
CREATE INDEX IF NOT EXISTS idx_cases_loan ON cases ("loanId");
CREATE INDEX IF NOT EXISTS idx_cases_duplicate_flagged ON cases ("isDuplicateFlagged") WHERE "isDuplicateFlagged" = true;
CREATE INDEX IF NOT EXISTS idx_actions_case ON actions ("caseId");
CREATE INDEX IF NOT EXISTS idx_actions_officer ON actions ("officerId");
CREATE INDEX IF NOT EXISTS idx_actions_promised_date ON actions ("promisedDate") WHERE "promisedDate" IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_actions_type ON actions (type);
CREATE INDEX IF NOT EXISTS idx_audit_logs_case ON audit_logs ("caseId");
CREATE INDEX IF NOT EXISTS idx_loans_debtor ON loans ("debtorId");
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications ("recipientId");
CREATE INDEX IF NOT EXISTS idx_attendance_user_date ON attendance ("userId", date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_unique_user_date ON attendance ("userId", date);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_status ON user_sessions ("userId", status);
CREATE INDEX IF NOT EXISTS idx_officer_tasks_officer ON officer_tasks ("officerId");
CREATE INDEX IF NOT EXISTS idx_badges_user ON badges ("userId");
CREATE INDEX IF NOT EXISTS idx_contact_records_debtor ON contact_records ("debtorId");
CREATE INDEX IF NOT EXISTS idx_tracing_logs_debtor ON tracing_logs ("debtorId");
