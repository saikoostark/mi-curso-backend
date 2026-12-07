import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { MediaAsset } from '../../media/media.entity.js';
import { Lesson } from './lesson.entity.js';

/**
 * One media asset (image or file) attached to a lesson.
 *
 * Attachments are a join row rather than a column so the same uploaded asset
 * can back several lessons without duplicating storage. Deleting the lesson
 * removes its rows; deleting the asset removes them too, which is why lesson
 * deletions never touch the media library itself.
 */
@Entity('lesson_attachments')
@Index('UQ_lesson_attachments_pair', ['lessonId', 'mediaAssetId'], {
  unique: true,
})
@Index('idx_lesson_attachments_lesson_created', [
  'lessonId',
  'createdAt',
  'id',
])
export class LessonAttachment {
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_lesson_attachments',
  })
  id: string;

  @ManyToOne(() => Lesson, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'lessonId',
    foreignKeyConstraintName: 'FK_lesson_attachments_lesson',
  })
  lesson: Relation<Lesson>;

  @Column({ type: 'uuid' })
  lessonId: string;

  @ManyToOne(() => MediaAsset, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'mediaAssetId',
    foreignKeyConstraintName: 'FK_lesson_attachments_media',
  })
  mediaAsset: Relation<MediaAsset>;

  @Column({ type: 'uuid' })
  mediaAssetId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
