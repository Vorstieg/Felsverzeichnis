import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Topo2DViewer from '$lib/components/topo/Topo2DViewer.svelte';
import TopoLegend from '$lib/components/topo/TopoLegend.svelte';

const topo = {
	routes: [],
	imageAspectRatio: 2,
	image2D: 'data:image/svg+xml;base64,fixture',
	backgroundFit: 'cover',
	outlines: [
		{
			id: 'wall',
			points2D: [
				[0.1, 0.1],
				[0.9, 0.1],
				[0.9, 0.9],
				[0.1, 0.9],
				[0.1, 0.1]
			]
		}
	],
	fixPoints: [{ id: 'bolt-1', type: 'bolt', position2D: [0.5, 0.5], rotation2D: 15 }],
	textLabels: [
		{
			id: 'summit',
			text: 'Summit',
			position2D: [0.5, 0.2],
			rotation2D: 10,
			fontSize2D: 28,
			color: '#123456'
		},
		{ id: 'default-label', text: 'Default', position2D: [0.25, 0.25] },
		{ id: 'empty-label', text: '', position2D: [0.75, 0.25] },
		{ id: '3d-label', text: '3D only', position3D: [0, 1, 0] }
	]
};

const routes = [
	{
		id: 'route-1',
		name: 'Direkte Nordkante',
		type: 'sports-climbing',
		length: 26,
		grade: { scale: 'french', value: '6b+', standardizedValue: '6b+' },
		points2D: [
			[0.2, 0.8],
			[0.5, 0.4],
			[0.7, 0.15]
		]
	}
];

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

async function renderViewer(props = {}) {
	const result = render(Topo2DViewer, {
		props: { topo, routes, ...props }
	});
	await new Promise(requestAnimationFrame);
	await new Promise(requestAnimationFrame);
	await tick();
	return result;
}

describe('Topo2DViewer', () => {
	it('renders the shared SVG content and application-owned decorations', async () => {
		const { container } = await renderViewer();
		const svg = container.querySelector('svg');

		expect(svg).toHaveAttribute('viewBox', '0 0 1000 500');
		expect(svg.querySelector('.bg-image')).toHaveAttribute('preserveAspectRatio', 'xMidYMid slice');
		expect(svg.querySelectorAll('.route-group')).toHaveLength(1);
		expect(svg.querySelector('.route-halo')).toHaveAttribute('stroke', 'rgba(255, 255, 255, 0.72)');
		expect(svg.querySelector('.route-label')).toHaveAttribute('paint-order', 'stroke fill');
		expect(svg.querySelectorAll('.rock-outline')).toHaveLength(1);
		expect(svg.querySelectorAll('.symbol-group')).toHaveLength(1);
		expect(svg.querySelector('.topo-text-labels-layer')).toBeNull();
		expect(svg.querySelectorAll('.text-layer .text-label')).toHaveLength(3);
		expect(svg.querySelector('.text-layer .text-label')).toHaveTextContent('Summit');
		expect(svg.querySelector('.text-layer .text-label')).toHaveAttribute('font-size', '28');
		expect(svg.querySelector('.text-layer .text-label-group')).toHaveAttribute(
			'transform',
			'translate(500, 100) rotate(10)'
		);
	});

	it('uses a white background without a grid for route-only topos', async () => {
		const { container } = await renderViewer({
			topo: {
				...topo,
				image2D: null,
				imageAspectRatio: undefined,
				textLabels: []
			}
		});

		expect(container.querySelector('.viewer-blank-background')).toHaveAttribute('fill', '#fff');
		expect(container.querySelector('#topo-viewer-grid')).toBeNull();
		expect(container.querySelector('.bg-white')).toBeInTheDocument();
		expect(container.querySelector('svg')).toHaveAttribute('viewBox', '0 0 1000 666.6666666666666');
	});

	it('layers closed outlines over earlier outlines while preserving their fills', async () => {
		const { container } = await renderViewer({
			topo: {
				...topo,
				image2D: null,
				outlines: [
					{
						id: 'back',
						points2D: [
							[0.1, 0.1],
							[0.8, 0.1],
							[0.8, 0.8],
							[0.1, 0.1]
						]
					},
					{
						id: 'front',
						points2D: [
							[0.2, 0.2],
							[0.9, 0.2],
							[0.9, 0.9],
							[0.2, 0.2]
						],
						fillColor: '#ff0000',
						fillOpacity: 0.3
					},
					{
						id: 'open',
						points2D: [
							[0.1, 0.9],
							[0.9, 0.9]
						]
					}
				]
			}
		});

		const layer = container.querySelector('.outlines-layer');
		const groups = Array.from(layer.children);
		expect(groups).toHaveLength(3);
		expect(Array.from(groups[0].children, (node) => node.getAttribute('class'))).toEqual([
			'outline-background',
			'rock-outline'
		]);
		expect(Array.from(groups[1].children, (node) => node.getAttribute('class'))).toEqual([
			'outline-background',
			'outline-fill',
			'rock-outline'
		]);
		expect(groups[1].querySelector('.outline-background')).toHaveAttribute(
			'd',
			groups[1].querySelector('.rock-outline').getAttribute('d')
		);
		expect(groups[1].querySelector('.outline-fill')).toHaveAttribute('fill', '#ff0000');
		expect(groups[1].querySelector('.outline-fill')).toHaveAttribute('fill-opacity', '0.3');
		expect(Array.from(groups[2].children, (node) => node.getAttribute('class'))).toEqual([
			'rock-outline'
		]);
	});

	it('forwards route selection and hover state', async () => {
		const onRouteSelect = vi.fn();
		const { container } = await renderViewer({
			onRouteSelect,
			selectedRouteId: 'route-1'
		});

		const route = container.querySelector('.route-group');
		await fireEvent.click(route);
		expect(onRouteSelect).toHaveBeenCalledWith(routes[0]);

		await fireEvent.mouseEnter(route);
		// The component owns the hover callback; the SVG remains the observable contract.
		expect(route.querySelector('.visible-line')).toHaveAttribute('stroke', '#3b82f6');
	});

	it('applies d3 zoom transforms without re-rendering the SVG and adapts hit area width', async () => {
		const { container, queryByTestId } = await renderViewer();
		const svg = container.querySelector('svg');
		const content = svg.querySelector(':scope > g');
		const initialHitWidth = Number(svg.querySelector('.hit-area').getAttribute('stroke-width'));
		Object.defineProperty(svg, 'viewBox', {
			value: { baseVal: { x: 0, y: 0, width: 1000, height: 500 } }
		});
		expect(queryByTestId('topo-2d-reset-view')).toBeNull();
		const rafSpy = vi.spyOn(window, 'requestAnimationFrame');

		await fireEvent.wheel(svg, { deltaY: -120, clientX: 400, clientY: 200 });
		await tick();

		expect(content.getAttribute('transform')).toContain('scale(');
		expect(rafSpy).not.toHaveBeenCalled();
		expect(Number(svg.querySelector('.hit-area').getAttribute('stroke-width'))).toBeLessThan(
			initialHitWidth
		);
		expect(queryByTestId('topo-2d-reset-view')).not.toBeNull();
	});

	it('frames a selected route and resets view via reset button, keyboard 0, and double-click', async () => {
		vi.spyOn(window, 'matchMedia').mockImplementation(() => ({
			matches: true,
			media: '(prefers-reduced-motion: reduce)',
			onchange: null,
			addEventListener: () => {},
			removeEventListener: () => {},
			addListener: () => {},
			removeListener: () => {},
			dispatchEvent: () => false
		}));
		const { container, getByTestId, queryByTestId } = await renderViewer({
			selectedRouteId: 'route-1'
		});
		const svg = container.querySelector('svg');
		const content = svg.querySelector(':scope > g');
		expect(content.getAttribute('transform')).toContain('scale(');
		expect(getByTestId('topo-2d-reset-view')).toBeInTheDocument();

		// Reset via button click
		await fireEvent.click(getByTestId('topo-2d-reset-view'));
		await tick();
		expect(content.getAttribute('transform')).toBe('translate(0,0) scale(1)');
		expect(queryByTestId('topo-2d-reset-view')).toBeNull();

		// Zoom again and reset via '0' keyboard shortcut
		Object.defineProperty(svg, 'viewBox', {
			value: { baseVal: { x: 0, y: 0, width: 1000, height: 500 } }
		});
		await fireEvent.wheel(svg, { deltaY: -120, clientX: 400, clientY: 200 });
		await tick();
		expect(getByTestId('topo-2d-reset-view')).toBeInTheDocument();

		await fireEvent.keyDown(window, { key: '0' });
		await tick();
		expect(content.getAttribute('transform')).toBe('translate(0,0) scale(1)');

		// Zoom again and reset via double-click on empty canvas
		await fireEvent.wheel(svg, { deltaY: -120, clientX: 400, clientY: 200 });
		await tick();
		expect(getByTestId('topo-2d-reset-view')).toBeInTheDocument();

		await fireEvent.dblClick(svg);
		await tick();
		expect(content.getAttribute('transform')).toBe('translate(0,0) scale(1)');
	});

	it('shows a hover route preview pill with name, number, grade, and length', async () => {
		const { container, getByTestId, queryByTestId } = await renderViewer();
		expect(queryByTestId('topo-2d-hover-pill')).toBeNull();

		const route = container.querySelector('.route-group');
		await fireEvent.mouseEnter(route);
		await tick();

		const pill = getByTestId('topo-2d-hover-pill');
		expect(pill).toHaveTextContent('1');
		expect(pill).toHaveTextContent('Direkte Nordkante');
		expect(pill).toHaveTextContent('6b+');
		expect(pill).toHaveTextContent('26m');

		await fireEvent.mouseLeave(route);
		await tick();
		expect(queryByTestId('topo-2d-hover-pill')).toBeNull();
	});

	it('renders custom icons and behind/above overlay images from topo JSON', async () => {
		const { container } = await renderViewer({
			topo: {
				...topo,
				customIcons: [
					{
						id: 'custom-star',
						name: 'Star',
						icon: 'https://lager.test/api/fs/wall/wall-icon-custom-star.svg',
						width: 32,
						height: 24
					}
				],
				fixPoints: [
					{ id: 'fp-custom', type: 'custom-star', position2D: [0.4, 0.5], rotation2D: 0 }
				],
				overlayImages: [
					{
						id: 'behind-img',
						name: 'Behind',
						src: 'https://lager.test/api/fs/wall/wall-overlay-behind.png',
						position2D: [0.25, 0.5],
						width: 180,
						height: 90,
						opacity: 0.6,
						placement: 'behind',
						visible: true
					},
					{
						id: 'above-img',
						name: 'Above',
						src: 'https://lager.test/api/fs/wall/wall-overlay-above.png',
						position2D: [0.75, 0.25],
						width: 100,
						height: 60,
						placement: 'above',
						visible: true
					},
					{
						id: 'hidden-img',
						name: 'Hidden',
						src: 'https://lager.test/api/fs/wall/wall-overlay-hidden.png',
						position2D: [0.5, 0.5],
						width: 80,
						height: 80,
						placement: 'above',
						visible: false
					}
				]
			}
		});

		const svg = container.querySelector('svg');
		const content = svg.querySelector(':scope > g');
		const layerClasses = Array.from(content.children, (node) => node.getAttribute('class'));
		expect(layerClasses.indexOf('images-behind-layer')).toBeGreaterThan(
			layerClasses.indexOf('background-layer')
		);
		expect(layerClasses.indexOf('images-behind-layer')).toBeLessThan(
			layerClasses.indexOf('outlines-layer')
		);
		expect(layerClasses.indexOf('images-above-layer')).toBeGreaterThan(
			layerClasses.indexOf('symbols-layer')
		);
		expect(layerClasses.indexOf('images-above-layer')).toBeLessThan(
			layerClasses.indexOf('text-layer')
		);

		const symbolImg = svg.querySelector('.symbols-layer .symbol-group image');
		expect(symbolImg).toHaveAttribute(
			'href',
			'https://lager.test/api/fs/wall/wall-icon-custom-star.svg'
		);
		expect(symbolImg).toHaveAttribute('width', '32');
		expect(symbolImg).toHaveAttribute('height', '24');

		const behindImg = svg.querySelector('.images-behind-layer image.overlay-image-asset');
		expect(behindImg).toHaveAttribute(
			'href',
			'https://lager.test/api/fs/wall/wall-overlay-behind.png'
		);
		expect(behindImg).toHaveAttribute('opacity', '0.6');

		const aboveImgs = svg.querySelectorAll('.images-above-layer image.overlay-image-asset');
		expect(aboveImgs).toHaveLength(1);
		expect(aboveImgs[0]).toHaveAttribute(
			'href',
			'https://lager.test/api/fs/wall/wall-overlay-above.png'
		);
	});

	it('includes used custom icons in TopoLegend', () => {
		const { getByText, container } = render(TopoLegend, {
			props: {
				open: true,
				usedTypes: ['bolt', 'custom-star'],
				customIcons: [
					{
						id: 'custom-star',
						name: 'Star Marker',
						icon: 'https://lager.test/api/fs/wall/wall-icon-custom-star.svg'
					},
					{
						id: 'unused-icon',
						name: 'Unused',
						icon: 'https://lager.test/api/fs/wall/wall-icon-unused.svg'
					}
				]
			}
		});

		expect(getByText('Custom')).toBeInTheDocument();
		expect(getByText('Star Marker')).toBeInTheDocument();
		expect(
			container.querySelector('img[src="https://lager.test/api/fs/wall/wall-icon-custom-star.svg"]')
		).not.toBeNull();
		expect(
			container.querySelector('img[src="https://lager.test/api/fs/wall/wall-icon-unused.svg"]')
		).toBeNull();
	});
});
