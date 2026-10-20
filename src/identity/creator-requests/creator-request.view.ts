import { ApiProperty } from '@nestjs/swagger';
import type { UserProfile } from '../users/user-profile.entity.js';
import type { User } from '../users/user.entity.js';
import type {
  CreatorRequest,
  CreatorRequestStatus,
} from './creator-request.entity.js';

/**
 * Flat API representation of a creator application including the applicant's
 * public account summary.
 *
 * The same shape is used by the applicant (`GET /auth/creator-request`) and the
 * admin review queue; no credential material or private contact details beyond
 * the account identifiers are included.
 */
export class CreatorRequestView {
  @ApiProperty({
    format: 'uuid',
    example: '6f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({
    format: 'uuid',
    example: '8f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  userId: string;

  @ApiProperty({ format: 'email', example: 'jane@example.com' })
  email: string;

  @ApiProperty({ example: 'janedoe' })
  username: string;

  @ApiProperty({ type: String, nullable: true, example: 'Jane' })
  firstName: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Doe' })
  lastName: string | null;

  @ApiProperty({
    example: false,
    description: 'Current content-creator flag of the applicant.',
  })
  isContentCreator: boolean;

  @ApiProperty({
    enum: ['pending', 'approved', 'rejected'],
    example: 'pending',
  })
  status: CreatorRequestStatus;

  @ApiProperty({
    example: 'I want to publish a practical NestJS course.',
  })
  motivation: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Please add more detail about the course outline.',
  })
  rejectionReason: string | null;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    example: '6f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  reviewedByUserId: string | null;

  @ApiProperty({
    format: 'date-time',
    nullable: true,
    example: '2026-01-02T00:00:00.000Z',
  })
  reviewedAt: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  updatedAt: string;
}

/** Flat database projection used by the admin review read model. */
export interface CreatorRequestViewRow {
  id: string;
  userId: string;
  email: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  isContentCreator: boolean;
  status: CreatorRequestStatus;
  motivation: string;
  rejectionReason: string | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/**
 * Maps an entity plus its applicant to the public representation.
 *
 * @param request - Creator-request row.
 * @param user - Applicant account.
 * @param profile - Applicant profile, when present.
 * @returns The creator-request view.
 */
export function toCreatorRequestView(
  request: CreatorRequest,
  user: User,
  profile: UserProfile | null,
): CreatorRequestView {
  return toCreatorRequestViewFromRow({
    id: request.id,
    userId: request.userId,
    email: user.email,
    username: user.username,
    firstName: profile?.firstName ?? null,
    lastName: profile?.lastName ?? null,
    isContentCreator: user.isContentCreator,
    status: request.status,
    motivation: request.motivation,
    rejectionReason: request.rejectionReason,
    reviewedByUserId: request.reviewedByUserId,
    reviewedAt: request.reviewedAt,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
  });
}

/**
 * Maps a joined admin-read projection to the public representation.
 *
 * @param row - Raw row joining creator_requests, users and user_profiles.
 * @returns The creator-request view.
 */
export function toCreatorRequestViewFromRow(
  row: CreatorRequestViewRow,
): CreatorRequestView {
  return {
    id: row.id,
    userId: row.userId,
    email: row.email,
    username: row.username,
    firstName: row.firstName,
    lastName: row.lastName,
    isContentCreator: row.isContentCreator,
    status: row.status,
    motivation: row.motivation,
    rejectionReason: row.rejectionReason,
    reviewedByUserId: row.reviewedByUserId,
    reviewedAt: row.reviewedAt ? new Date(row.reviewedAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
    updatedAt: new Date(row.updatedAt).toISOString(),
  };
}
