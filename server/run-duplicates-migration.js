const { Client } = require('pg');
require('dotenv').config({ path: require('path').join(__dirname, '.env') });

async function main() {
  const client = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 26257),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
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
