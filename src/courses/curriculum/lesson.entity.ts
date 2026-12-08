import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { MediaAsset } from '../../media/media.entity.js';
import { CourseSection } from './course-section.entity.js';

/**
 * One lesson inside a curriculum section.
 *
 * `videoUrl` is an external http(s) link (this phase has no uploads).
 * `isPreview` marks a lesson whose content may be shown to anonymous readers of
 * a published public course; every other lesson's URL stays private until the
 * enrollment/commerce phase can check entitlements.
 */
@Entity('lessons')
@Index('idx_lessons_section_position', ['sectionId', 'position', 'id'])
@Check('CHK_lessons_position', '"position" >= 1')
@Check(
  'CHK_lessons_duration_nonnegative',
  '"durationSeconds" IS NULL OR "durationSeconds" >= 0',
)
export class Lesson {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_lessons' })
  id: string;

  @ManyToOne(() => CourseSection, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'sectionId',
    foreignKeyConstraintName: 'FK_lessons_section',
  })
  section: Relation<CourseSection>;

  @Column({ type: 'uuid' })
  sectionId: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  videoUrl: string | null;

  /**
   * Managed video asset (transcoded HLS) played by this lesson. When set it
   * takes precedence over `videoUrl`, and entitlement rules apply instead of
   * the external-link `insecure` state.
   */
  @ManyToOne(() => MediaAsset, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({
    name: 'videoAssetId',
    foreignKeyConstraintName: 'FK_lessons_video_asset',
  })
  videoAsset: Relation<MediaAsset> | null;

  @Column({ type: 'uuid', nullable: true })
  videoAssetId: string | null;

  /**
   * Optional custom thumbnail (public URL of an uploaded image). When null the
   * lesson falls back to the poster cut from its video by the transcoder.
   */
  @Column({ type: 'varchar', length: 2048, nullable: true })
  thumbnailUrl: string | null;

  @Column({ type: 'int', nullable: true })
  durationSeconds: number | null;

  /** Whether the lesson content is exposed to anonymous readers. */
  @Column({ type: 'boolean', default: false })
  isPreview: boolean;

  /** 1-based sort position within the section. */
  @Column({ type: 'int' })
  position: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
