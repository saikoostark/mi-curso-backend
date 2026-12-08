// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Optional custom thumbnail for a lesson.
 *
 * `lessons.thumbnailUrl` holds the public URL of an uploaded image. NULL means
 * the lesson falls back to the poster the transcoder cuts from the video
 * (`poster.jpg` next to the HLS master playlist).
 */
export class AddLessonThumbnail1795900000000 implements MigrationInterface {
  name = 'AddLessonThumbnail1795900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lessons" ADD "thumbnailUrl" character varying(2048)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lessons" DROP COLUMN "thumbnailUrl"`);
  }
}
