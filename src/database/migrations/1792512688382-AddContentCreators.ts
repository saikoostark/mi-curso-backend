// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Content-creator onboarding: account flag, public profile fields and the
 * creator-request history.
 *
 * `creator_requests` is append-only history; the partial unique index allows
 * at most one pending application per account, and the check constraint keeps
 * the status vocabulary stable. The flag defaults to `false`, so existing
 * accounts remain regular users until an admin approves an application.
 */
export class AddContentCreators1792512688382 implements MigrationInterface {
  name = 'AddContentCreators1792512688382';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "isContentCreator" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(`ALTER TABLE "user_profiles" ADD "bio" text`);
    await queryRunner.query(
      `ALTER TABLE "user_profiles" ADD "avatarUrl" character varying(2048)`,
    );

    await queryRunner.query(
      `CREATE TABLE "creator_requests" (` +
        `"id" uuid NOT NULL DEFAULT gen_random_uuid(), ` +
        `"userId" uuid NOT NULL, ` +
        `"status" character varying(16) NOT NULL, ` +
        `"motivation" text NOT NULL, ` +
        `"rejectionReason" character varying(500), ` +
        `"reviewedByUserId" uuid, ` +
        `"reviewedAt" TIMESTAMP WITH TIME ZONE, ` +
        `"createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
        `"updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), ` +
        `CONSTRAINT "PK_creator_requests" PRIMARY KEY ("id"), ` +
        `CONSTRAINT "CHK_creator_requests_status" ` +
        `CHECK ("status" IN ('pending', 'approved', 'rejected')))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_creator_requests_user_created_at" ` +
        `ON "creator_requests" ("userId", "createdAt")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_creator_requests_status_created_at" ` +
        `ON "creator_requests" ("status", "createdAt")`,
    );
    // The database is the final authority on "one pending request per user";
    // the service pre-check only improves the common, non-racing path.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_creator_requests_pending_user" ` +
        `ON "creator_requests" ("userId") WHERE "status" = 'pending'`,
    );
    await queryRunner.query(
      `ALTER TABLE "creator_requests" ADD CONSTRAINT "FK_creator_requests_user" ` +
        `FOREIGN KEY ("userId") REFERENCES "users"("id") ` +
        `ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "creator_requests" DROP CONSTRAINT "FK_creator_requests_user"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."uq_creator_requests_pending_user"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_creator_requests_status_created_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_creator_requests_user_created_at"`,
    );
    await queryRunner.query(`DROP TABLE "creator_requests"`);
    await queryRunner.query(
      `ALTER TABLE "user_profiles" DROP COLUMN "avatarUrl"`,
    );
    await queryRunner.query(`ALTER TABLE "user_profiles" DROP COLUMN "bio"`);
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "isContentCreator"`,
    );
  }
}
