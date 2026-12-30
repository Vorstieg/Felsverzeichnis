/**
 * Application palette.
 *
 * Keep semantic/domain colors here so map layers, topo renderers and charts
 * stay visually consistent. Tailwind utility colors remain available for
 * one-off layout states; reusable visual meanings belong in this file.
 */
export const colors = Object.freeze({
	brand: Object.freeze({
		blue: '#3b82f6',
		green: '#10b981',
		orange: '#f97316',
		violet: '#8b5cf6',
		pink: '#ec4899'
	}),
	text: Object.freeze({
		ink: '#2f3948',
		black: '#152030',
		white: '#ffffff',
		muted: '#6b7280'
	}),
	ui: Object.freeze({
		background: '#faf9f8',
		grid: '#e5e7eb',
		border: '#f3f4f6',
		overlay: '#000000cc',
		transparent: 'transparent'
	}),
	routeTypes: Object.freeze({
		'sports-climbing': '#3b82f6',
		'multi-pitch': '#10b981',
		bouldering: '#f97316',
		trad: '#ef4444',
		'alpine-tour': '#8b5cf6',
		'via-ferrata': '#ec4899'
	}),
	routeTypeLabels: Object.freeze({
		'sports-climbing': '#2b72e6',
		'multi-pitch': '#047857',
		bouldering: '#c2410c',
		trad: '#b91c1c',
		'alpine-tour': '#6d28d9',
		'via-ferrata': '#be185d'
	}),
	gpxRoles: Object.freeze({
		main: '#8b5cf6',
		approach: '#eab308',
		descent: '#eab308',
		variant: '#cccccc'
	}),
	topoPaths: Object.freeze({
		main: '#4b7ec9',
		approach: '#caa036',
		descent: '#caa036',
		variant: '#b5bcc6',
		fixedRope: '#3b6fa0'
	}),
	mapRoutes: Object.freeze({
		'sports-climbing': '#4b7ec9',
		'multi-pitch': '#2d8a6a',
		bouldering: '#d47a3f',
		trad: '#c95252',
		'alpine-tour': '#7c63b8',
		'via-ferrata': '#c45d8c',
		gradeEasy: '#4d9e6b',
		grade5: '#83a844',
		grade6Low: '#d4af45',
		grade6High7Low: '#d47a3f',
		grade7High: '#c95252',
		grade8: '#9463b8',
		grade9: '#c45d8c',
		gradeUnknown: '#9ca3af'
	}),
	topo: Object.freeze({
		route: '#ffdf12',
		routeHover: '#ff0000',
		routeSelected: '#dc2626',
		gradeEasy: '#22c55e',
		grade5: '#84cc16',
		grade6Low: '#facc15',
		grade6High7Low: '#f97316',
		grade7High: '#ef4444',
		grade8: '#a855f7',
		grade9: '#ec4899',
		gradeMedium: '#facc15',
		gradeHard: '#f97316',
		gradeVeryHard: '#a855f7',
		gradeUnknown: '#cccccc'
	}),
	map: Object.freeze({
		train: '#8b5cf6',
		bus: '#6366f1',
		parking: '#6b7280',
		sectorText: '#000000',
		sectorTextHalo: '#ffffff'
	}),
	chart: Object.freeze({
		sunny: '#fbbf24',
		shade: '#9ca3af',
		lowSun: '#e5e7eb',
		grid: '#f3f4f6',
		temperature: '#fbbf24',
		good: '#10b981',
		warning: '#f59e0b',
		danger: '#ef4444',
		steep: '#ef4444',
		moderate: '#facc15',
		gentle: '#2dd4bf',
		gradeGreen: '#22c55e',
		gradePurple: '#9333ea'
	})
});

export const routeTypeColors = colors.routeTypes;
export const gpxRoleColors = colors.gpxRoles;
