import type { Point2D, Route } from '@vorstieg/fels-types/types';
import { getGradeColor, getGradeLabel } from '$lib/assets/js/grades.js';
import { hardestRouteGrade } from '$lib/assets/js/route-summary';

export interface ViewerTransform {
	x: number;
	y: number;
	k: number;
}

export interface RoutePreviewInfo {
	id: Route['id'];
	number: number;
	name: string;
	gradeLabel: string;
	gradeColor: string;
	pitchCount: number;
	length?: number;
}

export function collectRoutePoints2D(route: Route | null | undefined): Point2D[] {
	if (!route) return [];
	const points: Point2D[] = [];
	if (route.points2D?.length) points.push(...route.points2D);
	for (const pitch of route.pitches ?? []) {
		if (pitch.points2D?.length) points.push(...pitch.points2D);
	}
	for (const variant of route.variants ?? []) {
		if (variant.points2D?.length) points.push(...variant.points2D);
	}
	return points;
}

export function computeRouteFocusTransform(
	route: Route | null | undefined,
	{
		baseWidth,
		baseHeight,
		padding = 0.22,
		minScale = 1,
		maxScale = 3.5,
		verticalCenterFraction = 0.5
	}: {
		baseWidth: number;
		baseHeight: number;
		padding?: number;
		minScale?: number;
		maxScale?: number;
		verticalCenterFraction?: number;
	}
): ViewerTransform | null {
	const points = collectRoutePoints2D(route);
	if (!points.length || baseWidth <= 0 || baseHeight <= 0) return null;

	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	for (const [nx, ny] of points) {
		const px = nx * baseWidth;
		const py = ny * baseHeight;
		if (px < minX) minX = px;
		if (px > maxX) maxX = px;
		if (py < minY) minY = py;
		if (py > maxY) maxY = py;
	}

	const boxW = Math.max(maxX - minX, baseWidth * 0.08);
	const boxH = Math.max(maxY - minY, baseHeight * 0.08);
	const usableW = baseWidth * Math.max(0.2, 1 - padding * 2);
	const usableH = baseHeight * Math.max(0.2, 1 - padding * 2);

	const rawScale = Math.min(usableW / boxW, usableH / boxH);
	const k = Math.max(minScale, Math.min(maxScale, rawScale));

	const centerX = (minX + maxX) / 2;
	const centerY = (minY + maxY) / 2;
	const targetX = baseWidth * 0.5 - centerX * k;
	const targetY = baseHeight * verticalCenterFraction - centerY * k;

	return clampViewerTransform({ x: targetX, y: targetY, k }, baseWidth, baseHeight);
}

export function getPanExtents(baseWidth: number, baseHeight: number, marginFraction = 0.25) {
	const marginX = baseWidth * marginFraction;
	const marginY = baseHeight * marginFraction;
	return {
		extent: [
			[0, 0],
			[baseWidth, baseHeight]
		] as [[number, number], [number, number]],
		translateExtent: [
			[-marginX, -marginY],
			[baseWidth + marginX, baseHeight + marginY]
		] as [[number, number], [number, number]]
	};
}

export function clampViewerTransform(
	transform: ViewerTransform,
	baseWidth: number,
	baseHeight: number,
	marginFraction = 0.25
): ViewerTransform {
	const { translateExtent } = getPanExtents(baseWidth, baseHeight, marginFraction);
	const [[minTx, minTy], [maxTx, maxTy]] = translateExtent;
	const k = transform.k;
	const minX = baseWidth - maxTx * k;
	const maxX = -minTx * k;
	const minY = baseHeight - maxTy * k;
	const maxY = -minTy * k;
	return {
		k,
		x: minX <= maxX ? Math.max(minX, Math.min(maxX, transform.x)) : (minX + maxX) / 2,
		y: minY <= maxY ? Math.max(minY, Math.min(maxY, transform.y)) : (minY + maxY) / 2
	};
}

export function isTransformModified(transform: ViewerTransform): boolean {
	return Math.abs(transform.k - 1) > 0.02 || Math.abs(transform.x) > 4 || Math.abs(transform.y) > 4;
}

export function clampTooltipPosition(
	pointer: { x: number; y: number },
	container: { width: number; height: number },
	tooltip = { width: 220, height: 48, offsetX: 14, offsetY: -54, margin: 12 }
): { left: number; top: number } {
	const maxLeft = Math.max(tooltip.margin, container.width - tooltip.width - tooltip.margin);
	const maxTop = Math.max(tooltip.margin, container.height - tooltip.height - tooltip.margin);
	const preferredLeft = pointer.x + tooltip.offsetX;
	const preferredTop = pointer.y + tooltip.offsetY;
	const top = preferredTop < tooltip.margin ? pointer.y + 18 : preferredTop;
	return {
		left: Math.max(tooltip.margin, Math.min(maxLeft, preferredLeft)),
		top: Math.max(tooltip.margin, Math.min(maxTop, top))
	};
}

export function getRoutePreviewInfo(
	routes: Route[],
	routeId: Route['id'] | null | undefined
): RoutePreviewInfo | null {
	if (routeId == null) return null;
	const index = routes.findIndex((route) => String(route.id) === String(routeId));
	if (index === -1) return null;
	const route = routes[index];
	const rawType: unknown = route.type;
	const routeType: string | undefined = Array.isArray(rawType)
		? typeof rawType[0] === 'string'
			? rawType[0]
			: undefined
		: typeof rawType === 'string'
			? rawType
			: undefined;
	const grade = hardestRouteGrade(route, routeType) ?? route.grade;
	const rawGrade = grade?.value || grade?.standardizedValue || '';
	const gradeLabel = getGradeLabel(rawGrade, grade?.scale, routeType);
	const gradeColor = getGradeColor(grade, routeType);
	return {
		id: route.id,
		number: index + 1,
		name: route.name?.trim() || `Route ${index + 1}`,
		gradeLabel,
		gradeColor,
		pitchCount: route.pitches?.length ?? 0,
		length: typeof route.length === 'number' && route.length > 0 ? route.length : undefined
	};
}
