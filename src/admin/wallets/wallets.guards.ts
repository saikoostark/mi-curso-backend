import { Injectable } from '@nestjs/common';
import { AttributeGuard } from '../../identity/guards/attribute.guard.js';
import { AttributesService } from '../../identity/attributes/attributes.service.js';
import { WALLETS_ATTRIBUTES } from '../../wallets/wallets.attributes.js';

/** Requires `wallets:read`. */
@Injectable()
export class CanReadWallets extends AttributeGuard {
  protected readonly attributeKeys = [WALLETS_ATTRIBUTES.read.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `wallets:credit`. */
@Injectable()
export class CanCreditWallets extends AttributeGuard {
  protected readonly attributeKeys = [WALLETS_ATTRIBUTES.credit.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}
