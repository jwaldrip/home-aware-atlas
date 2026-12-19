<p align="center"><img src="docs/assets/mark.svg" width="96" height="96" alt="Home Aware Atlas"></p>

# Home Aware Atlas

See which lights are on, how warm each room is and why [Home Aware](https://github.com/jwaldrip/home-aware) made its last decision. Atlas puts live Home Assistant controls on a measured floor plan, a 3D cutaway and an optional photographic scene. Confirm device positions once for all three views.

**[Try the live demo](https://jwaldrip.github.io/home-aware-atlas/)** on an invented house, in your browser, with no Home Assistant, or download the **[single-file offline demo](https://jwaldrip.github.io/home-aware-atlas/demo-offline.html)** that opens from disk. **[Read the guide](https://jwaldrip.github.io/home-aware-atlas/guide.html)** to install and use it.

![The Atlas plan on the climate layer, with a room panel open](docs/images/plan-climate.png)

## Install

Needs Home Assistant 2026.12 or later and Home Aware 0.4.0 or later. Set up the integration side first with [Home Aware's Atlas setup](https://jwaldrip.github.io/home-aware/setup.html#atlas).

1. In Home Assistant, open **Settings, Marketplace**.
2. Add `https://github.com/jwaldrip/home-aware-atlas` as a **Dashboard resource**. It installs the release asset `home-aware-atlas.js`.
3. Reload the browser and add the card:

```yaml
type: custom:home-aware-atlas
title: Atlas
layer: lights   # lights, climate, air, occupancy, openings, automation
view: plan      # plan, dollhouse, photo
story: 0
height: 560     # at least 420
```

For HACS, add the repository as a custom **Dashboard**. For manual installation, copy `home-aware-atlas.js` from a release to `/config/www/` and add `/local/home-aware-atlas.js` as a JavaScript module resource. Never put a scan or `.haatlas` file in that public directory.

## From a walk to a plan

1. Scan with the Home Aware Scan app (in the Home Aware repository, built from source). Name the rooms like your areas. Setting north is optional and typed by you.
2. On your computer, from a Home Aware checkout, build and check the file:

   ```sh
   cd atlas/python
   python3.14 -m venv "$HOME/.venvs/home-aware-atlas"
   . "$HOME/.venvs/home-aware-atlas/bin/activate"
   python -m pip install -r requirements.txt
   python -m home_aware_atlas build ~/scans/home.hascan.zip ~/scans/home.haatlas
   python -m home_aware_atlas validate ~/scans/home.haatlas
   ```

   `python -m home_aware_atlas synth PATH.hascan` makes a synthetic scan for a trial without a phone.
3. Import the `.haatlas` in the card as an administrator. Review rooms, door and window sensors, device spots, blinds' windows and north, then save. Guiding Home Aware is a separate choice and starts off.

Accuracy on real hardware has not been measured yet. A scan without usable depth needs `--metadata-only`, and stairs may need adding by hand in review.

## Privacy

- Camera frames and depth stay on the phone and your computer. The card refuses anything but a `.haatlas` holding `atlas.json` and optionally `scene.splat`, checked in the browser before upload.
- The layout and scene live in Home Assistant and are readable only by administrators, through their own sign-in. Other users see a short private notice.
- The card calls nothing outside your Home Assistant.

## Develop

```sh
npm ci
npm run build          # dist/home-aware-atlas.js and dist/demo-offline.html
npm test               # node --test tests/*.test.js
```

The browser tests in `tests/ui-browser.test.js` drive the real bundle in headless Chromium against the demo's in-memory Home Assistant (`docs/demo`). With `CI` set they test `dist/home-aware-atlas.js` (or `ATLAS_DIST`) instead of bundling the source. They need a headless Chromium: `npx playwright install chromium-headless-shell`.

`node docs/tools/screens.mjs` re-renders the documentation images from the built card. The build also runs `docs/tools/offline.mjs`, which writes `dist/demo-offline.html`: one file with the released card, the demo and its data inlined, published next to the Pages site.

The demo house and all of its entities are invented.

## License

MIT
