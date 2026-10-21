import { ConflictException } from '@nestjs/common';
import type { DataSource, Repository } from 'typeorm';
import type { CacheService } from '../../cache/cache.service.js';
import { Catalog } from './catalog.entity.js';
import { CATALOG_ERRORS } from './catalogs.error-codes.js';
import { buildCatalogTree, CatalogsService } from './catalogs.service.js';

const NOW = new Date('2026-01-01T00:00:00.000Z');

/** Builds a catalog entity for a unit test. */
function catalog(partial: Partial<Catalog> = {}): Catalog {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Backend',
    slug: 'backend',
    description: null,
    parentId: null,
    parent: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...partial,
  } as Catalog;
}

/** Creates the service with just enough repository/cache surface for the test. */
function buildService(
  options: {
    repo?: Partial<Repository<Catalog>>;
    cache?: Partial<CacheService>;
  } = {},
) {
  const repository = {
    find: vi.fn(),
    findOne: vi.fn(),
    findBy: vi.fn(),
    existsBy: vi.fn(),
    create: vi.fn((value) => value),
    save: vi.fn(),
    delete: vi.fn(),
    ...options.repo,
  };
  const cache = {
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue(undefined),
    delete: vi.fn().mockResolvedValue(undefined),
    ...options.cache,
  };
  const service = new CatalogsService(
    repository as unknown as Repository<Catalog>,
    {} as DataSource,
    cache as unknown as CacheService,
  );

  return { service, repository, cache };
}

describe('buildCatalogTree', () => {
  it('nests children and promotes orphans to roots', () => {
    const parent = catalog({ id: 'parent' });
    const child = catalog({ id: 'child', name: 'Child', parentId: 'parent' });
    const orphan = catalog({ id: 'orphan', name: 'Orphan', parentId: 'gone' });

    const tree = buildCatalogTree([parent, child, orphan]);

    expect(tree.map((node) => node.id)).toEqual(['parent', 'orphan']);
    expect(tree[0].children.map((node) => node.id)).toEqual(['child']);
  });
});

describe('CatalogsService', () => {
  it('caches the public tree and serves the cached value on the next read', async () => {
    const row = catalog();
    const tree = buildCatalogTree([row]);
    const { service, repository, cache } = buildService({
      repo: { find: vi.fn().mockResolvedValue([row]) },
      cache: {
        get: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(tree),
      },
    });

    await expect(service.tree()).resolves.toEqual(tree);
    await expect(service.tree()).resolves.toEqual(tree);

    expect(repository.find).toHaveBeenCalledTimes(1);
    expect(cache.set).toHaveBeenCalledWith(
      'catalogs:tree:v1',
      tree,
      5 * 60 * 1000,
    );
  });

  it('rejects a duplicate slug before writing', async () => {
    const { service, repository } = buildService({
      repo: { existsBy: vi.fn().mockResolvedValue(true) },
    });

    await expect(
      service.create({ name: 'Backend', slug: 'backend' }),
    ).rejects.toMatchObject({
      response: { code: CATALOG_ERRORS.catalogSlugTaken },
    });
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('maps a race-safe unique violation to the catalog conflict', async () => {
    const { service } = buildService({
      repo: {
        existsBy: vi.fn().mockResolvedValue(false),
        save: vi.fn().mockRejectedValue({
          code: '23505',
          constraint: 'uq_catalogs_slug',
        }),
      },
    });

    await expect(
      service.create({ name: 'Backend', slug: 'backend' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('invalidates the cached tree after a successful create', async () => {
    const row = catalog();
    const { service, cache } = buildService({
      repo: {
        existsBy: vi.fn().mockResolvedValue(false),
        save: vi.fn().mockResolvedValue(row),
      },
    });

    await service.create({ name: 'Backend', slug: 'backend' });

    expect(cache.delete).toHaveBeenCalledWith('catalogs:tree:v1');
  });

  it('rejects moving a catalog below its descendant', async () => {
    const parent = catalog({ id: 'parent' });
    const child = catalog({ id: 'child', parentId: 'parent' });
    const { service } = buildService({
      repo: {
        findOne: vi
          .fn()
          .mockResolvedValueOnce(parent)
          .mockResolvedValueOnce(child)
          .mockResolvedValueOnce(parent),
      },
    });

    await expect(
      service.update('parent', { parentId: 'child' }),
    ).rejects.toMatchObject({
      response: { code: CATALOG_ERRORS.catalogCycle },
    });
  });

  it('rejects deleting a catalog that still has children', async () => {
    const parent = catalog({ id: 'parent' });
    const { service } = buildService({
      repo: {
        findOne: vi.fn().mockResolvedValue(parent),
        existsBy: vi.fn().mockResolvedValue(true),
      },
    });

    await expect(service.remove('parent')).rejects.toMatchObject({
      response: { code: CATALOG_ERRORS.catalogHasChildren },
    });
  });

  it('returns a domain not-found for an unknown catalog', async () => {
    const { service } = buildService({
      repo: { findOne: vi.fn().mockResolvedValue(null) },
    });

    await expect(service.detail('missing')).rejects.toMatchObject({
      response: { code: CATALOG_ERRORS.catalogNotFound },
    });
  });
});
