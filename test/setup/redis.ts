import { createClient } from 'redis';
import { getTestRedisUrl } from './env.js';

/**
 * Removes every `auth:*` and `audit:rl:*` key from the dedicated test Redis
 * database.
 *
 * Uses `KEYS` on purpose: this is test code, the test database holds a
 * handful of keys, and it only runs between specs — never in production code.
 */
export async function clearAuthKeys(): Promise<void> {
  await clearKeys(['auth:*', 'audit:rl:*']);
}

/**
 * Removes cached catalog trees from the dedicated test Redis database.
 *
 * Catalog mutations invalidate their own cache, but specs also reset the
 * tables directly in `beforeEach`; clearing the key guarantees the next read
 * observes the truncated database rather than a previous test's tree.
 */
export async function clearCatalogKeys(): Promise<void> {
  await clearKeys(['catalogs:*']);
}

/** Deletes all keys matching the supplied patterns. */
async function clearKeys(patterns: string[]): Promise<void> {
  const client = createClient({ url: getTestRedisUrl() });
  client.on('error', () => undefined);
  await client.connect();

  try {
    const keys = (
      await Promise.all(patterns.map((pattern) => client.keys(pattern)))
    ).flat();
    if (keys.length > 0) {
      await client.del(keys);
    }
  } finally {
    await client.quit();
  }
}
