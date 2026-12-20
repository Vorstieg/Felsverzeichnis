import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCragCache } from '$lib/assets/js/crag-cache';

function makeCache() {
	const entries = new Map();
	return {
		match: vi.fn(async (url) => {
			const key = typeof url === 'string' ? url : url.url;
			return entries.get(key)?.clone();
		}),
		put: vi.fn(async (url, response) => {
			const key = typeof url === 'string' ? url : url.url;
			entries.set(key, response.clone());
		}),
		keys: vi.fn(async () => Array.from(entries.keys(), (url) => ({ url }))),
		delete: vi.fn(async (req) => entries.delete(typeof req === 'string' ? req : req.url)),
		entries
	};
}

describe('crag cache helpers', () => {
	let cache;
	let caches;

	beforeEach(() => {
		cache = makeCache();
		caches = { open: vi.fn(async () => cache) };
	});

	it('normalizes trailing folder slashes during prefetch', async () => {
		const fetch = vi.fn(async (url) => {
			if (url.endsWith('/hash.txt')) return new Response('hash-1');
			if (url.endsWith('/?recursive=true')) {
				return new Response(JSON.stringify([{ type: 'dir', path: 'images' }]));
			}
			return new Response('[]');
		});
		const { cacheCragFolder } = createCragCache({
			apiUrl: 'https://example.test/api/fs',
			fetch,
			cacheStorage: caches
		});

		await cacheCragFolder('areas/alpine-crag/north/');

		expect(fetch).toHaveBeenCalledWith(
			'https://example.test/api/fs/areas/alpine-crag/north/?recursive=true'
		);
		expect(fetch).not.toHaveBeenCalledWith(
			'https://example.test/api/fs/areas/alpine-crag/north//?recursive=true'
		);
	});

	it('caches JSON on fetch miss, serves subsequent reads from cache, and memoizes 404s', async () => {
		const fetch = vi.fn(async (url) => {
			if (url.endsWith('/crag.json')) {
				return new Response(JSON.stringify({ properties: { name: 'Crag' } }), { status: 200 });
			}
			return new Response(null, { status: 404 });
		});
		const cragCache = createCragCache({
			apiUrl: 'https://example.test/api/fs',
			fetch,
			useCache: true,
			cacheStorage: caches
		});

		expect(await cragCache.fetchEntry('areas/crag/crag.json')).toEqual({
			properties: { name: 'Crag' }
		});
		expect(await cragCache.fetchEntry('areas/crag/crag.json')).toEqual({
			properties: { name: 'Crag' }
		});
		expect(fetch).toHaveBeenCalledTimes(1);

		expect(await cragCache.fetchAccess('areas/areas-access.json')).toBeNull();
		expect(await cragCache.fetchAccess('areas/areas-access.json')).toBeNull();
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it('invalidates cached folder entries when expectedHash differs from cached hash.txt', async () => {
		const prefix = 'https://example.test/api/fs/areas/crag';
		cache.entries.set(`${prefix}/hash.txt`, new Response('old-hash'));
		cache.entries.set(`${prefix}/crag.json`, new Response('{"stale":true}'));
		cache.entries.set(prefix, new Response('[]'));

		const cragCache = createCragCache({
			apiUrl: 'https://example.test/api/fs',
			fetch: vi.fn(),
			useCache: true,
			cacheStorage: caches
		});

		expect(await cragCache.invalidateIfStale('areas/crag', 'old-hash')).toBe(false);
		expect(cache.entries.has(`${prefix}/crag.json`)).toBe(true);

		expect(await cragCache.invalidateIfStale('areas/crag', 'new-hash')).toBe(true);
		expect(cache.entries.has(`${prefix}/crag.json`)).toBe(false);
		expect(cache.entries.has(prefix)).toBe(false);
	});

	it('skips hash.txt fetch when expectedHash is provided', async () => {
		const fetch = vi.fn(async (url) => {
			if (url.endsWith('/?recursive=true')) {
				return new Response(
					JSON.stringify([
						{ type: 'file', name: 'crag.json', path: 'crag.json' },
						{ type: 'file', name: 'hash.txt', path: 'hash.txt' }
					])
				);
			}
			return new Response('{}');
		});
		const { cacheCragFolder } = createCragCache({
			apiUrl: 'https://example.test/api/fs',
			fetch,
			useCache: true,
			cacheStorage: caches
		});

		await cacheCragFolder('areas/crag', 'abc123');

		expect(fetch).not.toHaveBeenCalledWith('https://example.test/api/fs/areas/crag/hash.txt');
		expect(cache.entries.has('https://example.test/api/fs/areas/crag/crag.json')).toBe(true);
		expect(cache.entries.has('https://example.test/api/fs/areas/crag/hash.txt')).toBe(true);
	});
});
