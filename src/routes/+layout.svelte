<script lang="ts">
	import '../app.css';
	import { page } from '$app/stores';
	import { siteTitle, siteLink } from '$lib/config.js';
	import { base } from '$app/paths';
	import '@fortawesome/fontawesome-free/css/fontawesome.css';
	import '@fortawesome/fontawesome-free/css/brands.css';
	import '@fortawesome/fontawesome-free/css/solid.css';

	import { _, locale } from 'svelte-i18n';
	import ClimbingMap from '$lib/components/ClimbingMap.svelte';
	import type { PathFeature } from '@vorstieg/fels-types/types';

	let { children }: { children?: import('svelte').Snippet } = $props();

	let streamedTopoPaths = $state<PathFeature[] | null>(null);
	$effect(() => {
		const stream = $page.data.streamed?.details;
		streamedTopoPaths = null;
		if (stream) {
			void stream
				.then((res) => {
					if ($page.data.streamed?.details === stream && res?.topoPaths) {
						streamedTopoPaths = res.topoPaths;
					}
				})
				.catch(() => {});
		}
	});
	let activeTopoPaths = $derived(
		streamedTopoPaths && streamedTopoPaths.length > 0
			? streamedTopoPaths
			: ($page.data.topoPaths ?? streamedTopoPaths ?? [])
	);

	let displayTitle = $derived(
		$page.data.route
			? `${$page.data.route.name || $page.data.route.id} - ${$page.data.name}`
			: $page.data.name || $_('site.title')
	);
	let displayDescription = $derived.by(() => {
		const d = $page.data;
		if ($locale === 'de') {
			return d.description_de || d.description || $_('site.long_description');
		} else {
			return d.description_en || d.description || $_('site.long_description');
		}
	});
</script>

<svelte:head>
	<title>{displayTitle}</title>
	<meta name="title" content={displayTitle} />
	<meta data-key="description" name="description" content={displayDescription} />
	<meta name="author" content={$page.data.meta?.author || 'Vorstieg Software FlexCo'} />
	<meta property="og:site_name" content="Vorstieg" />
	<meta property="og:type" content={$page.data.meta?.type || 'website'} />
	<meta property="og:url" content={$page.data.meta?.url} />
	<meta property="og:locale" content={$locale} />
	<meta property="og:title" content={displayTitle} />
	<meta property="og:description" content={displayDescription} />
	<meta name="twitter:title" content={displayTitle} />
	<meta name="twitter:description" content={displayDescription} />
	<link rel="stylesheet" href="{base}/css/vars.css" />
	<link rel="stylesheet" href="{base}/css/root.css" />
	<link rel="stylesheet" href="{base}/css/typography.css" />
	<link rel="stylesheet" href="{base}/css/layout.css" />
	<link rel="stylesheet" href="{base}/css/utilities.css" />
	<link rel="stylesheet" href="{base}/css/prism.css" />
	<link rel="icon" type="image/svg+xml" href="{base}/icon.svg" />
	<link rel="alternate" type="application/rss+xml" title={siteTitle} href="{siteLink}api/rss.xml" />
</svelte:head>

<div class="layout">
	<ClimbingMap
		locations={$page.data.locations ?? []}
		access={$page.data.access}
		topoPaths={activeTopoPaths}
		topo={$page.data.topo ?? null}
		cragPathUrl={$page.data.cragPathUrl ?? null}
		accessKey={$page.url.pathname +
			':' +
			($page.data.access?.features || []).map((feature) => feature.id || '').join(',')}
		topoPathsKey={$page.url.pathname +
			':' +
			($page.data.route?.id != null ? String($page.data.route.id) : '') +
			':' +
			(activeTopoPaths ?? []).map((p) => p.id ?? '').join(',')}
		cameraTarget={$page.data.cameraTarget}
		selectedRouteId={$page.data.route?.id != null
			? String($page.data.route.id)
			: ($page.data.routeId ?? null)}
		selectedRouteParentId={$page.data.route?.parentId != null
			? String($page.data.route.parentId)
			: null}
		isHidden={$page.url.pathname.startsWith(`${base}/topo/`) ||
			$page.url.pathname === `${base}/mitmachen`}
	/>
	<main id="main" class="pointer-events-none overflow-auto" tabindex="-1">
		<div class="h-full">
			{@render children?.()}
		</div>
	</main>
</div>

<style></style>
