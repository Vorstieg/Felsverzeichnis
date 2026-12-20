import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerServiceWorker } from '../../src/lib/service-worker-runtime.js';

function makeCache() {
	const entries = new Map();
	return {
		add: vi.fn(async (asset) => entries.set(asset, new Response(`cached ${asset}`))),
		match: vi.fn(async (request) =>
			entries.get(typeof request === 'string' ? request : request.url)
		),
		put: vi.fn(async (request, response) =>
			entries.set(typeof request === 'string' ? request : request.url, response)
		),
		entries
	};
}

async function loadWorker(overrides = {}) {
	const listeners = new Map();
	const scope = {
		location: { origin: 'https://example.test' },
		addEventListener: vi.fn((type, handler) => listeners.set(type, handler)),
		skipWaiting: vi.fn(),
		clients: { claim: vi.fn() },
		...overrides.scope
	};
	registerServiceWorker(scope, {
		build: ['/app.js'],
		files: ['/icon.svg'],
		version: 'test',
		cacheStorage: globalThis.caches,
		fetcher: globalThis.fetch,
		...overrides.options
	});
	return { listeners, scope };
}

function event(request) {
	let responsePromise;
	return {
		request,
		waitUntil: vi.fn((promise) => promise),
		respondWith: vi.fn((promise) => {
			responsePromise = promise;
		}),
		get responsePromise() {
			return responsePromise;
		}
	};
}

describe('service worker', () => {
	let cachesByName;
	let cache;
	let cragCache;

	beforeEach(() => {
		vi.restoreAllMocks();
		cache = makeCache();
		cragCache = makeCache();
		cachesByName = new Map([
			['cache-test', cache],
			['felslager-crags', cragCache],
			['old-cache', makeCache()]
		]);
		vi.stubGlobal('caches', {
			open: vi.fn(async (name) => cachesByName.get(name)),
			keys: vi.fn(async () => [...cachesByName.keys()]),
			delete: vi.fn(async (name) => cachesByName.delete(name)),
			match: vi.fn(async (request) => {
				for (const candidate of cachesByName.values()) {
					const result = await candidate.match(request);
					if (result) return result;
				}
				return undefined;
			})
		});
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('caches install assets and tolerates an individual asset failure', async () => {
		cache.add.mockImplementation(async (asset) => {
			if (asset === '/icon.svg') throw new Error('404');
			cache.entries.set(asset, new Response(`cached ${asset}`));
		});
		const { listeners, scope } = await loadWorker();
		const install = event();
		listeners.get('install')(install);
		await install.waitUntil.mock.calls[0][0];

		expect(cache.add).toHaveBeenCalledWith('/app.js');
		expect(cache.add).toHaveBeenCalledWith('/icon.svg');
		expect(scope.skipWaiting).toHaveBeenCalled();
	});

	it('excludes heavy and non-essential static assets from install precaching', async () => {
		const { listeners } = await loadWorker({
			options: {
				files: [
					'/icon.svg',
					'/guides/felsstudio/02-bischofsmuetze.png',
					'/3dtiles/efeugrat/lod0.b3dm',
					'/banner.png',
					'/convert.bash',
					'/ruine-dürnstein-transformed.glb'
				]
			}
		});
		const install = event();
		listeners.get('install')(install);
		await install.waitUntil.mock.calls[0][0];

		expect(cache.add).toHaveBeenCalledWith('/app.js');
		expect(cache.add).toHaveBeenCalledWith('/icon.svg');
		expect(cache.add).not.toHaveBeenCalledWith('/guides/felsstudio/02-bischofsmuetze.png');
		expect(cache.add).not.toHaveBeenCalledWith('/3dtiles/efeugrat/lod0.b3dm');
		expect(cache.add).not.toHaveBeenCalledWith('/banner.png');
		expect(cache.add).not.toHaveBeenCalledWith('/convert.bash');
		expect(cache.add).not.toHaveBeenCalledWith('/ruine-dürnstein-transformed.glb');
	});

	it('deletes old caches but preserves the app and crag caches', async () => {
		const { listeners, scope } = await loadWorker();
		const activate = event();
		listeners.get('activate')(activate);
		await activate.waitUntil.mock.calls[0][0];

		expect(caches.delete).toHaveBeenCalledWith('old-cache');
		expect(caches.delete).not.toHaveBeenCalledWith('cache-test');
		expect(caches.delete).not.toHaveBeenCalledWith('felslager-crags');
		expect(scope.clients.claim).toHaveBeenCalled();
	});

	it('uses cache-first behavior for API requests and populates felslager-crags on miss', async () => {
		const fetchMock = vi.fn(async () => new Response('fresh api', { status: 200 }));
		vi.stubGlobal('fetch', fetchMock);
		const { listeners } = await loadWorker();

		const request = new Request('https://lager.example.test/api/fs/areas/a.json');
		const firstEvent = event(request);
		listeners.get('fetch')(firstEvent);
		expect(await (await firstEvent.responsePromise).text()).toBe('fresh api');
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(cragCache.entries.has(request.url)).toBe(true);

		const secondEvent = event(request);
		listeners.get('fetch')(secondEvent);
		expect(await (await secondEvent.responsePromise).text()).toBe('fresh api');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('always checks network for hash.txt so cached crags can detect updates', async () => {
		const request = new Request('https://lager.example.test/api/fs/areas/a/hash.txt');
		cragCache.entries.set(request.url, new Response('old-hash'));
		const fetchMock = vi.fn(async () => new Response('new-hash', { status: 200 }));
		vi.stubGlobal('fetch', fetchMock);

		const { listeners } = await loadWorker();
		const fetchEvent = event(request);
		listeners.get('fetch')(fetchEvent);

		expect(await (await fetchEvent.responsePromise).text()).toBe('new-hash');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('caches fels-layer.json on network fetch and falls back to cache offline', async () => {
		const request = new Request('https://lager.example.test/api/fs/fels-layer.json');
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(new Response('{"features":[]}', { status: 200 }))
			.mockRejectedValueOnce(new Error('offline'));
		vi.stubGlobal('fetch', fetchMock);

		const { listeners } = await loadWorker();
		const onlineEvent = event(request);
		listeners.get('fetch')(onlineEvent);
		expect(await (await onlineEvent.responsePromise).text()).toBe('{"features":[]}');
		expect(cragCache.entries.has(request.url)).toBe(true);

		const offlineEvent = event(request);
		listeners.get('fetch')(offlineEvent);
		expect(await (await offlineEvent.responsePromise).text()).toBe('{"features":[]}');
	});

	it('falls back to cached app responses when the network fails', async () => {
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
		const { listeners } = await loadWorker();
		const request = new Request('https://example.test/map');
		cache.entries.set(request.url, new Response('cached page'));
		const fetchEvent = event(request);
		listeners.get('fetch')(fetchEvent);

		expect(await (await fetchEvent.responsePromise).text()).toBe('cached page');
	});

	it('ignores third-party non-API requests such as map tiles', async () => {
		const { listeners } = await loadWorker();
		const fetchEvent = event(new Request('https://api.maptiler.com/tiles/v3/10/558/355.pbf'));
		listeners.get('fetch')(fetchEvent);

		expect(fetchEvent.respondWith).not.toHaveBeenCalled();
	});

	it('does not intercept non-GET requests', async () => {
		const { listeners } = await loadWorker();
		const fetchEvent = event(new Request('https://example.test/api/fs/update', { method: 'POST' }));
		listeners.get('fetch')(fetchEvent);

		expect(fetchEvent.respondWith).not.toHaveBeenCalled();
	});
});
