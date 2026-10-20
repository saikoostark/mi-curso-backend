import { ApiProperty } from '@nestjs/swagger';
import { CreatorRequestView } from '../creator-request.view.js';

/** Data payload of `GET /auth/creator-request`. */
export class CreatorRequestMeDataDto {
  @ApiProperty({
    type: CreatorRequestView,
    nullable: true,
    description: 'The latest application, or `null` when never applied.',
  })
  request: CreatorRequestView | null;
}

/** Success envelope for a creator application. */
export class CreatorRequestResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: CreatorRequestView })
  data: CreatorRequestView;
}

/** Success envelope for the caller's latest creator application. */
export class CreatorRequestMeResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: CreatorRequestMeDataDto })
  data: CreatorRequestMeDataDto;
}
