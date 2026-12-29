const CRAG_CACHE_NAME = 'felslager-crags';
const MISSING_TTL_MS = 5 * 60 * 1000;
const missingByStorage = new WeakMap<CacheStorage, Map<string, number>>();

function getMissingMap(cacheStorage: CacheStorage | undefined): Map<string, number> | null {
	if (!cacheStorage || typeof cacheStorage !== 'object') return null;
	let map = missingByStorage.get(cacheStorage);
	if (!map) {
		map = new Map();
		missingByStorage.set(cacheStorage, map);
	}
	return map;
}

/**
 * Shared network/cache helpers for crag and topo loaders.
 */
export function createCragCache({
	apiUrl,
	fetch,
	useCache = false,
	cacheStorage = globalThis.caches
}: {
	apiUrl: string;
	fetch: typeof globalThis.fetch;
	useCache?: boolean;
	cacheStorage?: CacheStorage;
}) {
	const normalizePath = (path: string) => path.replace(/\/+$/, '');
	const missingMap = useCache ? getMissingMap(cacheStorage) : null;
	const matchOpts = { ignoreVary: true, ignoreSearch: true };

	const isKnownMissing = (url: string) => {
		const recordedAt = missingMap?.get(url);
		if (recordedAt === undefined) return false;
		if (Date.now() - recordedAt < MISSING_TTL_MS) return true;
		missingMap?.delete(url);
		return false;
	};

	const safePut = async (cache: Cache, url: string, response: Response) => {
		try {
			await cache.put(url, response);
		} catch {
			// Ignore CacheStorage quota errors.
		}
	};

	const invalidateIfStale = async (path: string, expectedHash?: string | null) => {
		if (!useCache || !cacheStorage || !expectedHash) return false;
		const prefix = `${apiUrl}/${normalizePath(path)}`;
		try {
			const cache = await cacheStorage.open(CRAG_CACHE_NAME);
			const cachedHashRes = await cache.match(`${prefix}/hash.txt`, { ignoreVary: true });
			const cachedHash = cachedHashRes ? (await cachedHashRes.text()).trim() : null;
			if (!cachedHash || cachedHash === expectedHash) return false;

			for (const key of missingMap?.keys() ?? []) {
				if (key === prefix || key.startsWith(`${prefix}/`)) missingMap?.delete(key);
			}
			if (typeof cache.keys === 'function' && typeof cache.delete === 'function') {
				const requests = await cache.keys();
				await Promise.all(
					requests
						.filter((req) => req.url === prefix || req.url.startsWith(`${prefix}/`))
						.map((req) => cache.delete(req))
				);
			}
			return true;
		} catch {
			return false;
		}
	};

	const recordHash = async (path: string, hash?: string | null) => {
		if (!useCache || !cacheStorage || !hash) return;
		try {
			const cache = await cacheStorage.open(CRAG_CACHE_NAME);
			await safePut(cache, `${apiUrl}/${normalizePath(path)}/hash.txt`, new Response(hash));
		} catch {
			// Best-effort hash marker.
		}
	};

	const fetchJson = async (path: string): Promise<unknown> => {
		const url = `${apiUrl}/${path}`;
		if (isKnownMissing(url)) return null;

		if (useCache && cacheStorage) {
			try {
				const cache = await cacheStorage.open(CRAG_CACHE_NAME);
				const cached = await cache.match(url, matchOpts);
				if (cached) return (await cached.json()) as unknown;
			} catch {
				// Cache failures should not prevent a page from loading.
			}
		}

		try {
			const response = await fetch(url);
			if (response.ok) {
				missingMap?.delete(url);
				if (useCache && cacheStorage && typeof response.clone === 'function') {
					const cache = await cacheStorage.open(CRAG_CACHE_NAME);
					await safePut(cache, url, response.clone());
				}
				return (await response.json()) as unknown;
			}
			if (response.status === 404) missingMap?.set(url, Date.now());
		} catch {
			// Offline or network error.
		}

		return null;
	};

	const cacheFiles = async (paths: string[]) => {
		if (!cacheStorage) return;
		try {
			const cache = await cacheStorage.open(CRAG_CACHE_NAME);
			await Promise.all(
				paths.map(async (path) => {
					try {
						const url = `${apiUrl}/${path}`;
						if (isKnownMissing(url) || (await cache.match(url, matchOpts))) return;
						const response = await fetch(url);
						if (response.ok) await safePut(cache, url, response);
						else if (response.status === 404) missingMap?.set(url, Date.now());
					} catch {
						// A missing asset must not prevent caching the other dependencies.
					}
				})
			);
		} catch {
			// Prefetching is best effort and must not block navigation.
		}
	};

	const cacheCragFolder = async (path: string, expectedHash?: string | null) => {
		if (!cacheStorage) return;
		const cragPath = normalizePath(path);
		const prefix = `${apiUrl}/${cragPath}`;
		try {
			const cache = await cacheStorage.open(CRAG_CACHE_NAME);
			const [cachedHashRes, baseDirCached] = await Promise.all([
				cache.match(`${prefix}/hash.txt`, { ignoreVary: true }),
				cache.match(prefix, matchOpts)
			]);
			const cachedHash = cachedHashRes ? (await cachedHashRes.text()).trim() : null;
			let currentHash = expectedHash?.trim() || null;
			if (!currentHash) {
				const hashRes = await fetch(`${prefix}/hash.txt`);
				if (!hashRes.ok) return;
				currentHash = (await hashRes.text()).trim();
			}

			if (currentHash !== cachedHash || !baseDirCached) {
				const isUpdate = cachedHash !== null && currentHash !== cachedHash;
				const indexRes = await fetch(`${prefix}/?recursive=true`);
				if (!indexRes.ok) return;
				const files = (await indexRes.json()) as import('$lib/types/files').DirectoryEntry[];
				const cacheUrl = async (url: string) => {
					if (!isUpdate && (await cache.match(url, matchOpts))) return;
					const res = await fetch(url);
					if (res.ok) await safePut(cache, url, res);
				};
				const has3DTiles = files.some(
					(file) => file.type === 'file' && file.name === 'tileset.json'
				);

				const jsonUrls = files
					.filter((file) => file.type === 'file' && file.name.endsWith('.json'))
					.map((file) => `${prefix}/${file.path}`);
				const dirUrls = [
					prefix,
					...files.filter((file) => file.type === 'dir').map((dir) => `${prefix}/${dir.path}`)
				];
				const otherUrls = files
					.filter(
						(file) =>
							file.type === 'file' &&
							!file.name.endsWith('.json') &&
							file.name !== 'hash.txt' &&
							!(has3DTiles && file.name.endsWith('.glb'))
					)
					.map((file) => `${prefix}/${file.path}`);

				await Promise.all([...jsonUrls, ...dirUrls].map(cacheUrl));
				await safePut(cache, `${prefix}/hash.txt`, new Response(currentHash));
				void Promise.all(otherUrls.map(cacheUrl)).catch(() => {});
			}
		} catch {
			// Prefetching is best effort and must not block navigation.
		}
	};

	const fetchEntry = async (path: string) =>
		(await fetchJson(path)) as import('@vorstieg/fels-types/types').FelsEntry | null;
	const fetchTopo = async (path: string) =>
		(await fetchJson(path)) as import('@vorstieg/fels-types/types').FelsTopoDocument | null;
	const fetchDirectory = async (path: string) =>
		(await fetchJson(path)) as import('$lib/types/files').DirectoryEntry[] | null;
	const fetchAccess = async (path: string) =>
		(await fetchJson(path)) as import('$lib/types/application').AccessCollection | null;
	return {
		fetchEntry,
		fetchTopo,
		fetchDirectory,
		fetchAccess,
		invalidateIfStale,
		recordHash,
		cacheCragFolder,
		cacheFiles,
		normalizePath
	};
}
