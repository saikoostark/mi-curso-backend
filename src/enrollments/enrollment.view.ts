import { ApiProperty } from '@nestjs/swagger';
import type {
  CourseStatus,
  CourseVisibility,
} from '../courses/course.entity.js';
import type { EnrollmentStatus } from './enrollment.entity.js';

/** Course summary attached to an enrollment row; joined through soft deletes. */
export class EnrolledCourseView {
  @ApiProperty({
    format: 'uuid',
    example: '1f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({ example: 'Practical NestJS APIs' })
  title: string;

  @ApiProperty({ example: 'practical-nestjs-apis' })
  slug: string;

  @ApiProperty({
    format: 'uuid',
    example: '8f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  ownerId: string;

  @ApiProperty({
    enum: ['draft', 'published', 'archived'],
    example: 'published',
  })
  status: CourseStatus;

  @ApiProperty({ enum: ['public', 'private'], example: 'public' })
  visibility: CourseVisibility;

  @ApiProperty({
    example: true,
    description:
      'False once the course is soft-deleted: history survives, content does not.',
  })
  contentAvailable: boolean;
}

/** One enrollment of the calling learner. */
export class EnrollmentView {
  @ApiProperty({
    format: 'uuid',
    example: '4f1a1e2a-2a5b-4f0e-9f1a-2a5b4f0e9f1a',
  })
  id: string;

  @ApiProperty({ enum: ['active', 'revoked'], example: 'active' })
  status: EnrollmentStatus;

  @ApiProperty({ format: 'date-time', example: '2026-01-01T00:00:00.000Z' })
  enrolledAt: string;

  @ApiProperty({
    format: 'date-time',
    nullable: true,
    example: null,
  })
  revokedAt: string | null;

  @ApiProperty({ type: EnrolledCourseView })
  course: EnrolledCourseView;
}
