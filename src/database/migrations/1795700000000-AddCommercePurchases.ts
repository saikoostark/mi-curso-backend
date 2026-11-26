// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Commerce purchases.
 *
 * Payment history for course acquisition: one row per completed (or refunded)
 * command, linked to the durable enrollment row and to both journal
 * transactions. Free acquisitions are recorded with amount 0 and no
 * transaction, so the purchases table alone answers how every enrollment was
 * granted. All FKs are RESTRICT: financial history survives everything.
 */
export class AddCommercePurchases1795700000000 implements MigrationInterface {
  name = 'AddCommercePurchases1795700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "purchases" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "buyerId" uuid NOT NULL, "sellerId" uuid NOT NULL, "courseId" uuid NOT NULL, "enrollmentId" uuid NOT NULL, "amountCents" bigint NOT NULL DEFAULT '0', "currency" character varying(3) NOT NULL DEFAULT 'USD', "status" character varying(16) NOT NULL DEFAULT 'completed', "idempotencyKey" character varying(255) NOT NULL, "purchaseTransactionId" uuid, "refundTransactionId" uuid, "refundedById" uuid, "refundIdempotencyKey" character varying(255), "refundReason" character varying(500), "refundedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_purchases_status" CHECK ("status" IN ('completed', 'refunded')), CONSTRAINT "CHK_purchases_refunded_state" CHECK (("status" = 'refunded') = ("refundedAt" IS NOT NULL)), CONSTRAINT "CHK_purchases_amount_nonnegative" CHECK ("amountCents" >= 0), CONSTRAINT "CHK_purchases_currency" CHECK ("currency" = 'USD'), CONSTRAINT "CHK_purchases_paid_has_transaction" CHECK (("amountCents" = 0) = ("purchaseTransactionId" IS NULL)), CONSTRAINT "PK_purchases" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_purchases_buyer_created_at_id" ON "purchases"  ("buyerId", "createdAt", "id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_purchases_course_created_at_id" ON "purchases"  ("courseId", "createdAt", "id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_purchases_status_created_at_id" ON "purchases"  ("status", "createdAt", "id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_purchases_idempotency" ON "purchases"  ("buyerId", "idempotencyKey") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_purchases_purchase_transaction" ON "purchases"  ("purchaseTransactionId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_purchases_refund_transaction" ON "purchases"  ("refundTransactionId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" ADD CONSTRAINT "FK_purchases_buyer" FOREIGN KEY ("buyerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" ADD CONSTRAINT "FK_purchases_seller" FOREIGN KEY ("sellerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" ADD CONSTRAINT "FK_purchases_course" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" ADD CONSTRAINT "FK_purchases_enrollment" FOREIGN KEY ("enrollmentId") REFERENCES "enrollments"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" ADD CONSTRAINT "FK_purchases_purchase_transaction" FOREIGN KEY ("purchaseTransactionId") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" ADD CONSTRAINT "FK_purchases_refund_transaction" FOREIGN KEY ("refundTransactionId") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" ADD CONSTRAINT "FK_purchases_refunded_by" FOREIGN KEY ("refundedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "purchases" DROP CONSTRAINT "FK_purchases_refunded_by"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" DROP CONSTRAINT "FK_purchases_refund_transaction"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" DROP CONSTRAINT "FK_purchases_purchase_transaction"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" DROP CONSTRAINT "FK_purchases_enrollment"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" DROP CONSTRAINT "FK_purchases_course"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" DROP CONSTRAINT "FK_purchases_seller"`,
    );
    await queryRunner.query(
      `ALTER TABLE "purchases" DROP CONSTRAINT "FK_purchases_buyer"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_purchases_refund_transaction"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_purchases_purchase_transaction"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_purchases_idempotency"`);
    await queryRunner.query(
      `DROP INDEX "public"."idx_purchases_status_created_at_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_purchases_course_created_at_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_purchases_buyer_created_at_id"`,
    );
    await queryRunner.query(`DROP TABLE "purchases"`);
  }
}
