import { Injectable } from '@nestjs/common';
import { AttributeGuard } from '../../identity/guards/attribute.guard.js';
import { AttributesService } from '../../identity/attributes/attributes.service.js';
import { COURSES_ATTRIBUTES } from '../../courses/courses.attributes.js';

/** Requires `courses:create`. */
@Injectable()
export class CanCreateCourses extends AttributeGuard {
  protected readonly attributeKeys = [COURSES_ATTRIBUTES.create.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `courses:read`. */
@Injectable()
export class CanReadCourses extends AttributeGuard {
  protected readonly attributeKeys = [COURSES_ATTRIBUTES.read.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `courses:update`. */
@Injectable()
export class CanUpdateCourses extends AttributeGuard {
  protected readonly attributeKeys = [COURSES_ATTRIBUTES.update.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}

/** Requires `courses:delete`. */
@Injectable()
export class CanDeleteCourses extends AttributeGuard {
  protected readonly attributeKeys = [COURSES_ATTRIBUTES.delete.key];

  constructor(attributes: AttributesService) {
    super(attributes);
  }
}
