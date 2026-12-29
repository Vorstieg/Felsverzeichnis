import * as THREE from 'three';
import { getGeometryCenter } from '$lib/assets/js/topo-loader-utils.js';
import { decodeBase64Bytes, type TerrainCarveGrid } from '$lib/assets/js/dem-carve';
import type { FelsTopoDocument } from '@vorstieg/fels-types/types';
import type { FelsLocation } from '$lib/types/files';

export interface Map3DTilesEntryConfig {
	id: string;
	cragPath: string;
	tilesetUrl: string;
	topoUrl?: string;
	topo?: FelsTopoDocument | null;
	coordinates?: [number, number];
}

export interface Ogc3DTilesetJson {
	asset: { version: string; tilesetVersion?: string; gltfUpAxis?: 'X' | 'Y' | 'Z' };
	extras?: {
		cragId?: string;
		cragPath?: string;
		name?: string;
		coordinates?: [number, number, number?];
		topoUri?: string;
		boundingBoxGltf?: { min: [number, number, number]; max: [number, number, number] };
		terrainCarve?: TerrainCarveGrid;
	};
	geometricError: number;
	root: {
		transform?: number[];
		boundingVolume?: { box?: number[]; region?: number[]; sphere?: number[] };
		content?: { uri?: string; url?: string };
		children?: { content?: { uri?: string; url?: string } }[];
	};
}

export interface RockSeamUniforms {
	uRockSeamTex: { value: THREE.DataTexture };
	uRockSeamBounds: { value: THREE.Vector4 };
	uRockYRange: { value: THREE.Vector2 };
}

const ROT_X_90 = new THREE.Matrix4().makeRotationX(Math.PI / 2);
const TEXTURE_KEYS = [
	'map',
	'normalMap',
	'roughnessMap',
	'metalnessMap',
	'aoMap',
	'emissiveMap',
	'alphaMap',
	'bumpMap',
	'lightMap'
] as const;

export function locationHas3DTopo(location: FelsLocation | null | undefined): boolean {
	return (location?.entry?.properties as Record<string, unknown> | undefined)?.has3DTopo === true;
}

export function build3DTilesetEntriesFromLocations(
	locations: ReadonlyArray<FelsLocation>,
	apiUrl: string
): Map3DTilesEntryConfig[] {
	const baseApi = apiUrl.replace(/\/+$/, '');
	const entries: Map3DTilesEntryConfig[] = [];
	for (const loc of locations) {
		if (!locationHas3DTopo(loc)) continue;
		const cleanPath = loc.path.replace(/^\/+|\/+$/g, '');
		if (!cleanPath) continue;
		const baseName = cleanPath.split('/').at(-1) ?? cleanPath;
		entries.push({
			id: cleanPath,
			cragPath: cleanPath,
			tilesetUrl: `${baseApi}/${cleanPath}/tileset.json`,
			topoUrl: `${baseApi}/${cleanPath}/${baseName}-topo.json`,
			coordinates: (getGeometryCenter(loc.entry.geometry) as [number, number] | null) ?? undefined
		});
	}
	return entries;
}

const readMagic = (view: DataView) =>
	String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));

export function extractGlbFromTileBuffer(buffer: ArrayBuffer): ArrayBuffer {
	if (buffer.byteLength < 12) {
		throw new Error('Tile buffer is too short to contain a valid b3dm or glTF header');
	}
	const view = new DataView(buffer);
	const magic = readMagic(view);
	if (magic === 'glTF') {
		const len = view.getUint32(8, true);
		return len <= buffer.byteLength ? buffer.slice(0, len) : buffer;
	}
	if (magic !== 'b3dm') {
		throw new Error(`Unsupported 3D Tile payload magic: "${magic}" (expected "b3dm" or "glTF")`);
	}
	if (buffer.byteLength < 28) throw new Error('Invalid b3dm header: fewer than 28 bytes');
	const version = view.getUint32(4, true);
	if (version !== 1) throw new Error(`Unsupported b3dm version: ${version}`);

	const glbOffset =
		28 +
		view.getUint32(12, true) +
		view.getUint32(16, true) +
		view.getUint32(20, true) +
		view.getUint32(24, true);
	if (glbOffset >= buffer.byteLength) {
		throw new Error('Invalid b3dm payload: header offsets exceed buffer length');
	}

	const slice = buffer.slice(
		glbOffset,
		Math.min(view.getUint32(8, true) || buffer.byteLength, buffer.byteLength)
	);
	if (slice.byteLength >= 12) {
		const glbView = new DataView(slice);
		const declaredLen = glbView.getUint32(8, true);
		if (readMagic(glbView) === 'glTF' && declaredLen > 0 && declaredLen <= slice.byteLength) {
			return slice.slice(0, declaredLen);
		}
	}
	return slice;
}

export function ecefTransformToLngLatAlt(transform?: number[]): [number, number, number] | null {
	if (!Array.isArray(transform) || transform.length < 16) return null;
	const [x, y, z] = [Number(transform[12]), Number(transform[13]), Number(transform[14])];
	if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || (!x && !y && !z)) {
		return null;
	}
	const a = 6378137.0;
	const b = a * (1 - 1 / 298.257223563);
	const e2 = (a * a - b * b) / (a * a);
	const ep2 = (a * a - b * b) / (b * b);
	const p = Math.hypot(x, y);
	if (p === 0) return [0, z >= 0 ? 90 : -90, Math.abs(z) - b];
	const theta = Math.atan2(z * a, p * b);
	const lat = Math.atan2(z + ep2 * b * Math.sin(theta) ** 3, p - e2 * a * Math.cos(theta) ** 3);
	const N = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
	return [(Math.atan2(y, x) * 180) / Math.PI, (lat * 180) / Math.PI, p / Math.cos(lat) - N];
}

export function resolveTilesetCoordinates(
	tileset: Ogc3DTilesetJson,
	fallbackTopo?: FelsTopoDocument | null
): [number, number, number] | null {
	const fromArray = (arr?: (number | undefined)[]): [number, number, number] | null =>
		Array.isArray(arr) && arr.length >= 2 && Number.isFinite(arr[0]) && Number.isFinite(arr[1])
			? [Number(arr[0]), Number(arr[1]), Number(arr[2] ?? 0)]
			: null;
	const region = tileset.root?.boundingVolume?.region;
	const fromRegion: [number, number, number] | null =
		Array.isArray(region) && region.length >= 6
			? [
					((region[0] + region[2]) * 90) / Math.PI,
					((region[1] + region[3]) * 90) / Math.PI,
					(region[4] + region[5]) * 0.5
				]
			: null;
	return (
		fromArray(tileset.extras?.coordinates) ??
		ecefTransformToLngLatAlt(tileset.root?.transform) ??
		fromRegion ??
		fromArray(fallbackTopo?.coordinates as number[] | undefined)
	);
}

export function computeMercatorModelMatrix(
	lng: number,
	lat: number,
	altitudeMeters: number
): THREE.Matrix4 {
	const latRad = (lat * Math.PI) / 180;
	const mercX = (180 + lng) / 360;
	const mercY = (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + latRad / 2))) / 360;
	const meterScale = 1 / (40075016.68557849 * Math.cos(latRad));
	return new THREE.Matrix4()
		.makeTranslation(mercX, mercY, altitudeMeters * meterScale)
		.scale(new THREE.Vector3(meterScale, -meterScale, meterScale))
		.multiply(ROT_X_90);
}

export function disposeObject3D(
	root: THREE.Object3D,
	sharedGeometries?: Set<THREE.BufferGeometry>
) {
	root.traverse((obj) => {
		const mesh = obj as THREE.Mesh;
		if (!mesh.isMesh) return;
		if (mesh.geometry && !sharedGeometries?.has(mesh.geometry)) mesh.geometry.dispose();
		for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
			if (!mat) continue;
			const rec = mat as unknown as Record<string, unknown>;
			for (const key of TEXTURE_KEYS) {
				(rec[key] as { dispose?: () => void } | undefined)?.dispose?.();
			}
			mat.dispose?.();
		}
	});
}

export function buildRockSeamUniforms(grid: TerrainCarveGrid): RockSeamUniforms {
	const bytes = decodeBase64Bytes(grid.data);
	const pixelCount = grid.cols * grid.rows;
	const texData = new Uint8Array(pixelCount * 4);
	for (let i = 0; i < pixelCount; i++) {
		texData[i * 4] = bytes[i * 3];
		texData[i * 4 + 1] = bytes[i * 3 + 2];
		texData[i * 4 + 3] = 255;
	}
	const tex = new THREE.DataTexture(texData, grid.cols, grid.rows, THREE.RGBAFormat);
	tex.magFilter = THREE.LinearFilter;
	tex.minFilter = THREE.LinearFilter;
	tex.wrapS = THREE.ClampToEdgeWrapping;
	tex.wrapT = THREE.ClampToEdgeWrapping;
	tex.generateMipmaps = false;
	tex.needsUpdate = true;

	return {
		uRockSeamTex: { value: tex },
		uRockSeamBounds: {
			value: new THREE.Vector4(
				grid.minX,
				grid.minZ,
				1 / Math.max(1e-3, grid.maxX - grid.minX),
				1 / Math.max(1e-3, grid.maxZ - grid.minZ)
			)
		},
		uRockYRange: { value: new THREE.Vector2(grid.minY, grid.maxY) }
	};
}

export function applyGroundSeamBlendShader(
	mat: THREE.MeshStandardMaterial,
	uniforms: RockSeamUniforms
) {
	mat.transparent = true;
	mat.depthWrite = true;
	mat.onBeforeCompile = (shader) => {
		shader.uniforms.uRockSeamTex = uniforms.uRockSeamTex;
		shader.uniforms.uRockSeamBounds = uniforms.uRockSeamBounds;
		shader.uniforms.uRockYRange = uniforms.uRockYRange;
		shader.vertexShader = shader.vertexShader
			.replace('#include <common>', '#include <common>\nvarying vec3 vRockLocalPos;')
			.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRockLocalPos = transformed;');
		shader.fragmentShader = shader.fragmentShader
			.replace(
				'#include <common>',
				`#include <common>
varying vec3 vRockLocalPos;
uniform sampler2D uRockSeamTex;
uniform vec4 uRockSeamBounds;
uniform vec2 uRockYRange;`
			)
			.replace(
				'#include <opaque_fragment>',
				`vec2 seamUv = clamp((vRockLocalPos.xz - uRockSeamBounds.xy) * uRockSeamBounds.zw, 0.0, 1.0);
vec2 seamSample = texture2D(uRockSeamTex, seamUv).rg;
float heightAboveFloor = vRockLocalPos.y - mix(uRockYRange.x, uRockYRange.y, seamSample.r);
float edgeAlpha = mix(seamSample.g, 1.0, smoothstep(3.0, 7.5, heightAboveFloor));
if (edgeAlpha < 0.02) discard;
outgoingLight *= mix(0.84, 1.0, smoothstep(0.0, 2.5, heightAboveFloor));
diffuseColor.a *= edgeAlpha;
#include <opaque_fragment>`
			);
	};
	mat.customProgramCacheKey = () => 'fels-ground-seam-v1';
}
