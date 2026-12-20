import { browser } from '$app/environment';
import { cragsPerPage, fsApiUrl } from '$lib/config';

type EntryKind = import('@vorstieg/fels-types/types').EntryKind;
type FelsEntry = import('@vorstieg/fels-types/types').FelsEntry;
type FelsLocation = import('$lib/types/files').FelsLocation;
type LayerFeature = FelsEntry & {
	properties?: { path?: string; id?: string; kind?: EntryKind; [key: string]: unknown };
};
type LayerCollection = { type?: string; features?: LayerFeature[] };

const CRAG_CACHE_NAME = 'felslager-crags';
const LAYER_URL = `${fsApiUrl}/fels-layer.json`;
const CACHE_DURATION = 5 * 60 * 1000;

let cachedCrags: FelsLocation[] | null = null;
let fetchPromise: Promise<FelsLocation[]> | null = null;
let cacheTime = 0;

function parseEntries(collection: LayerCollection): FelsLocation[] {
	return (collection.features || [])
		.map((feature) => ({
			entry: feature as FelsEntry,
			path: String(feature.properties?.path)
		}))
		.sort((a, b) => a.entry.properties.name.localeCompare(b.entry.properties.name));
}

function refreshCrags(fetcher: typeof globalThis.fetch): Promise<FelsLocation[]> {
	if (!fetchPromise) {
		fetchPromise = (async () => {
			try {
				const res = await fetcher(LAYER_URL);
				if (!res.ok) throw new Error('Failed to fetch map GeoJSON from API');
				const collection = (await res.json()) as LayerCollection;
				const entries = parseEntries(collection);
				cachedCrags = entries;
				cacheTime = Date.now();
				if (browser && typeof globalThis.caches !== 'undefined') {
					void globalThis.caches
						.open(CRAG_CACHE_NAME)
						.then((cache) =>
							cache.put(
								LAYER_URL,
								new Response(JSON.stringify(collection), {
									headers: {
										'content-type': 'application/json; charset=utf-8',
										'x-cached-at': String(cacheTime)
									}
								})
							)
						)
						.catch(() => {});
				}
				return entries;
			} finally {
				fetchPromise = null;
			}
		})();
	}
	return fetchPromise;
}

const fetchCrags = async ({
	offset = 0,
	limit = cragsPerPage,
	search = '',
	fetch: fetcher = globalThis.fetch
}: { offset?: number; limit?: number; search?: string; fetch?: typeof globalThis.fetch } = {}) => {
	if (!cachedCrags && browser && typeof globalThis.caches !== 'undefined') {
		try {
			const cache = await globalThis.caches.open(CRAG_CACHE_NAME);
			const cached = await cache.match(LAYER_URL, { ignoreVary: true, ignoreSearch: true });
			if (cached) {
				const entries = parseEntries((await cached.json()) as LayerCollection);
				if (entries.length > 0) {
					cachedCrags = entries;
					const ts =
						Number(cached.headers?.get?.('x-cached-at')) ||
						Date.parse(cached.headers?.get?.('date') || '');
					cacheTime = Number.isFinite(ts) ? ts : 0;
				}
			}
		} catch {
			// Fall back to network fetch.
		}
	}

	let sortedCrags: FelsLocation[];
	if (cachedCrags && Date.now() - cacheTime < CACHE_DURATION) {
		sortedCrags = cachedCrags;
	} else if (cachedCrags) {
		sortedCrags = cachedCrags;
		void refreshCrags(fetcher).catch(() => {});
	} else {
		sortedCrags = await refreshCrags(fetcher);
	}

	if (search) {
		const q = search.toLowerCase();
		sortedCrags = sortedCrags.filter(
			(crag) =>
				crag.entry.properties.name.toLowerCase().includes(q) ||
				(crag.entry.properties.type && crag.entry.properties.type.includes(search)) ||
				crag.path.toLowerCase().includes(q)
		);
	}
	if (offset) sortedCrags = sortedCrags.slice(offset);
	if (limit && limit < sortedCrags.length && limit !== -1)
		sortedCrags = sortedCrags.slice(0, limit);
	return sortedCrags;
};

export default fetchCrags;
