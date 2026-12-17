<script lang="ts">
	import type { FelsTopoDocument, Route } from '@vorstieg/fels-types/types';
	import type { D3ZoomEvent, ZoomBehavior } from 'd3-zoom';
	import { onMount } from 'svelte';
	import { zoom as d3Zoom, zoomIdentity } from 'd3-zoom';
	import { select } from 'd3-selection';
	import { getHitAreaSize } from '$lib/assets/js/mobile-utils.js';
	import { exportTopoGuidebookPdf, renderTopoSvg, topoSymbols } from '@vorstieg/topo-renderer';
	import {
		clampTooltipPosition,
		computeRouteFocusTransform,
		getPanExtents,
		getRoutePreviewInfo,
		isTransformModified,
		type ViewerTransform
	} from './topo-2d-viewer-utils';

	let {
		topo,
		routes = [],
		selectedRouteId = null,
		isInfoPanelOpen = false,
		onRouteSelect = () => {},
		hoveredRouteId = $bindable(null)
	}: {
		topo: FelsTopoDocument;
		routes?: Route[];
		selectedRouteId?: Route['id'] | null;
		isInfoPanelOpen?: boolean;
		onRouteSelect?: (route: Route) => void;
		hoveredRouteId?: Route['id'] | null;
	} = $props();

	let containerElement = $state<HTMLDivElement | null>(null);
	let svgElement = $state<SVGSVGElement | null>(null);
	let gElement = $state<SVGGElement | null>(null);
	let zoomBehavior: ZoomBehavior<SVGSVGElement, unknown> | null = null;
	let currentTransform: ViewerTransform = { x: 0, y: 0, k: 1 };
	let activeAnimationFrame: number | null = null;
	let lastFocusedRouteId: Route['id'] | null | undefined = undefined;
	let isTransformed = $state(false);
	let pointerPosition = $state<{ x: number; y: number } | null>(null);
	let baseWidth = $state(1000);
	let baseHeight = $state(667);

	const hoveredPreview = $derived(getRoutePreviewInfo(routes, hoveredRouteId));
	const hoverPillStyle = $derived.by(() => {
		if (!hoveredPreview || !pointerPosition || !containerElement) return null;
		const { width, height } = containerElement.getBoundingClientRect();
		if (width <= 0 || height <= 0) return null;
		const pos = clampTooltipPosition(pointerPosition, { width, height });
		return `left: ${pos.left}px; top: ${pos.top}px;`;
	});

	function hitAreaStrokeWidth(scale: number) {
		return getHitAreaSize(7) / Math.max(0.5, Math.min(10, scale || 1));
	}

	function cancelViewAnimation() {
		if (activeAnimationFrame !== null) {
			cancelAnimationFrame(activeAnimationFrame);
			activeAnimationFrame = null;
		}
	}

	function applyZoomTransform(target: ViewerTransform) {
		if (!svgElement || !zoomBehavior) return;
		const next = zoomIdentity.translate(target.x, target.y).scale(target.k);
		select(svgElement).call(zoomBehavior.transform, next);
	}

	function animateToTransform(target: ViewerTransform, durationMs = 320) {
		cancelViewAnimation();
		if (!svgElement || !zoomBehavior) return;
		const reducedMotion =
			typeof window !== 'undefined' &&
			typeof window.matchMedia === 'function' &&
			window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const start = { ...currentTransform };
		const delta =
			Math.abs(target.x - start.x) +
			Math.abs(target.y - start.y) +
			Math.abs(target.k - start.k) * 100;
		if (reducedMotion || durationMs <= 0 || delta < 0.5) {
			applyZoomTransform(target);
			return;
		}

		const startTime = performance.now();
		const step = (now: number) => {
			const progress = Math.min(1, (now - startTime) / durationMs);
			const eased = 1 - (1 - progress) ** 3;
			applyZoomTransform({
				x: start.x + (target.x - start.x) * eased,
				y: start.y + (target.y - start.y) * eased,
				k: start.k + (target.k - start.k) * eased
			});
			if (progress < 1) {
				activeAnimationFrame = requestAnimationFrame(step);
			} else {
				activeAnimationFrame = null;
			}
		};
		activeAnimationFrame = requestAnimationFrame(step);
	}

	export function resetView(durationMs = 260) {
		animateToTransform({ x: 0, y: 0, k: 1 }, durationMs);
	}

	export async function printGuidebook({
		title,
		subtitle,
		description,
		includeBackground = true
	}: {
		title: string;
		subtitle?: string;
		description?: string;
		includeBackground?: boolean;
	}) {
		if (!svgElement) return;
		await exportTopoGuidebookPdf(svgElement, {
			topo,
			routes,
			title,
			subtitle,
			description,
			baseWidth,
			baseHeight,
			includeBackground
		});
	}

	function focusRoute(routeId: Route['id'] | null, durationMs = 320) {
		if (!svgElement || !zoomBehavior) return;
		if (routeId == null) {
			animateToTransform({ x: 0, y: 0, k: 1 }, durationMs);
			return;
		}
		const route = routes.find((candidate) => String(candidate.id) === String(routeId));
		const isMobileSheetOpen =
			isInfoPanelOpen && typeof window !== 'undefined' && window.innerWidth < 768;
		const target = computeRouteFocusTransform(route, {
			baseWidth,
			baseHeight,
			verticalCenterFraction: isMobileSheetOpen ? 0.36 : 0.5
		});
		if (target) animateToTransform(target, durationMs);
	}

	function renderViewerDecorations() {
		if (!gElement) return;
		const root = select(gElement);
		const hasBackgroundImage = Boolean(topo.image2D);
		// Keep the route-only background inside the zoomed content group.
		root
			.selectAll('rect.viewer-blank-background')
			.data(hasBackgroundImage ? [] : [null])
			.join('rect')
			.attr('class', 'viewer-blank-background')
			.attr('width', baseWidth)
			.attr('height', baseHeight)
			.attr('fill', '#fff')
			.attr('pointer-events', 'none')
			.lower();
	}

	function handlePointerMove(event: MouseEvent) {
		if (!containerElement) return;
		const rect = containerElement.getBoundingClientRect();
		pointerPosition = { x: event.clientX - rect.left, y: event.clientY - rect.top };
	}

	function handlePointerLeave() {
		pointerPosition = null;
	}

	function handleDoubleClick(event: MouseEvent) {
		const target = event.target as Element | null;
		if (target?.closest('.route-group')) return;
		if (isTransformed) resetView();
	}

	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.key !== '0' || event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target as HTMLElement | null;
		if (
			target &&
			(target.tagName === 'INPUT' ||
				target.tagName === 'TEXTAREA' ||
				target.tagName === 'SELECT' ||
				target.isContentEditable)
		) {
			return;
		}
		if (isTransformed) {
			event.preventDefault();
			resetView();
		}
	}

	onMount(() => {
		if (!svgElement || !gElement) return;
		const { extent, translateExtent } = getPanExtents(baseWidth, baseHeight);
		zoomBehavior = d3Zoom<SVGSVGElement, unknown>()
			.scaleExtent([0.5, 10])
			.extent(extent)
			.translateExtent(translateExtent)
			.filter(
				(event: MouseEvent | TouchEvent | WheelEvent) =>
					event.type === 'wheel' ||
					event.type.startsWith('touch') ||
					event.type !== 'mousedown' ||
					('button' in event && event.button === 0)
			)
			.on('start', (event: D3ZoomEvent<SVGSVGElement, unknown>) => {
				if (event.sourceEvent) cancelViewAnimation();
			})
			.on('zoom', (event: D3ZoomEvent<SVGSVGElement, unknown>) => {
				currentTransform = {
					x: event.transform.x,
					y: event.transform.y,
					k: event.transform.k
				};
				const modified = isTransformModified(currentTransform);
				if (modified !== isTransformed) isTransformed = modified;
				if (!gElement) return;
				const root = select(gElement);
				root.attr(
					'transform',
					`translate(${event.transform.x},${event.transform.y}) scale(${event.transform.k})`
				);
				root.selectAll('.hit-area').attr('stroke-width', hitAreaStrokeWidth(currentTransform.k));
			});
		const svgSelection = select(svgElement);
		svgSelection.call(zoomBehavior).on('dblclick.zoom', null);
		if (selectedRouteId != null) {
			lastFocusedRouteId = selectedRouteId;
			focusRoute(selectedRouteId, 0);
		} else {
			lastFocusedRouteId = null;
		}
		return () => {
			cancelViewAnimation();
			svgSelection.on('.zoom', null);
			zoomBehavior = null;
		};
	});

	$effect(() => {
		const savedRatio = topo.imageAspectRatio ?? 1.5;
		const ratio = savedRatio;
		baseWidth = 1000;
		baseHeight = 1000 / ratio;
	});

	$effect(() => {
		const width = baseWidth;
		const height = baseHeight;
		if (!zoomBehavior) return;
		const { extent, translateExtent } = getPanExtents(width, height);
		zoomBehavior.extent(extent).translateExtent(translateExtent);
	});

	$effect(() => {
		const routeId = selectedRouteId;
		routes.length;
		if (!zoomBehavior || lastFocusedRouteId === undefined) return;
		if (routeId === lastFocusedRouteId) return;
		lastFocusedRouteId = routeId;
		focusRoute(routeId);
	});

	$effect(() => {
		JSON.stringify({
			routes,
			outlines: topo.outlines,
			fixPoints: topo.fixPoints,
			textLabels: topo.textLabels,
			customIcons: topo.customIcons,
			overlayImages: topo.overlayImages,
			image: topo.image2D,
			backgroundFit: topo.backgroundFit
		});
		selectedRouteId;
		hoveredRouteId;
		baseWidth;
		baseHeight;
		const frame = requestAnimationFrame(() => {
			renderTopoSvg({
				gElement,
				topo,
				routes,
				baseWidth,
				baseHeight,
				selectedRouteId,
				hoveredRouteId,
				onRouteSelect,
				onRouteHover: (routeId) => (hoveredRouteId = routeId),
				getHitAreaSize: () => hitAreaStrokeWidth(currentTransform.k),
				symbols: [...topoSymbols, ...(topo.customIcons || [])]
			});
			renderViewerDecorations();
		});
		return () => cancelAnimationFrame(frame);
	});
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div
	bind:this={containerElement}
	class="relative h-full w-full overflow-hidden rounded-lg bg-white"
	role="presentation"
	onmousemove={handlePointerMove}
	onmouseleave={handlePointerLeave}
>
	<svg
		bind:this={svgElement}
		viewBox="0 0 {baseWidth} {baseHeight}"
		class="h-full w-full cursor-grab active:cursor-grabbing"
		style="touch-action: none;"
		ondblclick={handleDoubleClick}
	>
		<g bind:this={gElement}></g>
	</svg>

	{#if hoveredPreview}
		<div
			data-testid="topo-2d-hover-pill"
			class="pointer-events-none absolute z-20 flex max-w-[18rem] items-center gap-2 rounded-2xl border border-gray-200 bg-white/95 px-3 py-1.5 text-sm shadow-lg backdrop-blur-md {hoverPillStyle
				? ''
				: 'top-4 left-1/2 -translate-x-1/2'}"
			style={hoverPillStyle ?? undefined}
		>
			<span
				class="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-gray-900 px-1.5 text-xs font-extrabold text-white"
			>
				{hoveredPreview.number}
			</span>
			<span class="truncate font-bold text-gray-900">{hoveredPreview.name}</span>
			{#if hoveredPreview.gradeLabel}
				<span
					class="shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold text-white"
					style="background-color: {hoveredPreview.gradeColor};"
				>
					{hoveredPreview.gradeLabel}
				</span>
			{/if}
			{#if hoveredPreview.pitchCount > 1}
				<span class="shrink-0 text-xs font-semibold text-gray-500">
					{hoveredPreview.pitchCount} SL
				</span>
			{:else if hoveredPreview.length}
				<span class="shrink-0 text-xs font-semibold text-gray-500">
					{hoveredPreview.length}m
				</span>
			{/if}
		</div>
	{/if}

	{#if isTransformed}
		<button
			type="button"
			data-testid="topo-2d-reset-view"
			class="hover:bg-ink pointer-events-auto absolute bottom-4 left-4 z-20 flex h-10 cursor-pointer items-center gap-2 rounded-2xl border border-gray-200 bg-white/95 px-3 text-xs font-bold text-gray-700 shadow-md backdrop-blur-md transition-all hover:text-white max-sm:bottom-20"
			title="Reset view (0)"
			aria-label="Reset view"
			onclick={() => resetView()}
		>
			<i class="fa-solid fa-compress text-sm"></i>
			<span>Reset</span>
		</button>
	{/if}
</div>
