import { Module } from '@nestjs/common';
import { IdentityModule } from '../../identity/identity.module.js';
import { CatalogsModule } from '../../courses/catalogs/catalogs.module.js';
import { AdminCatalogsController } from './admin-catalogs.controller.js';
import { AdminCatalogsService } from './admin-catalogs.service.js';
import {
  CanCreateCatalogs,
  CanDeleteCatalogs,
  CanReadCatalogs,
  CanUpdateCatalogs,
} from './catalogs.guards.js';

/**
 * Administrative catalog routes and their capability guards.
 *
 * `IdentityModule` supplies the JWT guard and attribute engine; the domain
 * service stays in `CatalogsModule`.
 */
@Module({
  imports: [IdentityModule, CatalogsModule],
  controllers: [AdminCatalogsController],
  providers: [
    AdminCatalogsService,
    CanCreateCatalogs,
    CanReadCatalogs,
    CanUpdateCatalogs,
    CanDeleteCatalogs,
  ],
})
export class AdminCatalogsModule {}
