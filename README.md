# Axtra Plugin Registry (`Axtra-Plugin-BE`)

Static JSON backend and Git-based plugin registry for third-party **Axtra** Android APK plugins, with built-in **`en` / `id`** localization matching `Axtra-WEB`.

- **Static deployment:** Deployed automatically to **GitHub Pages** via GitHub Actions.
- **PR-based submissions:** Third-party developers submit plugins by opening a Pull Request adding `plugins/<github-username>/<id>.json` (and optionally `icons/<github-username>/<id>.svg` or `.png`).
- **Auto-updating releases:** GitHub Actions syncs every registered plugin's **GitHub Releases** tab every hour (and on every merge to `main`), automatically picking up new `.apk` releases.
- **Bilingual (`en` / `id`):** `summary`, `description`, and `categoryLabel` are normalized to `{ en, id }` in the generated API. Submitters may provide `{ "en": "...", "id": "..." }` or a plain English string (which automatically falls back to `en` for `id`).

---

## Repository Structure

All plugin files are grouped under the publisher's **GitHub username** folder:

```text
plugins/
  <github-username>/
    <plugin-id>.json        # Plugin manifest (required)
icons/
  <github-username>/
    <plugin-id>.svg         # Optional static icon (.svg / .png / .webp)
```

Example:
- Manifest: `plugins/ShirokamiRyzen/ytmusic.json`
- Icon: `icons/ShirokamiRyzen/ytmusic.svg` → served at `https://plugin.axtramp.app/icons/ShirokamiRyzen/ytmusic.svg`

---

## API Endpoints

Once deployed to GitHub Pages (`https://plugin.axtramp.app`):

| Endpoint | Description |
| :--- | :--- |
| `GET /v1/plugins.json` | Lightweight catalog index (cards, localized `summary` & `categoryLabel`, stats, and `latestRelease.primaryApk`) |
| `GET /v1/plugins/<id>.json` | Full plugin details including localized `description`, `screenshots`, `release.assets`, and `release.olderReleases` |
| `GET /v1/categories.json` | Categories with `{ en, id }` labels and plugin counts |
| `GET /v1/meta.json` | Build timestamp, supported locales (`["en", "id"]`), total count, and endpoint map |
| `GET /icons/<github-username>/<id>.<ext>` | Static plugin icons hosted by the registry |

### Fetching from `Axtra-WEB` (Next.js)

```ts
export type Locale = 'en' | 'id';
export type LocalizedText = { en: string; id: string };

const REGISTRY_BASE = process.env.AXTRA_PLUGIN_REGISTRY_URL!;

export async function fetchPluginCatalog() {
  const res = await fetch(`${REGISTRY_BASE}/v1/plugins.json`, {
    next: { revalidate: 300 },
  });
  if (!res.ok) throw new Error(`Registry returned ${res.status}`);
  return res.json();
}
```

---

## Submitting a Plugin (Pull Request Guide)

1. Publish your Android plugin `.apk` in your own public GitHub repository under the **Releases** tab.
2. Fork this repository.
3. Copy `templates/plugin.example.json` to `plugins/<your-github-username>/<your-plugin-id>.json` and fill in your plugin details.
   - The folder name `<your-github-username>` must match the owner in `repo` (`owner/repo`) and `author.github`.
   - The filename must match the `id` field (`plugins/ShirokamiRyzen/ytmusic.json` → `"id": "ytmusic"`).
   - `summary` and `description` can be `{ "en": "...", "id": "..." }` or a plain string.
4. *(Optional)* Add your plugin icon at `icons/<your-github-username>/<your-plugin-id>.svg` (or `.png`) and set `"icon"` to `https://plugin.axtramp.app/icons/<your-github-username>/<your-plugin-id>.svg`.
5. Validate locally (requires Node.js 20+):
   ```bash
   node scripts/validate.mjs
   node scripts/validate.mjs --verify-github
   ```
6. Open a Pull Request to `main`. GitHub Actions will automatically verify your manifest, folder structure, and check that your latest GitHub Release contains an `.apk` asset.

---

## Repository Setup (Maintainer)

1. Push this folder (`Axtra-Plugin-BE`) as its own GitHub repository with default branch `main`.
2. Go to **Repository Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. Run the **Sync Releases & Deploy Registry** workflow once (or push a commit to `main`).
4. Copy the published GitHub Pages URL and set it as `AXTRA_PLUGIN_REGISTRY_URL` in `Axtra-WEB`.

---

## Local Commands

```bash
node scripts/test.mjs                     # Run unit & offline build tests
node scripts/validate.mjs                 # Validate all plugins/<owner>/*.json against schema rules
node scripts/validate.mjs --verify-github # Also verify repos & APK releases via GitHub API
node scripts/build.mjs                    # Sync GitHub Releases and build dist/
node scripts/build.mjs --offline          # Build dist/ without calling GitHub API
```
