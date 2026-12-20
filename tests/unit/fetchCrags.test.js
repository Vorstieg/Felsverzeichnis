import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fsApiUrl } from '$lib/config';

const entries = [
	{ name: 'Zirbitzkogel', type: ['alpine-tour'], id: 'z' },
	{ name: 'Adlitzgräben', type: ['sports-climbing'], id: 'a' },
	{ name: 'Boulderpark', type: ['bouldering'], id: 'b' }
].map((properties) => ({
	type: 'Feature',
	properties: { ...properties, path: properties.id, kind: 'crag' },
	geometry: { type: 'Point', coordinates: [16, 48] }
}));

async function loadFetchCrags() {
	vi.resetModules();
	const module = await import('$lib/assets/js/fetchCrags');
	return module.default;
}

function makeCache() {
	const store = new Map();
	return {
		match: vi.fn(async (url) => store.get(typeof url === 'string' ? url : url.url)?.clone()),
		put: vi.fn(async (url, response) =>
			store.set(typeof url === 'string' ? url : url.url, response.clone())
		),
		store
	};
}

describe('fetchCrags', () => {
	let cache;

	beforeEach(() => {
		window.localStorage.clear();
		vi.restoreAllMocks();
		cache = makeCache();
		vi.stubGlobal('caches', { open: vi.fn(async () => cache) });
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: true,
				json: async () => ({
					type: 'FeatureCollection',
					features: entries
				})
			}))
		);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('sorts, searches, and paginates crags', async () => {
		const fetchCrags = await loadFetchCrags();
		expect((await fetchCrags({ limit: -1 })).map((x) => x.entry.properties.name)).toEqual([
			'Adlitzgräben',
			'Boulderpark',
			'Zirbitzkogel'
		]);
		expect((await fetchCrags({ search: 'BOULDER' })).map((x) => x.path)).toEqual(['b']);
		expect((await fetchCrags({ offset: 1, limit: 1 })).map((x) => x.path)).toEqual(['b']);
		expect(window.localStorage.length).toBe(0);
	});

	it('deduplicates concurrent network requests and caches results', async () => {
		const fetchCrags = await loadFetchCrags();
		await Promise.all([fetchCrags(), fetchCrags()]);
		expect(fetch).toHaveBeenCalledTimes(1);
		await fetchCrags();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it('surfaces failed data requests', async () => {
		fetch.mockResolvedValueOnce({ ok: false });
		const fetchCrags = await loadFetchCrags();
		await expect(fetchCrags()).rejects.toThrow('Failed to fetch map GeoJSON from API');
	});

	it('hydrates from Cache Storage in browser mode and revalidates stale cache in the background', async () => {
		cache.store.set(
			`${fsApiUrl}/fels-layer.json`,
			new Response(
				JSON.stringify({
					type: 'FeatureCollection',
					features: [entries[2]]
				}),
				{
					status: 200,
					headers: { 'content-type': 'application/json', 'x-cached-at': '1' }
				}
			)
		);
		const fetchCrags = await loadFetchCrags();
		const staleResult = await fetchCrags({ limit: -1 });
		expect(staleResult.map((x) => x.path)).toEqual(['b']);
		await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
		const refreshedResult = await fetchCrags({ limit: -1 });
		expect(refreshedResult.map((x) => x.path)).toEqual(['a', 'b', 'z']);
	});
});
