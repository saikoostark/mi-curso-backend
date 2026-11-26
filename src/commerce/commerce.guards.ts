import { Injectable } from '@nestjs/common';
import { AttributeGuard } from '../identity/guards/attribute.guard.js';
import { AttributesService } from '../identity/attributes/attributes.service.js';
import { PURCHASES_ATTRIBUTES } from './purchases.attributes.js';

/** Requires `purchases:read`. */
@Injectable()
export class CanReadPurchases extends AttributeGuard {
  protected readonly attributeKeys = [PURCHASES_ATTRIBUTES.read.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `purchases:refund`. */
@Injectable()
export class CanRefundPurchases extends AttributeGuard {
  protected readonly attributeKeys = [PURCHASES_ATTRIBUTES.refund.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}
