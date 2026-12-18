import { test, expect, type Page } from '@playwright/test';
import { waitForHydration } from '../helpers/e2e-utils';

const FIXTURE_FEED_URL = 'https://e2e.example.test/podcast.xml';

const FIXTURE_EPISODES = [
  {
    id: 'e2e-episode-one',
    title: 'E2E Episode One — Podcast Player Mechanics',
    date: '2026-12-01',
    duration: '12m 34s',
    audioUrl: 'https://e2e.example.test/audio/episode-one.wav',
    description: 'First fixture episode for the podcast player e2e suite.',
  },
  {
    id: 'e2e-episode-two',
    title: 'E2E Episode Two — Feeds and Favorites',
    date: '2026-12-08',
    duration: '8m 05s',
    audioUrl: 'https://e2e.example.test/audio/episode-two.wav',
    description: 'Second fixture episode so list assertions see more than one card.',
  },
];

const detailUrl = (feed: string = FIXTURE_FEED_URL) =>
  `/tools/podcast/1256114327?title=${encodeURIComponent('Syntax – Web Development Podcast')}`
  + `&author=${encodeURIComponent('Wes Bos & Scott Tolinski')}&feed=${encodeURIComponent(feed)}`;

const tinySilentWav = (): Buffer => {
  const dataSize = 800 * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // fmt chunk size
  header.writeUInt16LE(1, 20); // audio format: PCM
  header.writeUInt16LE(1, 22); // channels: mono
  header.writeUInt32LE(8000, 24); // sample rate
  header.writeUInt32LE(8000 * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, Buffer.alloc(dataSize)]);
};

const mockPodcastApis = async (page: Page) => {
  await page.route('**/api/v1/podcast/feed*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ episodes: FIXTURE_EPISODES }),
    }),
  );
  await page.route('**/api/v1/podcast/audio*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'audio/wav',
      body: tinySilentWav(),
    }),
  );
};

const searchFor = async (page: Page, term: string) => {
  await page.getByTestId('podcast-search-input').fill(term);
};

const playFirstEpisode = async (page: Page) => {
  const firstCard = page.locator('[data-testid="episode-card"]').first();
  await expect(firstCard).toBeVisible();
  await firstCard.getByRole('button').first().click();
};

test.describe('Podcast Player', () => {
  test.describe('Search Page', () => {
    test('should display podcast player title and search input', async ({ page }) => {
      await page.goto('/tools/podcast');
      await waitForHydration(page);

      await expect(page.locator('h1:has-text("Podcast Player")')).toBeVisible();
      await expect(page.getByTestId('podcast-search-input')).toBeVisible();
    });

    test('should show empty state before searching', async ({ page }) => {
      await page.goto('/tools/podcast');
      await waitForHydration(page);

      await expect(page.locator('p:has-text("Search for your favorite podcasts above")')).toBeVisible();
    });

    test('should show loading indicator while searching', async ({ page }) => {
      await page.goto('/tools/podcast');
      await waitForHydration(page);

      // Plain setTimeout, not page.waitForTimeout: if the test ends first, a
      // page-bound wait throws "Test ended" inside the route callback.
      await page.route('**/api/v1/podcast/search*', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        await route.continue();
      });

      await searchFor(page, 'javascript');

      await expect(page.locator('[data-testid="podcast-search-loading"]')).toBeVisible({ timeout: 5000 });
      // Keep the test alive until the held request fully completes, so no
      // route handler is in flight when teardown closes the page.
      await page.waitForResponse((res) => res.url().includes('/api/v1/podcast/search'), { timeout: 10000 });
    });

    test('should return podcast results when searching', async ({ page }) => {
      await page.goto('/tools/podcast');
      await waitForHydration(page);

      await searchFor(page, 'javascript');

      await expect(page.locator('[data-testid="podcast-results"]')).toBeVisible({ timeout: 15000 });
      await expect(page.locator('[data-testid="podcast-card"]').first()).toBeVisible();
    });

    test('should show no results for nonsensical search', async ({ page }) => {
      await page.goto('/tools/podcast');
      await waitForHydration(page);

      await searchFor(page, 'xyzzy999qqqzzz');

      await expect(page.locator('[data-testid="podcast-no-results"]')).toBeVisible({ timeout: 15000 });
    });

    test('should clear results when search term is emptied', async ({ page }) => {
      await page.goto('/tools/podcast');
      await waitForHydration(page);

      await searchFor(page, 'javascript');

      await expect(page.locator('[data-testid="podcast-results"]')).toBeVisible({ timeout: 15000 });

      await searchFor(page, '');

      await expect(page.locator('[data-testid="podcast-results"]')).not.toBeVisible();
      await expect(page.locator('p:has-text("Search for your favorite podcasts above")')).toBeVisible();
    });
  });

  test.describe('Episode Detail Page', () => {
    test.beforeEach(async ({ page }) => {
      await mockPodcastApis(page);
    });

    test('should navigate to podcast detail page when clicking a result', async ({ page }) => {
      await page.goto('/tools/podcast');
      await waitForHydration(page);

      await searchFor(page, 'javascript');

      await expect(page.locator('[data-testid="podcast-results"]')).toBeVisible({ timeout: 15000 });

      await page.locator('[data-testid="podcast-card"]').first().click();

      await expect(page).toHaveURL(/\/tools\/podcast\/\d+/);
      await expect(page.locator('[data-testid="podcast-title"]')).toBeVisible();
    });

    test('should display episodes for a podcast', async ({ page }) => {
      await page.goto(detailUrl());
      await waitForHydration(page);

      await expect(page.locator('[data-testid="podcast-title"]')).toBeVisible();
      await expect(page.locator('[data-testid="podcast-episodes"]')).toBeVisible({ timeout: 15000 });
      await expect(page.locator('[data-testid="episode-card"]').first()).toBeVisible();
    });

    test('should display back button and favorites toggle', async ({ page }) => {
      await page.goto(detailUrl());
      await waitForHydration(page);

      await expect(page.locator('[data-testid="podcast-back"]')).toBeVisible();
      await expect(page.locator('[data-testid="podcast-favorite-toggle"]')).toBeVisible();
    });

    test('should toggle favorite state', async ({ page }) => {
      await page.goto(detailUrl());
      await waitForHydration(page);

      await expect(page.locator('[data-testid="podcast-episodes"]')).toBeVisible({ timeout: 15000 });
      await page.waitForTimeout(500);

      const favButton = page.locator('[data-testid="podcast-favorite-toggle"]');
      await expect(favButton).toBeVisible();
      await expect(favButton).toContainText('Save');

      await favButton.click();
      await expect(favButton).toContainText('Saved');

      await favButton.click();
      await expect(favButton).toContainText('Save');
    });
  });

  test.describe('Global Mini-Player', () => {
    test.beforeEach(async ({ page }) => {
      await mockPodcastApis(page);
    });

    test('should show mini-player when an episode is played', async ({ page }) => {
      await page.goto(detailUrl());
      await waitForHydration(page);

      await expect(page.locator('[data-testid="podcast-episodes"]')).toBeVisible({ timeout: 15000 });
      await playFirstEpisode(page);
      await expect(page.locator('[data-testid="podcast-mini-player"]')).toBeVisible();
    });

    test('should persist mini-player across page navigation', async ({ page }) => {
      await page.goto(detailUrl());
      await waitForHydration(page);

      await expect(page.locator('[data-testid="podcast-episodes"]')).toBeVisible({ timeout: 15000 });
      await playFirstEpisode(page);
      await expect(page.locator('[data-testid="podcast-mini-player"]')).toBeVisible();

      await page.locator('[data-testid="podcast-back"]').click();
      await expect(page).toHaveURL(/\/tools\/podcast/);
      await expect(page.locator('[data-testid="podcast-mini-player"]')).toBeVisible();
    });

    test('should show mini-player after search and click through', async ({ page }) => {
      await page.goto('/tools/podcast');
      await waitForHydration(page);

      await searchFor(page, 'javascript');

      await expect(page.locator('[data-testid="podcast-results"]')).toBeVisible({ timeout: 15000 });
      await page.locator('[data-testid="podcast-card"]').first().click();

      await expect(page).toHaveURL(/\/tools\/podcast\/\d+/);
      await expect(page.locator('[data-testid="podcast-title"]')).toBeVisible();

      await expect(page.locator('[data-testid="podcast-episodes"]')).toBeVisible({ timeout: 15000 });
      await playFirstEpisode(page);
      await expect(page.locator('[data-testid="podcast-mini-player"]')).toBeVisible();
    });
  });

  test.describe('Tool Listing', () => {
    test('should list podcast player in tools page', async ({ page }) => {
      await page.goto('/tools');
      await waitForHydration(page);

      await expect(page.locator('text=Podcast Player')).toBeVisible();
    });

    test('should navigate to podcast player from tools page', async ({ page }) => {
      await page.goto('/tools');
      await waitForHydration(page);

      const podcastLink = page.locator('a[href="/tools/podcast"]');
      await expect(podcastLink).toBeVisible();
      await podcastLink.click();

      await expect(page).toHaveURL(/\/tools\/podcast/);
      await expect(page.locator('h1:has-text("Podcast Player")')).toBeVisible();
    });
  });
});
