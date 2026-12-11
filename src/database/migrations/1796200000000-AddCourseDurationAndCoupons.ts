// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Persisted course duration plus course coupons.
 *
 * `courses.durationSeconds` is the denormalized sum of every lesson duration,
 * backfilled here and maintained by the curriculum service on lesson writes.
 * Coupons are scoped to one course and redeemed at checkout; `coupon_redemptions`
 * records one redemption per learner per coupon (unique pair) and links it to
 * the purchase that used it.
 */
export class AddCourseDurationAndCoupons1796200000000
  implements MigrationInterface
{
  name = 'AddCourseDurationAndCoupons1796200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "courses" ADD "durationSeconds" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(`
      UPDATE "courses" course
      SET "durationSeconds" = COALESCE((
        SELECT SUM(lesson."durationSeconds")
        FROM "lessons" lesson
        INNER JOIN "course_sections" section ON section."id" = lesson."sectionId"
        WHERE section."courseId" = course."id"
      ), 0)
    `);
    await queryRunner.query(
      `ALTER TABLE "courses" ADD CONSTRAINT "CHK_courses_duration_nonnegative" CHECK ("durationSeconds" >= 0)`,
    );

    await queryRunner.query(`
      CREATE TABLE "coupons" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "courseId" uuid NOT NULL,
        "createdById" uuid NOT NULL,
        "code" varchar(64) NOT NULL,
        "title" varchar(200) NOT NULL,
        "type" varchar(16) NOT NULL,
        "value" integer NOT NULL,
        "active" boolean NOT NULL DEFAULT true,
        "startsAt" timestamptz,
        "expiresAt" timestamptz,
        "maxRedemptions" integer,
        "redemptionCount" integer NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_coupons" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_coupons_type" CHECK ("type" IN ('percent', 'fixed')),
        CONSTRAINT "CHK_coupons_value_positive" CHECK ("value" > 0),
        CONSTRAINT "CHK_coupons_percent_range" CHECK ("type" <> 'percent' OR "value" <= 100),
        CONSTRAINT "CHK_coupons_max_redemptions" CHECK ("maxRedemptions" IS NULL OR "maxRedemptions" > 0),
        CONSTRAINT "CHK_coupons_redemption_count" CHECK ("redemptionCount" >= 0),
        CONSTRAINT "FK_coupons_course"
          FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_coupons_created_by"
          FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_coupons_course_code"
        ON "coupons" ("courseId", "code")
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_coupons_course_created_at"
        ON "coupons" ("courseId", "createdAt", "id")
    `);

    await queryRunner.query(`
      CREATE TABLE "coupon_redemptions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "couponId" uuid NOT NULL,
        "courseId" uuid NOT NULL,
        "userId" uuid NOT NULL,
        "purchaseId" uuid,
        "discountCents" bigint NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_coupon_redemptions" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_coupon_redemptions_discount_nonnegative" CHECK ("discountCents" >= 0),
        CONSTRAINT "FK_coupon_redemptions_coupon"
          FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_coupon_redemptions_course"
          FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_coupon_redemptions_user"
          FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_coupon_redemptions_purchase"
          FOREIGN KEY ("purchaseId") REFERENCES "purchases"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_coupon_redemptions_coupon_user"
        ON "coupon_redemptions" ("couponId", "userId")
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_coupon_redemptions_purchase"
        ON "coupon_redemptions" ("purchaseId")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "coupon_redemptions"`);
    await queryRunner.query(`DROP TABLE "coupons"`);
    await queryRunner.query(
      `ALTER TABLE "courses" DROP CONSTRAINT "CHK_courses_duration_nonnegative"`,
    );
    await queryRunner.query(`ALTER TABLE "courses" DROP COLUMN "durationSeconds"`);
  }
}
