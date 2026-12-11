const GITHUB_API_BASE = 'https://api.github.com';
const DEFAULT_APK_PATTERN = /universal|arm64/i;

export function getGitHubHeaders(token = process.env.GITHUB_TOKEN?.trim()) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Axtra-Plugin-BE',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function compileApkPattern(pattern) {
  if (!pattern) return DEFAULT_APK_PATTERN;
  return new RegExp(pattern, 'i');
}

export function mapReleaseEntry(raw, apkRegex = DEFAULT_APK_PATTERN) {
  const assets = (raw.assets ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    size: a.size,
    downloadUrl: a.browser_download_url,
    downloadCount: a.download_count,
    contentType: a.content_type,
    isApk: a.name.toLowerCase().endsWith('.apk'),
  }));

  const primaryApk =
    assets.find((a) => a.isApk && apkRegex.test(a.name)) ??
    assets.find((a) => a.isApk) ??
    null;

  return {
    id: raw.id,
    tagName: raw.tag_name,
    name: raw.name || raw.tag_name,
    body: raw.body?.trim() || null,
    htmlUrl: raw.html_url,
    publishedAt: raw.published_at ?? null,
    prerelease: Boolean(raw.prerelease),
    primaryApk,
    assets,
  };
}

export function emptyReleaseInfo(repo) {
  return {
    repo,
    releasesPageUrl: `https://github.com/${repo}/releases`,
    hasRelease: false,
    tagName: null,
    name: null,
    body: null,
    htmlUrl: null,
    publishedAt: null,
    prerelease: false,
    primaryApk: null,
    assets: [],
    olderReleases: [],
  };
}

export async function fetchGitHubRepo(repo, options = {}) {
  const headers = getGitHubHeaders(options.token);
  const res = await fetch(`${GITHUB_API_BASE}/repos/${repo}`, { headers });
  if (!res.ok) {
    const err = new Error(`GitHub repo ${repo} returned HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  return {
    fullName: data.full_name,
    description: data.description ?? null,
    homepage: data.homepage || null,
    stars: data.stargazers_count ?? 0,
    forks: data.forks_count ?? 0,
    archived: Boolean(data.archived),
    disabled: Boolean(data.disabled),
    license: data.license?.spdx_id && data.license.spdx_id !== 'NOASSERTION' ? data.license.spdx_id : null,
    pushedAt: data.pushed_at ?? null,
    defaultBranch: data.default_branch ?? 'main',
    htmlUrl: data.html_url ?? `https://github.com/${repo}`,
  };
}

export async function fetchGitHubReleases(repo, options = {}) {
  const {
    includePrereleases = false,
    apkPattern,
    perPage = 15,
    token,
  } = options;

  const headers = getGitHubHeaders(token);
  const res = await fetch(
    `${GITHUB_API_BASE}/repos/${repo}/releases?per_page=${perPage}`,
    { headers }
  );

  if (!res.ok) {
    const err = new Error(`GitHub releases for ${repo} returned HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }

  const rawList = await res.json();
  const valid = rawList.filter((r) => !r.draft && (includePrereleases || !r.prerelease));

  if (valid.length === 0) {
    return {
      release: emptyReleaseInfo(repo),
      totalDownloads: 0,
    };
  }

  const apkRegex = compileApkPattern(apkPattern);
  const mapped = valid.map((r) => mapReleaseEntry(r, apkRegex));

  // Prefer newest stable release as "latest"; fall back to newest prerelease if none are stable.
  const latestIdx = mapped.findIndex((r) => !r.prerelease);
  const chosenIdx = latestIdx >= 0 ? latestIdx : 0;
  const latest = mapped[chosenIdx];
  const olderReleases = mapped.filter((_, i) => i !== chosenIdx);

  const totalDownloads = mapped.reduce((sum, entry) => {
    const apkDownloads = entry.assets
      .filter((a) => a.isApk)
      .reduce((acc, a) => acc + (a.downloadCount ?? 0), 0);
    return sum + apkDownloads;
  }, 0);

  return {
    release: {
      repo,
      releasesPageUrl: `https://github.com/${repo}/releases`,
      hasRelease: true,
      tagName: latest.tagName,
      name: latest.name,
      body: latest.body,
      htmlUrl: latest.htmlUrl,
      publishedAt: latest.publishedAt,
      prerelease: latest.prerelease,
      primaryApk: latest.primaryApk,
      assets: latest.assets,
      olderReleases,
    },
    totalDownloads,
  };
}
