## Plugin Submission

- **GitHub Username:** `<!-- must match plugins/<github-username>/ -->`
- **Plugin ID:** `<!-- must match plugins/<github-username>/<id>.json -->`
- **Repository:** `https://github.com/owner/repo`
- **Package Name:** `com.example.axtra.plugin`

### Checklist

- [ ] Created `plugins/<github-username>/<id>.json` following `templates/plugin.example.json`
- [ ] *(Optional)* Added icon at `icons/<github-username>/<id>.svg` (or `.png`) if hosted in this registry
- [ ] Tested locally with `node scripts/validate.mjs` and `node scripts/validate.mjs --verify-github`
- [ ] Plugin repository is public and has at least one published GitHub Release with a signed `.apk` asset
- [ ] Plugin implements the `axtra-network` SDK (`frb.axtra.network.action.SOURCE`)
- [ ] Icon and screenshot URLs (if provided) use HTTPS and load properly
