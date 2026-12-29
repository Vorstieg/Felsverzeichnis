import { Topo } from './topo-paths.js';
import { createCragCache } from './crag-cache';
import { getRouteTracks } from './route-gpx.js';
import { has2DTopo } from './crag-validation.js';
import type { FelsLocation } from '$lib/types/files';
import type { AccessCollection, RouteSummary } from '$lib/types/application';

function getEntryHash(entry: FelsLocation['entry'] | null | undefined): string | null {
	const properties = entry?.properties as Record<string, unknown> | undefined;
	return typeof properties?.hash === 'string' && properties.hash.trim()
		? properties.hash.trim()
		: null;
}

export function createEntryLoader(options: Parameters<typeof createCragCache>[0]) {
	const cache = createCragCache(options);
	const parentPath = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
	const paths = (path: string) => new Topo(parentPath(path), path.split('/').at(-1) ?? '');

	async function resolve(path: string, locations: FelsLocation[] = [], allowRoute = false) {
		const locationByPath = new Map(locations.map((item) => [item.path, item]));
		const read = async (folder: string): Promise<FelsLocation | null> => {
			const entry = await cache.fetchEntry(paths(folder).getCurrentPath());
			return entry ? { path: folder, entry } : (locationByPath.get(folder) ?? null);
		};
		const indexedLocation = locationByPath.get(path) ?? null;
		let location: FelsLocation | null = null;
		let rawDirectory: import('$lib/types/files').DirectoryEntry[] | null = null;

		if (indexedLocation) {
			await cache.invalidateIfStale(path, getEntryHash(indexedLocation.entry));
			const [entry, dir] = await Promise.all([
				cache.fetchEntry(paths(path).getCurrentPath()),
				cache.fetchDirectory(path)
			]);
			location = entry ? { path, entry } : indexedLocation;
			rawDirectory = dir;
		} else {
			location = await read(path);
			let folder = path;
			while (!location && allowRoute && folder.includes('/')) {
				folder = parentPath(folder);
				await cache.invalidateIfStale(folder, getEntryHash(locationByPath.get(folder)?.entry));
				location = await read(folder);
			}
			if (!location) return null;
		}

		const ancestorFolders: string[] = [];
		for (let folder = parentPath(location.path); folder; folder = parentPath(folder)) {
			ancestorFolders.push(folder);
		}
		const [resolvedAncestors, fetchedDirectory] = await Promise.all([
			Promise.all(
				ancestorFolders.map((folder) =>
					locations.length > 0 ? Promise.resolve(locationByPath.get(folder) ?? null) : read(folder)
				)
			),
			indexedLocation ? Promise.resolve(rawDirectory) : cache.fetchDirectory(location.path)
		]);
		const ancestors = resolvedAncestors.filter(
			(ancestor): ancestor is FelsLocation => ancestor !== null
		);
		const directory = fetchedDirectory ?? [];
		const children = locations.filter((item) => parentPath(item.path) === location.path);
		const missingChildPaths = directory
			.filter((file) => file.type === 'dir')
			.map((file) => `${location.path}/${file.name}`)
			.filter((childPath) => !children.some((child) => child.path === childPath));
		if (missingChildPaths.length > 0) {
			for (const child of await Promise.all(missingChildPaths.map(read))) {
				if (child) children.push(child);
			}
		}
		return {
			location,
			ancestors,
			children,
			directory,
			paths: paths(location.path),
			routeId: path === location.path ? null : path.slice(location.path.length + 1),
			expectedHash: getEntryHash(locationByPath.get(location.path)?.entry)
		};
	}

	async function core(context: NonNullable<Awaited<ReturnType<typeof resolve>>>) {
		const directoryListsFiles = context.directory.some(
			(file) => file.type === 'file' && file.name === context.paths.getFileName()
		);
		const hasFile = (name: string) =>
			!directoryListsFiles ||
			context.directory.some((file) => file.type === 'file' && file.name === name);
		const shouldFetchTopo = hasFile(`${context.paths.getBaseName()}-topo.json`);
		const shouldFetchAccess = hasFile(`${context.paths.getBaseName()}-access.json`);
		const fetchAncestorsAccess = () =>
			Promise.all(
				context.ancestors.map((ancestor) => cache.fetchAccess(paths(ancestor.path).getAccessPath()))
			);

		const [topo, directAccess, eagerAncestors] = await Promise.all([
			shouldFetchTopo ? cache.fetchTopo(context.paths.getTopoPath()) : Promise.resolve(null),
			shouldFetchAccess ? cache.fetchAccess(context.paths.getAccessPath()) : Promise.resolve(null),
			shouldFetchAccess ? Promise.resolve(null) : fetchAncestorsAccess()
		]);

		let access: AccessCollection | null = directAccess;
		if (!access?.features?.length && context.ancestors.length > 0) {
			for (const ancestorAccess of eagerAncestors ?? (await fetchAncestorsAccess())) {
				if (ancestorAccess && (!access || ancestorAccess.features?.length)) {
					access = ancestorAccess;
					if (access.features?.length) break;
				}
			}
		}
		return { topo, access };
	}

	function summarize(
		context: NonNullable<Awaited<ReturnType<typeof resolve>>>,
		loaded: Awaited<ReturnType<typeof core>>
	) {
		const { location, directory } = context;
		const { topo, access } = loaded;
		const transit = access?.features.find((feature) => feature.properties.kind === 'transit');
		const parking = access?.features.find((feature) => feature.properties.kind === 'parking');
		return {
			ownRoutes: (topo?.routes ?? []).map((route) => ({
				...route,
				downloadTracks: getRouteTracks(topo, route)
			})) as RouteSummary[],
			images: directory
				.filter(
					(file) =>
						file.type === 'file' &&
						/\.(jpg|jpeg|png|gif|pdf)$/i.test(file.name) &&
						!/-(?:icon|overlay)-[^/]+\.(?:jpg|jpeg|png|gif)$/i.test(file.name)
				)
				.map((file) => `${options.apiUrl}/${location.path}/${file.name}`),
			has3DTopo: directory.some(
				(file) =>
					file.type === 'file' &&
					(file.name === context.paths.getGlbName() || file.name === 'tileset.json')
			),
			has2DTopo: has2DTopo(topo),
			transit: transit?.geometry.type === 'Point' ? transit.geometry.coordinates : undefined,
			parking: parking?.geometry.type === 'Point' ? parking.geometry.coordinates : undefined
		};
	}

	async function details(
		context: NonNullable<Awaited<ReturnType<typeof resolve>>>,
		loaded?: Awaited<ReturnType<typeof core>>
	) {
		const resolvedLoaded = loaded ?? (await core(context));
		const summary = summarize(context, resolvedLoaded);
		const childTopos = (
			await Promise.all(
				context.children.map(async (child) => {
					await cache.invalidateIfStale(child.path, getEntryHash(child.entry));
					const childPaths = paths(child.path);
					const [document, rawFiles] = await Promise.all([
						cache.fetchTopo(childPaths.getTopoPath()),
						cache.fetchDirectory(child.path)
					]);
					const files = rawFiles ?? [];
					return {
						sectorId: child.entry.properties.id,
						sectorName: child.entry.properties.name,
						topo: document,
						has3DTopo: files.some(
							(file) =>
								file.type === 'file' &&
								(file.name === childPaths.getGlbName() || file.name === 'tileset.json')
						),
						has2DTopo: has2DTopo(document)
					};
				})
			)
		).filter((child) => child.topo || child.has3DTopo);
		const childRoutes: RouteSummary[] = childTopos.flatMap((child) =>
			(child.topo?.routes ?? []).map((route) => ({
				...route,
				downloadTracks: getRouteTracks(child.topo, route),
				sectorId: child.sectorId,
				sectorName: child.sectorName,
				sectorTags: child.topo?.tags
			}))
		);
		return {
			topoJson: resolvedLoaded.topo,
			access: resolvedLoaded.access,
			sectorTopos: childTopos,
			gradeRoutes: childRoutes.length ? childRoutes : summary.ownRoutes,
			images: summary.images,
			has3DTopo: summary.has3DTopo,
			has2DTopo: summary.has2DTopo
		};
	}

	async function cacheContext(context: NonNullable<Awaited<ReturnType<typeof resolve>>>) {
		await Promise.all([
			cache.cacheCragFolder(context.location.path, context.expectedHash),
			cache.cacheFiles(
				context.ancestors.flatMap((ancestor) => {
					const ancestorPaths = paths(ancestor.path);
					return [ancestorPaths.getCurrentPath(), ancestorPaths.getAccessPath()];
				})
			)
		]);
	}

	return {
		resolve,
		core,
		summarize,
		details,
		recordHash: cache.recordHash,
		cacheFolder: cache.cacheCragFolder,
		cacheContext
	};
}
