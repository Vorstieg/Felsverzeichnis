import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

const SAMPLE_BG_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#d7d2c8"/></svg>';
const SAMPLE_ICON_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#0075de"/></svg>';
const SAMPLE_OVERLAY_SVG =
	'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#f59e0b"/></svg>';

const crag = {
	type: 'Feature',
	geometry: { type: 'Point', coordinates: [16, 48] },
	properties: {
		name: 'Sonnenwand',
		id: 'sonnenwand',
		kind: 'crag',
		type: ['sports-climbing', 'multi-pitch']
	}
};

async function mock2DViewerApi(page) {
	await page.route('**/api/fs/**', async (route) => {
		const url = route.request().url();
		if (url.endsWith('/api/fs/?recursive=true')) {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify([
					{ name: 'sonnenwand.json', path: 'areas/sonnenwand/sonnenwand.json', type: 'file' }
				])
			});
		}
		if (url.endsWith('-topo.json')) {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					image2D: '/api/fs/areas/sonnenwand/sonnenwand-topo-background.svg',
					imageAspectRatio: 1.5,
					backgroundFit: 'contain',
					routes: [
						{
							id: 'route-1',
							name: 'Directissima',
							type: 'sports-climbing',
							grade: { scale: 'uiaa', value: '7-', standardizedValue: '6b' },
							points2D: [
								[0.25, 0.85],
								[0.28, 0.5],
								[0.3, 0.18]
							]
						},
						{
							id: 'route-2',
							name: 'Nordkante',
							type: 'multi-pitch',
							grade: { scale: 'uiaa', value: '6+', standardizedValue: '6a' },
							pitches: [
								{
									id: 'p1',
									pitchNumber: 1,
									grade: { scale: 'uiaa', value: '6', standardizedValue: '5c' },
									points2D: [
										[0.68, 0.85],
										[0.66, 0.55]
									]
								},
								{
									id: 'p2',
									pitchNumber: 2,
									grade: { scale: 'uiaa', value: '6+', standardizedValue: '6a' },
									points2D: [
										[0.66, 0.55],
										[0.64, 0.2]
									]
								}
							]
						}
					],
					fixPoints: [
						{ id: 'fp-bolt', type: 'bolt', position2D: [0.28, 0.5] },
						{ id: 'fp-custom', type: 'custom-hut', position2D: [0.5, 0.35] }
					],
					customIcons: [
						{
							id: 'custom-hut',
							name: 'Mountain Hut',
							icon: '/api/fs/areas/sonnenwand/sonnenwand-topo-icon-custom-hut.svg',
							width: 24,
							height: 24
						}
					],
					overlayImages: [
						{
							id: 'overlay-1',
							name: 'Detail Inset',
							src: '/api/fs/areas/sonnenwand/sonnenwand-topo-overlay-overlay-1.svg',
							position2D: [0.82, 0.25],
							width: 120,
							height: 80,
							placement: 'above',
							visible: true
						}
					],
					outlines: [],
					textLabels: [{ id: 'txt-1', text: 'Gipfel', position2D: [0.5, 0.12] }]
				})
			});
		}
		if (url.endsWith('sonnenwand.json')) {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(crag)
			});
		}
		if (url.endsWith('-background.svg')) {
			return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: SAMPLE_BG_SVG });
		}
		if (url.endsWith('-icon-custom-hut.svg')) {
			return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: SAMPLE_ICON_SVG });
		}
		if (url.endsWith('-overlay-overlay-1.svg')) {
			return route.fulfill({
				status: 200,
				contentType: 'image/svg+xml',
				body: SAMPLE_OVERLAY_SVG
			});
		}
		if (url.endsWith('-access.json')) {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ type: 'FeatureCollection', features: [] })
			});
		}
		if (url.endsWith('.json')) {
			return route.fulfill({ status: 404 });
		}
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify([
				{ name: 'sonnenwand.json', type: 'file' },
				{ name: 'sonnenwand-topo.json', type: 'file' },
				{ name: 'sonnenwand-topo-background.svg', type: 'file' },
				{ name: 'sonnenwand-topo-icon-custom-hut.svg', type: 'file' },
				{ name: 'sonnenwand-topo-overlay-overlay-1.svg', type: 'file' }
			])
		});
	});
}

test('2D viewer supports hover pill, zoom-to-route, reset view, custom legend, and PDF export', async ({
	page
}) => {
	await page.addInitScript(() => {
		window.__printedGuidebooks = [];
		const origAppend = Element.prototype.appendChild;
		Element.prototype.appendChild = function (node) {
			const res = origAppend.call(this, node);
			if (node && node.tagName === 'IFRAME') {
				try {
					const win = node.contentWindow;
					if (win) {
						win.print = () => {
							window.__printedGuidebooks.push(
								node.contentDocument?.documentElement?.outerHTML || ''
							);
							setTimeout(() => win.dispatchEvent(new Event('afterprint')), 0);
						};
					}
				} catch {
					// Ignore cross-origin iframes.
				}
			}
			return res;
		};
	});

	await mock2DViewerApi(page);
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto('/topo/crag/areas/sonnenwand');

	const svg = page.locator('svg').first();
	await expect(svg.locator('g.routes-layer rect.route-label-badge')).toHaveCount(1);
	await expect(svg.locator('g.routes-layer text.route-label')).toHaveCount(3);
	await expect(svg.locator('g.symbols-layer g.symbol-group')).toHaveCount(2);
	await expect(svg.locator('g.images-above-layer g.overlay-image-group')).toHaveCount(1);

	// Hovering a route shows the hover preview pill with route name and grade.
	const firstHitArea = svg.locator('g.routes-layer path.hit-area').first();
	const hitPoint = await firstHitArea.evaluate((el) => {
		const pathEl = /** @type {SVGPathElement} */ (el);
		const pt = pathEl.getPointAtLength(pathEl.getTotalLength() / 2);
		const ctm = pathEl.getScreenCTM();
		return { x: pt.x * ctm.a + ctm.e, y: pt.y * ctm.d + ctm.f };
	});
	await page.mouse.move(hitPoint.x, hitPoint.y);
	await expect(page.getByTestId('topo-2d-hover-pill')).toBeVisible();
	await expect(page.getByTestId('topo-2d-hover-pill')).toContainText('Directissima');

	// Clicking a route zooms in, dims unselected route pitches, and reveals Reset view.
	await page.mouse.click(hitPoint.x, hitPoint.y);
	await expect(page.getByTestId('topo-2d-reset-view')).toBeVisible();
	await expect(svg.locator('g.routes-layer g.route-group[opacity="0.42"]')).toHaveCount(2);

	// Clicking Reset view restores default zoom transform (hides the reset button).
	await page.getByTestId('topo-2d-reset-view').click();
	await expect(page.getByTestId('topo-2d-reset-view')).toHaveCount(0);

	// Legend displays the Custom symbol group with the custom icon name.
	await page.getByRole('button', { name: 'Topo legend' }).first().click();
	const legend = page.getByRole('complementary', { name: 'Topo legend' });
	await expect(legend).toBeVisible();
	await expect(legend).toContainText('Mountain Hut');
	await page.getByRole('button', { name: 'Close topo legend' }).click();

	// Print / Save PDF generates an A4 guidebook with routes and custom symbols.
	await page.getByRole('button', { name: 'Print / Save PDF' }).first().click();
	await expect
		.poll(() => page.evaluate(() => window.__printedGuidebooks.length))
		.toBeGreaterThan(0);
	const html = await page.evaluate(() => window.__printedGuidebooks[0]);
	expect(html).toContain('Sonnenwand');
	expect(html).toContain('Directissima');
	expect(html).toContain('Nordkante');
	expect(html).toContain('Mountain Hut');
});
