// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Learner enrollments.
 *
 * One durable `(userId, courseId)` relationship per pair: a refund flips the
 * row to `revoked` (preserving history) and a later purchase reactivates the
 * same row, so `enrolledAt` always records the first acquisition. Both FKs are
 * RESTRICT so purchase/enrollment history survives course archiving, private
 * visibility and soft deletion.
 */
export class AddEnrollments1794100000000 implements MigrationInterface {
  name = 'AddEnrollments1794100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "enrollments" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "userId" uuid NOT NULL, "courseId" uuid NOT NULL, "status" character varying(16) NOT NULL DEFAULT 'active', "enrolledAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "revokedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_enrollments_status" CHECK ("status" IN ('active', 'revoked')), CONSTRAINT "CHK_enrollments_revoked_state" CHECK (("status" = 'active') = ("revokedAt" IS NULL)), CONSTRAINT "PK_enrollments" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_enrollments_user_course" ON "enrollments"  ("userId", "courseId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_enrollments_user_status_enrolled_at" ON "enrollments"  ("userId", "status", "enrolledAt", "id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_enrollments_course_status" ON "enrollments"  ("courseId", "status") `,
    );
    await queryRunner.query(
      `ALTER TABLE "enrollments" ADD CONSTRAINT "FK_enrollments_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "enrollments" ADD CONSTRAINT "FK_enrollments_course" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "enrollments" DROP CONSTRAINT "FK_enrollments_course"`,
    );
    await queryRunner.query(
      `ALTER TABLE "enrollments" DROP CONSTRAINT "FK_enrollments_user"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_enrollments_course_status"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_enrollments_user_status_enrolled_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_enrollments_user_course"`,
    );
    await queryRunner.query(`DROP TABLE "enrollments"`);
  }
}
