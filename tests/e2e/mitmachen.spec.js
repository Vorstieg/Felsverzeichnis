import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

const crag = {
	type: 'Feature',
	geometry: { type: 'Point', coordinates: [16, 48] },
	properties: {
		name: 'Alpine Crag',
		id: 'alpine-crag',
		kind: 'crag',
		type: ['sports-climbing']
	}
};

async function mockApi(page) {
	await page.route('**/terrain.json', (route) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			json: {
				version: 8,
				sources: {},
				layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#e8f1e8' } }]
			}
		})
	);
	await page.route('**/api/fs/**', (route) => {
		const url = route.request().url();
		if (url.endsWith('/fels-layer.json')) {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				json: {
					type: 'FeatureCollection',
					features: [
						{
							...crag,
							properties: { ...crag.properties, path: 'areas/alpine-crag' }
						}
					]
				}
			});
		}
		if (url.endsWith('/api/fs/?recursive=true')) {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				json: [
					{ name: 'alpine-crag.json', path: 'areas/alpine-crag/alpine-crag.json', type: 'file' }
				]
			});
		}
		if (url.endsWith('alpine-crag.json')) {
			return route.fulfill({ status: 200, contentType: 'application/json', json: crag });
		}
		if (url.endsWith('-access.json')) {
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				json: { type: 'FeatureCollection', features: [] }
			});
		}
		if (url.endsWith('.json')) return route.fulfill({ status: 404 });
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			json: [{ name: 'alpine-crag.json', type: 'file' }]
		});
	});
}

test('mitmachen shows 4 task-first entry cards and preserves section hash navigation', async ({
	page
}) => {
	await mockApi(page);
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto('/mitmachen#gpx');

	// MapLibre must not overwrite the section anchor hash with #8/48/16.
	await expect(page.getByTestId('mitmachen-task-fix-info')).toBeVisible();
	await expect(page.getByTestId('mitmachen-task-add-topo')).toBeVisible();
	await expect(page.getByTestId('mitmachen-task-add-access')).toBeVisible();
	await expect(page.getByTestId('mitmachen-task-new-crag')).toBeVisible();
	await page.waitForTimeout(300);
	expect(new URL(page.url()).hash).toBe('#gpx');

	// Verify deep links point to the intended Felsstudio routes.
	await expect(page.getByTestId('mitmachen-task-add-topo').locator('a.btn-card')).toHaveAttribute(
		'href',
		/\/topos\/2d\/select$/
	);
	await expect(page.getByTestId('mitmachen-task-new-crag').locator('a.btn-card')).toHaveAttribute(
		'href',
		/\/crags\/editor$/
	);

	// Clicking a chapter pill navigates to its anchor cleanly without map-hash interference.
	await page.locator('a.chapter-pill[href="#einreichen"]').click();
	await expect.poll(() => new URL(page.url()).hash).toBe('#einreichen');
});

test('crag page shows only one Felsstudio edit CTA at a time', async ({ page }) => {
	await mockApi(page);
	await page.goto('/map', { waitUntil: 'domcontentloaded' });
	await page.waitForFunction(() => window.__climbingMap?.getSource('places'));

	const point = await page.evaluate(async () => {
		const map = window.__climbingMap;
		map.jumpTo({ center: [16, 48], zoom: 13 });
		await new Promise((resolve) => map.once('idle', resolve));
		const projected = map.project([16, 48]);
		return { x: projected.x, y: projected.y };
	});
	await page.mouse.click(point.x, point.y);
	await expect(page).toHaveURL(/\/map\/crag\/areas\/alpine-crag/);

	// When the validation prompt is shown, the duplicate action-bar pill stays hidden.
	const prompt = page.locator('aside');
	await expect(prompt).toBeVisible();
	await expect(page.getByTestId('crag-edit-in-studio')).toHaveCount(0);

	// Dismissing the validation prompt reveals the quiet action-bar pill.
	await prompt.getByRole('button').click();
	const editLink = page.getByTestId('crag-edit-in-studio');
	await expect(editLink).toBeVisible();
	await expect(editLink).toHaveAttribute('href', /\/crags\/editor\/areas\/alpine-crag$/);
});
