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
    // DNC columns on debtors
    await client.query(`ALTER TABLE debtors ADD COLUMN IF NOT EXISTS "isDnc" BOOLEAN NOT NULL DEFAULT false`);
    console.log('Added isDnc');
    await client.query(`ALTER TABLE debtors ADD COLUMN IF NOT EXISTS "dncReason" VARCHAR(500)`);
    console.log('Added dncReason');
    await client.query(`ALTER TABLE debtors ADD COLUMN IF NOT EXISTS "dncSetAt" TIMESTAMPTZ`);
    console.log('Added dncSetAt');

    // Widen varchar columns that were previously too short for real-world data
    const widenings = [
      [`ALTER TABLE debtors ALTER COLUMN "passport" TYPE VARCHAR(255)`, 'debtors.passport → 255'],
      [`ALTER TABLE debtors ALTER COLUMN "cnic" TYPE VARCHAR(255)`, 'debtors.cnic → 255'],
      [`ALTER TABLE debtors ALTER COLUMN "eid" TYPE VARCHAR(255)`, 'debtors.eid → 255'],
      [`ALTER TABLE loans ALTER COLUMN "accountNumber" TYPE VARCHAR(255)`, 'loans.accountNumber → 255'],
      [`ALTER TABLE loans ALTER COLUMN "product" TYPE VARCHAR(255)`, 'loans.product → 255'],
      [`ALTER TABLE loans ALTER COLUMN "bank" TYPE VARCHAR(255)`, 'loans.bank → 255'],
      [`ALTER TABLE loans ALTER COLUMN "subProduct" TYPE VARCHAR(255)`, 'loans.subProduct → 255'],
      [`ALTER TABLE loans ALTER COLUMN "bucket" TYPE VARCHAR(255)`, 'loans.bucket → 255'],
      [`ALTER TABLE loans ALTER COLUMN "cif" TYPE VARCHAR(255)`, 'loans.cif → 255'],
      [`ALTER TABLE loans ALTER COLUMN "ica" TYPE VARCHAR(255)`, 'loans.ica → 255'],
      [`ALTER TABLE loans ALTER COLUMN "bankCoordinator" TYPE VARCHAR(255)`, 'loans.bankCoordinator → 255'],
      [`ALTER TABLE actions ALTER COLUMN "type" TYPE VARCHAR(255)`, 'actions.type → 255'],
    ];

    for (const [sql, label] of widenings) {
      try {
        await client.query(sql);
        console.log(`Widened ${label}`);
      } catch (err) {
        // CockroachDB returns error if column is already wider or same — safe to skip
        if (err.message.includes('already exists') || err.message.includes('no change')) {
          console.log(`Skipped (already done): ${label}`);
        } else {
          throw err;
        }
      }
    }

    console.log('\nMigration complete.');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
