const { Client } = require('pg');
require('dotenv').config({ path: require('path').join(__dirname, '.env') });

const indexes = [
  `CREATE INDEX IF NOT EXISTS idx_cases_assigned_officer ON cases ("assignedOfficerId")`,
  `CREATE INDEX IF NOT EXISTS idx_cases_crm_status ON cases ("crmStatus")`,
  `CREATE INDEX IF NOT EXISTS idx_cases_debtor ON cases ("debtorId")`,
  `CREATE INDEX IF NOT EXISTS idx_cases_loan ON cases ("loanId")`,
  `CREATE INDEX IF NOT EXISTS idx_cases_duplicate_flagged ON cases ("isDuplicateFlagged") WHERE "isDuplicateFlagged" = true`,
  `CREATE INDEX IF NOT EXISTS idx_actions_case ON actions ("caseId")`,
  `CREATE INDEX IF NOT EXISTS idx_actions_officer ON actions ("officerId")`,
  `CREATE INDEX IF NOT EXISTS idx_actions_promised_date ON actions ("promisedDate") WHERE "promisedDate" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_actions_type ON actions (type)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_case ON audit_logs ("caseId")`,
  `CREATE INDEX IF NOT EXISTS idx_loans_debtor ON loans ("debtorId")`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications ("recipientId")`,
  `CREATE INDEX IF NOT EXISTS idx_attendance_user_date ON attendance ("userId", date)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_unique_user_date ON attendance ("userId", date)`,
  `CREATE INDEX IF NOT EXISTS idx_user_sessions_user_status ON user_sessions ("userId", status)`,
  `CREATE INDEX IF NOT EXISTS idx_officer_tasks_officer ON officer_tasks ("officerId")`,
  `CREATE INDEX IF NOT EXISTS idx_badges_user ON badges ("userId")`,
  `CREATE INDEX IF NOT EXISTS idx_contact_records_debtor ON contact_records ("debtorId")`,
  `CREATE INDEX IF NOT EXISTS idx_tracing_logs_debtor ON tracing_logs ("debtorId")`,
];

async function main() {
  const client = new Client({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '26257'),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: { rejectUnauthorized: false },
  });

  await client.connect();
  console.log('Connected to CockroachDB\n');

  let passed = 0;
  let failed = 0;

  for (const sql of indexes) {
    const name = sql.match(/idx_\w+/)?.[0] ?? sql.slice(0, 40);
    try {
      await client.query(sql);
      console.log(`  OK   ${name}`);
      passed++;
    } catch (err) {
      console.log(`  FAIL ${name}: ${err.message}`);
      failed++;
    }
  }

  await client.end();
  console.log(`\nDone: ${passed} indexes created, ${failed} failed`);
}

main().catch(err => {
  console.error('Connection error:', err.message);
  process.exit(1);
});
