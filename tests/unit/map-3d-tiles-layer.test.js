import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
	build3DTilesetEntriesFromLocations,
	calculate3DRouteCameraTarget,
	createMap3DTilesLayer,
	ecefTransformToLngLatAlt,
	extract2DRouteDotFeatures,
	extract3DRouteSpecs,
	extractGlbFromTileBuffer,
	locationHas3DTopo,
	MAP_3D_TILES_LAYER_ID,
	resolveTilesetCoordinates
} from '$lib/assets/js/map-3d-tiles-layer';

function buildMinimalGlbBuffer() {
	const gltf = {
		asset: { version: '2.0' },
		scene: 0,
		scenes: [{ nodes: [0] }],
		nodes: [{ mesh: 0 }],
		meshes: [
			{
				primitives: [
					{
						attributes: { POSITION: 0 },
						indices: 1
					}
				]
			}
		],
		accessors: [
			{
				bufferView: 0,
				componentType: 5126,
				count: 3,
				type: 'VEC3',
				min: [-5, -5, -5],
				max: [5, 5, 5]
			},
			{
				bufferView: 1,
				componentType: 5123,
				count: 3,
				type: 'SCALAR'
			}
		],
		bufferViews: [
			{ buffer: 0, byteOffset: 0, byteLength: 36, target: 34962 },
			{ buffer: 0, byteOffset: 36, byteLength: 6, target: 34963 }
		],
		buffers: [{ byteLength: 44 }]
	};

	const jsonText = JSON.stringify(gltf);
	const jsonPad = (4 - (jsonText.length % 4)) % 4;
	const jsonPadded = jsonText + ' '.repeat(jsonPad);
	const jsonBytes = new TextEncoder().encode(jsonPadded);

	const binBuffer = new ArrayBuffer(44);
	const posView = new Float32Array(binBuffer, 0, 9);
	posView.set([-5, -5, 0, 5, -5, 0, 0, 5, 0]);
	const idxView = new Uint16Array(binBuffer, 36, 3);
	idxView.set([0, 1, 2]);

	const totalLength = 12 + 8 + jsonBytes.byteLength + 8 + binBuffer.byteLength;
	const out = new ArrayBuffer(totalLength);
	const dv = new DataView(out);
	const u8 = new Uint8Array(out);

	// Header: 'glTF', version 2, totalLength
	dv.setUint8(0, 'g'.charCodeAt(0));
	dv.setUint8(1, 'l'.charCodeAt(0));
	dv.setUint8(2, 'T'.charCodeAt(0));
	dv.setUint8(3, 'F'.charCodeAt(0));
	dv.setUint32(4, 2, true);
	dv.setUint32(8, totalLength, true);

	// JSON chunk
	dv.setUint32(12, jsonBytes.byteLength, true);
	dv.setUint32(16, 0x4e4f534a, true);
	u8.set(jsonBytes, 20);

	// BIN chunk
	const binChunkOffset = 20 + jsonBytes.byteLength;
	dv.setUint32(binChunkOffset, binBuffer.byteLength, true);
	dv.setUint32(binChunkOffset + 4, 0x004e4942, true);
	u8.set(new Uint8Array(binBuffer), binChunkOffset + 8);

	return out;
}

function wrapGlbInB3dm(glbBuffer) {
	const ftText = '{"BATCH_LENGTH":0}';
	const ftPad = (8 - ((28 + ftText.length) % 8)) % 8;
	const ftBytes = new TextEncoder().encode(ftText + ' '.repeat(ftPad));
	const glbPad = (8 - (glbBuffer.byteLength % 8)) % 8;
	const totalLength = 28 + ftBytes.byteLength + glbBuffer.byteLength + glbPad;

	const out = new ArrayBuffer(totalLength);
	const dv = new DataView(out);
	const u8 = new Uint8Array(out);

	dv.setUint8(0, 'b'.charCodeAt(0));
	dv.setUint8(1, '3'.charCodeAt(0));
	dv.setUint8(2, 'd'.charCodeAt(0));
	dv.setUint8(3, 'm'.charCodeAt(0));
	dv.setUint32(4, 1, true);
	dv.setUint32(8, totalLength, true);
	dv.setUint32(12, ftBytes.byteLength, true);
	dv.setUint32(16, 0, true);
	dv.setUint32(20, 0, true);
	dv.setUint32(24, 0, true);

	u8.set(ftBytes, 28);
	u8.set(new Uint8Array(glbBuffer), 28 + ftBytes.byteLength);
	return out;
}

describe('map-3d-tiles-layer utilities and controller', () => {
	it('builds 3D tileset entries from fels-layer locations with has3DTopo: true', () => {
		const locations = [
			{
				path: 'europe/austria/lower-austria/wienerwald/efeugrat',
				entry: {
					type: 'Feature',
					geometry: { type: 'Point', coordinates: [16.270371, 48.080741] },
					properties: { id: 'efeugrat', kind: 'crag', has3DTopo: true }
				}
			},
			{
				path: 'europe/austria/lower-austria/wienerwald/no-3d-crag',
				entry: {
					type: 'Feature',
					geometry: { type: 'Point', coordinates: [16.28, 48.09] },
					properties: { id: 'no-3d-crag', kind: 'crag' }
				}
			}
		];

		expect(locationHas3DTopo(null)).toBe(false);
		expect(locationHas3DTopo(locations[0])).toBe(true);
		expect(locationHas3DTopo(locations[1])).toBe(false);

		const entries = build3DTilesetEntriesFromLocations(
			locations,
			'https://lager.felsverzeichnis.at/api/fs/'
		);
		expect(entries).toEqual([
			{
				id: 'europe/austria/lower-austria/wienerwald/efeugrat',
				cragPath: 'europe/austria/lower-austria/wienerwald/efeugrat',
				tilesetUrl:
					'https://lager.felsverzeichnis.at/api/fs/europe/austria/lower-austria/wienerwald/efeugrat/tileset.json',
				topoUrl:
					'https://lager.felsverzeichnis.at/api/fs/europe/austria/lower-austria/wienerwald/efeugrat/efeugrat-topo.json',
				coordinates: [16.270371, 48.080741]
			}
		]);
	});

	it('extracts GLB payload from .b3dm and passes through raw .glb buffers', () => {
		const glb = buildMinimalGlbBuffer();
		const b3dm = wrapGlbInB3dm(glb);

		const extracted = extractGlbFromTileBuffer(b3dm);
		expect(extracted.byteLength).toBe(glb.byteLength);
		expect(new Uint8Array(extracted)).toEqual(new Uint8Array(glb));

		const passthrough = extractGlbFromTileBuffer(glb);
		expect(passthrough.byteLength).toBe(glb.byteLength);

		expect(() => extractGlbFromTileBuffer(new ArrayBuffer(4))).toThrow(/too short/);
		const badMagic = new TextEncoder().encode('xxxx000000000000').buffer;
		expect(() => extractGlbFromTileBuffer(badMagic)).toThrow(/Unsupported 3D Tile payload magic/);
	});

	it('converts ECEF transform matrices and resolves tileset coordinates', () => {
		const efeugratTransform = [
			-0.2801703407364286, 0.9599503008862664, 0.0, 0.0, -0.7142865569951766, -0.20847111342329713,
			0.6680827114691916, 0.0, 0.6413261998917632, 0.18717696091244054, 0.7440870181880429, 0.0,
			4098230.5051664673, 1196106.3359101468, 4723067.317796149, 1.0
		];
		const coords = ecefTransformToLngLatAlt(efeugratTransform);
		expect(coords).not.toBeNull();
		expect(coords[0]).toBeCloseTo(16.270371, 5);
		expect(coords[1]).toBeCloseTo(48.080741, 5);
		expect(coords[2]).toBeCloseTo(253.309, 2);

		expect(ecefTransformToLngLatAlt([])).toBeNull();
		expect(ecefTransformToLngLatAlt(new Array(16).fill(0))).toBeNull();

		const resolvedFromExtras = resolveTilesetCoordinates({
			asset: { version: '1.0' },
			geometricError: 16,
			extras: { coordinates: [16.27, 48.08, 250] },
			root: {}
		});
		expect(resolvedFromExtras).toEqual([16.27, 48.08, 250]);

		const resolvedFromTransform = resolveTilesetCoordinates({
			asset: { version: '1.0' },
			geometricError: 16,
			root: { transform: efeugratTransform }
		});
		expect(resolvedFromTransform[0]).toBeCloseTo(16.270371, 4);
		expect(resolvedFromTransform[1]).toBeCloseTo(48.080741, 4);
	});

	it('extracts 3D route, pitch, and variant visual specs from a topo document', () => {
		const topo = {
			coordinates: [16.27, 48.08, 253],
			routes: [
				{
					id: 'ostkante',
					name: 'Ostkante',
					type: ['sports-climbing'],
					grade: { norm: 'UIAA', value: '5+' },
					orientation3D: [-0.55, 0.45, -0.7],
					points3D: [
						[0, -5, 0],
						[0, 5, 0]
					],
					pitches: [
						{
							id: 'ostkante-p1',
							grade: { norm: 'UIAA', value: '5' },
							points3D: [
								[0, -5, 0],
								[0, 0, 0]
							]
						}
					],
					variants: [
						{
							id: 'ostkante-v1',
							name: 'Direkte Variante',
							points3D: [
								[0, 0, 0],
								[1, 5, 0]
							]
						}
					]
				}
			]
		};

		const specs = extract3DRouteSpecs(topo, 'europe/austria/efeugrat');
		expect(specs).toHaveLength(3);
		expect(specs[0]).toMatchObject({
			routeId: 'ostkante',
			name: 'Ostkante',
			gradeValue: '5+',
			cragPath: 'europe/austria/efeugrat'
		});
		expect(specs[1]).toMatchObject({
			routeId: 'ostkante-p1',
			parentId: 'ostkante',
			gradeValue: '5'
		});
		expect(specs[2]).toMatchObject({
			routeId: 'ostkante-v1',
			parentId: 'ostkante',
			name: 'Direkte Variante',
			isVariant: true
		});

		const dots = extract2DRouteDotFeatures(topo, 'europe/austria/efeugrat');
		expect(dots.features).toHaveLength(1);
		expect(dots.features[0].properties).toMatchObject({
			routeId: 'ostkante',
			name: 'Ostkante',
			gradeValue: '5+',
			label: 'Ostkante (5+)'
		});
	});

	it('loads 3D tileset, refines LOD on zoom, highlights routes, and raycasts hover/click', async () => {
		const glb = buildMinimalGlbBuffer();
		const b3dm = wrapGlbInB3dm(glb);

		const tilesetJson = {
			asset: { version: '1.0', gltfUpAxis: 'Y' },
			extras: {
				cragId: 'efeugrat',
				cragPath: 'europe/austria/lower-austria/wienerwald/efeugrat',
				coordinates: [16.270371, 48.080741, 253.31],
				topoUri: 'efeugrat-topo.json',
				boundingBoxGltf: { min: [-10, -10, -10], max: [10, 10, 10] }
			},
			geometricError: 64,
			root: {
				geometricError: 12,
				refine: 'REPLACE',
				content: { uri: 'lod0.b3dm' },
				children: [{ geometricError: 0, content: { uri: 'tile_0.b3dm' } }]
			}
		};

		const topoJson = {
			coordinates: [16.270371, 48.080741, 253.31],
			routes: [
				{
					id: 'route-1',
					name: 'Efeugrat Klassiker',
					grade: { norm: 'UIAA', value: '4+' },
					orientation3D: [0, 0, 1],
					points3D: [
						[0, -2, 0],
						[0, 2, 0]
					]
				}
			]
		};

		const fetchMock = vi.fn(async (url) => {
			if (String(url).endsWith('tileset.json')) {
				return { ok: true, json: async () => tilesetJson };
			}
			if (String(url).endsWith('efeugrat-topo.json')) {
				return { ok: true, json: async () => topoJson };
			}
			if (String(url).endsWith('.b3dm')) {
				return { ok: true, arrayBuffer: async () => b3dm };
			}
			return { ok: false, status: 404 };
		});

		const layer = createMap3DTilesLayer({
			fetchFn: fetchMock,
			highResMinZoom: 17.5,
			routeMinZoom: 16.0,
			initialEntries: [
				{
					id: 'efeugrat',
					cragPath: 'europe/austria/lower-austria/wienerwald/efeugrat',
					tilesetUrl: 'https://lager.felsverzeichnis.at/api/fs/efeugrat/tileset.json',
					topoUrl: 'https://lager.felsverzeichnis.at/api/fs/efeugrat/efeugrat-topo.json',
					coordinates: [16.270371, 48.080741]
				}
			]
		});
		expect(layer.id).toBe(MAP_3D_TILES_LAYER_ID);

		let currentZoom = 16;
		const mockMap = {
			getCanvas: () => ({}),
			getContainer: () => ({ clientWidth: 800, clientHeight: 600 }),
			getZoom: () => currentZoom,
			getStyle: () => ({ metadata: {} }),
			queryTerrainElevation: () => 250,
			transform: {
				// Return identity matrix so local scene coordinates map directly to clip space in tests
				getMatrixForModel: () => new THREE.Matrix4().elements
			},
			triggerRepaint: vi.fn()
		};

		layer.onAdd(mockMap, {});
		await vi.waitFor(() => {
			expect(layer.getLoadedEntryIds()).toContain('efeugrat');
		});

		// Explicitly test only the efeugrat instance
		await layer.upsertTilesetEntry({
			id: 'efeugrat',
			cragPath: 'europe/austria/lower-austria/wienerwald/efeugrat',
			tilesetUrl: '/3dtiles/efeugrat/tileset.json',
			topoUrl: '/3dtiles/efeugrat/efeugrat-topo.json'
		});

		// Below routeMinZoom (15 < 16), the 3D model still renders but routes are hidden and not raycastable
		currentZoom = 15;
		const projMatrix = new THREE.Matrix4().makeScale(0.1, 0.1, 0.01);
		layer.render({}, { defaultProjectionData: { mainMatrix: projMatrix.elements } });
		expect(layer.handlePointerMove({ x: 400, y: 300 })).toBeNull();

		// Render at zoom 16 (uses LOD0, routes visible) with an orthographic-like scale matrix so [-10, 10] fits in NDC [-1, 1]
		currentZoom = 16;
		layer.render({}, { defaultProjectionData: { mainMatrix: projMatrix.elements } });

		// Raycast at the center of the viewport (400, 300 -> NDC 0, 0) where route-1 passes through (0, 0, 0)
		const hoverHit = layer.handlePointerMove({ x: 400, y: 300 });
		expect(hoverHit).toMatchObject({
			routeId: 'route-1',
			routeName: 'Efeugrat Klassiker',
			gradeValue: '4+',
			cragPath: 'europe/austria/lower-austria/wienerwald/efeugrat'
		});

		const clickHit = layer.handleClick({ x: 400, y: 300 });
		expect(clickHit).toMatchObject({
			routeId: 'route-1',
			cragPath: 'europe/austria/lower-austria/wienerwald/efeugrat'
		});

		// Select route and verify highlight update
		layer.setSelectedRoute('route-1', null);

		// Test route camera target for flying to route
		const cameraTarget = layer.getRouteCameraTarget('route-1');
		expect(cameraTarget).not.toBeNull();
		expect(cameraTarget?.center).toHaveLength(2);
		expect(cameraTarget?.pitch).toBe(62);
		expect(cameraTarget?.zoom).toBeGreaterThanOrEqual(18);

		// Zoom in past highResMinZoom (18 >= 17.5) to trigger child tile loading
		currentZoom = 18;
		layer.render({}, { defaultProjectionData: { mainMatrix: projMatrix.elements } });
		await vi.waitFor(() => {
			expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('tile_0.b3dm'));
		});

		// Test visible route labels projection and text
		const labels = layer.getVisibleRouteLabels();
		expect(labels.length).toBeGreaterThan(0);
		const label = labels.find((l) => l.routeId === 'route-1');
		expect(label).toBeDefined();
		expect(label?.isSelected).toBe(true);
		expect(label?.text).toContain('Efeugrat Klassiker');

		layer.dispose();
		expect(layer.getLoadedEntryIds()).toHaveLength(0);
	});

	it('respects zoom level triggers for route labels (grade at zoom >= 18.0, full name at zoom >= 19.5)', async () => {
		const tilesetJson = {
			asset: { version: '1.0' },
			geometricError: 16,
			root: {
				boundingVolume: { box: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10] },
				geometricError: 8,
				refine: 'REPLACE',
				content: { uri: 'lod0.b3dm' }
			}
		};
		const topoJson = {
			name: 'Test Cliff',
			coordinates: [16.27, 48.08, 250],
			routes: [
				{
					id: 'route-test',
					name: 'Test Route',
					grade: '7a',
					points3D: [
						[0, -5, 0],
						[0, 5, 0]
					],
					orientation3D: [0, 0, 1]
				}
			]
		};

		const glb = buildMinimalGlbBuffer();
		const b3dm = wrapGlbInB3dm(glb);
		const fetchMock = vi.fn().mockImplementation(async (url) => {
			if (String(url).endsWith('tileset.json')) {
				return { ok: true, json: async () => tilesetJson };
			}
			if (String(url).endsWith('topo.json')) {
				return { ok: true, json: async () => topoJson };
			}
			if (String(url).endsWith('.b3dm')) {
				return { ok: true, arrayBuffer: async () => b3dm };
			}
			return { ok: false, status: 404 };
		});

		const layer = createMap3DTilesLayer({
			fetchFn: fetchMock,
			labelMinZoom: 18.0,
			labelFullNameMinZoom: 19.5
		});

		let mapZoom = 17.5;
		const mockMap = {
			getCanvas: () => ({ clientWidth: 800, clientHeight: 600 }),
			getContainer: () => ({ clientWidth: 800, clientHeight: 600 }),
			getZoom: () => mapZoom,
			getStyle: () => ({ metadata: {} }),
			queryTerrainElevation: () => 250,
			transform: { getMatrixForModel: () => new THREE.Matrix4().elements },
			triggerRepaint: vi.fn()
		};

		layer.onAdd(mockMap, {});
		await layer.upsertTilesetEntry({
			id: 'test-crag',
			cragPath: 'test-crag',
			tilesetUrl: '/3dtiles/test/tileset.json',
			topoUrl: '/3dtiles/test/topo.json'
		});

		// Render with MVP matrix where clipW = 20 (distance > 12m so distance-LOD does not force full name)
		const mvp = new THREE.Matrix4().set(0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.01, 0, 0, 0, 0, 20);
		layer.render({}, { defaultProjectionData: { mainMatrix: mvp.elements } });

		// At zoom 17.5 (< 18.0): unselected label should NOT appear
		mapZoom = 17.5;
		let labels = layer.getVisibleRouteLabels();
		expect(labels.find((l) => l.routeId === 'route-test')).toBeUndefined();

		// At zoom 18.5 (>= 18.0 but < 19.5): label appears with grade only
		mapZoom = 18.5;
		labels = layer.getVisibleRouteLabels();
		const gradeLabel = labels.find((l) => l.routeId === 'route-test');
		expect(gradeLabel).toBeDefined();
		expect(gradeLabel?.text).toBe('7a');

		// At zoom 19.8 (>= 19.5): label appears with full name and grade
		mapZoom = 19.8;
		labels = layer.getVisibleRouteLabels();
		const fullLabel = labels.find((l) => l.routeId === 'route-test');
		expect(fullLabel).toBeDefined();
		expect(fullLabel?.text).toBe('Test Route - 7a');

		// Selected route shows full name even at zoom 17.0
		mapZoom = 17.0;
		layer.setSelectedRoute('route-test');
		labels = layer.getVisibleRouteLabels();
		const selectedLabel = labels.find((l) => l.routeId === 'route-test');
		expect(selectedLabel).toBeDefined();
		expect(selectedLabel?.text).toBe('Test Route - 7a');

		// 3D camera distance based triggers:
		layer.setSelectedRoute(null);
		mapZoom = 18.5;

		// When camera distance is close (clipW <= 16m), full name appears even below labelFullNameMinZoom (19.5)
		const closeMvp = new THREE.Matrix4().set(
			0.1,
			0,
			0,
			0,
			0,
			0.1,
			0,
			0,
			0,
			0,
			0.01,
			0,
			0,
			0,
			0,
			15
		);
		layer.render({}, { defaultProjectionData: { mainMatrix: closeMvp.elements } });
		labels = layer.getVisibleRouteLabels();
		const closeLabel = labels.find((l) => l.routeId === 'route-test');
		expect(closeLabel).toBeDefined();
		expect(closeLabel?.text).toBe('Test Route - 7a');
		expect(closeLabel?.showFullName).toBe(true);

		// When camera distance is too far (> labelMaxDistance 115m), unselected label is hidden even at high zoom
		const farMvp = new THREE.Matrix4().set(0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.01, 0, 0, 0, 0, 150);
		layer.render({}, { defaultProjectionData: { mainMatrix: farMvp.elements } });
		labels = layer.getVisibleRouteLabels();
		expect(labels.find((l) => l.routeId === 'route-test')).toBeUndefined();

		layer.dispose();
	});

	it('computes 3D route camera target with orientation bearing and distance pitch', () => {
		const target = calculate3DRouteCameraTarget(
			[
				[0, 0, 0],
				[0, 10, 0]
			],
			[0, 0, 1], // Facing South -> camera should look North (bearing 0)
			[16.27037, 48.08074, 253.0]
		);
		expect(target).not.toBeNull();
		expect(target?.center[0]).toBeCloseTo(16.27037, 4);
		expect(target?.center[1]).toBeCloseTo(48.08074, 4);
		expect(target?.pitch).toBe(62);
		expect(target?.bearing).toBe(0);
		expect(target?.zoom).toBeGreaterThanOrEqual(21.0);
		expect(target?.zoom).toBeLessThanOrEqual(22.0);

		const tallTarget = calculate3DRouteCameraTarget(
			[
				[0, 0, 0],
				[0, 40, 0]
			],
			[0, 0, 1],
			[16.27037, 48.08074, 253.0]
		);
		expect(tallTarget?.zoom).toBeLessThan(target?.zoom ?? 0);
		expect(tallTarget?.zoom).toBeGreaterThanOrEqual(19.0);

		// Route elevated 15m above terrain shifts ground center behind cliff along look direction (North)
		const elevatedTarget = calculate3DRouteCameraTarget(
			[
				[0, 10, 0],
				[0, 20, 0]
			],
			[0, 0, 1], // Facing South -> camera looks North
			[16.27037, 48.08074, 253.0],
			{ canvasWidth: 1440, canvasHeight: 900, visibleWidth: 1000, visibleHeight: 840 },
			{ baseAltitude: 253.0, queryTerrainElevation: () => 253.0 }
		);
		expect(elevatedTarget).not.toBeNull();
		expect(elevatedTarget?.center[1]).toBeGreaterThan(48.08074);
	});

	it('lazy-loads 3D tilesets and high-res children only near viewport and evicts when panning away', async () => {
		const glb = buildMinimalGlbBuffer();
		const b3dm = wrapGlbInB3dm(glb);

		const tilesetJson = {
			asset: { version: '1.0' },
			extras: {
				coordinates: [16.270371, 48.080741, 253.31]
			},
			geometricError: 64,
			root: {
				geometricError: 12,
				refine: 'REPLACE',
				content: { uri: 'lod0.b3dm' },
				children: [{ geometricError: 0, content: { uri: 'tile_0.b3dm' } }]
			}
		};

		const fetchMock = vi.fn(async (url) => {
			if (String(url).endsWith('tileset.json')) {
				return { ok: true, json: async () => tilesetJson };
			}
			if (String(url).endsWith('.b3dm')) {
				return { ok: true, arrayBuffer: async () => b3dm };
			}
			return { ok: false, status: 404 };
		});

		const layer = createMap3DTilesLayer({
			fetchFn: fetchMock,
			highResMinZoom: 17.5
		});
		layer.syncCatalogEntries([
			{
				id: 'efeugrat',
				cragPath: 'europe/austria/lower-austria/wienerwald/efeugrat',
				tilesetUrl: 'https://lager.felsverzeichnis.at/api/fs/efeugrat/tileset.json',
				coordinates: [16.270371, 48.080741]
			},
			{
				id: 'däumling',
				cragPath: 'europe/austria/lower-austria/wachau/däumling',
				tilesetUrl: 'https://lager.felsverzeichnis.at/api/fs/däumling/tileset.json',
				coordinates: [15.523846, 48.39813]
			}
		]);

		let currentZoom = 8;
		let bounds = { west: 13.0, east: 14.0, south: 47.0, north: 48.0 };
		const listeners = new Map();
		const mockMap = {
			getCanvas: () => ({}),
			getContainer: () => ({ clientWidth: 800, clientHeight: 600 }),
			getZoom: () => currentZoom,
			getBounds: () => ({
				getWest: () => bounds.west,
				getEast: () => bounds.east,
				getSouth: () => bounds.south,
				getNorth: () => bounds.north
			}),
			getStyle: () => ({ metadata: {} }),
			on: (event, cb) => listeners.set(event, cb),
			off: (event, cb) => {
				if (listeners.get(event) === cb) listeners.delete(event);
			},
			transform: { getMatrixForModel: () => new THREE.Matrix4().elements },
			triggerRepaint: vi.fn()
		};

		// Zoomed out & far away: nothing should be fetched
		layer.onAdd(mockMap, {});
		expect(fetchMock).not.toHaveBeenCalled();
		expect(layer.getLoadedEntryIds()).toHaveLength(0);

		// Zoom in to 18 still far away: still nothing loaded
		currentZoom = 18;
		listeners.get('moveend')?.();
		expect(fetchMock).not.toHaveBeenCalled();

		// Pan onto Däumling (15.5238, 48.3981): only däumling loads, not Wienerwald crags
		bounds = { west: 15.51, east: 15.54, south: 48.39, north: 48.41 };
		listeners.get('moveend')?.();
		await vi.waitFor(() => {
			expect(layer.getLoadedEntryIds()).toEqual(['däumling']);
		});

		// Pan far away again: instance is evicted to free VRAM
		bounds = { west: 10.0, east: 11.0, south: 46.0, north: 47.0 };
		listeners.get('moveend')?.();
		expect(layer.getLoadedEntryIds()).toHaveLength(0);

		layer.dispose();
	});
});
