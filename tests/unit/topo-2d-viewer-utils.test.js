import { describe, expect, it } from 'vitest';
import {
	clampTooltipPosition,
	clampViewerTransform,
	collectRoutePoints2D,
	computeRouteFocusTransform,
	getPanExtents,
	getRoutePreviewInfo,
	isTransformModified
} from '$lib/components/topo/topo-2d-viewer-utils';

describe('topo-2d-viewer-utils', () => {
	it('collects 2D points across single-pitch, multi-pitch, and variants', () => {
		const route = {
			id: 'r1',
			points2D: [[0.1, 0.9]],
			pitches: [
				{
					id: 'p1',
					points2D: [
						[0.2, 0.8],
						[0.3, 0.5]
					]
				}
			],
			variants: [{ id: 'v1', points2D: [[0.4, 0.4]] }]
		};
		expect(collectRoutePoints2D(route)).toEqual([
			[0.1, 0.9],
			[0.2, 0.8],
			[0.3, 0.5],
			[0.4, 0.4]
		]);
	});

	it('computes a clamped zoom transform that centers a selected route', () => {
		const route = {
			id: 'r1',
			points2D: [
				[0.6, 0.8],
				[0.7, 0.5]
			]
		};
		const transform = computeRouteFocusTransform(route, {
			baseWidth: 1000,
			baseHeight: 600
		});
		expect(transform).not.toBeNull();
		expect(transform.k).toBeGreaterThan(1.2);
		expect(transform.k).toBeLessThanOrEqual(3.5);
		// Center of route (650, 390) maps near the viewport center (500, 300)
		const projectedX = 650 * transform.k + transform.x;
		const projectedY = 390 * transform.k + transform.y;
		expect(projectedX).toBeCloseTo(500, 0);
		expect(projectedY).toBeCloseTo(300, 0);
	});

	it('clamps pan offsets within the configured translateExtent', () => {
		const { translateExtent } = getPanExtents(1000, 600);
		expect(translateExtent).toEqual([
			[-250, -150],
			[1250, 750]
		]);
		const clampedLeft = clampViewerTransform({ x: 9999, y: 9999, k: 2 }, 1000, 600);
		expect(clampedLeft.x).toBe(500);
		expect(clampedLeft.y).toBe(300);
		const clampedRight = clampViewerTransform({ x: -9999, y: -9999, k: 2 }, 1000, 600);
		expect(clampedRight.x).toBe(-1500);
		expect(clampedRight.y).toBe(-900);
	});

	it('detects modified transforms and clamps hover tooltip coordinates inside the container', () => {
		expect(isTransformModified({ x: 0, y: 0, k: 1 })).toBe(false);
		expect(isTransformModified({ x: 1, y: -1, k: 1.005 })).toBe(false);
		expect(isTransformModified({ x: 0, y: 0, k: 1.2 })).toBe(true);
		expect(isTransformModified({ x: 20, y: 0, k: 1 })).toBe(true);

		const clampedEdge = clampTooltipPosition({ x: 980, y: 10 }, { width: 1000, height: 600 });
		expect(clampedEdge.left).toBeLessThanOrEqual(1000 - 220 - 12);
		expect(clampedEdge.top).toBeGreaterThanOrEqual(12);
	});

	it('formats route preview info with number, name, grade, and pitch count', () => {
		const routes = [
			{
				id: 'r1',
				name: 'Direkte Nordkante',
				type: 'sports-climbing',
				length: 28,
				grade: { scale: 'french', value: '6b+', standardizedValue: '6b+' }
			},
			{
				id: 'r2',
				name: 'Alpengrat',
				type: 'multi-pitch',
				pitches: [
					{ id: 'p1', grade: { scale: 'french', value: '5c', standardizedValue: '5c' } },
					{ id: 'p2', grade: { scale: 'french', value: '6a+', standardizedValue: '6a+' } }
				]
			}
		];
		expect(getRoutePreviewInfo(routes, 'r1')).toMatchObject({
			number: 1,
			name: 'Direkte Nordkante',
			gradeLabel: '6b+',
			length: 28,
			pitchCount: 0
		});
		expect(getRoutePreviewInfo(routes, 'r2')).toMatchObject({
			number: 2,
			name: 'Alpengrat',
			gradeLabel: '6a+',
			pitchCount: 2
		});
		expect(getRoutePreviewInfo(routes, 'missing')).toBeNull();
	});
});
