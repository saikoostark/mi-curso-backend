import { ApiProperty } from '@nestjs/swagger';
import type { Purchase } from './purchase.entity.js';
import type { PurchaseStatus } from './purchase.entity.js';

/**
 * One purchase (payment history) row as exposed to learners and admins.
 *
 * Money crosses JSON as decimal strings of USD cents, mirroring the wallet
 * journal; `amountCents` freezes the course price paid at that moment.
 */
export class PurchaseView {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ format: 'uuid', description: 'Learner who paid.' })
  buyerId: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Course owner at purchase time.',
  })
  sellerId: string;

  @ApiProperty({ format: 'uuid' })
  courseId: string;

  @ApiProperty({
    example: 'Practical NestJS APIs',
    description: 'Course title at read time.',
  })
  courseTitle: string;

  @ApiProperty({ example: '4900', description: 'Price paid in USD cents.' })
  amountCents: string;

  @ApiProperty({ example: 'USD' })
  currency: string;

  @ApiProperty({ enum: ['completed', 'refunded'], example: 'completed' })
  status: PurchaseStatus;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    description: 'Journal transaction that debited the wallet; null for free.',
  })
  purchaseTransactionId: string | null;

  @ApiProperty({
    format: 'uuid',
    nullable: true,
    description: 'Journal transaction that returned the funds; null until refund.',
  })
  refundTransactionId: string | null;

  @ApiProperty({ format: 'date-time' })
  purchasedAt: string;

  @ApiProperty({ format: 'date-time', nullable: true, example: null })
  refundedAt: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Buyer username; only populated by administrative reads.',
  })
  buyerUsername?: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Buyer email; only populated by administrative reads.',
  })
  buyerEmail?: string | null;
}

/**
 * Maps a loaded purchase entity (plus joined extras) to its view.
 *
 * @param entity - Persisted purchase row.
 * @param extras - Joined course title and, for admin reads, buyer columns.
 * @returns The purchase view.
 */
export function purchaseViewFromEntity(
  entity: Purchase,
  extras: { courseTitle: string; buyerUsername?: string; buyerEmail?: string },
): PurchaseView {
  return {
    id: entity.id,
    buyerId: entity.buyerId,
    sellerId: entity.sellerId,
    courseId: entity.courseId,
    courseTitle: extras.courseTitle,
    amountCents: entity.amountCents,
    currency: entity.currency,
    status: entity.status,
    purchaseTransactionId: entity.purchaseTransactionId,
    refundTransactionId: entity.refundTransactionId,
    purchasedAt: new Date(entity.createdAt).toISOString(),
    refundedAt: entity.refundedAt
      ? new Date(entity.refundedAt).toISOString()
      : null,
    ...(extras.buyerUsername !== undefined
      ? { buyerUsername: extras.buyerUsername }
      : {}),
    ...(extras.buyerEmail !== undefined
      ? { buyerEmail: extras.buyerEmail }
      : {}),
  };
}
