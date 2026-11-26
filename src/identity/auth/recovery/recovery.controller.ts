import { Body, Controller, Headers, HttpCode, Ip, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiStandardErrors } from '../../../common/http/api-standard-errors.decorator.js';
import {
  MessageResponseDto,
  messageExample,
} from '../../../common/http/message-response.dto.js';
import { requestMeta } from '../auth.types.js';
import { ApproveRecoveryDto } from './dto/approve-recovery.dto.js';
import { ForgotPasswordDto } from './dto/forgot-password.dto.js';
import { RecoverAccountDto } from './dto/recover-account.dto.js';
import { ResetPasswordDto } from './dto/reset-password.dto.js';
import { RecoveryService } from './recovery.service.js';
import { RECOVERY_CONFLICT_DESCRIPTION } from './recovery.error-codes.js';

/**
 * Recovery journey (`/auth`): forgot-password, reset-password and the
 * self-service undelete of soft-deleted accounts.
 */
@ApiTags('Auth')
@ApiStandardErrors()
@Controller('auth')
export class RecoveryController {
  constructor(private readonly recovery: RecoveryService) {}

  /**
   * `POST /auth/forgot-password` — starts the reset flow (always generic).
   */
  @Post('forgot-password')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Start the password reset flow',
    description: 'Always answers generically to avoid account enumeration.',
  })
  @ApiOkResponse({
    type: MessageResponseDto,
    example: messageExample(
      'If an account exists for that email or username, a password reset email has been sent.',
    ),
  })
  forgotPassword(
    @Body() dto: ForgotPasswordDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ): Promise<{ message: string }> {
    return this.recovery.forgotPassword(
      dto.identifier,
      requestMeta(ip, userAgent),
    );
  }

  /**
   * `POST /auth/reset-password` — completes the reset flow with the token
   * from the emailed link.
   */
  @Post('reset-password')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Complete the password reset flow',
    description: 'Revokes every session after the password changes.',
  })
  @ApiOkResponse({
    type: MessageResponseDto,
    example: messageExample('Password has been reset. You can now log in.'),
  })
  resetPassword(@Body() dto: ResetPasswordDto): Promise<{ message: string }> {
    return this.recovery.resetPassword(
      dto.token,
      dto.newPassword,
      dto.passwordConfirm,
    );
  }

  /**
   * `POST /auth/recover-account` — starts recovery of a deleted account
   * (always generic).
   */
  @Post('recover-account')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Recover a deleted account',
    description:
      'Sends a one-hour recovery link to the email of a soft-deleted account whose address is not held by a live account. Always answers generically to avoid tombstone enumeration.',
  })
  @ApiOkResponse({
    type: MessageResponseDto,
    example: messageExample(
      'If a deleted account exists for that email, a recovery link has been sent.',
    ),
  })
  recoverAccount(
    @Body() dto: RecoverAccountDto,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ): Promise<{ message: string }> {
    return this.recovery.recoverAccount(dto.email, requestMeta(ip, userAgent));
  }

  /**
   * `POST /auth/recover-account/approve` — consumes the recovery link,
   * undeletes the account and mails a forced password reset.
   */
  @Post('recover-account/approve')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Complete deleted-account recovery',
    description: `Consumes the single-use token from the recovery email. The account comes back locked: a fresh password via the emailed reset link is required before login. ${RECOVERY_CONFLICT_DESCRIPTION}`,
  })
  @ApiOkResponse({
    type: MessageResponseDto,
    example: messageExample(
      'Account restored. Check your email to set a new password, then log in as usual.',
    ),
  })
  approveRecovery(
    @Body() dto: ApproveRecoveryDto,
  ): Promise<{ message: string }> {
    return this.recovery.approveRecovery(dto.token);
  }
}
