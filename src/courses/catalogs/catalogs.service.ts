import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { CacheService } from '../../cache/cache.service.js';
import { uniqueViolationConstraint } from '../../database/unique-violation.js';
import { Catalog } from './catalog.entity.js';
import type { CatalogTreeNode, CatalogView } from './catalog.view.js';
import { CATALOG_ERRORS } from './catalogs.error-codes.js';

/** Cache key for the public catalog tree. */
const CATALOG_TREE_CACHE_KEY = 'catalogs:tree:v1';

/** The tree changes rarely; a short TTL bounds stale reads if invalidation fails. */
const CATALOG_TREE_TTL_MS = 5 * 60 * 1000;

/** Fields accepted when creating a catalog. */
export interface CreateCatalogInput {
  name: string;
  slug: string;
  description?: string | null;
  parentId?: string | null;
}

/** Mutable catalog fields; `undefined` leaves a field untouched. */
export interface UpdateCatalogChanges {
  name?: string;
  slug?: string;
  description?: string | null;
  parentId?: string | null;
}

/**
 * Owns the nested catalog tree: CRUD, hierarchy validation and the cached
 * public tree.
 *
 * Slugs are globally unique. Moving a node checks the whole ancestor chain so
 * the tree can never contain a cycle. Deletion is refused while children or
 * course links exist, keeping published course URLs stable.
 */
@Injectable()
export class CatalogsService {
  constructor(
    @InjectRepository(Catalog)
    private readonly catalogs: Repository<Catalog>,
    private readonly dataSource: DataSource,
    private readonly cache: CacheService,
  ) {}

  /**
   * Loads one catalog or fails.
   *
   * @param id - Catalog id.
   * @returns The catalog entity.
   * @throws NotFoundException when no such catalog exists.
   */
  async getById(id: string): Promise<Catalog> {
    const catalog = await this.catalogs.findOne({ where: { id } });
    if (!catalog) {
      throw new NotFoundException({
        code: CATALOG_ERRORS.catalogNotFound,
        message: 'Catalog not found.',
      });
    }

    return catalog;
  }

  /**
   * Loads one catalog as the flat management view.
   *
   * @param id - Catalog id.
   * @returns The catalog view.
   * @throws NotFoundException when no such catalog exists.
   */
  async detail(id: string): Promise<CatalogView> {
    return this.toView(await this.getById(id));
  }

  /**
   * Lists every catalog in deterministic flat order for management screens.
   *
   * @returns Flat catalog views, ordered by name and id.
   */
  async listFlat(): Promise<CatalogView[]> {
    const catalogs = await this.catalogs.find({
      order: { name: 'ASC', id: 'ASC' },
    });

    return catalogs.map((catalog) => this.toView(catalog));
  }

  /**
   * Returns the nested public catalog tree, using the cache when available.
   *
   * Cache failures never fail the request: the database remains the source of
   * truth, and the TTL bounds any stale document if invalidation cannot run.
   *
   * @returns Root nodes with recursively ordered children.
   */
  async tree(): Promise<CatalogTreeNode[]> {
    const cached = await this.cache
      .get<CatalogTreeNode[]>(CATALOG_TREE_CACHE_KEY)
      .catch(() => null);
    if (cached) {
      return cached;
    }

    const tree = buildCatalogTree(
      await this.catalogs.find({ order: { name: 'ASC', id: 'ASC' } }),
    );
    await this.cache
      .set(CATALOG_TREE_CACHE_KEY, tree, CATALOG_TREE_TTL_MS)
      .catch(() => undefined);

    return tree;
  }

  /**
   * Creates a catalog node.
   *
   * @param input - Name, slug, optional description and parent.
   * @returns The created catalog.
   * @throws NotFoundException when the parent does not exist.
   * @throws ConflictException when the slug is already taken.
   */
  async create(input: CreateCatalogInput): Promise<CatalogView> {
    if (await this.catalogs.existsBy({ slug: input.slug })) {
      throw new ConflictException({
        code: CATALOG_ERRORS.catalogSlugTaken,
        message: 'A catalog with that slug already exists.',
      });
    }

    if (input.parentId) {
      await this.getById(input.parentId);
    }

    try {
      const catalog = await this.catalogs.save(
        this.catalogs.create({
          name: input.name,
          slug: input.slug,
          description: input.description ?? null,
          parentId: input.parentId ?? null,
        }),
      );
      await this.invalidateTree();
      return this.toView(catalog);
    } catch (error) {
      if (uniqueViolationConstraint(error) === 'uq_catalogs_slug') {
        throw new ConflictException({
          code: CATALOG_ERRORS.catalogSlugTaken,
          message: 'A catalog with that slug already exists.',
        });
      }
      throw error;
    }
  }

  /**
   * Updates metadata or moves a node, rejecting cycles and duplicate slugs.
   *
   * @param id - Catalog id.
   * @param changes - Fields to change.
   * @returns The updated catalog.
   * @throws NotFoundException when the catalog or new parent does not exist.
   * @throws ConflictException when the slug is taken.
   * @throws BadRequestException when the move would create a cycle.
   */
  async update(
    id: string,
    changes: UpdateCatalogChanges,
  ): Promise<CatalogView> {
    const catalog = await this.getById(id);

    if (changes.slug !== undefined && changes.slug !== catalog.slug) {
      if (await this.catalogs.existsBy({ slug: changes.slug })) {
        throw new ConflictException({
          code: CATALOG_ERRORS.catalogSlugTaken,
          message: 'A catalog with that slug already exists.',
        });
      }
      catalog.slug = changes.slug;
    }

    if (changes.parentId !== undefined) {
      await this.assertNoCycle(id, changes.parentId);
      catalog.parentId = changes.parentId;
    }

    if (changes.name !== undefined) {
      catalog.name = changes.name;
    }
    if (changes.description !== undefined) {
      catalog.description = changes.description;
    }

    try {
      const saved = await this.catalogs.save(catalog);
      await this.invalidateTree();
      return this.toView(saved);
    } catch (error) {
      if (uniqueViolationConstraint(error) === 'uq_catalogs_slug') {
        throw new ConflictException({
          code: CATALOG_ERRORS.catalogSlugTaken,
          message: 'A catalog with that slug already exists.',
        });
      }
      throw error;
    }
  }

  /**
   * Deletes a catalog only when it is a leaf and no course references it.
   *
   * @param id - Catalog id.
   * @throws NotFoundException when no such catalog exists.
   * @throws ConflictException when children or course links still exist.
   */
  async remove(id: string): Promise<void> {
    await this.getById(id);

    if (await this.catalogs.existsBy({ parentId: id })) {
      throw new ConflictException({
        code: CATALOG_ERRORS.catalogHasChildren,
        message: 'Delete or move the child catalogs first.',
      });
    }

    if (await this.hasCourseLinks(id)) {
      throw new ConflictException({
        code: CATALOG_ERRORS.catalogInUse,
        message: 'This catalog is still attached to one or more courses.',
      });
    }

    try {
      await this.catalogs.delete({ id });
      await this.invalidateTree();
    } catch (error) {
      // A concurrent course link can win after the pre-check; the FK is the
      // final authority and translates to the same domain conflict.
      if (hasForeignKeyViolation(error)) {
        throw new ConflictException({
          code: CATALOG_ERRORS.catalogInUse,
          message: 'This catalog is still attached to one or more courses.',
        });
      }
      throw error;
    }
  }

  /** Clears the cached tree after a successful mutation. */
  private async invalidateTree(): Promise<void> {
    await this.cache.delete(CATALOG_TREE_CACHE_KEY).catch(() => undefined);
  }

  /** Checks whether any course link points at the catalog. */
  private async hasCourseLinks(catalogId: string): Promise<boolean> {
    const rows = await this.dataSource.query<{ exists: boolean }[]>(
      'SELECT 1 AS "exists" FROM "course_catalogs" WHERE "catalogId" = $1 LIMIT 1',
      [catalogId],
    );

    return rows.length > 0;
  }

  /**
   * Walks the ancestor chain of the proposed parent and rejects a move that
   * would make the catalog its own ancestor.
   *
   * @param catalogId - Catalog being moved.
   * @param parentId - Proposed parent, or `null` for a root.
   */
  private async assertNoCycle(
    catalogId: string,
    parentId: string | null,
  ): Promise<void> {
    if (parentId === null) {
      return;
    }
    if (parentId === catalogId) {
      throw cycleError();
    }

    const visited = new Set<string>([catalogId]);
    let cursor = await this.getById(parentId);

    while (cursor) {
      if (visited.has(cursor.id)) {
        throw cycleError();
      }
      visited.add(cursor.id);

      if (!cursor.parentId) {
        return;
      }

      const next = await this.catalogs.findOne({
        where: { id: cursor.parentId },
      });
      if (!next) {
        return;
      }
      cursor = next;
    }
  }

  /** Maps a catalog entity to the flat management view. */
  private toView(catalog: Catalog): CatalogView {
    return {
      id: catalog.id,
      name: catalog.name,
      slug: catalog.slug,
      description: catalog.description,
      parentId: catalog.parentId,
      createdAt: catalog.createdAt.toISOString(),
      updatedAt: catalog.updatedAt.toISOString(),
    };
  }
}

/**
 * Builds a nested catalog tree from a deterministically ordered flat list.
 *
 * Orphans (impossible under the FK, but possible with corrupted data) are
 * promoted to roots instead of disappearing from the response.
 *
 * @param catalogs - Catalog rows ordered by name and id.
 * @returns Root nodes with recursively ordered children.
 */
export function buildCatalogTree(catalogs: Catalog[]): CatalogTreeNode[] {
  const nodes = new Map<string, CatalogTreeNode>();
  for (const catalog of catalogs) {
    nodes.set(catalog.id, {
      id: catalog.id,
      name: catalog.name,
      slug: catalog.slug,
      description: catalog.description,
      parentId: catalog.parentId,
      children: [],
    });
  }

  const roots: CatalogTreeNode[] = [];
  for (const catalog of catalogs) {
    const node = nodes.get(catalog.id);
    if (!node) {
      continue;
    }

    const parent = catalog.parentId ? nodes.get(catalog.parentId) : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
}

/** Builds the domain exception for a cyclic move. */
function cycleError(): BadRequestException {
  return new BadRequestException({
    code: CATALOG_ERRORS.catalogCycle,
    message:
      'A catalog cannot be moved below itself or one of its descendants.',
  });
}

/** Detects a PostgreSQL foreign-key violation. */
function hasForeignKeyViolation(error: unknown): boolean {
  return (
    !!error &&
    typeof error === 'object' &&
    'code' in error &&
    (error as { code?: string }).code === '23503'
  );
}
