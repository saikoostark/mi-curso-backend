import { Injectable } from '@nestjs/common';
import { AttributesService } from '../../identity/attributes/attributes.service.js';
import { AttributeGuard } from '../../identity/guards/attribute.guard.js';
import { COUPONS_ATTRIBUTES } from '../../coupons/coupons.attributes.js';

/** Requires `coupons:create`. */
@Injectable()
export class CanCreateCoupons extends AttributeGuard {
  protected readonly attributeKeys = [COUPONS_ATTRIBUTES.create.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `coupons:read`. */
@Injectable()
export class CanReadCoupons extends AttributeGuard {
  protected readonly attributeKeys = [COUPONS_ATTRIBUTES.read.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `coupons:update`. */
@Injectable()
export class CanUpdateCoupons extends AttributeGuard {
  protected readonly attributeKeys = [COUPONS_ATTRIBUTES.update.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `coupons:delete`. */
@Injectable()
export class CanDeleteCoupons extends AttributeGuard {
  protected readonly attributeKeys = [COUPONS_ATTRIBUTES.delete.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}
