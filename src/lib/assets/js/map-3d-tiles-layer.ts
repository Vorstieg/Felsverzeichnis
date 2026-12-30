import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { getRegisteredDemCarveEntries, registerDemCarveTarget } from '$lib/assets/js/dem-carve';
import {
	applyGroundSeamBlendShader,
	buildRockSeamUniforms,
	computeMercatorModelMatrix,
	disposeObject3D,
	extractGlbFromTileBuffer,
	resolveTilesetCoordinates,
	type Map3DTilesEntryConfig,
	type Ogc3DTilesetJson,
	type RockSeamUniforms
} from '$lib/assets/js/tiles-3d-format';
import {
	build3DRouteMeshes,
	calculate3DRouteCameraTarget,
	project3DRouteLabels,
	SHARED_ROUTE_GEOMETRIES,
	update3DRouteHighlights,
	type Route3DVisualSpec,
	type RouteCameraTarget,
	type RouteHandle,
	type VisibleRouteLabel
} from '$lib/assets/js/map-3d-routes';
import type { FelsTopoDocument } from '@vorstieg/fels-types/types';
import type { CustomLayerInterface, Map as MaplibreMap } from 'maplibre-gl';

export {
	build3DTilesetEntriesFromLocations,
	ecefTransformToLngLatAlt,
	extractGlbFromTileBuffer,
	locationHas3DTopo,
	resolveTilesetCoordinates,
	type Map3DTilesEntryConfig,
	type Ogc3DTilesetJson
} from '$lib/assets/js/tiles-3d-format';
export {
	calculate3DRouteCameraTarget,
	extract2DRouteDotFeatures,
	extract3DRouteSpecs,
	type Route3DVisualSpec,
	type RouteCameraTarget,
	type RouteDotFeature,
	type VisibleRouteLabel
} from '$lib/assets/js/map-3d-routes';

export const MAP_3D_TILES_LAYER_ID = '3d-tiles-layer';
export type Map3DTilesLayerController = ReturnType<typeof createMap3DTilesLayer>;

interface LoadedInstance {
	config: Map3DTilesEntryConfig;
	coordinates: [number, number, number];
	minY: number;
	maxY: number;
	cliffNormal: THREE.Vector3;
	seamUniforms?: RockSeamUniforms;
	rootGroup: THREE.Group;
	lod0Group: THREE.Group;
	childrenGroup: THREE.Group;
	routesGroup: THREE.Group;
	routeMeshes: THREE.Object3D[];
	routeHandles: RouteHandle[];
	tileMeshes: THREE.Object3D[];
	childrenLoading: boolean;
	childrenLoaded: boolean;
	childUris: string[];
	tilesetBaseUrl: string;
	lastMvpMatrix: THREE.Matrix4;
	topo: FelsTopoDocument | null;
	routeSpecs: Route3DVisualSpec[];
}

export function createMap3DTilesLayer(
	options: {
		basePath?: string;
		fetchFn?: typeof fetch;
		initialEntries?: Map3DTilesEntryConfig[];
		highResMinZoom?: number;
		routeMinZoom?: number;
		labelMinZoom?: number;
		labelFullNameMinZoom?: number;
		labelMaxDistance?: number;
		labelFullNameMaxDistance?: number;
	} = {}
) {
	const basePath = (options.basePath ?? '').replace(/\/+$/, '');
	const fetchFn = options.fetchFn ?? (typeof fetch !== 'undefined' ? fetch : undefined);
	const highResMinZoom = options.highResMinZoom ?? 17.0;
	const routeMinZoom = options.routeMinZoom ?? 17.0;
	const labelMinZoom = options.labelMinZoom ?? 18.5;
	const labelFullNameMinZoom = options.labelFullNameMinZoom ?? 21.2;
	const labelMaxDistance = options.labelMaxDistance ?? 115.0;
	const labelFullNameMaxDistance = options.labelFullNameMaxDistance ?? 16.0;

	let map: MaplibreMap | null = null;
	let renderer: THREE.WebGLRenderer | null = null;
	const scene = new THREE.Scene();
	const camera = new THREE.Camera();
	const keyLight = new THREE.DirectionalLight(0xfff7e6, 0.45);
	keyLight.position.set(60, 120, 80);
	scene.add(new THREE.HemisphereLight(0xeef4fa, 0x3b4a34, 1.35), keyLight);

	const gltfLoader = new GLTFLoader();
	gltfLoader.setMeshoptDecoder(MeshoptDecoder);

	const instances = new Map<string, LoadedInstance>();
	const catalog = new Map<string, Map3DTilesEntryConfig>();
	const pendingLoads = new Map<string, Promise<void>>();

	let selectedRouteId: string | null = null;
	let selectedRouteParentId: string | null = null;
	let selectedRouteCragPath: string | null = null;
	let hoveredRouteId: string | null = null;
	let disposed = false;
	let boundMoveEndMap: MaplibreMap | null = null;
	let terrainReloadTimer: ReturnType<typeof setTimeout> | null = null;

	const scratchProj = new THREE.Matrix4();
	const scratchModel = new THREE.Matrix4();
	const scratchMvp = new THREE.Matrix4();

	const resolveUrl = (url: string, parentBaseUrl = ''): string => {
		if (/^https?:\/\//i.test(url)) return url;
		if (url.startsWith('/')) return `${basePath}${url}`;
		return parentBaseUrl
			? `${parentBaseUrl.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`
			: `${basePath}/${url.replace(/^\/+/, '')}`;
	};

	const isPointNearViewport = (lng: number, lat: number, padDeg: number): boolean => {
		const bounds = map?.getBounds?.();
		if (!bounds) return true;
		return (
			lng >= bounds.getWest() - padDeg &&
			lng <= bounds.getEast() + padDeg &&
			lat >= bounds.getSouth() - padDeg &&
			lat <= bounds.getNorth() + padDeg
		);
	};

	const distanceToCenterMeters = (lng: number, lat: number): number | null => {
		const center = map?.getCenter?.();
		if (!center) return null;
		const cosLat = Math.cos((center.lat * Math.PI) / 180);
		return Math.hypot((lng - center.lng) * 111139 * cosLat, (lat - center.lat) * 111139);
	};

	function scheduleTerrainReload() {
		if (!map || disposed) return;
		if (terrainReloadTimer) clearTimeout(terrainReloadTimer);
		terrainReloadTimer = setTimeout(() => {
			terrainReloadTimer = null;
			const src = map?.getSource?.('globalTerrainSource') as
				{ tiles?: string[]; setTiles?: (tiles: string[]) => void } | undefined;
			if (!disposed && src?.tiles && typeof src.setTiles === 'function') {
				src.setTiles([...src.tiles]);
			}
		}, 0);
	}

	function resolveEffectiveAltitude(instance: LoadedInstance): number {
		if (instance.coordinates[2] > 0) return instance.coordinates[2];
		const queryTerrain = (
			map as unknown as {
				queryTerrainElevation?: (pt: [number, number]) => number | null | undefined;
			} | null
		)?.queryTerrainElevation;
		const elev =
			map && typeof queryTerrain === 'function'
				? queryTerrain.call(map, [instance.coordinates[0], instance.coordinates[1]])
				: null;
		if (typeof elev === 'number' && Number.isFinite(elev) && elev > 0) {
			return elev - 0.5 * (instance.minY + instance.maxY);
		}
		return Math.max(0, -instance.minY);
	}

	function unloadHighResChildren(instance: LoadedInstance) {
		if (!instance.childrenLoaded && instance.childrenGroup.children.length === 0) return;
		const childMeshes = new Set<THREE.Object3D>();
		instance.childrenGroup.traverse((obj) => {
			if ((obj as THREE.Mesh).isMesh) childMeshes.add(obj);
		});
		if (childMeshes.size > 0) {
			instance.tileMeshes = instance.tileMeshes.filter((mesh) => !childMeshes.has(mesh));
		}
		disposeObject3D(instance.childrenGroup);
		instance.childrenGroup.clear();
		instance.childrenGroup.visible = false;
		instance.lod0Group.visible = true;
		instance.childrenLoaded = false;
	}

	function unloadInstance(id: string) {
		const instance = instances.get(id);
		if (!instance) return;
		scene.remove(instance.rootGroup);
		disposeObject3D(instance.rootGroup, SHARED_ROUTE_GEOMETRIES);
		instance.seamUniforms?.uRockSeamTex.value.dispose();
		instances.delete(id);
	}

	function syncViewportEntries() {
		if (!map || disposed) return;
		const zoom = typeof map.getZoom === 'function' ? map.getZoom() : 16;

		for (const [id, instance] of instances.entries()) {
			const [lng, lat] = instance.coordinates;
			const dist = distanceToCenterMeters(lng, lat);
			if (zoom < 10 || !isPointNearViewport(lng, lat, 0.15)) {
				unloadInstance(id);
			} else if (
				zoom < highResMinZoom - 1.5 ||
				(dist !== null ? dist > 450 : !isPointNearViewport(lng, lat, 0.02))
			) {
				unloadHighResChildren(instance);
			}
		}

		if (zoom < 13) return;
		for (const entry of catalog.values()) {
			if (instances.has(entry.id) || pendingLoads.has(entry.id)) continue;
			if (!entry.coordinates) {
				void upsertTilesetEntry(entry);
				continue;
			}
			const [lng, lat] = entry.coordinates;
			const dist = distanceToCenterMeters(lng, lat);
			if (isPointNearViewport(lng, lat, 0.002) && (dist === null || dist <= 1200)) {
				void upsertTilesetEntry(entry);
			}
		}
	}

	async function parseGlbTileBuffer(
		buffer: ArrayBuffer,
		seamUniforms?: RockSeamUniforms
	): Promise<THREE.Group> {
		const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
			gltfLoader.parse(extractGlbFromTileBuffer(buffer), '', resolve, reject);
		});
		gltf.scene.traverse((child) => {
			if (!(child as THREE.Mesh).isMesh) return;
			const mesh = child as THREE.Mesh;
			mesh.renderOrder = 0;
			mesh.frustumCulled = false;
			if (mesh.geometry && !mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
			for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
				if (!mat || !('roughness' in mat)) continue;
				const stdMat = mat as THREE.MeshStandardMaterial;
				stdMat.side = THREE.FrontSide;
				stdMat.roughness = 0.92;
				stdMat.metalness = 0.04;
				if (seamUniforms) applyGroundSeamBlendShader(stdMat, seamUniforms);
				stdMat.needsUpdate = true;
			}
		});
		return gltf.scene;
	}

	async function loadTileGlbGroup(url: string, seamUniforms?: RockSeamUniforms) {
		if (!fetchFn) throw new Error('fetch is not available');
		const resp = await fetchFn(url);
		if (!resp.ok) throw new Error(`Failed to fetch 3D tile ${url}: ${resp.status}`);
		return parseGlbTileBuffer(await resp.arrayBuffer(), seamUniforms);
	}

	function matchesCragPath(instance: LoadedInstance, cragPath?: string | null): boolean {
		if (!cragPath) return true;
		let clean = cragPath.replace(/^\/?(map\/crag\/)?/, '').replace(/^\/+|\/+$/g, '');
		try {
			clean = decodeURIComponent(clean);
		} catch {
			// Ignore malformed URI
		}
		const target = instance.config.cragPath.replace(/^\/+|\/+$/g, '');
		return (
			clean === target ||
			clean === instance.config.id ||
			clean.startsWith(`${target}/`) ||
			target.startsWith(`${clean}/`)
		);
	}

	const isSelectedRoute = (instance: LoadedInstance, routeId: string, parentId?: string) =>
		matchesCragPath(instance, selectedRouteCragPath) &&
		((selectedRouteId !== null && (routeId === selectedRouteId || parentId === selectedRouteId)) ||
			(selectedRouteParentId !== null && routeId === selectedRouteParentId));

	const isHoveredRoute = (routeId: string, parentId?: string) =>
		hoveredRouteId !== null && (routeId === hoveredRouteId || parentId === hoveredRouteId);

	const isHighlightedRoute = (instance: LoadedInstance, routeId: string, parentId?: string) =>
		isSelectedRoute(instance, routeId, parentId) ||
		(hoveredRouteId !== null && routeId === hoveredRouteId);

	function rebuildRoutes(instance: LoadedInstance) {
		const built = build3DRouteMeshes(
			instance.routesGroup,
			instance.topo,
			instance.config.cragPath,
			(id, parentId) => isHighlightedRoute(instance, id, parentId)
		);
		instance.routeMeshes = built.routeMeshes;
		instance.routeHandles = built.routeHandles;
		instance.routeSpecs = built.routeSpecs;
		if (built.cliffNormal) instance.cliffNormal.copy(built.cliffNormal);
		map?.triggerRepaint?.();
	}

	function refreshRouteHighlights() {
		let anyChanged = false;
		for (const instance of instances.values()) {
			if (
				update3DRouteHighlights(instance.routeHandles, (id, parentId) =>
					isHighlightedRoute(instance, id, parentId)
				)
			) {
				anyChanged = true;
			}
		}
		if (anyChanged) map?.triggerRepaint?.();
	}

	async function ensureHighResChildrenLoaded(instance: LoadedInstance) {
		if (
			!fetchFn ||
			instance.childrenLoaded ||
			instance.childrenLoading ||
			!instance.childUris.length
		) {
			return;
		}
		instance.childrenLoading = true;
		const loadedGroups: THREE.Group[] = [];
		try {
			const buffers = await Promise.all(
				instance.childUris.map(async (uri) => {
					const url = resolveUrl(uri, instance.tilesetBaseUrl);
					const resp = await fetchFn(url);
					if (!resp.ok) throw new Error(`Failed to fetch 3D tile ${url}: ${resp.status}`);
					return resp.arrayBuffer();
				})
			);
			for (const buffer of buffers) {
				if (disposed || !instances.has(instance.config.id)) {
					loadedGroups.forEach((g) => disposeObject3D(g));
					return;
				}
				loadedGroups.push(await parseGlbTileBuffer(buffer, instance.seamUniforms));
				await new Promise<void>((resolve) => setTimeout(resolve, 0));
			}
			if (disposed || !instances.has(instance.config.id)) {
				loadedGroups.forEach((g) => disposeObject3D(g));
				return;
			}
			for (const group of loadedGroups) {
				group.traverse((obj) => {
					if ((obj as THREE.Mesh).isMesh) {
						obj.userData = { cragPath: instance.config.cragPath };
						instance.tileMeshes.push(obj);
					}
				});
				instance.childrenGroup.add(group);
			}
			instance.childrenLoaded = true;
			map?.triggerRepaint?.();
		} catch (err) {
			loadedGroups.forEach((g) => disposeObject3D(g));
			console.warn(`Failed to load high-res child 3D tiles for ${instance.config.id}:`, err);
		} finally {
			instance.childrenLoading = false;
		}
	}

	async function upsertTilesetEntry(entry: Map3DTilesEntryConfig): Promise<void> {
		if (!fetchFn || disposed) return;
		catalog.set(entry.id, { ...catalog.get(entry.id), ...entry });
		if (!map) return;

		const existing = instances.get(entry.id);
		if (existing) {
			if (entry.topo && existing.topo !== entry.topo) {
				existing.topo = entry.topo;
				rebuildRoutes(existing);
			}
			return;
		}
		if (pendingLoads.has(entry.id)) return pendingLoads.get(entry.id);

		const loadPromise = (async () => {
			try {
				const tilesetUrl = resolveUrl(entry.tilesetUrl);
				const tilesetBaseUrl = tilesetUrl.slice(0, Math.max(0, tilesetUrl.lastIndexOf('/')));
				const tilesetResp = await fetchFn(tilesetUrl);
				if (!tilesetResp.ok) return;
				const tileset = (await tilesetResp.json()) as Ogc3DTilesetJson;

				const seamUniforms = tileset.extras?.terrainCarve
					? buildRockSeamUniforms(tileset.extras.terrainCarve)
					: undefined;
				const rootUri = tileset.root?.content?.uri || tileset.root?.content?.url;
				const topoUri = !entry.topo ? entry.topoUrl || tileset.extras?.topoUri : undefined;

				const [topo, lod0Scene] = await Promise.all([
					entry.topo
						? Promise.resolve(entry.topo)
						: topoUri
							? fetchFn(resolveUrl(topoUri, tilesetBaseUrl))
									.then((r) => (r.ok ? (r.json() as Promise<FelsTopoDocument>) : null))
									.catch(() => null)
							: Promise.resolve(null),
					rootUri ? loadTileGlbGroup(resolveUrl(rootUri, tilesetBaseUrl), seamUniforms) : null
				]);

				const coordinates = resolveTilesetCoordinates(tileset, topo);
				if (!coordinates || disposed) {
					if (lod0Scene) disposeObject3D(lod0Scene);
					seamUniforms?.uRockSeamTex.value.dispose();
					return;
				}

				const rootGroup = new THREE.Group();
				const lod0Group = new THREE.Group();
				const childrenGroup = new THREE.Group();
				childrenGroup.visible = false;
				const routesGroup = new THREE.Group();
				rootGroup.add(lod0Group, childrenGroup, routesGroup);

				const tileMeshes: THREE.Object3D[] = [];
				if (lod0Scene) {
					lod0Scene.traverse((obj) => {
						if ((obj as THREE.Mesh).isMesh) {
							obj.userData = { cragPath: entry.cragPath };
							tileMeshes.push(obj);
						}
					});
					lod0Group.add(lod0Scene);
				}

				const minY = tileset.extras?.boundingBoxGltf?.min?.[1] ?? -19.08;
				const instance: LoadedInstance = {
					config: entry,
					coordinates,
					minY,
					maxY: tileset.extras?.boundingBoxGltf?.max?.[1] ?? -minY,
					cliffNormal: new THREE.Vector3(0, 1, 0),
					seamUniforms,
					rootGroup,
					lod0Group,
					childrenGroup,
					routesGroup,
					routeMeshes: [],
					routeHandles: [],
					tileMeshes,
					childrenLoading: false,
					childrenLoaded: false,
					childUris: (tileset.root?.children || [])
						.map((c) => c.content?.uri || c.content?.url)
						.filter((u): u is string => Boolean(u)),
					tilesetBaseUrl,
					lastMvpMatrix: new THREE.Matrix4(),
					topo,
					routeSpecs: []
				};

				rebuildRoutes(instance);
				catalog.set(entry.id, {
					...catalog.get(entry.id),
					...entry,
					coordinates: [coordinates[0], coordinates[1]]
				});

				if (tileset.extras?.terrainCarve) {
					const alreadyLoaded = getRegisteredDemCarveEntries().some(
						(item) => item.id === entry.id && item.grid !== null
					);
					registerDemCarveTarget({
						id: entry.id,
						tilesetUrl,
						lng: coordinates[0],
						lat: coordinates[1],
						altitude: coordinates[2],
						grid: tileset.extras.terrainCarve
					});
					if (!alreadyLoaded) scheduleTerrainReload();
				}

				instances.set(entry.id, instance);
				scene.add(rootGroup);
				map?.triggerRepaint?.();
			} catch (err) {
				console.warn(`Unable to load 3D tileset ${entry.id}:`, err);
			} finally {
				pendingLoads.delete(entry.id);
			}
		})();

		pendingLoads.set(entry.id, loadPromise);
		return loadPromise;
	}

	function raycastAtPoint(point: { x: number; y: number }, includeTiles = true) {
		const container = map?.getContainer?.();
		const width = container?.clientWidth || 0;
		const height = container?.clientHeight || 0;
		if (width <= 0 || height <= 0) return null;

		const ndcX = (point.x / width) * 2 - 1;
		const ndcY = -(point.y / height) * 2 + 1;
		const raycaster = new THREE.Raycaster();
		let best:
			| {
					type: 'route';
					distance: number;
					routeId: string;
					routeName?: string;
					gradeValue?: string;
					cragPath: string;
					coordinates: [number, number];
			  }
			| { type: 'tile'; distance: number; cragPath: string; coordinates: [number, number] }
			| null = null;

		for (const instance of instances.values()) {
			if (Math.abs(instance.lastMvpMatrix.determinant()) < 1e-25) continue;
			const invMvp = instance.lastMvpMatrix.clone().invert();
			const nearPt = new THREE.Vector3(ndcX, ndcY, -1).applyMatrix4(invMvp);
			const farPt = new THREE.Vector3(ndcX, ndcY, 1).applyMatrix4(invMvp);
			raycaster.ray.set(nearPt, farPt.sub(nearPt).normalize());

			const routeHit =
				instance.routesGroup.visible && instance.routeMeshes.length
					? raycaster.intersectObjects(instance.routeMeshes, true)[0]
					: null;
			if (routeHit && (!best || routeHit.distance < best.distance)) {
				const ud = routeHit.object.userData as {
					routeId?: string;
					routeName?: string;
					gradeValue?: string;
					cragPath?: string;
				};
				if (ud?.routeId) {
					best = {
						type: 'route',
						distance: routeHit.distance,
						routeId: ud.routeId,
						routeName: ud.routeName,
						gradeValue: ud.gradeValue,
						cragPath: ud.cragPath || instance.config.cragPath,
						coordinates: [instance.coordinates[0], instance.coordinates[1]]
					};
				}
			}

			if (includeTiles && instance.tileMeshes.length && (!best || best.type !== 'route')) {
				const tileHit = raycaster.intersectObjects(instance.tileMeshes, true)[0];
				if (tileHit && (!best || tileHit.distance < best.distance)) {
					best = {
						type: 'tile',
						distance: tileHit.distance,
						cragPath: instance.config.cragPath,
						coordinates: [instance.coordinates[0], instance.coordinates[1]]
					};
				}
			}
		}
		return best;
	}

	function registerCatalogEntries(entries: ReadonlyArray<Map3DTilesEntryConfig>) {
		let addedNew = false;
		for (const entry of entries) {
			const prev = catalog.get(entry.id);
			const tilesetUrl = resolveUrl(entry.tilesetUrl);
			const coordinates = entry.coordinates ?? prev?.coordinates;
			if (!prev) addedNew = true;
			catalog.set(entry.id, {
				...prev,
				...entry,
				tilesetUrl,
				topoUrl: entry.topoUrl ? resolveUrl(entry.topoUrl) : prev?.topoUrl,
				coordinates
			});
			if (coordinates) {
				registerDemCarveTarget({
					id: entry.id,
					tilesetUrl,
					lng: coordinates[0],
					lat: coordinates[1]
				});
			}
		}
		return addedNew;
	}

	if (options.initialEntries?.length) registerCatalogEntries(options.initialEntries);

	const layer = {
		id: MAP_3D_TILES_LAYER_ID,
		type: 'custom' as const,
		renderingMode: '3d' as const,

		onAdd(currentMap: MaplibreMap, gl: WebGLRenderingContext | WebGL2RenderingContext) {
			if (boundMoveEndMap && boundMoveEndMap !== currentMap) {
				boundMoveEndMap.off?.('moveend', syncViewportEntries);
				boundMoveEndMap = null;
			}
			renderer?.dispose();
			map = currentMap;
			try {
				renderer = new THREE.WebGLRenderer({
					canvas: currentMap.getCanvas(),
					context: gl,
					antialias: true
				});
				renderer.autoClear = false;
				renderer.toneMapping = THREE.ACESFilmicToneMapping;
				renderer.toneMappingExposure = 0.92;
			} catch {
				renderer = null;
			}
			if (typeof currentMap.on === 'function' && boundMoveEndMap !== currentMap) {
				currentMap.on('moveend', syncViewportEntries);
				boundMoveEndMap = currentMap;
			}
			syncViewportEntries();
		},

		onRemove(currentMap: MaplibreMap) {
			if (terrainReloadTimer) clearTimeout(terrainReloadTimer);
			terrainReloadTimer = null;
			if (boundMoveEndMap === currentMap) {
				currentMap.off?.('moveend', syncViewportEntries);
				boundMoveEndMap = null;
			}
			for (const id of [...instances.keys()]) unloadInstance(id);
			renderer?.dispose();
			renderer = null;
			map = null;
		},

		render(_gl: WebGLRenderingContext | WebGL2RenderingContext, args: unknown) {
			if (!map || instances.size === 0) return;
			const zoom = typeof map.getZoom === 'function' ? map.getZoom() : 16;
			if (zoom < 13.2) return;

			const rawMatrix =
				(args as { defaultProjectionData?: { mainMatrix?: ArrayLike<number> } })
					?.defaultProjectionData?.mainMatrix ?? (args as ArrayLike<number>);
			if (!rawMatrix || typeof rawMatrix.length !== 'number' || rawMatrix.length < 16) return;

			const getMatrixForModel = (
				map as unknown as {
					transform?: {
						getMatrixForModel?: (loc: [number, number], alt?: number) => ArrayLike<number>;
					};
				}
			).transform?.getMatrixForModel;

			scratchProj.fromArray(rawMatrix);
			renderer?.resetState();

			// Pick the single closest crag to camera center (up to 350m for pitched views) for high-res LOD
			let closestHighResId: string | null = null;
			let closestHighResDist = Infinity;
			if (zoom >= highResMinZoom) {
				for (const inst of instances.values()) {
					if (!inst.childUris.length) continue;
					const d = distanceToCenterMeters(inst.coordinates[0], inst.coordinates[1]);
					if (d !== null && d <= 350 && d < closestHighResDist) {
						closestHighResDist = d;
						closestHighResId = inst.config.id;
					}
				}
			}

			for (const instance of instances.values()) {
				const [lng, lat] = instance.coordinates;
				if (!isPointNearViewport(lng, lat, 0.01)) continue;

				const dist = distanceToCenterMeters(lng, lat);
				const wantsHighRes =
					zoom >= highResMinZoom &&
					instance.childUris.length > 0 &&
					(dist !== null
						? instance.config.id === closestHighResId || dist <= 120
						: isPointNearViewport(lng, lat, 0.0025));
				if (wantsHighRes) {
					if (!instance.childrenLoaded && !instance.childrenLoading) {
						void ensureHighResChildrenLoaded(instance);
					}
					instance.childrenGroup.visible = instance.childrenLoaded;
					instance.lod0Group.visible = !instance.childrenLoaded;
				} else {
					instance.childrenGroup.visible = false;
					instance.lod0Group.visible = true;
				}

				const showRoutes = zoom >= routeMinZoom;
				instance.routesGroup.visible = showRoutes;

				const alt = resolveEffectiveAltitude(instance);
				if (typeof getMatrixForModel === 'function') {
					scratchModel.fromArray(getMatrixForModel([lng, lat], alt));
				} else {
					scratchModel.copy(computeMercatorModelMatrix(lng, lat, alt));
				}
				scratchMvp.multiplyMatrices(scratchProj, scratchModel);
				instance.lastMvpMatrix.copy(scratchMvp);

				if (renderer) {
					for (const other of instances.values()) other.rootGroup.visible = other === instance;
					camera.projectionMatrix.copy(scratchMvp);
					renderer.render(scene, camera);
				}
			}
			for (const instance of instances.values()) instance.rootGroup.visible = true;
		},

		setSelectedRoute(
			routeId: string | null,
			parentRouteId: string | null = null,
			cragPath: string | null = null
		) {
			const [nextId, nextParent, nextCrag] = [
				routeId !== null ? String(routeId) : null,
				parentRouteId !== null ? String(parentRouteId) : null,
				cragPath ? String(cragPath) : null
			];
			if (
				selectedRouteId === nextId &&
				selectedRouteParentId === nextParent &&
				selectedRouteCragPath === nextCrag
			) {
				return;
			}
			selectedRouteId = nextId;
			selectedRouteParentId = nextParent;
			selectedRouteCragPath = nextCrag;
			refreshRouteHighlights();
		},

		setHoveredRoute(routeId: string | null) {
			const nextHover = routeId !== null ? String(routeId) : null;
			if (hoveredRouteId === nextHover) return;
			hoveredRouteId = nextHover;
			refreshRouteHighlights();
		},

		getRouteCameraTarget(
			routeId: string | number,
			padding?: { top?: number; bottom?: number; left?: number; right?: number },
			cragPath?: string | null
		): RouteCameraTarget | null {
			const strId = String(routeId);
			const container = map?.getContainer?.();
			const canvasWidth = container?.clientWidth || 800;
			const canvasHeight = container?.clientHeight || 600;
			const viewport = {
				canvasWidth,
				canvasHeight,
				visibleWidth: Math.max(200, canvasWidth - (padding?.left ?? 0) - (padding?.right ?? 0)),
				visibleHeight: Math.max(200, canvasHeight - (padding?.top ?? 0) - (padding?.bottom ?? 0))
			};
			const queryTerrain = (
				map as unknown as {
					queryTerrainElevation?: (loc: [number, number]) => number | null | undefined;
				} | null
			)?.queryTerrainElevation;

			const all = [...instances.values()];
			const ordered = cragPath
				? [
						...all.filter((i) => matchesCragPath(i, cragPath)),
						...all.filter((i) => !matchesCragPath(i, cragPath))
					]
				: all;

			for (const instance of ordered) {
				const spec = instance.routeSpecs.find((s) => s.routeId === strId || s.parentId === strId);
				if (!spec) continue;
				return calculate3DRouteCameraTarget(
					spec.points3D,
					spec.orientation3D,
					instance.coordinates,
					viewport,
					map && typeof queryTerrain === 'function'
						? {
								baseAltitude: resolveEffectiveAltitude(instance),
								queryTerrainElevation: (pt) => queryTerrain.call(map, pt)
							}
						: null
				);
			}
			return null;
		},

		getVisibleRouteLabels(): VisibleRouteLabel[] {
			if (!map || disposed || instances.size === 0) return [];
			const canvas = map.getCanvas?.();
			if (!canvas) return [];
			const width = canvas.clientWidth || canvas.width || 800;
			const height = canvas.clientHeight || canvas.height || 600;
			const zoom = typeof map.getZoom === 'function' ? map.getZoom() : 16;

			const t = map as unknown as {
				painter?: { transform?: { pixelsPerMeter?: number } };
				transform?: { pixelsPerMeter?: number };
			};
			const directPpm = t.painter?.transform?.pixelsPerMeter ?? t.transform?.pixelsPerMeter;
			const center = typeof map.getCenter === 'function' ? map.getCenter() : null;
			const pixelsPerMeter =
				typeof directPpm === 'number' && Number.isFinite(directPpm) && directPpm > 0
					? directPpm
					: center
						? (512 * Math.pow(2, zoom)) /
							(40075016.68557849 * Math.cos((center.lat * Math.PI) / 180))
						: 1;

			const labels: VisibleRouteLabel[] = [];
			for (const instance of instances.values()) {
				labels.push(
					...project3DRouteLabels({
						instanceId: instance.config.id,
						cragPath: instance.config.cragPath,
						routeSpecs: instance.routeSpecs,
						cliffNormal: instance.cliffNormal,
						mvpMatrix: instance.lastMvpMatrix,
						width,
						height,
						zoom,
						pixelsPerMeter,
						labelMinZoom,
						labelFullNameMinZoom,
						labelMaxDistance,
						labelFullNameMaxDistance,
						isSelected: (id, parentId) => isSelectedRoute(instance, id, parentId),
						isHovered: isHoveredRoute
					})
				);
			}

			return labels.sort(
				(a, b) =>
					Number(a.isSelected) - Number(b.isSelected) ||
					Number(a.isHovered) - Number(b.isHovered) ||
					b.distance - a.distance
			);
		},

		syncCatalogEntries(entries: ReadonlyArray<Map3DTilesEntryConfig>) {
			const addedNew = registerCatalogEntries(entries);
			if (map && !disposed) {
				syncViewportEntries();
				if (addedNew) scheduleTerrainReload();
			}
		},

		upsertTilesetEntry,

		handlePointerMove(point: { x: number; y: number }) {
			const hit = raycastAtPoint(point, false);
			if (hit?.type === 'route') {
				layer.setHoveredRoute(hit.routeId);
				return {
					routeId: hit.routeId,
					routeName: hit.routeName,
					gradeValue: hit.gradeValue,
					cragPath: hit.cragPath
				};
			}
			layer.setHoveredRoute(null);
			return null;
		},

		handleClick(point: { x: number; y: number }) {
			const hit = raycastAtPoint(point, true);
			return hit
				? {
						routeId: hit.type === 'route' ? hit.routeId : undefined,
						cragPath: hit.cragPath,
						coordinates: hit.coordinates
					}
				: null;
		},

		getLoadedEntryIds() {
			return [...instances.keys()];
		},

		dispose() {
			disposed = true;
			if (terrainReloadTimer) clearTimeout(terrainReloadTimer);
			terrainReloadTimer = null;
			if (boundMoveEndMap) boundMoveEndMap.off?.('moveend', syncViewportEntries);
			boundMoveEndMap = null;
			for (const id of [...instances.keys()]) unloadInstance(id);
			catalog.clear();
			pendingLoads.clear();
			renderer?.dispose();
			renderer = null;
			map = null;
		}
	} satisfies CustomLayerInterface & Record<string, unknown>;

	return layer;
}
