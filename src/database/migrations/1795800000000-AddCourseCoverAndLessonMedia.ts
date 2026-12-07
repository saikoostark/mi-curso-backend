// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Media surfaces on courses and lessons.
 *
 * - `courses.coverImageUrl` holds the public URL of an uploaded cover image.
 * - `lessons.videoAssetId` links a lesson to a managed (HLS) video asset so
 *   playback follows entitlement rules instead of being treated as an external
 *   link. The FK is SET NULL: deleting an asset leaves the lesson intact.
 * - `lesson_attachments` joins lessons to image/file assets. Rows cascade away
 *   with either side, so deleting an asset never leaves dangling references.
 */
export class AddCourseCoverAndLessonMedia1795800000000
  implements MigrationInterface
{
  name = 'AddCourseCoverAndLessonMedia1795800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "courses" ADD "coverImageUrl" character varying(2048)`,
    );
    await queryRunner.query(`ALTER TABLE "lessons" ADD "videoAssetId" uuid`);
    await queryRunner.query(
      `ALTER TABLE "lessons" ADD CONSTRAINT "FK_lessons_video_asset" FOREIGN KEY ("videoAssetId") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE TABLE "lesson_attachments" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "lessonId" uuid NOT NULL, "mediaAssetId" uuid NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_lesson_attachments" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_lesson_attachments_pair" ON "lesson_attachments"  ("lessonId", "mediaAssetId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_lesson_attachments_lesson_created" ON "lesson_attachments"  ("lessonId", "createdAt", "id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_attachments" ADD CONSTRAINT "FK_lesson_attachments_lesson" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_attachments" ADD CONSTRAINT "FK_lesson_attachments_media" FOREIGN KEY ("mediaAssetId") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lesson_attachments" DROP CONSTRAINT "FK_lesson_attachments_media"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_attachments" DROP CONSTRAINT "FK_lesson_attachments_lesson"`,
    );
    await queryRunner.query(`DROP TABLE "lesson_attachments"`);
    await queryRunner.query(
      `ALTER TABLE "lessons" DROP CONSTRAINT "FK_lessons_video_asset"`,
    );
    await queryRunner.query(`ALTER TABLE "lessons" DROP COLUMN "videoAssetId"`);
    await queryRunner.query(`ALTER TABLE "courses" DROP COLUMN "coverImageUrl"`);
  }
}
