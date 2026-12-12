import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRegistry, parseVerifiedPublishers } from './build.mjs';
import { mapReleaseEntry } from './lib/github.mjs';
import {
  normalizeLocalizedText,
  ROOT_DIR,
  validateManifest,
  validateRegistry,
} from './validate.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
assert.equal(path.resolve(__dirname, '..'), ROOT_DIR);

async function runTests() {
  // 1. Validate the official bilingual template manifest
  const templateRaw = await fs.readFile(
    path.join(ROOT_DIR, 'templates', 'plugin.example.json'),
    'utf8'
  );
  const template = JSON.parse(templateRaw);
  const templateErrors = validateManifest(template, 'my-server.json', 'your-github-username');
  assert.deepEqual(templateErrors, [], `Template should be valid: ${templateErrors.join(', ')}`);

  // Reject mismatched GitHub username folder
  const mismatchErrors = validateManifest(template, 'my-server.json', 'other-user');
  assert.ok(mismatchErrors.length >= 1, 'Should reject manifest placed in wrong GitHub username folder');

  // 2. Validate plain-string summary fallback (backward compatible for EN-only PRs)
  const plainStringManifest = {
    ...template,
    summary: 'Plain English summary without Indonesian translation.',
    description: 'Plain English description.',
  };
  assert.deepEqual(validateManifest(plainStringManifest, 'my-server.json'), []);
  assert.deepEqual(normalizeLocalizedText('Hello world'), { en: 'Hello world', id: 'Hello world' });
  assert.deepEqual(normalizeLocalizedText({ en: 'Only EN' }), { en: 'Only EN', id: 'Only EN' });
  assert.deepEqual(normalizeLocalizedText({ en: 'EN', id: 'ID' }), { en: 'EN', id: 'ID' });

  // 3. Reject invalid manifests & unsupported locales
  const badErrors = validateManifest({
    id: 'Bad_ID',
    packageName: 'notapackage',
    name: 'A',
    summary: { en: 'Short', fr: 'Unsupported locale' },
    author: { name: '' },
    repo: 'https://github.com/user/repo',
    category: 'unknown',
    extraField: true,
  });
  assert.ok(badErrors.length >= 7, 'Should catch multiple schema & locale violations');

  // 4. Test APK selection logic (prefers universal/arm64 over generic)
  const entry = mapReleaseEntry({
    id: 100,
    tag_name: 'v1.2.0',
    name: 'v1.2.0',
    body: 'Initial release',
    html_url: 'https://github.com/example/plugin/releases/tag/v1.2.0',
    published_at: '2026-01-01T00:00:00Z',
    prerelease: false,
    assets: [
      {
        id: 1,
        name: 'plugin-armeabi-v7a.apk',
        size: 1024,
        browser_download_url: 'https://example.com/v7a.apk',
        download_count: 5,
        content_type: 'application/vnd.android.package-archive',
      },
      {
        id: 2,
        name: 'plugin-universal.apk',
        size: 2048,
        browser_download_url: 'https://example.com/universal.apk',
        download_count: 10,
        content_type: 'application/vnd.android.package-archive',
      },
    ],
  });
  assert.equal(entry.primaryApk?.name, 'plugin-universal.apk');
  assert.equal(entry.assets.length, 2);

  // 5. End-to-end offline build with nested plugins/<github-username>/<id>.json
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'axtra-plugin-be-'));
  try {
    const pluginsDir = path.join(tmpDir, 'plugins');
    const ownerDir = path.join(pluginsDir, 'your-github-username');
    const distDir = path.join(tmpDir, 'dist');
    await fs.mkdir(ownerDir, { recursive: true });
    await fs.writeFile(path.join(ownerDir, 'my-server.json'), templateRaw, 'utf8');

    const validation = await validateRegistry({ pluginsDir, verifyGitHub: false });
    assert.equal(validation.ok, true);
    assert.equal(validation.count, 1);

    // Also verify root-level plugins/<id>.json is rejected
    await fs.writeFile(path.join(pluginsDir, 'stray.json'), templateRaw, 'utf8');
    const strayValidation = await validateRegistry({ pluginsDir, verifyGitHub: false });
    assert.equal(strayValidation.ok, false);
    await fs.rm(path.join(pluginsDir, 'stray.json'));

    const built = await buildRegistry({ pluginsDir, distDir, offline: true, verifiedPublishers: '' });
    assert.equal(built.pluginCount, 1);

    const catalog = JSON.parse(await fs.readFile(path.join(distDir, 'v1', 'plugins.json'), 'utf8'));
    assert.deepEqual(catalog.locales, ['en', 'id']);
    assert.equal(catalog.count, 1);
    assert.equal(catalog.plugins[0].id, 'my-server');
    assert.equal(catalog.plugins[0].is_verified_publisher, false);
    assert.equal(typeof catalog.plugins[0].summary.en, 'string');
    assert.equal(typeof catalog.plugins[0].summary.id, 'string');
    assert.equal(catalog.plugins[0].categoryLabel.id, 'Server Pribadi');

    const detail = JSON.parse(
      await fs.readFile(path.join(distDir, 'v1', 'plugins', 'my-server.json'), 'utf8')
    );
    assert.equal(detail.plugin.packageName, 'com.example.axtra.myserver');
    assert.equal(detail.plugin.is_verified_publisher, false);
    assert.equal(typeof detail.plugin.description.id, 'string');

    // 6. Verified publisher matching (newline-separated env var, case-insensitive)
    const parsedVerified = parseVerifiedPublishers('ShirokamiRyzen\nfahrez182\n');
    assert.equal(parsedVerified.has('shirokamiryzen'), true);
    assert.equal(parsedVerified.has('fahrez182'), true);

    await buildRegistry({
      pluginsDir,
      distDir,
      offline: true,
      verifiedPublishers: 'ShirokamiRyzen\nYOUR-GITHUB-USERNAME\nfahrez182',
    });
    const verifiedCatalog = JSON.parse(await fs.readFile(path.join(distDir, 'v1', 'plugins.json'), 'utf8'));
    assert.equal(verifiedCatalog.plugins[0].is_verified_publisher, true);
    const verifiedDetail = JSON.parse(
      await fs.readFile(path.join(distDir, 'v1', 'plugins', 'my-server.json'), 'utf8')
    );
    assert.equal(verifiedDetail.plugin.is_verified_publisher, true);

    const categories = JSON.parse(
      await fs.readFile(path.join(distDir, 'v1', 'categories.json'), 'utf8')
    );
    const selfHosted = categories.categories.find((c) => c.id === 'self-hosted');
    assert.equal(selfHosted?.count, 1);
    assert.equal(selfHosted?.label.id, 'Server Pribadi');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  console.log('All tests passed!');
}

await runTests();
