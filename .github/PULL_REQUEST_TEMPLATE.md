## Plugin Submission

- **Plugin ID:** `<!-- must match plugins/<id>.json -->`
- **Repository:** `https://github.com/owner/repo`
- **Package Name:** `com.example.axtra.plugin`

### Checklist

- [ ] Created `plugins/<id>.json` following `templates/plugin.example.json`
- [ ] Tested locally with `npm run validate` (and `npm run validate:github`)
- [ ] Plugin repository is public and has at least one published GitHub Release with a signed `.apk` asset
- [ ] Plugin implements the `axtra-network` SDK (`frb.axtra.network.action.SOURCE`)
- [ ] Icon and screenshot URLs (if provided) use HTTPS and load properly
