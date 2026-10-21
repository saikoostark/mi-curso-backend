import { Injectable } from '@nestjs/common';
import type { CatalogView } from '../../courses/catalogs/catalog.view.js';
import type {
  CreateCatalogInput,
  UpdateCatalogChanges,
} from '../../courses/catalogs/catalogs.service.js';
import { CatalogsService } from '../../courses/catalogs/catalogs.service.js';

/**
 * Administrative catalog use cases.
 *
 * The domain service owns hierarchy validation and cache invalidation; this
 * layer exists so the admin module depends on a management-shaped API rather
 * than reaching into the public controller's domain service directly.
 */
@Injectable()
export class AdminCatalogsService {
  constructor(private readonly catalogs: CatalogsService) {}

  /** @returns Every catalog in flat name order. */
  list(): Promise<CatalogView[]> {
    return this.catalogs.listFlat();
  }

  /** @param id - Catalog id. @returns The catalog view. */
  detail(id: string): Promise<CatalogView> {
    return this.catalogs.detail(id);
  }

  /** @param input - Catalog fields. @returns The created catalog. */
  create(input: CreateCatalogInput): Promise<CatalogView> {
    return this.catalogs.create(input);
  }

  /** @param id - Catalog id. @param changes - Fields to change. */
  update(id: string, changes: UpdateCatalogChanges): Promise<CatalogView> {
    return this.catalogs.update(id, changes);
  }

  /** @param id - Catalog id. */
  remove(id: string): Promise<void> {
    return this.catalogs.remove(id);
  }
}
