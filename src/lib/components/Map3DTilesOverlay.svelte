<script lang="ts">
	import { base } from '$app/paths';
	import { untrack } from 'svelte';
	import { colors } from '$lib/colors.js';
	import {
		createMap3DTilesLayer,
		extract2DRouteDotFeatures,
		MAP_3D_TILES_LAYER_ID,
		type Map3DTilesEntryConfig,
		type Map3DTilesLayerController,
		type VisibleRouteLabel
	} from '$lib/assets/js/map-3d-tiles-layer';
	import type { FelsTopoDocument } from '@vorstieg/fels-types/types';
	import type {
		ExpressionSpecification,
		GeoJSONSource,
		LayerSpecification,
		Map as MaplibreMap,
		PaddingOptions
	} from 'maplibre-gl';

	let {
		map = null,
		enabled = false,
		hidden = false,
		entries = [],
		activeCragPath = '',
		topo = null,
		selectedRouteId = null,
		selectedRouteParentId = null,
		addLayerInOrder,
		getPadding,
		onMoveCamera,
		onSelectRoute,
		onSelectCrag
	}: {
		map?: MaplibreMap | null;
		enabled?: boolean;
		hidden?: boolean;
		entries?: Map3DTilesEntryConfig[];
		activeCragPath?: string;
		topo?: FelsTopoDocument | null;
		selectedRouteId?: string | null;
		selectedRouteParentId?: string | null;
		addLayerInOrder: (layer: LayerSpecification) => void;
		getPadding: () => Required<PaddingOptions>;
		onMoveCamera: (options: {
			center: [number, number];
			zoom: number;
			pitch?: number;
			bearing?: number;
			padding: Required<PaddingOptions>;
			duration?: number;
		}) => void;
		onSelectRoute: (cragPath: string, routeId: string) => void;
		onSelectCrag: (cragPath: string, coordinates: [number, number]) => void;
	} = $props();

	let layer = $state.raw<Map3DTilesLayerController | null>(null);
	let visibleLabels = $state<VisibleRouteLabel[]>([]);
	let lastFlownRouteKey: string | null = null;
	let pendingRouteKey: string | null = null;
	let pendingRouteTimer: ReturnType<typeof setTimeout> | null = null;

	function setPendingRoute(key: string | null) {
		pendingRouteKey = key;
		if (pendingRouteTimer) {
			clearTimeout(pendingRouteTimer);
			pendingRouteTimer = null;
		}
		if (key) {
			pendingRouteTimer = setTimeout(() => {
				pendingRouteKey = null;
				pendingRouteTimer = null;
			}, 4000);
		}
	}

	const cleanCragPath = (p?: string | null) =>
		(p ?? '').replace(/^\/?(map\/crag\/)?/, '').replace(/^\/+|\/+$/g, '');

	const routeKeyOf = (routeId: string | number, cragPath?: string | null) =>
		`${cleanCragPath(cragPath)}::${String(routeId)}`;

	function findCatalogEntry(cragPath: string | null | undefined): Map3DTilesEntryConfig | null {
		if (!cragPath) return null;
		let clean = cleanCragPath(cragPath);
		try {
			clean = decodeURIComponent(clean);
		} catch {
			// Ignore malformed URI
		}
		return (
			entries.find(
				(entry) =>
					entry.cragPath === clean ||
					clean.startsWith(`${entry.cragPath}/`) ||
					entry.cragPath.startsWith(`${clean}/`)
			) ?? null
		);
	}

	function labelsEqual(a: VisibleRouteLabel[], b: VisibleRouteLabel[]) {
		if (a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) {
			const x = a[i];
			const y = b[i];
			if (
				x.key !== y.key ||
				x.x !== y.x ||
				x.y !== y.y ||
				x.text !== y.text ||
				x.isSelected !== y.isSelected ||
				x.isHovered !== y.isHovered
			) {
				return false;
			}
		}
		return true;
	}

	function updateLabels() {
		if (!enabled || !layer || !map || hidden || layer.getLoadedEntryIds().length === 0) {
			if (visibleLabels.length > 0) visibleLabels = [];
			return;
		}
		const next = layer.getVisibleRouteLabels();
		if (!labelsEqual(visibleLabels, next)) visibleLabels = next;
	}

	export function focusRoute(
		routeId: string | number,
		targetCragPath?: string | null,
		force = false
	): boolean {
		if (!enabled || !layer || !map) return false;
		const resolvedPath = targetCragPath ?? activeCragPath;
		const key = routeKeyOf(routeId, resolvedPath);
		if (!force && pendingRouteKey && key !== pendingRouteKey) return true;
		if (!force && pendingRouteKey && key === pendingRouteKey) setPendingRoute(null);
		if (!force && key === lastFlownRouteKey) return true;
		const padding = getPadding();
		const target = layer.getRouteCameraTarget(routeId, padding, resolvedPath);
		if (target) {
			lastFlownRouteKey = key;
			onMoveCamera({ ...target, padding, duration: 900 });
			return true;
		}
		// If this crag's 3D tileset is still loading, defer flying until it finishes
		return Boolean(findCatalogEntry(resolvedPath));
	}

	function selectAndFocusRoute(cleanPath: string, routeId: string) {
		const targetKey = routeKeyOf(routeId, cleanPath);
		const currentKey = selectedRouteId ? routeKeyOf(selectedRouteId, activeCragPath) : null;
		if (targetKey !== currentKey) setPendingRoute(targetKey);
		layer?.setSelectedRoute(routeId, null, cleanPath);
		focusRoute(routeId, cleanPath, true);
		onSelectRoute(cleanPath, routeId);
	}

	export function handleMapClick(point: { x: number; y: number }, routeOnly = false): boolean {
		if (
			!enabled ||
			!layer ||
			!map ||
			map.getZoom() < 14 ||
			layer.getLoadedEntryIds().length === 0
		) {
			return false;
		}
		const hit = layer.handleClick(point);
		if (!hit || (routeOnly && !hit.routeId)) return false;
		const cleanPath = cleanCragPath(hit.cragPath);
		if (hit.routeId) {
			selectAndFocusRoute(cleanPath, hit.routeId);
		} else if (cleanPath) {
			onSelectCrag(cleanPath, hit.coordinates);
		}
		return true;
	}

	function handleLabelClick(label: VisibleRouteLabel) {
		selectAndFocusRoute(cleanCragPath(label.cragPath), label.routeId);
	}

	// Lifecycle: create the Three.js custom layer once and dispose on unmount
	$effect(() => {
		const created = createMap3DTilesLayer({ basePath: base });
		layer = created;
		return () => {
			created.dispose();
			if (layer === created) layer = null;
		};
	});

	// Pre-register DEM carve targets as soon as catalog entries arrive (even before switching to Satellite)
	$effect(() => {
		if (!layer || entries.length === 0) return;
		layer.syncCatalogEntries(entries);
	});

	// Mount/unmount the custom layer & map listeners reactively when style/map readiness changes
	$effect(() => {
		const currentMap = map;
		const currentLayer = layer;
		if (!currentMap || !currentLayer) return;

		if (!enabled) {
			if (currentMap.getLayer(MAP_3D_TILES_LAYER_ID)) {
				currentMap.removeLayer(MAP_3D_TILES_LAYER_ID);
			}
			visibleLabels = [];
			lastFlownRouteKey = null;
			return;
		}

		currentLayer.syncCatalogEntries(untrack(() => entries));
		addLayerInOrder(currentLayer as unknown as LayerSpecification);

		let hoverRafId: number | null = null;
		let pendingPoint: { x: number; y: number } | null = null;
		let hovering = false;

		const handleMouseMove = (e: { point?: { x: number; y: number } }) => {
			if (!e?.point || currentMap.getZoom() < 14 || currentLayer.getLoadedEntryIds().length === 0) {
				pendingPoint = null;
				if (hovering) {
					hovering = false;
					currentLayer.setHoveredRoute(null);
					currentMap.getCanvas().style.cursor = 'default';
				}
				return;
			}
			pendingPoint = e.point;
			if (hoverRafId !== null) return;
			hoverRafId = requestAnimationFrame(() => {
				hoverRafId = null;
				const pt = pendingPoint;
				pendingPoint = null;
				if (!pt) return;
				const hit = currentLayer.handlePointerMove(pt);
				if (hit?.routeId) {
					currentMap.getCanvas().style.cursor = 'pointer';
					hovering = true;
				} else if (hovering) {
					hovering = false;
					currentMap.getCanvas().style.cursor = 'default';
				}
			});
		};

		const handleDragStart = () => setPendingRoute(null);
		currentMap.on('render', updateLabels);
		currentMap.on('mousemove', handleMouseMove);
		currentMap.on('dragstart', handleDragStart);

		return () => {
			if (hoverRafId !== null) cancelAnimationFrame(hoverRafId);
			currentMap.off('render', updateLabels);
			currentMap.off('mousemove', handleMouseMove);
			currentMap.off('dragstart', handleDragStart);
			visibleLabels = [];
			lastFlownRouteKey = null;
			setPendingRoute(null);
		};
	});

	// Sync active crag's topo into the 3D layer and fly to selected route once loaded
	$effect(() => {
		if (!enabled || !map || !layer) return;
		const catalogEntry = findCatalogEntry(activeCragPath);
		if (!catalogEntry) return;
		const activeTopo = topo;
		void layer.upsertTilesetEntry({ ...catalogEntry, topo: activeTopo ?? undefined }).then(() => {
			const currentRouteId = untrack(() => selectedRouteId);
			const currentCrag = untrack(() => activeCragPath);
			if (currentRouteId) focusRoute(currentRouteId, currentCrag);
			updateLabels();
		});
	});

	const routeDotsSelectedLayer: LayerSpecification = {
		id: 'route-dots-selected',
		type: 'circle',
		source: 'route-dots',
		minzoom: 16,
		filter: ['==', ['get', 'routeId'], ''],
		paint: {
			'circle-radius': ['interpolate', ['linear'], ['zoom'], 16, 6, 18, 7.5, 21, 9],
			'circle-color': colors.topo.routeSelected,
			'circle-opacity': 0.32,
			'circle-stroke-width': 2,
			'circle-stroke-color': '#ffffff'
		}
	};

	const routeDotsLayer: LayerSpecification = {
		id: 'route-dots',
		type: 'circle',
		source: 'route-dots',
		minzoom: 16,
		paint: {
			'circle-radius': ['interpolate', ['linear'], ['zoom'], 16, 3, 18, 4, 21, 5],
			'circle-color': ['get', 'color'],
			'circle-stroke-width': 1.5,
			'circle-stroke-color': '#ffffff',
			'circle-opacity': 0.9
		}
	};

	const routeDotsLabelsLayer: LayerSpecification = {
		id: 'route-dots-labels',
		type: 'symbol',
		source: 'route-dots',
		minzoom: 17.5,
		layout: {
			'text-field': ['get', 'label'],
			'text-size': 11,
			'text-font': ['Noto Sans Bold'],
			'text-offset': [0, -0.95],
			'text-anchor': 'bottom',
			'text-optional': true
		},
		paint: {
			'text-color': colors.text.ink,
			'text-halo-color': '#ffffff',
			'text-halo-width': 1.5
		}
	};

	// Render 2D route start dots on Terrain/Transport styles for the active crag's 3D topo
	$effect(() => {
		const currentMap = map;
		if (!currentMap || enabled) return;
		const cleanPath = cleanCragPath(activeCragPath);
		const fc = cleanPath ? extract2DRouteDotFeatures(topo, cleanPath) : null;
		if (!fc || fc.features.length === 0) return;

		if (!currentMap.getSource('route-dots')) {
			currentMap.addSource('route-dots', { type: 'geojson', data: fc });
		} else {
			currentMap.getSource<GeoJSONSource>('route-dots')?.setData(fc);
		}
		addLayerInOrder(routeDotsSelectedLayer);
		addLayerInOrder(routeDotsLayer);
		addLayerInOrder(routeDotsLabelsLayer);

		const onEnter = () => {
			currentMap.getCanvas().style.cursor = 'pointer';
		};
		const onLeave = () => {
			currentMap.getCanvas().style.cursor = 'default';
		};
		const onClick = (e: {
			features?: { properties?: { routeId?: string; cragPath?: string } }[];
			originalEvent?: unknown;
		}) => {
			const props = e.features?.[0]?.properties;
			if (!props?.routeId || !props?.cragPath) return;
			if (e.originalEvent) (e.originalEvent as Record<string, boolean>)._felsHandled = true;
			onSelectRoute(cleanCragPath(props.cragPath), props.routeId);
		};

		currentMap.on('mouseenter', 'route-dots', onEnter);
		currentMap.on('mouseleave', 'route-dots', onLeave);
		currentMap.on('click', 'route-dots', onClick);

		return () => {
			currentMap.off('mouseenter', 'route-dots', onEnter);
			currentMap.off('mouseleave', 'route-dots', onLeave);
			currentMap.off('click', 'route-dots', onClick);
			if (currentMap.getLayer('route-dots-labels')) currentMap.removeLayer('route-dots-labels');
			if (currentMap.getLayer('route-dots')) currentMap.removeLayer('route-dots');
			if (currentMap.getLayer('route-dots-selected')) currentMap.removeLayer('route-dots-selected');
			if (currentMap.getSource('route-dots')) currentMap.removeSource('route-dots');
		};
	});

	// Sync 2D route dot selection highlight
	$effect(() => {
		const currentMap = map;
		if (!currentMap || enabled || !currentMap.getLayer('route-dots-selected')) return;
		const filter: ExpressionSpecification = selectedRouteId
			? selectedRouteParentId
				? [
						'any',
						['==', ['get', 'routeId'], selectedRouteId],
						['==', ['get', 'routeId'], selectedRouteParentId]
					]
				: ['==', ['get', 'routeId'], selectedRouteId]
			: ['==', ['get', 'routeId'], ''];
		currentMap.setFilter('route-dots-selected', filter);
	});

	// Sync route selection highlight & fly camera when selectedRouteId changes
	$effect(() => {
		if (!enabled || !map || !layer) {
			lastFlownRouteKey = null;
			setPendingRoute(null);
			return;
		}
		const key = selectedRouteId ? routeKeyOf(selectedRouteId, activeCragPath) : null;
		if (pendingRouteKey && key !== pendingRouteKey) return;
		if (pendingRouteKey && key === pendingRouteKey) setPendingRoute(null);
		layer.setSelectedRoute(selectedRouteId, selectedRouteParentId, activeCragPath);
		if (selectedRouteId) {
			focusRoute(selectedRouteId, activeCragPath);
		} else {
			lastFlownRouteKey = null;
		}
		untrack(updateLabels);
	});
</script>

{#if !hidden && visibleLabels.length > 0}
	<div class="pointer-events-none fixed inset-0 z-[890] overflow-hidden">
		{#each visibleLabels as label (label.key)}
			<button
				type="button"
				class="route-label pointer-events-auto fixed"
				class:is-selected={label.isSelected}
				class:is-hovered={label.isHovered}
				style="
					left: 0;
					top: 0;
					border-left: 5px solid {label.color};
					z-index: {label.isSelected || label.isHovered ? 20 : 5};
					transform: translate3d({label.x}px, {label.y}px, 0) translate(-50%, -50%){label.isSelected ||
				label.isHovered
					? ' scale(1.08)'
					: ''};
				"
				onclick={() => handleLabelClick(label)}
				onmouseenter={() => layer?.setHoveredRoute(label.routeId)}
				onmouseleave={() => layer?.setHoveredRoute(null)}
			>
				{label.text}
			</button>
		{/each}
	</div>
{/if}

<style>
	.route-label {
		background-color: rgba(255, 255, 255, 0.92);
		color: #111827;
		padding: 4px 8px;
		border: 0;
		border-radius: 5px;
		font-size: 11px;
		font-weight: bold;
		font-family: sans-serif;
		white-space: nowrap;
		text-align: center;
		cursor: pointer;
		box-shadow: 0 2px 4px rgba(0, 0, 0, 0.22);
		user-select: none;
		will-change: transform;
		transition: box-shadow 0.1s ease;
	}

	.route-label:hover,
	.route-label.is-selected,
	.route-label.is-hovered {
		background-color: #ffffff;
		box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
		outline: 2px solid white;
	}
</style>
