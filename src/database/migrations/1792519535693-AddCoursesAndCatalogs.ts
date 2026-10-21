// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Course/catalog core: nested catalogs, course rows and their explicit
 * many-to-many links.
 *
 * Course slugs are unique only among active rows because deletion is soft.
 * Trigram GIN indexes back the admin `%term%` title/slug search; the partial
 * unique index and both trigram indexes are invisible to entity schema sync
 * on purpose.
 */
export class AddCoursesAndCatalogs1792519535693 implements MigrationInterface {
  name = 'AddCoursesAndCatalogs1792519535693';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "courses" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "ownerId" uuid NOT NULL, "title" character varying(200) NOT NULL, "slug" character varying(120) NOT NULL, "description" text, "priceCents" integer NOT NULL DEFAULT '0', "visibility" character varying(16) NOT NULL DEFAULT 'public', "status" character varying(16) NOT NULL DEFAULT 'draft', "enrollmentCount" integer NOT NULL DEFAULT '0', "publishedAt" TIMESTAMP WITH TIME ZONE, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_courses_enrollment_nonnegative" CHECK ("enrollmentCount" >= 0), CONSTRAINT "CHK_courses_price_nonnegative" CHECK ("priceCents" >= 0), CONSTRAINT "CHK_courses_visibility" CHECK ("visibility" IN ('public', 'private')), CONSTRAINT "CHK_courses_status" CHECK ("status" IN ('draft', 'published', 'archived')), CONSTRAINT "PK_3f70a487cc718ad8eda4e6d58c9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_courses_created_at_id" ON "courses"  ("createdAt", "id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_courses_status_visibility_created_at" ON "courses"  ("status", "visibility", "createdAt", "id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_courses_owner_created_at" ON "courses"  ("ownerId", "createdAt", "id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_courses_slug_active" ON "courses"  ("slug") WHERE "deletedAt" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_courses_title_trgm" ON "courses" USING gin ("title" gin_trgm_ops)`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_courses_slug_trgm" ON "courses" USING gin ("slug" gin_trgm_ops)`,
    );
    await queryRunner.query(
      `CREATE TABLE "catalogs" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying(100) NOT NULL, "slug" character varying(120) NOT NULL, "description" text, "parentId" uuid, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1883399275415ee6107413fe6c3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_catalogs_parent_id" ON "catalogs"  ("parentId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_catalogs_slug" ON "catalogs"  ("slug") `,
    );
    await queryRunner.query(
      `CREATE TABLE "course_catalogs" ("courseId" uuid NOT NULL, "catalogId" uuid NOT NULL, CONSTRAINT "PK_df69113851e32ebfa065df74549" PRIMARY KEY ("courseId", "catalogId"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_course_catalogs_catalog_id" ON "course_catalogs"  ("catalogId") `,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" ADD CONSTRAINT "FK_courses_owner" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "catalogs" ADD CONSTRAINT "FK_catalogs_parent" FOREIGN KEY ("parentId") REFERENCES "catalogs"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_catalogs" ADD CONSTRAINT "FK_course_catalogs_course" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_catalogs" ADD CONSTRAINT "FK_course_catalogs_catalog" FOREIGN KEY ("catalogId") REFERENCES "catalogs"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "course_catalogs" DROP CONSTRAINT "FK_course_catalogs_catalog"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_catalogs" DROP CONSTRAINT "FK_course_catalogs_course"`,
    );
    await queryRunner.query(
      `ALTER TABLE "catalogs" DROP CONSTRAINT "FK_catalogs_parent"`,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" DROP CONSTRAINT "FK_courses_owner"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_course_catalogs_catalog_id"`,
    );
    await queryRunner.query(`DROP TABLE "course_catalogs"`);
    await queryRunner.query(`DROP INDEX "public"."uq_catalogs_slug"`);
    await queryRunner.query(`DROP INDEX "public"."idx_catalogs_parent_id"`);
    await queryRunner.query(`DROP TABLE "catalogs"`);
    await queryRunner.query(`DROP INDEX "public"."idx_courses_slug_trgm"`);
    await queryRunner.query(`DROP INDEX "public"."idx_courses_title_trgm"`);
    await queryRunner.query(`DROP INDEX "public"."uq_courses_slug_active"`);
    await queryRunner.query(
      `DROP INDEX "public"."idx_courses_owner_created_at"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_courses_status_visibility_created_at"`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_courses_created_at_id"`);
    await queryRunner.query(`DROP TABLE "courses"`);
  }
}
