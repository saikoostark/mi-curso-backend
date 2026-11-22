// `import type` is required (not just preferred): the e2e global setup runs
// migrations through plain Node, whose built-in TypeScript support does not
// elide value-imports that are only used as types (see AGENTS.md).
import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Media assets: one row per stored object (video/image/file) with its
 * presigned-upload lifecycle (`pending → uploaded → processing → ready/failed`)
 * and transcode progress. The row references the owner (RESTRICT) and keeps the
 * server-generated SeaweedFS storage key, public download URL and HLS playlist
 * URL. Media bytes never pass through the backend.
 */
export class AddMediaAssets1793961053210 implements MigrationInterface {
  name = 'AddMediaAssets1793961053210';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "media_assets" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "ownerId" uuid NOT NULL, "kind" character varying(16) NOT NULL, "status" character varying(16) NOT NULL DEFAULT 'pending', "progress" integer NOT NULL DEFAULT '0', "mimeType" character varying(255) NOT NULL, "sizeBytes" bigint NOT NULL, "storageKey" character varying(255) NOT NULL, "originalName" character varying(255) NOT NULL, "publicUrl" character varying(2048), "playbackUrl" character varying(2048), "durationSeconds" integer, "errorMessage" text, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_media_assets_duration_nonnegative" CHECK ("durationSeconds" IS NULL OR "durationSeconds" >= 0), CONSTRAINT "CHK_media_assets_size_nonnegative" CHECK ("sizeBytes" >= 0), CONSTRAINT "CHK_media_assets_progress" CHECK ("progress" >= 0 AND "progress" <= 100), CONSTRAINT "CHK_media_assets_status" CHECK ("status" IN ('pending', 'uploaded', 'processing', 'ready', 'failed')), CONSTRAINT "CHK_media_assets_kind" CHECK ("kind" IN ('video', 'image', 'file')), CONSTRAINT "PK_media_assets" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_media_assets_storage_key" ON "media_assets"  ("storageKey") `,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_media_assets_owner_created_at_id" ON "media_assets"  ("ownerId", "createdAt", "id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "media_assets" ADD CONSTRAINT "FK_media_assets_owner" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "media_assets" DROP CONSTRAINT "FK_media_assets_owner"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."idx_media_assets_owner_created_at_id"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_media_assets_storage_key"`,
    );
    await queryRunner.query(`DROP TABLE "media_assets"`);
  }
}
