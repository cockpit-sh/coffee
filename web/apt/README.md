# Cockpit apt repository

Hosted at https://cockpitdev.surge.sh/apt

Add the repository (Debian / Ubuntu):

```bash
echo "deb [trusted=yes] https://cockpitdev.surge.sh/apt stable main" | sudo tee /etc/apt/sources.list.d/cockpit.list
sudo apt update
sudo apt install cockpit-coffee cockpit-ctc
```

Upgrade everything from Cockpit with the native command:

```bash
sudo apt upgrade
# or just Cockpit tools:
sudo apt upgrade cockpit-coffee cockpit-ctc
```

Rebuild this repository after releasing a new version: `node scripts/build-apt.js`, then redeploy `web/` to Surge.
