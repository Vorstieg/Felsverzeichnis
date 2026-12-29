import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	carveTerrariumRgbaBuffer,
	clearDemCarveRegistry,
	createCarvedDemProtocol,
	decodeBase64Bytes,
	decodeTerrariumElevation,
	encodeTerrariumElevation,
	getRegisteredDemCarveEntries,
	lngLatToMercator,
	parseDemTileXYZ,
	registerDemCarveTarget,
	sampleTerrainCarveGrid
} from '$lib/assets/js/dem-carve';

function buildCarveGrid(cols, rows, fillFn) {
	const bytes = new Uint8Array(cols * rows * 3);
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const [h, modeWeight, edgeAlpha = 0] = fillFn(c, r);
			const idx = (r * cols + c) * 3;
			bytes[idx] = h;
			bytes[idx + 1] = modeWeight;
			bytes[idx + 2] = edgeAlpha;
		}
	}
	return {
		cols,
		rows,
		minX: -20,
		maxX: 20,
		minZ: -20,
		maxZ: 20,
		minY: -15,
		maxY: 15,
		data: Buffer.from(bytes).toString('base64')
	};
}

describe('dem-carve utilities and protocol', () => {
	afterEach(() => {
		clearDemCarveRegistry();
	});

	it('round-trips Terrarium RGB elevation encoding within 1/256 m', () => {
		for (const elev of [-100.5, 0, 253.309, 275.0, 2962.125]) {
			const [r, g, b] = encodeTerrariumElevation(elev);
			expect(decodeTerrariumElevation(r, g, b)).toBeCloseTo(elev, 2);
		}
	});

	it('parses XYZ coordinates from DEM tile URLs', () => {
		expect(parseDemTileXYZ('https://tiles.mapterhorn.com/16/35728/22749.webp')).toEqual({
			z: 16,
			x: 35728,
			y: 22749
		});
		expect(parseDemTileXYZ('https://tiles.mapterhorn.com/14/8932/5687.png?v=1')).toEqual({
			z: 14,
			x: 8932,
			y: 5687
		});
		expect(parseDemTileXYZ('https://example.org/not-a-tile')).toBeNull();
	});

	it('conforms interior DEM and raises exterior apron without lowering outside terrain', () => {
		const lng = 16.272089;
		const lat = 48.080406;
		const altitude = 275.0;
		const z = 16;
		const n = Math.pow(2, z);
		const [mercX, mercY] = lngLatToMercator(lng, lat);
		const tile = { z, x: Math.floor(mercX * n), y: Math.floor(mercY * n) };

		// Center 2x2: interior conform (modeByte=0, minY=-15 -> 260m).
		// Ring outside center: raise-only apron (modeByte=255, targetY=+5 -> 280m).
		const grid = buildCarveGrid(4, 4, (c, r) => {
			if (c >= 1 && c <= 2 && r >= 1 && r <= 2) return [0, 0, 255];
			return [Math.round(((5 - -15) / 30) * 255), 255, 0];
		});

		registerDemCarveTarget({
			id: 'test-crag',
			lng,
			lat,
			altitude,
			grid
		});

		const size = 64;
		const makeFilledTile = (elev) => {
			const buf = new Uint8ClampedArray(size * size * 4);
			const [r, g, b] = encodeTerrariumElevation(elev);
			for (let i = 0; i < size * size; i++) {
				buf[i * 4] = r;
				buf[i * 4 + 1] = g;
				buf[i * 4 + 2] = b;
				buf[i * 4 + 3] = 255;
			}
			return buf;
		};

		const centerPx = Math.floor((mercX * n - tile.x) * size);
		const centerPy = Math.floor((mercY * n - tile.y) * size);
		const cIdx = (centerPy * size + centerPx) * 4;

		// Case 1: High terrain (290m) -> interior lowers to ~260m, exterior apron (target 280m < 290m) is NOT lowered
		const highRgba = makeFilledTile(290.0);
		expect(
			carveTerrariumRgbaBuffer(highRgba, size, size, tile, getRegisteredDemCarveEntries())
		).toBe(true);
		expect(
			decodeTerrariumElevation(highRgba[cIdx], highRgba[cIdx + 1], highRgba[cIdx + 2])
		).toBeCloseTo(260.0, 0);
		expect(decodeTerrariumElevation(highRgba[0], highRgba[1], highRgba[2])).toBeCloseTo(290.0, 2);

		// Case 2: Low terrain (256m, 4m below interior floor 260m) -> rises smoothly toward 260m (soft-capped)
		const lowRgba = makeFilledTile(256.0);
		expect(
			carveTerrariumRgbaBuffer(lowRgba, size, size, tile, getRegisteredDemCarveEntries())
		).toBe(true);
		const raisedCenter = decodeTerrariumElevation(
			lowRgba[cIdx],
			lowRgba[cIdx + 1],
			lowRgba[cIdx + 2]
		);
		expect(raisedCenter).toBeGreaterThan(258.5);
		expect(raisedCenter).toBeLessThanOrEqual(260.1);
		// Far corner outside the crag's apron remains untouched at 256m
		expect(decodeTerrariumElevation(lowRgba[0], lowRgba[1], lowRgba[2])).toBeCloseTo(256.0, 2);
	});

	it('bilinearly samples 3-channel carve grids', () => {
		const grid = buildCarveGrid(4, 4, (c, r) =>
			c >= 1 && c <= 2 && r >= 1 && r <= 2 ? [128, 0, 255] : [128, 128, 0]
		);
		const bytes = decodeBase64Bytes(grid.data);
		const center = sampleTerrainCarveGrid(grid, bytes, 0, 0);
		expect(center).not.toBeNull();
		expect(center?.conformWeight).toBeCloseTo(1, 2);
		expect(center?.raiseWeight).toBeCloseTo(0, 2);
		expect(center?.targetLocalY).toBeCloseTo(0, 0);
		expect(sampleTerrainCarveGrid(grid, bytes, 50, 50)).toBeNull();
	});

	it('passes through non-overlapping DEM tiles without fetching tileset.json', async () => {
		registerDemCarveTarget({
			id: 'wienerwald',
			tilesetUrl: '/3dtiles/efeugrat/tileset.json',
			lng: 16.270371,
			lat: 48.080741
		});
		const rawBytes = new Uint8Array([1, 2, 3, 4]).buffer;
		const fetchMock = vi.fn(async () => ({
			ok: true,
			status: 200,
			arrayBuffer: async () => rawBytes
		}));
		const protocol = createCarvedDemProtocol(fetchMock);

		const res = await protocol({
			url: 'carved-dem://https://tiles.mapterhorn.com/10/100/100.webp'
		});
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(fetchMock).toHaveBeenCalledWith(
			'https://tiles.mapterhorn.com/10/100/100.webp',
			expect.any(Object)
		);
		expect(res.data).toBe(rawBytes);
	});
});
