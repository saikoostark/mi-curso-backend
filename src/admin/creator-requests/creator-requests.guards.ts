import { Injectable } from '@nestjs/common';
import { AttributesService } from '../../identity/attributes/attributes.service.js';
import { CREATOR_REQUESTS_ATTRIBUTES } from '../../identity/creator-requests/creator-requests.attributes.js';
import { AttributeGuard } from '../../identity/guards/attribute.guard.js';

/**
 * Named capability guards for the creator-request review space.
 *
 * Reading the queue and deciding applications are separate capabilities so an
 * operator can inspect requests without being able to grant the creator flag.
 */

/** `creator_requests:read` — view creator requests and applicant summaries. */
@Injectable()
export class CanReadCreatorRequests extends AttributeGuard {
  protected readonly attributeKeys = [CREATOR_REQUESTS_ATTRIBUTES.read.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** `creator_requests:review` — decide requests and revoke the capability. */
@Injectable()
export class CanReviewCreatorRequests extends AttributeGuard {
  protected readonly attributeKeys = [CREATOR_REQUESTS_ATTRIBUTES.review.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}
