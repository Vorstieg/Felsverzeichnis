import type { AddProtocolAction } from 'maplibre-gl';

const EARTH_CIRCUMFERENCE = 40075016.68557849;
const CARVED_DEM_PREFIX = 'carved-dem://';
const MIN_CARVE_ZOOM = 13;

export interface TerrainCarveGrid {
	cols: number;
	rows: number;
	minX: number;
	maxX: number;
	minZ: number;
	maxZ: number;
	minY: number;
	maxY: number;
	/** Base64-encoded interleaved Uint8 triples [hByte, modeWeightByte, edgeAlphaByte] of length cols * rows * 3. */
	data: string;
}

export interface DemCarveEntry {
	id: string;
	tilesetUrl?: string;
	lng: number;
	lat: number;
	altitude: number;
	grid: TerrainCarveGrid | null;
	decodedBytes: Uint8Array | null;
	radiusMeters: number;
}

export interface TileXYZ {
	z: number;
	x: number;
	y: number;
}

interface TilesetCarveResponse {
	extras?: {
		coordinates?: [number, number, number?];
		terrainCarve?: TerrainCarveGrid;
	};
}

const carveRegistry = new Map<string, DemCarveEntry>();
const tilesetLoadPromises = new Map<string, Promise<void>>();

export function decodeBase64Bytes(base64: string): Uint8Array {
	const bin = atob(base64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) {
		out[i] = bin.charCodeAt(i);
	}
	return out;
}

export function lngLatToMercator(lng: number, lat: number): [number, number] {
	const latRad = (lat * Math.PI) / 180;
	const mercX = (180 + lng) / 360;
	const mercY = (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + latRad / 2))) / 360;
	return [mercX, mercY];
}

export function decodeTerrariumElevation(r: number, g: number, b: number): number {
	return r * 256 + g + b / 256 - 32768;
}

export function encodeTerrariumElevation(elev: number): [number, number, number] {
	const scaled = Math.max(0, Math.min(16777215, Math.round((elev + 32768) * 256)));
	return [(scaled >> 16) & 255, (scaled >> 8) & 255, scaled & 255];
}

export function parseDemTileXYZ(url: string): TileXYZ | null {
	const match = /\/(\d+)\/(\d+)\/(\d+)(?:\.[a-z0-9]+)?(?:\?.*)?$/i.exec(url);
	if (!match) return null;
	return { z: Number(match[1]), x: Number(match[2]), y: Number(match[3]) };
}

function computeGridRadiusMeters(grid: TerrainCarveGrid | null): number {
	if (!grid) return 120;
	return (
		Math.hypot(
			Math.max(Math.abs(grid.minX), Math.abs(grid.maxX)),
			Math.max(Math.abs(grid.minZ), Math.abs(grid.maxZ))
		) + 12
	);
}

export function registerDemCarveTarget(params: {
	id: string;
	tilesetUrl?: string;
	lng: number;
	lat: number;
	altitude?: number;
	grid?: TerrainCarveGrid | null;
}): void {
	const existing = carveRegistry.get(params.id);
	const hasExplicitGrid = params.grid !== undefined;
	const grid = hasExplicitGrid ? params.grid! : (existing?.grid ?? null);
	const decodedBytes = hasExplicitGrid
		? params.grid
			? decodeBase64Bytes(params.grid.data)
			: null
		: (existing?.decodedBytes ?? null);
	// Preserve exact tileset anchor coordinates once the carve grid has been loaded
	const keepExistingAnchor = !hasExplicitGrid && Boolean(existing?.grid);

	carveRegistry.set(params.id, {
		id: params.id,
		tilesetUrl: params.tilesetUrl ?? existing?.tilesetUrl,
		lng: keepExistingAnchor ? existing!.lng : params.lng,
		lat: keepExistingAnchor ? existing!.lat : params.lat,
		altitude: keepExistingAnchor
			? existing!.altitude
			: (params.altitude ?? existing?.altitude ?? 0),
		grid,
		decodedBytes,
		radiusMeters: computeGridRadiusMeters(grid)
	});
}

export function clearDemCarveRegistry(): void {
	carveRegistry.clear();
	tilesetLoadPromises.clear();
}

export function getRegisteredDemCarveEntries(): DemCarveEntry[] {
	return [...carveRegistry.values()];
}

function entryOverlapsTile(entry: DemCarveEntry, tile: TileXYZ): boolean {
	const n = Math.pow(2, tile.z);
	const [originMercX, originMercY] = lngLatToMercator(entry.lng, entry.lat);
	const radiusMerc =
		entry.radiusMeters / (EARTH_CIRCUMFERENCE * Math.cos((entry.lat * Math.PI) / 180));
	return (
		originMercX + radiusMerc >= tile.x / n &&
		originMercX - radiusMerc <= (tile.x + 1) / n &&
		originMercY + radiusMerc >= tile.y / n &&
		originMercY - radiusMerc <= (tile.y + 1) / n
	);
}

async function ensureEntryCarveLoaded(entry: DemCarveEntry, fetchFn: typeof fetch): Promise<void> {
	if (entry.decodedBytes || !entry.tilesetUrl) return;
	const existingPromise = tilesetLoadPromises.get(entry.id);
	if (existingPromise) return existingPromise;

	const promise = (async () => {
		try {
			const resp = await fetchFn(entry.tilesetUrl!);
			if (!resp.ok) return;
			const tileset = (await resp.json()) as TilesetCarveResponse;
			const grid = tileset.extras?.terrainCarve;
			const current = carveRegistry.get(entry.id);
			if (!grid || !current) return;

			const coords = tileset.extras?.coordinates;
			if (coords && coords.length >= 2) {
				current.lng = Number(coords[0]);
				current.lat = Number(coords[1]);
				current.altitude = Number(coords[2] ?? current.altitude);
			}
			current.grid = grid;
			current.decodedBytes = decodeBase64Bytes(grid.data);
			current.radiusMeters = computeGridRadiusMeters(grid);
		} catch {
			// Leave DEM uncarved if optional tileset fetch fails
		} finally {
			tilesetLoadPromises.delete(entry.id);
		}
	})();

	tilesetLoadPromises.set(entry.id, promise);
	return promise;
}

export function sampleTerrainCarveGrid(
	grid: TerrainCarveGrid,
	bytes: Uint8Array,
	localX: number,
	localZ: number
): { targetLocalY: number; conformWeight: number; raiseWeight: number } | null {
	if (localX < grid.minX || localX > grid.maxX || localZ < grid.minZ || localZ > grid.maxZ) {
		return null;
	}
	const spanX = grid.maxX - grid.minX;
	const spanZ = grid.maxZ - grid.minZ;
	if (spanX <= 0 || spanZ <= 0) return null;

	const u = ((localX - grid.minX) / spanX) * grid.cols - 0.5;
	const v = ((localZ - grid.minZ) / spanZ) * grid.rows - 0.5;
	const c0 = Math.max(0, Math.min(grid.cols - 1, Math.floor(u)));
	const c1 = Math.max(0, Math.min(grid.cols - 1, c0 + 1));
	const r0 = Math.max(0, Math.min(grid.rows - 1, Math.floor(v)));
	const r1 = Math.max(0, Math.min(grid.rows - 1, r0 + 1));
	const fu = Math.max(0, Math.min(1, u - c0));
	const fv = Math.max(0, Math.min(1, v - r0));

	const corners: readonly [number, number][] = [
		[(r0 * grid.cols + c0) * 3, (1 - fu) * (1 - fv)],
		[(r0 * grid.cols + c1) * 3, fu * (1 - fv)],
		[(r1 * grid.cols + c0) * 3, (1 - fu) * fv],
		[(r1 * grid.cols + c1) * 3, fu * fv]
	];

	let conformWeight = 0;
	let raiseWeight = 0;
	let activeWeightSum = 0;
	let hWeightedSum = 0;

	for (const [idx, f] of corners) {
		const modeByte = bytes[idx + 1];
		if (modeByte === 128) continue;
		const hNorm = bytes[idx] / 255;
		if (modeByte < 128) {
			const w = ((128 - modeByte) / 128) * f;
			conformWeight += w;
			activeWeightSum += w;
			hWeightedSum += w * hNorm;
		} else {
			const w = ((modeByte - 128) / 127) * f;
			raiseWeight += w;
			activeWeightSum += w;
			hWeightedSum += w * hNorm;
		}
	}

	if (activeWeightSum <= 1e-4) return null;
	const targetLocalY = grid.minY + (hWeightedSum / activeWeightSum) * (grid.maxY - grid.minY);
	return { targetLocalY, conformWeight, raiseWeight };
}

export function carveTerrariumRgbaBuffer(
	rgba: Uint8ClampedArray,
	width: number,
	height: number,
	tile: TileXYZ,
	entries: DemCarveEntry[]
): boolean {
	const n = Math.pow(2, tile.z);
	const tileMinMercX = tile.x / n;
	const tileMinMercY = tile.y / n;
	const mercStepX = 1 / (n * width);
	const mercStepY = 1 / (n * height);
	let modified = false;

	for (const entry of entries) {
		const { grid, decodedBytes } = entry;
		if (!grid || !decodedBytes) continue;

		const [originMercX, originMercY] = lngLatToMercator(entry.lng, entry.lat);
		const invMeterScale = EARTH_CIRCUMFERENCE * Math.cos((entry.lat * Math.PI) / 180);
		const radiusMerc = entry.radiusMeters / invMeterScale;

		const pxMin = Math.max(0, Math.floor((originMercX - radiusMerc - tileMinMercX) / mercStepX));
		const pxMax = Math.min(
			width - 1,
			Math.ceil((originMercX + radiusMerc - tileMinMercX) / mercStepX)
		);
		const pyMin = Math.max(0, Math.floor((originMercY - radiusMerc - tileMinMercY) / mercStepY));
		const pyMax = Math.min(
			height - 1,
			Math.ceil((originMercY + radiusMerc - tileMinMercY) / mercStepY)
		);
		if (pxMin > pxMax || pyMin > pyMax) continue;

		for (let py = pyMin; py <= pyMax; py++) {
			const localZ = (tileMinMercY + (py + 0.5) * mercStepY - originMercY) * invMeterScale;
			const rowOffset = py * width;
			for (let px = pxMin; px <= pxMax; px++) {
				const localX = (tileMinMercX + (px + 0.5) * mercStepX - originMercX) * invMeterScale;
				const sample = sampleTerrainCarveGrid(grid, decodedBytes, localX, localZ);
				if (!sample) continue;

				const idx = (rowOffset + px) * 4;
				const origElev = decodeTerrariumElevation(rgba[idx], rgba[idx + 1], rgba[idx + 2]);
				const targetElev = entry.altitude + sample.targetLocalY;

				let finalElev = origElev;
				if (targetElev < origElev) {
					if (sample.conformWeight <= 1e-4) continue;
					finalElev = origElev + (targetElev - origElev) * Math.min(1, sample.conformWeight);
				} else if (targetElev > origElev) {
					const upWeight = Math.min(1, sample.conformWeight + sample.raiseWeight);
					if (upWeight <= 1e-4) continue;
					const maxLift = 6.5;
					finalElev = origElev + maxLift * Math.tanh((targetElev - origElev) / maxLift) * upWeight;
				} else {
					continue;
				}

				const [r, g, b] = encodeTerrariumElevation(finalElev);
				rgba[idx] = r;
				rgba[idx + 1] = g;
				rgba[idx + 2] = b;
				modified = true;
			}
		}
	}

	return modified;
}

async function decodeBufferToImageData(buffer: ArrayBuffer): Promise<ImageData | null> {
	if (typeof createImageBitmap !== 'function') return null;
	const bitmap = await createImageBitmap(new Blob([buffer]), { colorSpaceConversion: 'none' });
	try {
		const canvas =
			typeof OffscreenCanvas !== 'undefined'
				? new OffscreenCanvas(bitmap.width, bitmap.height)
				: typeof document !== 'undefined'
					? Object.assign(document.createElement('canvas'), {
							width: bitmap.width,
							height: bitmap.height
						})
					: null;
		const ctx = canvas?.getContext('2d', { willReadFrequently: true }) as
			CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
		if (!ctx) return null;
		ctx.drawImage(bitmap, 0, 0);
		return ctx.getImageData(0, 0, bitmap.width, bitmap.height);
	} finally {
		bitmap.close?.();
	}
}

export function createCarvedDemProtocol(fetchFn: typeof fetch = fetch): AddProtocolAction {
	return async (params, abortController) => {
		const realUrl = params.url.startsWith(CARVED_DEM_PREFIX)
			? params.url.slice(CARVED_DEM_PREFIX.length)
			: params.url;
		const tile = parseDemTileXYZ(realUrl);
		const overlapping =
			tile && tile.z >= MIN_CARVE_ZOOM
				? [...carveRegistry.values()].filter((entry) => entryOverlapsTile(entry, tile))
				: [];

		const fetchRawTile = async () => {
			const resp = await fetchFn(realUrl, { signal: abortController?.signal });
			if (!resp.ok) {
				if (resp.status === 204 || resp.status === 404) return null;
				throw new Error(`Failed to fetch DEM tile ${realUrl}: ${resp.status}`);
			}
			return resp.arrayBuffer();
		};

		if (overlapping.length === 0) {
			const buf = await fetchRawTile();
			return { data: buf ?? new ArrayBuffer(0) };
		}

		const [rawBuffer] = await Promise.all([
			fetchRawTile(),
			...overlapping.map((entry) => ensureEntryCarveLoaded(entry, fetchFn))
		]);
		if (!rawBuffer) return { data: new ArrayBuffer(0) };

		const activeEntries = overlapping.filter((entry) => entry.grid && entry.decodedBytes);
		if (activeEntries.length === 0 || !tile) return { data: rawBuffer };

		const imageData = await decodeBufferToImageData(rawBuffer);
		if (!imageData) return { data: rawBuffer };

		if (
			!carveTerrariumRgbaBuffer(
				imageData.data,
				imageData.width,
				imageData.height,
				tile,
				activeEntries
			)
		) {
			return { data: rawBuffer };
		}

		return {
			data: await createImageBitmap(imageData, { colorSpaceConversion: 'none' })
		};
	};
}
