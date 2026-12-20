const CRAG_CACHE_NAME = 'felslager-crags';
const SKIP_PRECACHE_RE =
	/(?:\/(?:guides|3dtiles)\/|\.(?:glb|b3dm)$|(?:^|\/)(?:\.nojekyll|convert\.bash|banner\.png|google[^/]*\.html)$)/i;

/** @param {string} pathname */
function decodePathname(pathname) {
	try {
		return decodeURIComponent(pathname);
	} catch {
		return pathname;
	}
}

/** @param {Cache | undefined} cache
 * @param {Request | string} key
 * @param {Response} response */
async function safePut(cache, key, response) {
	if (!cache) return;
	try {
		await cache.put(key, response);
	} catch {
		// Ignore quota or opaque response errors.
	}
}

/** @param {ServiceWorkerGlobalScope} scope
 * @param {{build?: string[], files?: string[], version: string, cacheStorage?: CacheStorage, fetcher?: typeof fetch}} options */
export function registerServiceWorker(
	scope,
	{ build = [], files = [], version, cacheStorage = globalThis.caches, fetcher = globalThis.fetch }
) {
	const cacheName = `cache-${version}`;
	const assets = [
		...build,
		...files.filter((file) => !SKIP_PRECACHE_RE.test(decodePathname(file)))
	];
	const assetSet = new Set(assets);

	scope.addEventListener('install', (event) => {
		event.waitUntil(
			(async () => {
				const cache = await cacheStorage.open(cacheName);
				await Promise.all(
					assets.map(async (asset) => {
						try {
							await cache.add(asset);
						} catch {
							console.warn('[SW] Failed to cache asset on install:', asset);
						}
					})
				);
				await scope.skipWaiting();
			})()
		);
	});

	scope.addEventListener('activate', (event) => {
		event.waitUntil(
			(async () => {
				for (const key of await cacheStorage.keys()) {
					if (key !== cacheName && key !== CRAG_CACHE_NAME) await cacheStorage.delete(key);
				}
				await scope.clients.claim();
			})()
		);
	});

	scope.addEventListener('fetch', (event) => {
		if (event.request.method !== 'GET') return;

		/** @type {URL} */
		let url;
		try {
			url = new URL(event.request.url);
		} catch {
			return;
		}
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

		if (event.request.url.includes('/api/fs/')) {
			const isHash = url.pathname.endsWith('/hash.txt');
			const isLayer = url.pathname.endsWith('/fels-layer.json');
			if (isHash || isLayer || url.search) {
				event.respondWith(
					(async () => {
						try {
							const response = await fetcher(event.request);
							if (isLayer && response.status === 200) {
								await safePut(
									await cacheStorage.open(CRAG_CACHE_NAME),
									event.request,
									response.clone()
								);
							}
							return response;
						} catch {
							return (
								(await cacheStorage.match(event.request, {
									ignoreSearch: !url.search,
									ignoreVary: true
								})) ?? Response.error()
							);
						}
					})()
				);
				return;
			}

			event.respondWith(
				(async () => {
					const cached = await cacheStorage.match(event.request, {
						ignoreSearch: true,
						ignoreVary: true
					});
					if (cached) return cached;
					try {
						const response = await fetcher(event.request);
						if (response.status === 200) {
							await safePut(
								await cacheStorage.open(CRAG_CACHE_NAME),
								event.request,
								response.clone()
							);
						}
						return response;
					} catch {
						return Response.error();
					}
				})()
			);
			return;
		}

		// Let third-party requests (map tiles, PMTiles, Meilisearch, ads) bypass the SW.
		if (scope.location?.origin && url.origin !== scope.location.origin) return;

		event.respondWith(
			(async () => {
				const cache = await cacheStorage.open(cacheName);
				const decodedPathname = decodePathname(url.pathname);
				if (assetSet.has(url.pathname) || assetSet.has(decodedPathname)) {
					const cached = (await cache.match(url.pathname)) ?? (await cache.match(decodedPathname));
					if (cached) return cached;
				}

				const cachedFallbackPromise = cache.match(event.request);
				const networkPromise = fetcher(event.request).then((response) => {
					if (response.status === 200) void safePut(cache, event.request, response.clone());
					return response;
				});
				networkPromise.catch(() => {});

				try {
					const cached = await cachedFallbackPromise;
					if (cached) {
						/** @type {Promise<Response>} */
						const timeoutPromise = new Promise((resolve) =>
							setTimeout(() => resolve(cached), 1500)
						);
						return await Promise.race([networkPromise, timeoutPromise]);
					}
					return await networkPromise;
				} catch {
					return (await cachedFallbackPromise) ?? Response.error();
				}
			})()
		);
	});
}
