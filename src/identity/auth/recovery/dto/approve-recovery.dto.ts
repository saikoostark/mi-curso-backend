import { IsNotEmpty, IsString } from 'class-validator';

/**
 * Payload for `POST /auth/recover-account/approve` — the single-use token
 * from the recovery email.
 */
export class ApproveRecoveryDto {
  @IsString()
  @IsNotEmpty()
  token: string;
}
