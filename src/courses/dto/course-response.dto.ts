import { ApiProperty } from '@nestjs/swagger';
import { PaginationMeta } from '../../common/http/pagination.js';
import { CourseView } from '../course.view.js';

/** Paged list payload for the owner and admin course lists. */
export class CourseListDataDto {
  @ApiProperty({ type: [CourseView], description: 'Courses on this page.' })
  page: CourseView[];

  @ApiProperty({
    type: () => PaginationMeta,
    description: 'Pagination metadata for the page.',
  })
  pagination: PaginationMeta;
}

/** Success envelope for a paged course list. */
export class CourseListResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: CourseListDataDto })
  data: CourseListDataDto;
}

/** Success envelope for one course. */
export class CourseResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: CourseView })
  data: CourseView;
}
