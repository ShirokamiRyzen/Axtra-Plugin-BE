import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  emptyReleaseInfo,
  fetchGitHubReleases,
  fetchGitHubRepo,
} from './lib/github.mjs';
import {
  ALLOWED_CATEGORIES,
  CATEGORY_LABELS,
  DEFAULT_PLUGINS_DIR,
  normalizeLocalizedText,
  ROOT_DIR,
  SUPPORTED_LOCALES,
  validateRegistry,
} from './validate.mjs';

const DEFAULT_DIST_DIR = path.join(ROOT_DIR, 'dist');
const CONCURRENCY = 5;

export function parseVerifiedPublishers(raw = process.env.VERIFIED_PLUGIN_PUBLISHER) {
  if (!raw) return new Set();
  if (raw instanceof Set) {
    return new Set(
      [...raw]
        .map((entry) => String(entry).trim().replace(/^@/, '').toLowerCase())
        .filter(Boolean)
    );
  }
  if (Array.isArray(raw)) {
    return new Set(
      raw
        .map((entry) => String(entry).trim().replace(/^@/, '').toLowerCase())
        .filter(Boolean)
    );
  }
  return new Set(
    String(raw)
      .split(/[\r\n,\s]+/)
      .map((entry) => entry.trim().replace(/^@/, '').toLowerCase())
      .filter(Boolean)
  );
}

function isVerifiedPublisher(manifest, verifiedPublishers) {
  if (!verifiedPublishers || verifiedPublishers.size === 0) return false;
  const repoOwner = typeof manifest.repo === 'string' ? manifest.repo.split('/')[0] : '';
  const publisher = (manifest.author?.github || repoOwner || '').trim().toLowerCase();
  return Boolean(publisher) && verifiedPublishers.has(publisher);
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function resolvePlugin(manifest, { offline = false, verifiedPublishers = new Set() } = {}) {
  const summary = normalizeLocalizedText(manifest.summary);
  const description = normalizeLocalizedText(manifest.description, null);

  const base = {
    id: manifest.id,
    packageName: manifest.packageName,
    name: manifest.name,
    summary,
    description,
    author: {
      name: manifest.author.name,
      github: manifest.author.github ?? null,
      url:
        manifest.author.url ??
        (manifest.author.github ? `https://github.com/${manifest.author.github}` : null),
    },
    is_verified_publisher: isVerifiedPublisher(manifest, verifiedPublishers),
    repo: manifest.repo,
    repoUrl: `https://github.com/${manifest.repo}`,
    releasesPageUrl: `https://github.com/${manifest.repo}/releases`,
    scheme: manifest.scheme ?? null,
    category: manifest.category,
    categoryLabel: CATEGORY_LABELS[manifest.category] ?? { en: manifest.category, id: manifest.category },
    tags: manifest.tags ?? [],
    icon: manifest.icon ?? null,
    screenshots: manifest.screenshots ?? [],
    license: manifest.license ?? null,
    homepage: manifest.homepage ?? null,
    minAxtraVersion: manifest.minAxtraVersion ?? null,
    includePrereleases: Boolean(manifest.includePrereleases),
  };

  if (offline) {
    return {
      ...base,
      stats: {
        stars: 0,
        forks: 0,
        totalDownloads: 0,
        archived: false,
        pushedAt: null,
      },
      release: emptyReleaseInfo(manifest.repo),
      syncStatus: 'offline',
    };
  }

  let repoInfo = null;
  let releaseData = null;
  let syncError = null;

  try {
    [repoInfo, releaseData] = await Promise.all([
      fetchGitHubRepo(manifest.repo),
      fetchGitHubReleases(manifest.repo, {
        includePrereleases: Boolean(manifest.includePrereleases),
        apkPattern: manifest.apkPattern,
      }),
    ]);
  } catch (err) {
    syncError = err.message;
    console.warn(`[warn] Failed to sync ${manifest.id} (${manifest.repo}): ${err.message}`);
  }

  return {
    ...base,
    description: base.description ?? normalizeLocalizedText(repoInfo?.description, null),
    license: base.license ?? repoInfo?.license ?? null,
    homepage: base.homepage ?? repoInfo?.homepage ?? null,
    stats: {
      stars: repoInfo?.stars ?? 0,
      forks: repoInfo?.forks ?? 0,
      totalDownloads: releaseData?.totalDownloads ?? 0,
      archived: repoInfo?.archived ?? false,
      pushedAt: repoInfo?.pushedAt ?? null,
    },
    release: releaseData?.release ?? emptyReleaseInfo(manifest.repo),
    syncStatus: syncError ? 'error' : 'ok',
    ...(syncError ? { syncError } : {}),
  };
}

function toSummaryCard(plugin) {
  return {
    id: plugin.id,
    packageName: plugin.packageName,
    name: plugin.name,
    summary: plugin.summary,
    author: plugin.author,
    is_verified_publisher: plugin.is_verified_publisher,
    repo: plugin.repo,
    repoUrl: plugin.repoUrl,
    releasesPageUrl: plugin.releasesPageUrl,
    scheme: plugin.scheme,
    category: plugin.category,
    categoryLabel: plugin.categoryLabel,
    tags: plugin.tags,
    icon: plugin.icon,
    license: plugin.license,
    minAxtraVersion: plugin.minAxtraVersion,
    stats: plugin.stats,
    latestRelease: plugin.release.hasRelease
      ? {
          tagName: plugin.release.tagName,
          name: plugin.release.name,
          htmlUrl: plugin.release.htmlUrl,
          publishedAt: plugin.release.publishedAt,
          prerelease: plugin.release.prerelease,
          primaryApk: plugin.release.primaryApk,
        }
      : null,
  };
}

function buildLandingHtml(meta) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Axtra Plugin Registry API</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 680px; margin: 3rem auto; padding: 0 1.25rem; line-height: 1.6; color: #111827; }
    code { background: #f3f4f6; padding: 0.15rem 0.35rem; border-radius: 4px; font-size: 0.9em; }
    ul { padding-left: 1.25rem; }
    .meta { color: #6b7280; font-size: 0.9rem; }
  </style>
</head>
<body>
  <h1>Axtra Plugin Registry API</h1>
  <p>Static JSON backend for third-party Axtra APK plugins (en/id), auto-synced from GitHub Releases.</p>
  <p class="meta">Plugins: <strong>${meta.pluginCount}</strong> &middot; Locales: <code>${meta.locales.join(', ')}</code> &middot; Last updated: <code>${meta.generatedAt}</code></p>
  <h2>Endpoints</h2>
  <ul>
    <li><a href="./v1/plugins.json"><code>/v1/plugins.json</code></a> &mdash; Plugin catalog index (lightweight cards + latest APK)</li>
    <li><code>/v1/plugins/&lt;id&gt;.json</code> &mdash; Full plugin detail + release history</li>
    <li><a href="./v1/categories.json"><code>/v1/categories.json</code></a> &mdash; Categories (en/id labels) and counts</li>
    <li><a href="./v1/meta.json"><code>/v1/meta.json</code></a> &mdash; Registry metadata and sync timestamp</li>
  </ul>
</body>
</html>
`;
}

export async function buildRegistry({
  pluginsDir = DEFAULT_PLUGINS_DIR,
  distDir = DEFAULT_DIST_DIR,
  offline = false,
  verifiedPublishers = process.env.VERIFIED_PLUGIN_PUBLISHER,
} = {}) {
  const validation = await validateRegistry({ pluginsDir, verifyGitHub: false });
  if (!validation.ok) {
    const err = new Error(`Manifest validation failed:\n${validation.errors.join('\n')}`);
    err.validationErrors = validation.errors;
    throw err;
  }

  const verifiedPublisherSet = parseVerifiedPublishers(verifiedPublishers);

  const resolved = await mapWithConcurrency(
    validation.manifests,
    CONCURRENCY,
    (manifest) => resolvePlugin(manifest, { offline, verifiedPublishers: verifiedPublisherSet })
  );

  // Sort by latest release date descending, then alphabetically by name.
  resolved.sort((a, b) => {
    const timeA = a.release.publishedAt ? Date.parse(a.release.publishedAt) : 0;
    const timeB = b.release.publishedAt ? Date.parse(b.release.publishedAt) : 0;
    if (timeB !== timeA) return timeB - timeA;
    return a.name.localeCompare(b.name);
  });

  const generatedAt = new Date().toISOString();
  const summaries = resolved.map(toSummaryCard);

  const categoryCounts = Object.fromEntries([...ALLOWED_CATEGORIES].map((c) => [c, 0]));
  for (const p of resolved) {
    categoryCounts[p.category] = (categoryCounts[p.category] ?? 0) + 1;
  }

  const categoriesPayload = {
    version: 1,
    locales: SUPPORTED_LOCALES,
    defaultLocale: 'en',
    generatedAt,
    categories: Object.entries(categoryCounts).map(([id, count]) => ({
      id,
      label: CATEGORY_LABELS[id] ?? { en: id, id },
      count,
    })),
  };

  const catalogPayload = {
    version: 1,
    locales: SUPPORTED_LOCALES,
    defaultLocale: 'en',
    generatedAt,
    count: summaries.length,
    plugins: summaries,
  };

  const metaPayload = {
    version: 1,
    locales: SUPPORTED_LOCALES,
    defaultLocale: 'en',
    generatedAt,
    pluginCount: summaries.length,
    endpoints: {
      catalog: '/v1/plugins.json',
      pluginDetail: '/v1/plugins/{id}.json',
      categories: '/v1/categories.json',
    },
  };

  const v1Dir = path.join(distDir, 'v1');
  const detailDir = path.join(v1Dir, 'plugins');
  const iconsSrcDir = path.join(ROOT_DIR, 'icons');
  const iconsDistDir = path.join(distDir, 'icons');

  await fs.rm(distDir, { recursive: true, force: true });
  await fs.mkdir(detailDir, { recursive: true });

  // Copy static plugin icons if icons/ directory exists
  try {
    const stat = await fs.stat(iconsSrcDir);
    if (stat.isDirectory()) {
      await fs.cp(iconsSrcDir, iconsDistDir, { recursive: true });
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  await Promise.all([
    fs.writeFile(path.join(distDir, '.nojekyll'), '', 'utf8'),
    fs.writeFile(path.join(distDir, 'index.html'), buildLandingHtml(metaPayload), 'utf8'),
    fs.writeFile(path.join(distDir, 'index.json'), JSON.stringify(catalogPayload, null, 2) + '\n', 'utf8'),
    fs.writeFile(path.join(v1Dir, 'plugins.json'), JSON.stringify(catalogPayload, null, 2) + '\n', 'utf8'),
    fs.writeFile(path.join(v1Dir, 'categories.json'), JSON.stringify(categoriesPayload, null, 2) + '\n', 'utf8'),
    fs.writeFile(path.join(v1Dir, 'meta.json'), JSON.stringify(metaPayload, null, 2) + '\n', 'utf8'),
    ...resolved.map((plugin) =>
      fs.writeFile(
        path.join(detailDir, `${plugin.id}.json`),
        JSON.stringify({ version: 1, locales: SUPPORTED_LOCALES, defaultLocale: 'en', generatedAt, plugin }, null, 2) + '\n',
        'utf8'
      )
    ),
  ]);

  return {
    generatedAt,
    pluginCount: resolved.length,
    distDir,
  };
}

// CLI entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const offline = process.argv.includes('--offline');
  const result = await buildRegistry({ offline });
  console.log(
    `Built static plugin registry (${result.pluginCount} plugin(s)) into ${result.distDir}${offline ? ' [offline]' : ''}.`
  );
}
