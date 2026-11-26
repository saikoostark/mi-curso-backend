import { ApiProperty } from '@nestjs/swagger';

/** Payload of endpoints that only report a success message. */
export class MessageDataDto {
  @ApiProperty({
    example: 'Operation completed.',
    description:
      'Outcome of the action. Endpoints with a fixed contract message override the example at the route level.',
  })
  message: string;
}

/** Success envelope for message-only endpoints. */
export class MessageResponseDto {
  @ApiProperty({ example: true })
  success: true;

  @ApiProperty({ type: MessageDataDto })
  data: MessageDataDto;
}

/**
 * Builds a response `example` for message-only endpoints.
 *
 * Shared DTOs give Swagger UI one composite example for every route; routes
 * whose message is a fixed contract (anti-enumeration answers, verification
 * prompts) document the real string through this helper.
 *
 * @param message - The exact `data.message` the endpoint returns.
 * @returns The example object for `@Api*Response({ example })`.
 */
export function messageExample(message: string): MessageResponseDto {
  return { success: true, data: { message } };
}
