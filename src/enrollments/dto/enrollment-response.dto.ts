import { ApiProperty } from '@nestjs/swagger';
import { PaginationMeta } from '../../common/http/pagination.js';
import { EnrollmentView } from '../enrollment.view.js';

/** Paged enrollment payload inside the standard envelope. */
export class EnrollmentListDataDto {
  @ApiProperty({
    type: [EnrollmentView],
    description: 'Active enrollments on this page, newest first.',
  })
  page: EnrollmentView[];

  @ApiProperty({ type: PaginationMeta })
  pagination: PaginationMeta;
}

/** Success envelope for `GET /enrollments/mine`. */
export class EnrollmentListResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: EnrollmentListDataDto })
  data: EnrollmentListDataDto;
}
