import * as THREE from 'three';
import { colors } from '$lib/colors.js';
import { getGradeColor } from '$lib/assets/js/grades.js';
import { getPreferredClimbingType } from '$lib/assets/js/climbing-map-utils.js';
import { disposeObject3D } from '$lib/assets/js/tiles-3d-format';
import type { FelsTopoDocument } from '@vorstieg/fels-types/types';

export interface Route3DVisualSpec {
	routeId: string;
	parentId?: string;
	name: string;
	gradeValue?: string;
	color: string;
	labelColor: string;
	points3D: [number, number, number][];
	orientation3D?: [number, number, number];
	cragPath: string;
	isVariant?: boolean;
}

export interface RouteCameraTarget {
	center: [number, number];
	zoom: number;
	pitch: number;
	bearing: number;
}

export interface VisibleRouteLabel {
	key: string;
	routeId: string;
	cragPath: string;
	text: string;
	color: string;
	x: number;
	y: number;
	distance: number;
	showFullName: boolean;
	isSelected: boolean;
	isHovered: boolean;
}

export interface RouteDotFeature {
	type: 'Feature';
	geometry: { type: 'Point'; coordinates: [number, number] };
	properties: {
		routeId: string;
		name: string;
		gradeValue: string;
		label: string;
		color: string;
		cragPath: string;
	};
}

export interface RouteHandle {
	routeId: string;
	parentId?: string;
	baseColor: string;
	coreMat: THREE.MeshBasicMaterial;
	coreMesh: THREE.Mesh;
	casingMesh: THREE.Mesh;
	startMesh: THREE.Mesh;
	topMesh: THREE.Mesh;
	baseEndpointRadius: number;
	highlighted: boolean;
}

export const SHARED_ROUTE_GEOMETRIES = new Set<THREE.BufferGeometry>([
	new THREE.SphereGeometry(1, 8, 8)
]);
const ENDPOINT_GEO = [...SHARED_ROUTE_GEOMETRIES][0];

const extractGradeValue = (grade: unknown): string | undefined =>
	typeof grade === 'string'
		? grade
		: grade && typeof grade === 'object' && 'value' in grade && typeof grade.value === 'string'
			? grade.value
			: undefined;

const MAP_ROUTE_GRADE_COLORS: Record<string, string> = {
	[colors.topo.gradeEasy]: colors.mapRoutes.gradeEasy,
	[colors.topo.grade5]: colors.mapRoutes.grade5,
	[colors.topo.grade6Low]: colors.mapRoutes.grade6Low,
	[colors.topo.grade6High7Low]: colors.mapRoutes.grade6High7Low,
	[colors.topo.grade7High]: colors.mapRoutes.grade7High,
	[colors.topo.grade8]: colors.mapRoutes.grade8,
	[colors.topo.grade9]: colors.mapRoutes.grade9,
	[colors.topo.gradeUnknown]: colors.mapRoutes.gradeUnknown
};

const toMapRouteColor = (color: string): string => MAP_ROUTE_GRADE_COLORS[color] ?? color;

export function extract3DRouteSpecs(
	topo: FelsTopoDocument | null | undefined,
	cragPath: string
): Route3DVisualSpec[] {
	if (!topo || !Array.isArray(topo.routes)) return [];
	const specs: Route3DVisualSpec[] = [];

	for (const route of topo.routes) {
		const routeId = String(route.id);
		const preferredType = getPreferredClimbingType(route.type);
		const rawTypeColor =
			(preferredType && (colors.routeTypes as Record<string, string>)[preferredType]) ||
			colors.topoPaths.main;
		const typeColor =
			(preferredType && (colors.mapRoutes as Record<string, string>)[preferredType]) ||
			colors.topoPaths.main;
		const rawBaseColor = route.grade ? getGradeColor(route.grade) : rawTypeColor;
		const baseColor = route.grade ? toMapRouteColor(rawBaseColor) : typeColor;
		const orientation3D =
			Array.isArray(route.orientation3D) && route.orientation3D.length === 3
				? (route.orientation3D as [number, number, number])
				: undefined;
		const routeGrade = extractGradeValue(route.grade);

		const pushLine = (
			item: { id: string | number; name?: string; grade?: unknown; points3D?: unknown },
			parentId?: string,
			isVariant?: boolean
		) => {
			if (!Array.isArray(item.points3D) || item.points3D.length < 2) return;
			const fallbackColor = isVariant ? colors.topoPaths.variant : baseColor;
			const rawFallbackColor = isVariant ? colors.topoPaths.variant : rawBaseColor;
			const rawColor = item.grade ? getGradeColor(item.grade) : rawFallbackColor;
			specs.push({
				routeId: String(item.id),
				...(parentId ? { parentId } : {}),
				name: item.name || route.name || String(item.id),
				gradeValue: extractGradeValue(item.grade) || routeGrade,
				color: item.grade ? toMapRouteColor(rawColor) : fallbackColor,
				labelColor: rawColor,
				points3D: item.points3D as [number, number, number][],
				orientation3D,
				cragPath,
				...(isVariant ? { isVariant: true } : {})
			});
		};

		pushLine(route);
		for (const pitch of route.pitches || []) pushLine(pitch, routeId);
		for (const variant of route.variants || []) pushLine(variant, routeId, true);
	}
	return specs;
}

export function extract2DRouteDotFeatures(
	topo: FelsTopoDocument | null | undefined,
	cragPath: string
): { type: 'FeatureCollection'; features: RouteDotFeature[] } {
	const coords = topo?.coordinates;
	if (!topo || !Array.isArray(coords) || coords.length < 2) {
		return { type: 'FeatureCollection', features: [] };
	}
	const [baseLng, baseLat] = [Number(coords[0]), Number(coords[1])];
	const meterLat = 1 / 111139;
	const meterLon = 1 / (111139 * Math.cos((baseLat * Math.PI) / 180));

	const features: RouteDotFeature[] = [];
	const seen = new Set<string>();
	for (const spec of extract3DRouteSpecs(topo, cragPath)) {
		const routeId = spec.parentId ?? spec.routeId;
		const pt = spec.points3D[0];
		if (!pt || seen.has(routeId)) continue;
		seen.add(routeId);
		features.push({
			type: 'Feature',
			geometry: {
				type: 'Point',
				coordinates: [
					Number((baseLng + Number(pt[0]) * meterLon).toFixed(7)),
					Number((baseLat - Number(pt[2]) * meterLat).toFixed(7))
				]
			},
			properties: {
				routeId,
				name: spec.name,
				gradeValue: spec.gradeValue ?? '',
				label: spec.gradeValue ? `${spec.name} (${spec.gradeValue})` : spec.name,
				color: spec.color,
				cragPath
			}
		});
	}
	return { type: 'FeatureCollection', features };
}

export function calculate3DRouteCameraTarget(
	points3D: [number, number, number][],
	orientation3D: [number, number, number] | undefined,
	coordinates: [number, number, number?],
	viewport?: {
		canvasWidth?: number;
		canvasHeight?: number;
		visibleWidth?: number;
		visibleHeight?: number;
	} | null,
	elevationContext?: {
		baseAltitude: number;
		queryTerrainElevation?: (lngLat: [number, number]) => number | null | undefined;
	} | null
): RouteCameraTarget | null {
	if (!Array.isArray(points3D) || points3D.length === 0) return null;

	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (const pt of points3D) {
		for (let i = 0; i < 3; i++) {
			const v = Number(pt[i]);
			if (v < min[i]) min[i] = v;
			if (v > max[i]) max[i] = v;
		}
	}

	const [cx, cy, cz] = [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5];
	const [baseLng, baseLat] = coordinates;
	const latRad = (baseLat * Math.PI) / 180;
	const meterLat = 1 / 111139;
	const meterLon = 1 / (111139 * Math.cos(latRad));
	const routeLng = baseLng + cx * meterLon;
	const routeLat = baseLat - cz * meterLat;

	const normal = new THREE.Vector3(orientation3D?.[0] ?? 0, 0, orientation3D?.[2] ?? 1);
	if (normal.lengthSq() < 1e-4) normal.set(0, 0, 1);
	normal.normalize();
	const [lookEast, lookNorth] = [-normal.x, normal.z];
	let bearing = (Math.atan2(lookEast, lookNorth) * 180) / Math.PI;
	if (bearing < 0) bearing += 360;
	bearing = Math.abs(bearing % 360) < 1e-6 ? 0 : Math.round(bearing * 10) / 10;

	const pitch = 62;
	const sinPitch = Math.sin((pitch * Math.PI) / 180);
	const tanPitch = Math.tan((pitch * Math.PI) / 180);
	let [targetLng, targetLat, rayDistanceOffset] = [routeLng, routeLat, 0];

	if (elevationContext?.queryTerrainElevation) {
		const routeAlt = elevationContext.baseAltitude + cy;
		const sampleGround = (s: number) => {
			const elev = elevationContext.queryTerrainElevation?.([
				routeLng + lookEast * s * meterLon,
				routeLat + lookNorth * s * meterLat
			]);
			return typeof elev === 'number' && Number.isFinite(elev) && elev > 0 ? elev : null;
		};
		if (sampleGround(0) !== null) {
			let [lo, hi] = [-40, 80];
			for (let i = 0; i < 8; i++) {
				const mid = 0.5 * (lo + hi);
				const g = sampleGround(mid);
				if (g === null) break;
				if (g + mid / tanPitch < routeAlt) lo = mid;
				else hi = mid;
			}
			const shift = 0.5 * (lo + hi);
			targetLng = routeLng + lookEast * shift * meterLon;
			targetLat = routeLat + lookNorth * shift * meterLat;
			rayDistanceOffset = shift / sinPitch;
		}
	}

	const canvasHeight = Math.max(240, viewport?.canvasHeight ?? 600);
	const desiredMpp = Math.max(
		Math.max(5, (max[1] - min[1]) * sinPitch) /
			(Math.max(200, viewport?.visibleHeight ?? canvasHeight) * 0.65),
		Math.max(5, Math.hypot(max[0] - min[0], max[2] - min[2])) /
			(Math.max(200, viewport?.visibleWidth ?? viewport?.canvasWidth ?? 800) * 0.65)
	);
	const groundMpp = Math.max(0.008, desiredMpp + rayDistanceOffset / (1.5 * canvasHeight));
	const computedZoom = Math.log2((40075016.68557849 * Math.cos(latRad)) / (512 * groundMpp));

	return {
		center: [Number(targetLng.toFixed(7)), Number(targetLat.toFixed(7))],
		zoom: Number(Math.min(22, Math.max(18, computedZoom)).toFixed(2)),
		pitch,
		bearing
	};
}

export function build3DRouteMeshes(
	routesGroup: THREE.Group,
	topo: FelsTopoDocument | null,
	cragPath: string,
	isHighlighted: (routeId: string, parentId?: string) => boolean
): {
	routeMeshes: THREE.Object3D[];
	routeHandles: RouteHandle[];
	routeSpecs: Route3DVisualSpec[];
	cliffNormal: THREE.Vector3 | null;
} {
	disposeObject3D(routesGroup, SHARED_ROUTE_GEOMETRIES);
	routesGroup.clear();
	const routeMeshes: THREE.Object3D[] = [];
	const routeHandles: RouteHandle[] = [];
	const routeSpecs = extract3DRouteSpecs(topo, cragPath);
	const normalAccum = new THREE.Vector3();

	for (const spec of routeSpecs) {
		const highlighted = isHighlighted(spec.routeId, spec.parentId);
		const normal = new THREE.Vector3(
			spec.orientation3D?.[0] ?? 0,
			spec.orientation3D?.[1] ?? 0.35,
			spec.orientation3D?.[2] ?? 0
		);
		if (spec.orientation3D && normal.lengthSq() > 1e-4) {
			normal.normalize();
			normalAccum.add(normal);
		} else if (spec.orientation3D) {
			normal.set(0, 1, 0);
		}

		const curvePoints: THREE.Vector3[] = [];
		for (const pt of spec.points3D) {
			const v = new THREE.Vector3(
				Number(pt[0]) + normal.x * 0.06,
				Number(pt[1]) + normal.y * 0.06,
				Number(pt[2]) + normal.z * 0.06
			);
			if (!curvePoints.length || curvePoints[curvePoints.length - 1].distanceToSquared(v) > 1e-5) {
				curvePoints.push(v);
			}
		}
		if (curvePoints.length < 2) continue;

		const curve = new THREE.CatmullRomCurve3(curvePoints, false, 'catmullrom', 0);
		const segs = Math.min(80, Math.max(20, curvePoints.length * 2));
		const radius = spec.isVariant ? 0.045 : 0.06;
		const order = highlighted ? 4 : 2;
		const userData = {
			routeId: spec.routeId,
			parentId: spec.parentId,
			routeName: spec.name,
			gradeValue: spec.gradeValue,
			cragPath: spec.cragPath
		};

		const configure = <T extends THREE.Mesh>(m: T, renderOrder: number) => {
			m.frustumCulled = false;
			m.renderOrder = renderOrder;
			m.userData = userData;
			return m;
		};

		const casingMesh = configure(
			new THREE.Mesh(
				new THREE.TubeGeometry(curve, segs, radius * 2.4, 6, false),
				new THREE.MeshBasicMaterial({
					color: 0xffffff,
					side: THREE.DoubleSide,
					transparent: true,
					opacity: 0.42,
					depthWrite: false
				})
			),
			3
		);
		casingMesh.visible = highlighted;

		// transparent:true + depthWrite:true keeps routes in Three.js's sorted pass
		// so they always render after rock meshes (renderOrder 0).
		const coreMat = new THREE.MeshBasicMaterial({
			color: highlighted ? colors.topo.routeSelected : spec.color,
			side: THREE.DoubleSide,
			transparent: true,
			opacity: highlighted ? 1 : 0.85,
			depthWrite: true
		});
		const coreMesh = configure(
			new THREE.Mesh(new THREE.TubeGeometry(curve, segs, radius, 6, false), coreMat),
			order
		);
		const hitMesh = configure(
			new THREE.Mesh(
				new THREE.TubeGeometry(
					curve,
					Math.min(48, Math.max(12, curvePoints.length)),
					0.55,
					5,
					false
				),
				new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, visible: false })
			),
			0
		);
		routeMeshes.push(hitMesh);

		const baseEndpointRadius = radius * 1.45;
		const endpointScale = highlighted ? baseEndpointRadius * 1.4 : baseEndpointRadius;
		const makeEndpoint = (pos: THREE.Vector3) => {
			const m = configure(new THREE.Mesh(ENDPOINT_GEO, coreMat), order);
			m.position.copy(pos);
			m.scale.setScalar(endpointScale);
			return m;
		};
		const startMesh = makeEndpoint(curvePoints[0]);
		const topMesh = makeEndpoint(curvePoints[curvePoints.length - 1]);

		const group = new THREE.Group();
		group.userData = userData;
		group.add(casingMesh, coreMesh, hitMesh, startMesh, topMesh);
		routesGroup.add(group);
		routeHandles.push({
			routeId: spec.routeId,
			parentId: spec.parentId,
			baseColor: spec.color,
			coreMat,
			coreMesh,
			casingMesh,
			startMesh,
			topMesh,
			baseEndpointRadius,
			highlighted
		});
	}

	return {
		routeMeshes,
		routeHandles,
		routeSpecs,
		cliffNormal: normalAccum.lengthSq() > 1e-4 ? normalAccum.normalize() : null
	};
}

export function update3DRouteHighlights(
	handles: RouteHandle[],
	isHighlighted: (routeId: string, parentId?: string) => boolean
): boolean {
	let changed = false;
	for (const h of handles) {
		const next = isHighlighted(h.routeId, h.parentId);
		if (h.highlighted === next) continue;
		h.highlighted = next;
		h.coreMat.color.set(next ? colors.topo.routeSelected : h.baseColor);
		h.coreMat.opacity = next ? 1 : 0.85;
		h.casingMesh.visible = next;
		const order = next ? 4 : 2;
		h.coreMesh.renderOrder = order;
		h.startMesh.renderOrder = order;
		h.topMesh.renderOrder = order;
		const s = next ? h.baseEndpointRadius * 1.4 : h.baseEndpointRadius;
		h.startMesh.scale.setScalar(s);
		h.topMesh.scale.setScalar(s);
		changed = true;
	}
	return changed;
}

export function project3DRouteLabels(params: {
	instanceId: string;
	cragPath: string;
	routeSpecs: Route3DVisualSpec[];
	cliffNormal: THREE.Vector3;
	mvpMatrix: THREE.Matrix4;
	width: number;
	height: number;
	zoom: number;
	pixelsPerMeter: number;
	labelMinZoom: number;
	labelFullNameMinZoom: number;
	labelMaxDistance: number;
	labelFullNameMaxDistance: number;
	isSelected: (routeId: string, parentId?: string) => boolean;
	isHovered: (routeId: string, parentId?: string) => boolean;
}): VisibleRouteLabel[] {
	if (!params.routeSpecs.length || Math.abs(params.mvpMatrix.determinant()) < 1e-25) return [];
	const m = params.mvpMatrix.elements;
	const labels: VisibleRouteLabel[] = [];

	for (const spec of params.routeSpecs) {
		if (spec.points3D.length < 2) continue;
		const isSelected = params.isSelected(spec.routeId, spec.parentId);
		const isHovered = params.isHovered(spec.routeId, spec.parentId);

		const rawPt = spec.points3D[Math.floor(spec.points3D.length / 2)];
		let [nx, ny, nz] = spec.orientation3D ?? [
			params.cliffNormal.x,
			params.cliffNormal.y,
			params.cliffNormal.z
		];
		const nLen = Math.hypot(nx, ny, nz);
		[nx, ny, nz] = nLen > 1e-4 ? [nx / nLen, ny / nLen, nz / nLen] : [0, 0, 1];

		const [lx, ly, lz] = [
			Number(rawPt[0]) + nx * 0.35,
			Number(rawPt[1]) + ny * 0.35,
			Number(rawPt[2]) + nz * 0.35
		];
		const clipW = m[3] * lx + m[7] * ly + m[11] * lz + m[15];
		if (clipW <= 0) continue;
		const clipZ = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
		if (clipZ / clipW < -1 || clipZ / clipW > 1) continue;

		const x = (((m[0] * lx + m[4] * ly + m[8] * lz + m[12]) / clipW) * 0.5 + 0.5) * params.width;
		const y = (-((m[1] * lx + m[5] * ly + m[9] * lz + m[13]) / clipW) * 0.5 + 0.5) * params.height;
		if (x < -80 || x > params.width + 80 || y < -50 || y > params.height + 50) continue;

		const distMeters = clipW / params.pixelsPerMeter;
		if (
			!isSelected &&
			!isHovered &&
			(-(m[3] * nx + m[11] * nz) < -0.05 ||
				params.zoom < params.labelMinZoom ||
				distMeters > params.labelMaxDistance)
		) {
			continue;
		}

		const showFullName =
			isSelected ||
			isHovered ||
			distMeters <= params.labelFullNameMaxDistance ||
			params.zoom >= params.labelFullNameMinZoom;
		const text = showFullName
			? spec.name && spec.gradeValue
				? `${spec.name} - ${spec.gradeValue}`
				: spec.name || spec.gradeValue || spec.routeId
			: spec.gradeValue || spec.name || spec.routeId;

		labels.push({
			key: `${params.instanceId}-${spec.routeId}`,
			routeId: spec.routeId,
			cragPath: spec.cragPath || params.cragPath,
			text,
			color: spec.labelColor,
			x: Math.round(x),
			y: Math.round(y),
			distance: clipW,
			showFullName,
			isSelected,
			isHovered
		});
	}

	return labels;
}
