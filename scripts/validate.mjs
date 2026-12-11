import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchGitHubReleases, fetchGitHubRepo } from './lib/github.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DEFAULT_PLUGINS_DIR = path.join(ROOT_DIR, 'plugins');

export const SUPPORTED_LOCALES = ['en', 'id'];
const ALLOWED_LOCALE_KEYS = new Set(SUPPORTED_LOCALES);

export const CATEGORY_LABELS = {
  streaming: { en: 'Streaming', id: 'Streaming' },
  'self-hosted': { en: 'Self-Hosted', id: 'Server Pribadi' },
  lyrics: { en: 'Lyrics', id: 'Lirik' },
  metadata: { en: 'Metadata', id: 'Metadata' },
  discovery: { en: 'Discovery', id: 'Eksplorasi' },
  utility: { en: 'Utility', id: 'Utilitas' },
  other: { en: 'Other', id: 'Lainnya' },
};

export const ALLOWED_CATEGORIES = new Set(Object.keys(CATEGORY_LABELS));

const ALLOWED_KEYS = new Set([
  'id',
  'packageName',
  'name',
  'summary',
  'description',
  'author',
  'repo',
  'scheme',
  'category',
  'tags',
  'icon',
  'screenshots',
  'license',
  'homepage',
  'minAxtraVersion',
  'includePrereleases',
  'apkPattern',
]);

const ALLOWED_AUTHOR_KEYS = new Set(['name', 'github', 'url']);

const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PACKAGE_RE = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;
const REPO_RE = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const GITHUB_USER_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?$/;
const SCHEME_RE = /^[a-z][a-z0-9+.-]*$/;
const TAG_RE = /^[a-z0-9-]+$/;

function isValidHttpsUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function validateLocalizedField(value, fieldName, { minLength = 0, maxLength, required = false }, errors) {
  if (value === undefined) {
    if (required) {
      errors.push(`Field "${fieldName}" is required (string or { en, id } object).`);
    }
    return;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length < minLength || value.length > maxLength) {
      errors.push(`Field "${fieldName}" must be ${minLength > 0 ? `${minLength}-` : 'at most '}${maxLength} chars.`);
    }
    return;
  }

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of Object.keys(value)) {
      if (!ALLOWED_LOCALE_KEYS.has(key)) {
        errors.push(`Unknown locale "${fieldName}.${key}" (supported: ${SUPPORTED_LOCALES.join(', ')}).`);
      }
    }

    if (typeof value.en !== 'string' || value.en.trim().length < minLength || value.en.length > maxLength) {
      errors.push(`Field "${fieldName}.en" is required and must be ${minLength > 0 ? `${minLength}-` : 'at most '}${maxLength} chars.`);
    }

    if (value.id !== undefined) {
      if (typeof value.id !== 'string' || value.id.trim().length < minLength || value.id.length > maxLength) {
        errors.push(`Field "${fieldName}.id" must be ${minLength > 0 ? `${minLength}-` : 'at most '}${maxLength} chars.`);
      }
    }
    return;
  }

  errors.push(`Field "${fieldName}" must be a string or a localized { en, id } object.`);
}

export function normalizeLocalizedText(value, fallback = null) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? { en: trimmed, id: trimmed } : fallback;
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const en = typeof value.en === 'string' ? value.en.trim() : '';
    const id = typeof value.id === 'string' ? value.id.trim() : '';
    if (!en && !id) return fallback;
    return {
      en: en || id,
      id: id || en,
    };
  }
  return fallback;
}

export function validateManifest(manifest, filename = null, ownerDir = null) {
  const errors = [];

  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return ['Manifest must be a JSON object.'];
  }

  for (const key of Object.keys(manifest)) {
    if (!ALLOWED_KEYS.has(key)) {
      errors.push(`Unknown property "${key}".`);
    }
  }

  // id
  if (typeof manifest.id !== 'string' || !ID_RE.test(manifest.id) || manifest.id.length < 2 || manifest.id.length > 48) {
    errors.push('Field "id" must be a kebab-case string (2-48 chars, e.g. "my-server").');
  } else if (filename && path.basename(filename, '.json') !== manifest.id) {
    errors.push(`Filename "${path.basename(filename)}" must match id "${manifest.id}.json".`);
  }

  // packageName
  if (typeof manifest.packageName !== 'string' || !PACKAGE_RE.test(manifest.packageName) || manifest.packageName.length > 128) {
    errors.push('Field "packageName" must be a valid Android package name (e.g. "com.example.axtra.plugin").');
  }

  // name
  if (typeof manifest.name !== 'string' || manifest.name.trim().length < 2 || manifest.name.length > 64) {
    errors.push('Field "name" must be a string (2-64 chars).');
  }

  // summary (string or { en, id })
  validateLocalizedField(manifest.summary, 'summary', { minLength: 10, maxLength: 160, required: true }, errors);

  // description (optional string or { en, id })
  validateLocalizedField(manifest.description, 'description', { minLength: 0, maxLength: 4000, required: false }, errors);

  // author
  if (!manifest.author || typeof manifest.author !== 'object' || Array.isArray(manifest.author)) {
    errors.push('Field "author" must be an object with at least "name".');
  } else {
    for (const key of Object.keys(manifest.author)) {
      if (!ALLOWED_AUTHOR_KEYS.has(key)) {
        errors.push(`Unknown property "author.${key}".`);
      }
    }
    if (typeof manifest.author.name !== 'string' || manifest.author.name.trim().length < 1 || manifest.author.name.length > 64) {
      errors.push('Field "author.name" must be a non-empty string (max 64 chars).');
    }
    if (manifest.author.github !== undefined) {
      if (typeof manifest.author.github !== 'string' || !GITHUB_USER_RE.test(manifest.author.github)) {
        errors.push('Field "author.github" must be a valid GitHub username.');
      }
    }
    if (manifest.author.url !== undefined && !isValidHttpsUrl(manifest.author.url)) {
      errors.push('Field "author.url" must be a valid HTTPS URL.');
    }
  }

  // repo
  if (typeof manifest.repo !== 'string' || !REPO_RE.test(manifest.repo)) {
    errors.push('Field "repo" must be in "owner/repo" format (e.g. "user/axtra-plugin").');
  } else if (ownerDir) {
    if (!GITHUB_USER_RE.test(ownerDir)) {
      errors.push(`Folder name "${ownerDir}" must be a valid GitHub username.`);
    } else {
      const repoOwner = manifest.repo.split('/')[0];
      if (repoOwner.toLowerCase() !== ownerDir.toLowerCase()) {
        errors.push(`Folder "${ownerDir}/" must match repository owner "${repoOwner}".`);
      }
      if (
        manifest.author &&
        typeof manifest.author.github === 'string' &&
        manifest.author.github.toLowerCase() !== ownerDir.toLowerCase()
      ) {
        errors.push(`Folder "${ownerDir}/" must match author.github "${manifest.author.github}".`);
      }
    }
  }

  // scheme (optional)
  if (manifest.scheme !== undefined) {
    if (typeof manifest.scheme !== 'string' || !SCHEME_RE.test(manifest.scheme) || manifest.scheme.length > 32) {
      errors.push('Field "scheme" must be a lowercase URI scheme (e.g. "myserver").');
    }
  }

  // category
  if (typeof manifest.category !== 'string' || !ALLOWED_CATEGORIES.has(manifest.category)) {
    errors.push(`Field "category" must be one of: ${[...ALLOWED_CATEGORIES].join(', ')}.`);
  }

  // tags (optional)
  if (manifest.tags !== undefined) {
    if (!Array.isArray(manifest.tags) || manifest.tags.length > 8) {
      errors.push('Field "tags" must be an array of at most 8 tags.');
    } else {
      const seen = new Set();
      for (const tag of manifest.tags) {
        if (typeof tag !== 'string' || !TAG_RE.test(tag) || tag.length < 2 || tag.length > 24) {
          errors.push(`Invalid tag "${tag}" (use lowercase letters, numbers, hyphens, 2-24 chars).`);
        } else if (seen.has(tag)) {
          errors.push(`Duplicate tag "${tag}".`);
        }
        seen.add(tag);
      }
    }
  }

  // icon (optional)
  if (manifest.icon !== undefined && !isValidHttpsUrl(manifest.icon)) {
    errors.push('Field "icon" must be a valid HTTPS URL.');
  }

  // screenshots (optional)
  if (manifest.screenshots !== undefined) {
    if (!Array.isArray(manifest.screenshots) || manifest.screenshots.length > 6) {
      errors.push('Field "screenshots" must be an array of at most 6 HTTPS URLs.');
    } else {
      for (const url of manifest.screenshots) {
        if (!isValidHttpsUrl(url)) {
          errors.push(`Invalid screenshot URL "${url}" (must be HTTPS).`);
        }
      }
    }
  }

  // license (optional)
  if (manifest.license !== undefined) {
    if (typeof manifest.license !== 'string' || manifest.license.trim().length < 1 || manifest.license.length > 32) {
      errors.push('Field "license" must be a non-empty string (max 32 chars).');
    }
  }

  // homepage (optional)
  if (manifest.homepage !== undefined && !isValidHttpsUrl(manifest.homepage)) {
    errors.push('Field "homepage" must be a valid HTTPS URL.');
  }

  // minAxtraVersion (optional)
  if (manifest.minAxtraVersion !== undefined) {
    if (!Number.isInteger(manifest.minAxtraVersion) || manifest.minAxtraVersion < 1) {
      errors.push('Field "minAxtraVersion" must be a positive integer.');
    }
  }

  // includePrereleases (optional)
  if (manifest.includePrereleases !== undefined && typeof manifest.includePrereleases !== 'boolean') {
    errors.push('Field "includePrereleases" must be a boolean.');
  }

  // apkPattern (optional)
  if (manifest.apkPattern !== undefined) {
    if (typeof manifest.apkPattern !== 'string' || manifest.apkPattern.length > 100) {
      errors.push('Field "apkPattern" must be a string (max 100 chars).');
    } else {
      try {
        new RegExp(manifest.apkPattern, 'i');
      } catch {
        errors.push('Field "apkPattern" is not a valid regular expression.');
      }
    }
  }

  return errors;
}

export async function loadAllManifests(pluginsDir = DEFAULT_PLUGINS_DIR) {
  let entries = [];
  try {
    entries = await fs.readdir(pluginsDir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }

  const results = [];

  // Reject any JSON placed directly under plugins/ instead of plugins/<github-username>/<id>.json
  const rootJsonFiles = entries
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => e.name)
    .sort();

  for (const file of rootJsonFiles) {
    results.push({
      file,
      ownerDir: null,
      filePath: path.join(pluginsDir, file),
      manifest: null,
      parseError: `Manifest must be placed inside a GitHub username folder: "plugins/<github-username>/${file}".`,
    });
  }

  const ownerDirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();

  for (const ownerDir of ownerDirs) {
    const ownerPath = path.join(pluginsDir, ownerDir);
    const subEntries = await fs.readdir(ownerPath, { withFileTypes: true });
    const jsonFiles = subEntries
      .filter((e) => e.isFile() && e.name.endsWith('.json'))
      .map((e) => e.name)
      .sort();

    for (const file of jsonFiles) {
      const relFile = `${ownerDir}/${file}`;
      const filePath = path.join(ownerPath, file);
      const raw = await fs.readFile(filePath, 'utf8');
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        results.push({
          file: relFile,
          ownerDir,
          filePath,
          manifest: null,
          parseError: `Invalid JSON: ${err.message}`,
        });
        continue;
      }
      results.push({ file: relFile, ownerDir, filePath, manifest: parsed, parseError: null });
    }
  }

  return results;
}

export async function validateRegistry({
  pluginsDir = DEFAULT_PLUGINS_DIR,
  verifyGitHub = false,
} = {}) {
  const loaded = await loadAllManifests(pluginsDir);
  const allErrors = [];

  const seenIds = new Map();
  const seenPackages = new Map();
  const seenRepos = new Map();
  const validManifests = [];

  for (const item of loaded) {
    if (item.parseError) {
      allErrors.push(`[${item.file}] ${item.parseError}`);
      continue;
    }

    const errors = validateManifest(item.manifest, item.file, item.ownerDir);
    if (errors.length > 0) {
      for (const e of errors) allErrors.push(`[${item.file}] ${e}`);
      continue;
    }

    const { id, packageName, repo } = item.manifest;
    const repoKey = repo.toLowerCase();

    if (seenIds.has(id)) {
      allErrors.push(`[${item.file}] Duplicate id "${id}" (already defined in ${seenIds.get(id)}).`);
    } else {
      seenIds.set(id, item.file);
    }

    if (seenPackages.has(packageName)) {
      allErrors.push(`[${item.file}] Duplicate packageName "${packageName}" (already defined in ${seenPackages.get(packageName)}).`);
    } else {
      seenPackages.set(packageName, item.file);
    }

    if (seenRepos.has(repoKey)) {
      allErrors.push(`[${item.file}] Duplicate repo "${repo}" (already defined in ${seenRepos.get(repoKey)}).`);
    } else {
      seenRepos.set(repoKey, item.file);
    }

    validManifests.push(item);
  }

  if (verifyGitHub && allErrors.length === 0) {
    for (const item of validManifests) {
      const m = item.manifest;
      try {
        const repoInfo = await fetchGitHubRepo(m.repo);
        if (repoInfo.archived) {
          allErrors.push(`[${item.file}] Repository "${m.repo}" is archived.`);
        }
        const { release } = await fetchGitHubReleases(m.repo, {
          includePrereleases: Boolean(m.includePrereleases),
          apkPattern: m.apkPattern,
          perPage: 10,
        });
        if (!release.hasRelease) {
          allErrors.push(`[${item.file}] Repository "${m.repo}" has no published GitHub releases.`);
        } else if (!release.primaryApk) {
          allErrors.push(`[${item.file}] Latest release "${release.tagName}" of "${m.repo}" does not contain any .apk asset.`);
        }
      } catch (err) {
        allErrors.push(`[${item.file}] GitHub check failed for "${m.repo}": ${err.message}`);
      }
    }
  }

  return {
    ok: allErrors.length === 0,
    count: loaded.length,
    manifests: validManifests.map((v) => v.manifest),
    errors: allErrors,
  };
}

// CLI entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const verifyGitHub = process.argv.includes('--verify-github');
  const result = await validateRegistry({ verifyGitHub });

  if (!result.ok) {
    console.error(`Validation failed with ${result.errors.length} error(s):`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `Validated ${result.count} plugin manifest(s) successfully${verifyGitHub ? ' (including GitHub APK release checks)' : ''}.`
  );
}
