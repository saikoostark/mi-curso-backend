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
import { User } from '../users/user.entity.js';

/** Lifecycle of an application to become a content creator. */
export type CreatorRequestStatus = 'pending' | 'approved' | 'rejected';

/**
 * One application to the content-creator capability.
 *
 * Applications are append-only history: approval/rejection stamps the row
 * instead of deleting it, so an admin can always explain how a user got the
 * flag. A partial unique index (`uq_creator_requests_pending_user`) allows at
 * most one pending application per account; after a rejection the user may
 * apply again with a new row.
 *
 * `reviewedByUserId` intentionally is not a foreign key: the audit value must
 * survive a reviewer account being deleted or restored.
 */
@Entity('creator_requests')
@Index('uq_creator_requests_pending_user', ['userId'], {
  unique: true,
  where: `"status" = 'pending'`,
})
@Index('idx_creator_requests_status_created_at', ['status', 'createdAt'])
@Index('idx_creator_requests_user_created_at', ['userId', 'createdAt'])
@Check(
  'CHK_creator_requests_status',
  `"status" IN ('pending', 'approved', 'rejected')`,
)
export class CreatorRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_creator_requests_user',
  })
  user: Relation<User>;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 16 })
  status: CreatorRequestStatus;

  /** Applicant's explanation of what they intend to teach. */
  @Column({ type: 'text' })
  motivation: string;

  /** Admin-supplied reason for a rejection; `null` for pending/approved rows. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  rejectionReason: string | null;

  /** Reviewer account id; kept as a plain uuid for audit retention. */
  @Column({ type: 'uuid', nullable: true })
  reviewedByUserId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
