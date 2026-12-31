# Publishing & deploying Cockpit / Coffee

## Site (Surge)
The `web/` directory is the full Cockpit company site. Deploy:

```bash
surge web cockpitdev.surge.sh
```

Set `SURGE_TOKEN` in your environment for non-interactive deploys (`surge login` stores one in `~/.netrc`).

Clean extensionless page URLs are folder-based:
- `/` -> `web/index.html`
- `/coffee` -> `web/coffee/index.html`
- `/widget` -> `web/widget/index.html`
- `/install` -> `web/install/index.html`

Downloadable assets live in `web/`: `coffee.js`, `widget.js`, `install.sh`, `install.ps1`, `style.css`.

## npm
```bash
npm publish --access public
```

Current package: `@cockpit-dev/coffee` (CLI binary: `coffee`).
Old unscoped package `coffee-by-cockpit` is deprecated in favor of `@cockpit-dev/coffee`.

## Updating hosted downloads after CLI changes
```bash
cp bin/coffee.js web/coffee.js
cp scripts/install.sh web/install.sh
cp scripts/install.ps1 web/install.ps1
```
Then bump `version` in `package.json`, publish to npm, and redeploy `web/` to Surge.

Never commit tokens or passwords. Use `NPM_CONFIG_USERCONFIG` or `SURGE_TOKEN` from the environment.
