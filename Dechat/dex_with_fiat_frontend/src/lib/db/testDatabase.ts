/**
 * testDatabase.ts (test-only)
 *
 * Provides helpers for database-backed test suites. Only loaded when
 * TEST_DATABASE_URL is set; the default unit-test run never imports this file.
 *
 * applyMigrations: runs all PAYOUT_MIGRATIONS against the test database.
 * truncateTables:  truncates the named tables in the test database so each
 *                  test case starts from a clean state.
 */

/** Applies outstanding migrations to the given Postgres connection URL. */
export async function applyMigrations(databaseUrl: string): Promise<void> {
  // Dynamically import the Postgres driver only when a real database is
  // available so the default unit-test run has no native dependency.
  const { PAYOUT_MIGRATIONS } = await import('./payoutMigrations');
  const { default: postgres } = await import('postgres');
  const sql = postgres(databaseUrl);
  try {
    for (const migration of PAYOUT_MIGRATIONS) {
      await sql.unsafe(migration.upSql);
    }
  } finally {
    await sql.end();
  }
}

/** Truncates the named tables in the given Postgres connection URL. */
export async function truncateTables(
  databaseUrl: string,
  tables: readonly string[],
): Promise<void> {
  const { default: postgres } = await import('postgres');
  const sql = postgres(databaseUrl);
  try {
    for (const table of tables) {
      // Sanitise table name: only allow alphanumeric and underscores.
      if (!/^[a-z_][a-z0-9_]*$/i.test(table)) {
        throw new Error(`Invalid table name: ${table}`);
      }
      await sql.unsafe(`TRUNCATE TABLE ${table} CASCADE`);
    }
  } finally {
    await sql.end();
  }
}
