// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Course curriculum: ordered sections and their lessons.
 *
 * Both tables cascade from their parent (course → sections → lessons) because
 * curriculum is content, not history. Positions are 1-based and indexed with
 * the row id as a tie-breaker so concurrent writes cannot break read ordering.
 * Video URLs are external links; uploads do not exist in this phase.
 */
export class AddCourseCurriculum1793796466999 implements MigrationInterface {
  name = 'AddCourseCurriculum1793796466999';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "course_sections" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "courseId" uuid NOT NULL, "title" character varying(200) NOT NULL, "position" integer NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_course_sections_position" CHECK ("position" >= 1), CONSTRAINT "PK_course_sections" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_course_sections_course_position" ON "course_sections"  ("courseId", "position", "id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "lessons" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "sectionId" uuid NOT NULL, "title" character varying(200) NOT NULL, "description" text, "videoUrl" character varying(2048), "durationSeconds" integer, "isPreview" boolean NOT NULL DEFAULT false, "position" integer NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_lessons_position" CHECK ("position" >= 1), CONSTRAINT "CHK_lessons_duration_nonnegative" CHECK ("durationSeconds" IS NULL OR "durationSeconds" >= 0), CONSTRAINT "PK_lessons" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_lessons_section_position" ON "lessons"  ("sectionId", "position", "id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "course_sections" ADD CONSTRAINT "FK_course_sections_course" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ADD CONSTRAINT "FK_lessons_section" FOREIGN KEY ("sectionId") REFERENCES "course_sections"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lessons" DROP CONSTRAINT "FK_lessons_section"`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_sections" DROP CONSTRAINT "FK_course_sections_course"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_lessons_section_position"`,
    );
    await queryRunner.query(`DROP TABLE "lessons"`);
    await queryRunner.query(
      `DROP INDEX "public"."idx_course_sections_course_position"`,
    );
    await queryRunner.query(`DROP TABLE "course_sections"`);
  }
}
