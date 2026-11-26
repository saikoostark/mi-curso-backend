import type { DataSource } from 'typeorm';

/**
 * Commerce fixture helpers.
 *
 * The journal tables are append-only via row triggers, but `TRUNCATE` fires no
 * row triggers, so cleanup truncates them; truncations cascade through the
 * user/wallet foreign keys and can also drop the seeded system ledger
 * accounts, which must therefore be re-inserted after every wipe.
 *
 * @param dataSource - Application data source (test database).
 */
export async function seedSystemLedgerAccounts(
  dataSource: DataSource,
): Promise<void> {
  await dataSource.query(
    `INSERT INTO "ledger_accounts" ("kind", "systemCode", "currency")
     VALUES ('system', 'system:funding', 'USD'), ('system', 'system:course_revenue', 'USD')
     ON CONFLICT ("systemCode") DO NOTHING`,
  );
}

/**
 * Wipes wallet/journal state and restores the system accounts.
 *
 * @param dataSource - Application data source (test database).
 */
export async function truncateForCommerce(
  dataSource: DataSource,
): Promise<void> {
  await dataSource.query(
    'TRUNCATE TABLE purchases, ledger_postings, ledger_transactions, wallet_topups, ledger_accounts, wallets CASCADE',
  );
  await seedSystemLedgerAccounts(dataSource);
}
