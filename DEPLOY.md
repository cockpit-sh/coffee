# Publishing & deploying Cockpit / Coffee / CTC

## One-command release

```bash
node scripts/release.js all
```

With `NPM_TOKEN`, `SURGE_TOKEN`, and `gh` authenticated, this:
1. Copies the single-file CLIs + installers into `web/` (`coffee.js`, `ctc.js`, `install.sh`, `install.ps1`, `ctc-install.sh`, `ctc-install.ps1`)
2. Builds versioned assets + `SHA256SUMS` + `coffee-win.zip` / `ctc-win.zip` in `dist/releases/`
3. Updates `web/version.json` and rebuilds the apt repo in `web/apt/`
4. Tags `v<version>` and creates GitHub Releases on `cockpit-sh/coffee` and `cockpit-sh/ctc` with attached assets
5. Publishes `@cockpit-dev/coffee` and `@cockpit-dev/ctc` to npm when the version isn't live yet
6. Deploys `web/` to `cockpitdev.surge.sh`

Use `node scripts/release.js coffee` or `ctc` for one product, `--assets-only` to skip GitHub/npm/Surge, or `--docs-only` to only refresh hosted files + checksums.

## Site (Surge)

The `web/` directory is the full Cockpit company site. Deploy:

```bash
surge web cockpitdev.surge.sh
```

Set `SURGE_TOKEN` in your environment for non-interactive deploys (`surge login` stores one in `~/.netrc`).

Clean extensionless page URLs are folder-based:
- `/` -> `web/index.html`
- `/coffee` -> `web/coffee/index.html`
- `/ctc` -> `web/ctc/index.html`
- `/widget` -> `web/widget/index.html`
- `/install` -> `web/install/index.html`

Downloadable assets in `web/`: `coffee.js`, `ctc.js`, `widget.js`, `install.sh`, `install.ps1`, `ctc-install.sh`, `ctc-install.ps1`, `style.css`, `logo.svg`, `logo.png`, `version.json`, `apt/`.

## Native upgrade paths

- **Built-in:** `coffee upgrade` / `ctc upgrade` (check with `--check`) detect the install method (`npm`, `apt`, `brew`, `winget`, `shell`, `ps1`, `manual`) and call the matching native upgrade command or fetch the latest GitHub Release asset with SHA256 verification.
- **apt:** `node scripts/build-apt.js` builds signed-structure `.deb` packages + `Packages.gz` + `Release` in `web/apt/`. Users add `deb [trusted=yes] https://cockpitdev.surge.sh/apt stable main` and run `sudo apt upgrade cockpit-coffee cockpit-ctc`.
- **Homebrew:** `packaging/homebrew/{coffee,ctc}.rb` formulas point at GitHub tag tarballs (update `sha256` after tagging).
- **winget:** `packaging/winget/Cockpit.{Coffee,CTC}.yaml` point at release `*-win.zip` assets (update `InstallerSha256` after each release).

## Version sync checklist

When bumping a version:
1. Update `version` in `package.json` or `ctc/package.json`
2. Update `const VERSION` in `bin/coffee.js` or `ctc/bin/ctc.js`
3. Refresh `packaging/winget/*.yaml` hashes and `packaging/homebrew/*.rb` sha256
4. Run `node scripts/release.js <product>`
5. Commit and push the updated sources so the GitHub tag points at the new code

Never commit tokens or passwords. Use `NPM_CONFIG_USERCONFIG` or `SURGE_TOKEN` from the environment.
