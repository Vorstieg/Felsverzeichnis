<script lang="ts">
	import InfoPanel from '$lib/components/ui/InfoPanel.svelte';
	import SearchBar from '$lib/components/ui/SearchBar.svelte';
	import { page, navigating } from '$app/stores';
	import { base } from '$app/paths';
	import { goto } from '$app/navigation';
	import { searchActive } from '$lib/stores/search.js';
	import { getTypeColor } from '$lib/assets/js/route-types.js';
	import { _ } from 'svelte-i18n';

	let { children }: { children?: import('svelte').Snippet } = $props();

	let pendingLocation = $derived.by(() => {
		const targetPath = $navigating?.to?.params?.crag;
		if (!targetPath) return null;
		const pool = $page.data.allLocations ?? $page.data.locations ?? [];
		return pool.find((item) => item.path === targetPath) ?? null;
	});

	let currentPathname = $derived(
		$navigating?.to?.url?.pathname?.startsWith(`${base}/map/`)
			? $navigating.to.url.pathname
			: $page.url.pathname
	);
	let showPanel = $derived(
		currentPathname.startsWith(`${base}/map/`) && currentPathname !== `${base}/map/`
	);

	let isAboutRoute = $derived(currentPathname.endsWith('/about'));
	let isSearchRoute = $derived(!!$page.params.search);
	let panelBreak = $derived<'top' | 'middle'>(isAboutRoute || isSearchRoute ? 'top' : 'middle');

	let isFocused = $state(false);
	let currentSearchTerm = $derived($page.params.search || '');
	let isExpanded = $derived(
		isFocused || $searchActive || Boolean(currentSearchTerm && currentSearchTerm.length > 0)
	);

	function resetSearch() {
		goto(`${base}/map`);
	}

	function share() {
		if (navigator.share) {
			navigator.share({ title: 'Felsverzeichnis', url: window.location.href });
		}
	}
</script>

<div
	class="pointer-events-none fixed top-2 right-0 left-0 z-[5000] h-fit overflow-visible py-2 sm:top-3 sm:w-auto"
>
	<div
		class="pointer-events-auto mx-4 transition-all duration-300 ease-out sm:mx-0 sm:ml-8 {isExpanded
			? 'sm:w-[55vw] sm:max-w-md md:max-w-xl lg:max-w-2xl'
			: 'sm:w-[30vw] sm:max-w-64 md:max-w-72 lg:max-w-80'}"
	>
		<SearchBar
			actionBase={`${base}/map`}
			searchTerm={currentSearchTerm}
			showClear={isSearchRoute}
			onClear={resetSearch}
			containerClass="w-full"
			bind:isFocused
		/>
	</div>
</div>

{#if showPanel}
	<InfoPanel closeUrl="{base}/map" onShare={share} initialBreak={panelBreak}>
		{#if $navigating && $navigating.to?.url?.pathname?.startsWith(`${base}/map/crag/`)}
			<div class="px-6 pt-6 pb-2">
				{#if pendingLocation}
					<h1 class="my-0 truncate pr-20 text-2xl font-bold text-slate-800">
						{pendingLocation.entry.properties.name}
					</h1>
					{#if pendingLocation.entry.properties.type?.length}
						<div class="mt-3 flex flex-wrap items-center gap-2">
							{#each pendingLocation.entry.properties.type as t}
								<span
									class="inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-sm font-medium text-white"
									style="background-color: {getTypeColor(t) + 'd9'};"
								>
									{$_('types.' + t)}
								</span>
							{/each}
						</div>
					{/if}
				{/if}
				<div class="flex animate-pulse flex-col space-y-4 pt-4">
					{#if !pendingLocation}
						<div class="h-8 w-3/4 rounded bg-slate-200"></div>
					{/if}
					<div class="h-40 w-full rounded-2xl bg-slate-200"></div>
					<div class="h-4 w-5/6 rounded bg-slate-200"></div>
					<div class="h-4 w-3/4 rounded bg-slate-200"></div>
					<div class="h-4 w-1/2 rounded bg-slate-200"></div>
					<div class="mt-4 h-10 w-full rounded-full bg-slate-200"></div>
					<div class="h-10 w-full rounded-full bg-slate-200"></div>
				</div>
			</div>
		{:else}
			{@render children?.()}
		{/if}
	</InfoPanel>
{:else}
	{@render children?.()}
{/if}
