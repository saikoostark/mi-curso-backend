// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Course/lesson engagement tables.
 *
 * - `course_comments`: public comments on a course (author, body).
 * - `lesson_comments`: comments on a lesson (author, body); writing one is
 *   gated by an active enrollment in the lesson's course.
 * - `course_ratings`: one 1-5 star rating per learner per course, enforced by a
 *   unique `(courseId, userId)` index and a value check.
 *
 * All three cascade from their course/lesson/author rows, so deleting content
 * or an account never leaves orphan engagement rows behind.
 */
export class AddEngagement1796100000000 implements MigrationInterface {
  name = 'AddEngagement1796100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "course_comments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "courseId" uuid NOT NULL,
        "authorId" uuid NOT NULL,
        "body" text NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_course_comments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_course_comments_course"
          FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_course_comments_author"
          FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_course_comments_course_created_at"
        ON "course_comments" ("courseId", "createdAt", "id")
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_course_comments_author"
        ON "course_comments" ("authorId")
    `);

    await queryRunner.query(`
      CREATE TABLE "lesson_comments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "lessonId" uuid NOT NULL,
        "authorId" uuid NOT NULL,
        "body" text NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_lesson_comments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_lesson_comments_lesson"
          FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_lesson_comments_author"
          FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_lesson_comments_lesson_created_at"
        ON "lesson_comments" ("lessonId", "createdAt", "id")
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_lesson_comments_author"
        ON "lesson_comments" ("authorId")
    `);

    await queryRunner.query(`
      CREATE TABLE "course_ratings" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "courseId" uuid NOT NULL,
        "userId" uuid NOT NULL,
        "rating" integer NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "updatedAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_course_ratings" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_course_ratings_value"
          CHECK ("rating" >= 1 AND "rating" <= 5),
        CONSTRAINT "FK_course_ratings_course"
          FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_course_ratings_user"
          FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_course_ratings_course_user"
        ON "course_ratings" ("courseId", "userId")
    `);
    await queryRunner.query(`
      CREATE INDEX "idx_course_ratings_course"
        ON "course_ratings" ("courseId")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "course_ratings"`);
    await queryRunner.query(`DROP TABLE "lesson_comments"`);
    await queryRunner.query(`DROP TABLE "course_comments"`);
  }
}
