const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// This schema is the heart of "conflict-proof" booking.
// The EXCLUDE constraint tells Postgres itself: no two rows with
// status pending_payment/confirmed may have overlapping `stay` ranges.
// That guarantee holds even if two requests arrive at the exact same
// instant — the database rejects the second one, no app-level locking needed.
async function init() {
  await pool.query(`CREATE EXTENSION IF NOT EXISTS btree_gist;`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS bookings (
      id SERIAL PRIMARY KEY,
      stay daterange NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      message TEXT,
      status TEXT NOT NULL DEFAULT 'pending_payment',
      deposit_amount_pence INTEGER NOT NULL,
      stripe_session_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  // Add the exclusion constraint separately so re-running init() doesn't error
  // if it already exists.
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_overlap'
      ) THEN
        ALTER TABLE bookings
        ADD CONSTRAINT bookings_no_overlap
        EXCLUDE USING gist (stay WITH &&)
        WHERE (status IN ('pending_payment', 'confirmed'));
      END IF;
    END $$;
  `);
}

module.exports = { pool, init };
