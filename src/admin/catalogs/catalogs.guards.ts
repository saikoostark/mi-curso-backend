import { Injectable } from '@nestjs/common';
import { AttributeGuard } from '../../identity/guards/attribute.guard.js';
import { AttributesService } from '../../identity/attributes/attributes.service.js';
import { CATALOGS_ATTRIBUTES } from '../../courses/catalogs/catalogs.attributes.js';

/** Requires `catalogs:create`. */
@Injectable()
export class CanCreateCatalogs extends AttributeGuard {
  protected readonly attributeKeys = [CATALOGS_ATTRIBUTES.create.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `catalogs:read`. */
@Injectable()
export class CanReadCatalogs extends AttributeGuard {
  protected readonly attributeKeys = [CATALOGS_ATTRIBUTES.read.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `catalogs:update`. */
@Injectable()
export class CanUpdateCatalogs extends AttributeGuard {
  protected readonly attributeKeys = [CATALOGS_ATTRIBUTES.update.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `catalogs:delete`. */
@Injectable()
export class CanDeleteCatalogs extends AttributeGuard {
  protected readonly attributeKeys = [CATALOGS_ATTRIBUTES.delete.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}
