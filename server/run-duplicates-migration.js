const { Client } = require('pg');

async function main() {
  const client = new Client({
    host: 'recovery-crm-25401.j77.aws-ap-southeast-1.cockroachlabs.cloud',
    port: 26257,
    database: 'recovery_crm',
    user: 'bakerabi91_gmail_com',
    password: 'bpTNyzxC8BpYeLJgKJLFLA',
    ssl: { rejectUnauthorized: false },
  });

  await client.connect();
  console.log('Connected to CockroachDB');

  try {
    await client.query(`ALTER TABLE cases ADD COLUMN IF NOT EXISTS "isDuplicateFlagged" BOOLEAN NOT NULL DEFAULT false`);
    console.log('Added isDuplicateFlagged');

    await client.query(`ALTER TABLE cases ADD COLUMN IF NOT EXISTS "duplicateOfCaseId" UUID`);
    console.log('Added duplicateOfCaseId');

    await client.query(`ALTER TABLE cases ADD COLUMN IF NOT EXISTS "duplicateFlaggedBy" UUID`);
    console.log('Added duplicateFlaggedBy');

    await client.query(`ALTER TABLE cases ADD COLUMN IF NOT EXISTS "duplicateFlaggedAt" TIMESTAMPTZ`);
    console.log('Added duplicateFlaggedAt');

    await client.query(`ALTER TABLE cases ADD COLUMN IF NOT EXISTS "duplicateFlagNote" VARCHAR(500)`);
    console.log('Added duplicateFlagNote');

    console.log('\nDuplicates migration complete.');
  } catch (err) {
    console.error('Migration error:', err.message);
  } finally {
    await client.end();
  }
}

main();
