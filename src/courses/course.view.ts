import { ApiProperty } from '@nestjs/swagger';
import type { CourseStatus, CourseVisibility } from './course.entity.js';
import type { EnrollmentStatus } from '../enrollments/enrollment.entity.js';

/**
 * Caller-specific state attached to `GET /courses/:id`.
 *
 * Computed once per detail read so the frontend never infers entitlement from
 * aggregate fields like `enrollmentCount`. List responses omit this object.
 */
export class CourseViewerState {
  @ApiProperty({ example: false })
  isOwner: boolean;

  @ApiProperty({
    enum: ['active', 'revoked'],
    nullable: true,
    example: 'active',
    description:
      "The caller's durable enrollment state; null when never enrolled.",
  })
  enrollmentStatus: EnrollmentStatus | null;

  @ApiProperty({
    example: true,
    description:
      'Whether non-preview lesson content may be opened (owner, superuser or active enrollment).',
  })
  canAccessContent: boolean;

  @ApiProperty({
    example: true,
    description:
      'Whether this caller can acquire the course (published, public, not the owner, not already actively enrolled).',
  })
  isPurchasable: boolean;

  @ApiProperty({
    enum: ['anonymous', 'student'],
    nullable: true,
    example: null,
    description:
      'Set when an owner or admin is previewing the course as a learner; the viewer flags above already reflect the preview.',
  })
  previewAs: 'anonymous' | 'student' | null;
}

/** Public summary of the course owner; never includes contact or credentials. */
export class CourseOwnerView {
  @ApiProperty({
    format: 'uuid',
    example: '8f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({ example: 'janedoe' })
  username: string;

  @ApiProperty({ type: String, nullable: true, example: 'Jane' })
  firstName: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Doe' })
  lastName: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Backend instructor.' })
  bio: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'https://cdn.example.com/avatars/jane.png',
  })
  avatarUrl: string | null;
}

/** A catalog node attached to a course. */
export class CourseCatalogView {
  @ApiProperty({
    format: 'uuid',
    example: '6f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({ example: 'Backend development' })
  name: string;

  @ApiProperty({ example: 'backend-development' })
  slug: string;

  @ApiProperty({ format: 'uuid', nullable: true, example: null })
  parentId: string | null;
}

/**
 * Public course representation.
 *
 * Drafts and private courses are only returned to their owner or a superuser;
 * the read service itself does not enforce that visibility, so callers must go
 * through `CoursesService.findVisible` for the public route.
 */
export class CourseView {
  @ApiProperty({
    format: 'uuid',
    example: '1f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({
    format: 'uuid',
    example: '8f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  ownerId: string;

  @ApiProperty({ type: CourseOwnerView })
  owner: CourseOwnerView;

  @ApiProperty({ example: 'Practical NestJS APIs' })
  title: string;

  @ApiProperty({ example: 'practical-nestjs-apis' })
  slug: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'Build production-ready APIs with NestJS and Postgres.',
  })
  description: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'http://127.0.0.1:8888/buckets/app/raw/cover.jpg',
    description: 'Uploaded cover image URL; null uses the generated card.',
  })
  coverImageUrl: string | null;

  @ApiProperty({ example: 4900, description: 'Price in USD cents.' })
  priceCents: number;

  @ApiProperty({ enum: ['public', 'private'], example: 'public' })
  visibility: CourseVisibility;

  @ApiProperty({
    enum: ['draft', 'published', 'archived'],
    example: 'published',
  })
  status: CourseStatus;

  @ApiProperty({ example: 12, description: 'Denormalized enrollment count.' })
  enrollmentCount: number;

  @ApiProperty({
    example: 5400,
    description: 'Sum of the course lesson durations, in seconds.',
  })
  durationSeconds: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 4.5,
    description: 'Mean star rating rounded to two decimals; null when unrated.',
  })
  ratingAverage: number | null;

  @ApiProperty({ example: 8, description: 'Number of learner ratings.' })
  ratingCount: number;

  @ApiProperty({ example: 3, description: 'Number of course comments.' })
  commentCount: number;

  @ApiProperty({
    format: 'date-time',
    nullable: true,
    example: '2026-01-01T00:00:00.000Z',
  })
  publishedAt: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  updatedAt: string;

  @ApiProperty({
    type: [CourseCatalogView],
    description: 'Every attached catalog node, ordered by name.',
  })
  catalogs: CourseCatalogView[];

  @ApiProperty({
    type: CourseViewerState,
    nullable: true,
    description:
      'Caller-specific access state. Only populated by GET /courses/:id; other responses omit it.',
  })
  viewer?: CourseViewerState | null;
}

/** Raw joined row produced by `CoursesReadService`. */
export interface CourseViewRow {
  id: string;
  ownerId: string;
  title: string;
  slug: string;
  description: string | null;
  coverImageUrl: string | null;
  priceCents: number;
  visibility: CourseVisibility;
  status: CourseStatus;
  enrollmentCount: number;
  durationSeconds: number;
  ratingAverage: string | number | null;
  ratingCount: string | number;
  commentCount: string | number;
  publishedAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  ownerUsername: string;
  ownerFirstName: string | null;
  ownerLastName: string | null;
  ownerBio: string | null;
  ownerAvatarUrl: string | null;
}

/**
 * Maps a joined read projection to the public course view.
 *
 * @param row - Raw row joining courses, users and user_profiles.
 * @param catalogs - Attached catalog nodes, already ordered.
 * @returns The course view.
 */
export function toCourseViewFromRow(
  row: CourseViewRow,
  catalogs: CourseCatalogView[],
): CourseView {
  return {
    id: row.id,
    ownerId: row.ownerId,
    owner: {
      id: row.ownerId,
      username: row.ownerUsername,
      firstName: row.ownerFirstName,
      lastName: row.ownerLastName,
      bio: row.ownerBio,
      avatarUrl: row.ownerAvatarUrl,
    },
    title: row.title,
    slug: row.slug,
    description: row.description,
    coverImageUrl: row.coverImageUrl,
    priceCents: row.priceCents,
    visibility: row.visibility,
    status: row.status,
    enrollmentCount: row.enrollmentCount,
    durationSeconds: Number(row.durationSeconds ?? 0),
    ratingAverage:
      row.ratingAverage === null || row.ratingAverage === undefined
        ? null
        : Number(row.ratingAverage),
    ratingCount: Number(row.ratingCount ?? 0),
    commentCount: Number(row.commentCount ?? 0),
    publishedAt: toIso(row.publishedAt),
    createdAt: toIso(row.createdAt) as string,
    updatedAt: toIso(row.updatedAt) as string,
    catalogs,
  };
}

/** Converts a date column value to its ISO representation. */
function toIso(value: Date | string | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}
