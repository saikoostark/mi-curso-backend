// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Staff flag, modelled after Django's `is_staff`.
 *
 * `isSuperuser` still bypasses every attribute check. `isStaff` grants access
 * to the administration surface; what a staff member may do there is decided
 * by the attributes they hold. Existing superusers become staff as well, so a
 * later revoke of the superuser flag leaves them with a normal staff account
 * instead of no access at all. Every other existing account keeps `false`.
 */
export class AddUserIsStaff1796000000000 implements MigrationInterface {
  name = 'AddUserIsStaff1796000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "isStaff" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `UPDATE "users" SET "isStaff" = true WHERE "isSuperuser" = true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "isStaff"`);
  }
}
