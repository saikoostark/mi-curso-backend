import { ApiProperty } from '@nestjs/swagger';
import { CurriculumView, LessonView, SectionView } from '../curriculum.view.js';

/** Success envelope for the full curriculum. */
export class CurriculumResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: CurriculumView })
  data: CurriculumView;
}

/** Success envelope for one section with its lessons. */
export class SectionResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: SectionView })
  data: SectionView;
}

/** Success envelope for one lesson. */
export class LessonResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: LessonView })
  data: LessonView;
}
