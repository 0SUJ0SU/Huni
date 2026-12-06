/**
 * Vitest globalSetup: wakes the test branch's Neon compute once, before any test
 * file runs. A fresh ci/<run-id> branch, or dev after a night idle, starts cold,
 * and the first query can outlast a test's own timeout. Retries with a longer
 * connect timeout instead.
 */
import { Pool } from "@neondatabase/serverless";
// Runs before the per-worker setup files, so check "never main" here first.
import "./safety";

const ATTEMPTS = 6;
const CONNECT_TIMEOUT_MS = 20_000;
const PAUSE_MS = 2_000;

export default async function warmDatabase(): Promise<void> {
  const url = process.env.DATABASE_URL_ADMIN;
  if (!url) return; // Suites without a database (lint tests) still run.

  const started = Date.now();
  let lastError: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const pool = new Pool({ connectionString: url, max: 1, connectionTimeoutMillis: CONNECT_TIMEOUT_MS });
    try {
      await pool.query("select 1");
      console.log(`Database awake after ${Date.now() - started} ms (attempt ${attempt})`);
      return;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    } finally {
      await pool.end().catch(() => undefined);
    }
  }
  throw new Error(`The test database did not wake after ${ATTEMPTS} attempts`, { cause: lastError });
}
