// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Wallets and the append-only double-entry journal.
 *
 * The financial invariants are enforced by the database, not just the
 * services: BEFORE triggers reject UPDATE/DELETE on `ledger_transactions`
 * and `ledger_postings`; a deferred constraint trigger requires every
 * transaction to carry at least two non-zero, single-currency postings that
 * net to zero; and a deferred reconciliation trigger verifies each wallet's
 * cached `balanceCents` against the sum of its account postings at commit.
 * The two system accounts (`system:funding`, `system:course_revenue`) are
 * seeded here so settlement never has to create them at request time.
 */
export class AddWalletsAndLedger1794000000000 implements MigrationInterface {
  name = 'AddWalletsAndLedger1794000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "wallets" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "userId" uuid NOT NULL, "currency" character varying(3) NOT NULL DEFAULT 'USD', "balanceCents" bigint NOT NULL DEFAULT '0', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_wallets_currency" CHECK ("currency" = 'USD'), CONSTRAINT "CHK_wallets_balance_nonnegative" CHECK ("balanceCents" >= 0), CONSTRAINT "PK_wallets" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wallets_user_id" ON "wallets"  ("userId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "wallets" ADD CONSTRAINT "FK_wallets_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "ledger_accounts" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "walletId" uuid, "kind" character varying(16) NOT NULL, "systemCode" character varying(64), "currency" character varying(3) NOT NULL DEFAULT 'USD', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_ledger_accounts_kind" CHECK ("kind" IN ('user_wallet', 'system')), CONSTRAINT "CHK_ledger_accounts_currency" CHECK ("currency" = 'USD'), CONSTRAINT "CHK_ledger_accounts_exclusive" CHECK (("kind" = 'user_wallet' AND "walletId" IS NOT NULL AND "systemCode" IS NULL) OR ("kind" = 'system' AND "walletId" IS NULL AND "systemCode" IS NOT NULL)), CONSTRAINT "PK_ledger_accounts" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ledger_accounts_wallet_id" ON "ledger_accounts"  ("walletId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ledger_accounts_system_code" ON "ledger_accounts"  ("systemCode") `,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_accounts" ADD CONSTRAINT "FK_ledger_accounts_wallet" FOREIGN KEY ("walletId") REFERENCES "wallets"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "wallet_topups" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "targetUserId" uuid NOT NULL, "requestedById" uuid, "source" character varying(24) NOT NULL DEFAULT 'admin_manual', "status" character varying(16) NOT NULL DEFAULT 'pending', "amountCents" bigint NOT NULL, "currency" character varying(3) NOT NULL DEFAULT 'USD', "reason" character varying(500) NOT NULL, "idempotencyKey" character varying(255) NOT NULL, "externalReference" character varying(512), "creditedTransactionId" uuid, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_wallet_topups_source" CHECK ("source" IN ('admin_manual', 'payment_provider')), CONSTRAINT "CHK_wallet_topups_status" CHECK ("status" IN ('pending', 'credited', 'failed', 'canceled')), CONSTRAINT "CHK_wallet_topups_amount_positive" CHECK ("amountCents" > 0), CONSTRAINT "CHK_wallet_topups_currency" CHECK ("currency" = 'USD'), CONSTRAINT "CHK_wallet_topups_credited_state" CHECK (("status" = 'credited') = ("creditedTransactionId" IS NOT NULL)), CONSTRAINT "PK_wallet_topups" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_wallet_topups_target_created_at_id" ON "wallet_topups"  ("targetUserId", "createdAt", "id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wallet_topups_idempotency" ON "wallet_topups"  ("source", "requestedById", "idempotencyKey") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_wallet_topups_credited_transaction" ON "wallet_topups"  ("creditedTransactionId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_topups" ADD CONSTRAINT "FK_wallet_topups_target_user" FOREIGN KEY ("targetUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_topups" ADD CONSTRAINT "FK_wallet_topups_requested_by" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "ledger_transactions" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "kind" character varying(24) NOT NULL, "topupId" uuid, "actorUserId" uuid, "targetUserId" uuid, "description" character varying(500) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_ledger_transactions_kind" CHECK ("kind" IN ('wallet_credit', 'course_purchase', 'course_refund')), CONSTRAINT "PK_ledger_transactions" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_ledger_transactions_created_at_id" ON "ledger_transactions"  ("createdAt", "id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ledger_transactions_topup" ON "ledger_transactions"  ("topupId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_transactions" ADD CONSTRAINT "FK_ledger_transactions_topup" FOREIGN KEY ("topupId") REFERENCES "wallet_topups"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_transactions" ADD CONSTRAINT "FK_ledger_transactions_actor" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_transactions" ADD CONSTRAINT "FK_ledger_transactions_target_user" FOREIGN KEY ("targetUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_topups" ADD CONSTRAINT "FK_wallet_topups_credited_transaction" FOREIGN KEY ("creditedTransactionId") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `CREATE TABLE "ledger_postings" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "transactionId" uuid NOT NULL, "accountId" uuid NOT NULL, "amountCents" bigint NOT NULL, "currency" character varying(3) NOT NULL DEFAULT 'USD', "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_ledger_postings_amount_nonzero" CHECK ("amountCents" <> 0), CONSTRAINT "CHK_ledger_postings_currency" CHECK ("currency" = 'USD'), CONSTRAINT "PK_ledger_postings" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_ledger_postings_transaction_id" ON "ledger_postings"  ("transactionId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_ledger_postings_account_id" ON "ledger_postings"  ("accountId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_postings" ADD CONSTRAINT "FK_ledger_postings_transaction" FOREIGN KEY ("transactionId") REFERENCES "ledger_transactions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_postings" ADD CONSTRAINT "FK_ledger_postings_account" FOREIGN KEY ("accountId") REFERENCES "ledger_accounts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    // Journal rows are append-only; corrections happen through reversing
    // transactions, never through UPDATE/DELETE.
    await queryRunner.query(
      `CREATE FUNCTION micurso_reject_ledger_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ledger tables are append-only' USING ERRCODE = 'P0001'; END $$`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "trg_ledger_transactions_immutable" BEFORE UPDATE OR DELETE ON "ledger_transactions" FOR EACH ROW EXECUTE FUNCTION micurso_reject_ledger_mutation()`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "trg_ledger_postings_immutable" BEFORE UPDATE OR DELETE ON "ledger_postings" FOR EACH ROW EXECUTE FUNCTION micurso_reject_ledger_mutation()`,
    );

    // Every transaction must carry a balanced, multi-leg, single-currency
    // posting set. Deferred so the check observes the completed write set.
    await queryRunner.query(
      `CREATE FUNCTION micurso_check_ledger_transaction_balanced() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE v_count integer; v_sum bigint; v_currencies integer; BEGIN SELECT count(*), COALESCE(sum("amountCents"), 0), count(DISTINCT "currency") INTO v_count, v_sum, v_currencies FROM "ledger_postings" WHERE "transactionId" = NEW."id"; IF v_count < 2 THEN RAISE EXCEPTION 'ledger transaction % must have at least two postings', NEW."id" USING ERRCODE = 'P0001'; END IF; IF v_currencies <> 1 THEN RAISE EXCEPTION 'ledger transaction % mixes currencies', NEW."id" USING ERRCODE = 'P0001'; END IF; IF v_sum <> 0 THEN RAISE EXCEPTION 'ledger transaction % does not net to zero (sum=%)', NEW."id", v_sum USING ERRCODE = 'P0001'; END IF; RETURN NULL; END $$`,
    );
    await queryRunner.query(
      `CREATE CONSTRAINT TRIGGER "trg_ledger_transactions_balanced" AFTER INSERT ON "ledger_transactions" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION micurso_check_ledger_transaction_balanced()`,
    );

    // The cached wallet balance must equal the journal after every commit.
    await queryRunner.query(
      `CREATE FUNCTION micurso_check_wallet_journal_sync(p_wallet_id uuid, p_balance bigint) RETURNS void LANGUAGE plpgsql AS $$ DECLARE v_journal bigint; BEGIN SELECT COALESCE(sum(p."amountCents"), 0) INTO v_journal FROM "ledger_postings" p JOIN "ledger_accounts" a ON a."id" = p."accountId" WHERE a."walletId" = p_wallet_id; IF v_journal <> p_balance THEN RAISE EXCEPTION 'wallet % cached balance % does not match journal %', p_wallet_id, p_balance, v_journal USING ERRCODE = 'P0001'; END IF; END $$`,
    );
    await queryRunner.query(
      `CREATE FUNCTION micurso_reconcile_wallet_on_posting() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE v_wallet_id uuid; v_balance bigint; BEGIN SELECT a."walletId" INTO v_wallet_id FROM "ledger_accounts" a WHERE a."id" = NEW."accountId"; IF v_wallet_id IS NULL THEN RETURN NULL; END IF; SELECT w."balanceCents" INTO v_balance FROM "wallets" w WHERE w."id" = v_wallet_id; IF v_balance IS NULL THEN RAISE EXCEPTION 'journal references missing wallet %', v_wallet_id USING ERRCODE = 'P0001'; END IF; PERFORM micurso_check_wallet_journal_sync(v_wallet_id, v_balance); RETURN NULL; END $$`,
    );
    await queryRunner.query(
      `CREATE CONSTRAINT TRIGGER "trg_ledger_postings_wallet_sync" AFTER INSERT ON "ledger_postings" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION micurso_reconcile_wallet_on_posting()`,
    );
    await queryRunner.query(
      `CREATE FUNCTION micurso_reconcile_wallet_on_balance() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM micurso_check_wallet_journal_sync(NEW."id", NEW."balanceCents"); RETURN NULL; END $$`,
    );
    await queryRunner.query(
      `CREATE CONSTRAINT TRIGGER "trg_wallets_balance_sync" AFTER UPDATE OF "balanceCents" ON "wallets" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION micurso_reconcile_wallet_on_balance()`,
    );

    await queryRunner.query(
      `INSERT INTO "ledger_accounts" ("kind", "systemCode", "currency") VALUES ('system', 'system:funding', 'USD'), ('system', 'system:course_revenue', 'USD') ON CONFLICT ("systemCode") DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_wallets_balance_sync" ON "wallets"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS micurso_reconcile_wallet_on_balance()`,
    );
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_ledger_postings_wallet_sync" ON "ledger_postings"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS micurso_reconcile_wallet_on_posting()`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS micurso_check_wallet_journal_sync(uuid, bigint)`,
    );
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_ledger_transactions_balanced" ON "ledger_transactions"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS micurso_check_ledger_transaction_balanced()`,
    );
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_ledger_postings_immutable" ON "ledger_postings"`,
    );
    await queryRunner.query(
      `DROP TRIGGER IF EXISTS "trg_ledger_transactions_immutable" ON "ledger_transactions"`,
    );
    await queryRunner.query(
      `DROP FUNCTION IF EXISTS micurso_reject_ledger_mutation()`,
    );

    await queryRunner.query(
      `ALTER TABLE "wallet_topups" DROP CONSTRAINT "FK_wallet_topups_credited_transaction"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_postings" DROP CONSTRAINT "FK_ledger_postings_account"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_postings" DROP CONSTRAINT "FK_ledger_postings_transaction"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_transactions" DROP CONSTRAINT "FK_ledger_transactions_target_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_transactions" DROP CONSTRAINT "FK_ledger_transactions_actor"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_transactions" DROP CONSTRAINT "FK_ledger_transactions_topup"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_topups" DROP CONSTRAINT "FK_wallet_topups_requested_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallet_topups" DROP CONSTRAINT "FK_wallet_topups_target_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ledger_accounts" DROP CONSTRAINT "FK_ledger_accounts_wallet"`,
    );
    await queryRunner.query(
      `ALTER TABLE "wallets" DROP CONSTRAINT "FK_wallets_user"`,
    );

    await queryRunner.query(
      `DROP INDEX "public"."idx_ledger_postings_account_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_ledger_postings_transaction_id"`,
    );
    await queryRunner.query(`DROP TABLE "ledger_postings"`);
    await queryRunner.query(
      `DROP INDEX "public"."UQ_ledger_transactions_topup"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_ledger_transactions_created_at_id"`,
    );
    await queryRunner.query(`DROP TABLE "ledger_transactions"`);
    await queryRunner.query(
      `DROP INDEX "public"."UQ_wallet_topups_credited_transaction"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_wallet_topups_idempotency"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_wallet_topups_target_created_at_id"`,
    );
    await queryRunner.query(`DROP TABLE "wallet_topups"`);
    await queryRunner.query(
      `DROP INDEX "public"."UQ_ledger_accounts_system_code"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_ledger_accounts_wallet_id"`,
    );
    await queryRunner.query(`DROP TABLE "ledger_accounts"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_wallets_user_id"`);
    await queryRunner.query(`DROP TABLE "wallets"`);
  }
}
