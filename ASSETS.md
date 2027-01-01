# Assets

Only the packs on the "assets" tab of the Space Game doc are used. All are CC0 (public domain). Keep each pack's license file next to it.

**Status (Jan 1, 7:36 PM PT):** the pipeline is in place, but the packs aren't in the repo yet. The cloud environment Claude builds in can't reach kenney.nl or quaternius.com (its network settings block both hosts), so the files have to be added from a normal computer. Until then every system draws a low-poly placeholder and keeps working.

## Adding the packs (about 10 minutes on any computer)

1. Download each pack's zip from its official page below.
2. Unzip it into `public/assets/third_party/<folder>/`, using the folder name in the table. Keep `.glb` / `.gltf` models, `.png` textures and skybox images, `.ogg` / `.wav` audio, and the license file. Delete `.blend`, `.fbx` and `.obj` copies to keep the repo small.
3. From the repo root run `node public/assets/tools/build-manifest.mjs`. That writes `public/assets/manifest.json`.
4. Commit on a branch and open a PR. If the total is over ~100 MB, use Git LFS for `*.glb *.png *.ogg *.wav` (`git lfs track`).

## Packs

| Folder (`public/assets/third_party/…`) | Official page | What the code uses it for | Manifest tags |
| --- | --- | --- | --- |
| `quaternius-sci-fi-modular-guns` | https://quaternius.com/packs/scifimodularguns.html | guns and gun parts (combat/, loot/) | `gun` |
| `kenney-space-station-kit` | https://kenney.nl/assets/space-station-kit | Kessrel, stations, arenas | `station` |
| `kenney-modular-space-kit` | https://kenney.nl/assets/modular-space-kit | Kessrel interiors | `station` |
| `kenney-space-kit` | https://kenney.nl/assets/space-kit | ship parts, Kessrel props | `space`, `ship` by file name |
| `kenney-nature-kit` | https://kenney.nl/assets/nature-kit | Thessa props | `nature`, `foliage` |
| `quaternius-ultimate-modular-characters` | https://quaternius.com/packs/ultimatemodularcharacters.html | player and native bodies | `character-part` |
| `quaternius-animated-mech` | https://quaternius.com/packs/animatedmech.html | mech enemies | `mech` |
| `quaternius-ultimate-monsters` | https://quaternius.com/packs/ultimatemonsters.html | goons, wildlife, bosses | `monster` |
| `kenney-modular-cave-kit` | https://kenney.nl/assets/modular-cave-kit | Obrun, caves | `cave` |
| `kenney-modular-dungeon-kit` | https://kenney.nl/assets/modular-dungeon-kit | dungeons, arenas | `dungeon`, `tile` |
| `quaternius-universal-animation-library-2` | https://quaternius.com/packs/universalanimationlibrary2.html | player animations | `animation-library` |
| `quaternius-universal-animation-library` | https://quaternius.com/packs/universalanimationlibrary.html | player animations | `animation-library` |
| `quaternius-ultimate-space-kit` | https://quaternius.com/packs/ultimatespacekit.html | ships and space props between planets | `space`, `ship` by file name |
| `kenney-skyboxes-space` | https://kenney.nl/assets/skyboxes-space | sky for space and planets | `skybox` |
| `kenney-ui-pack-sci-fi` | https://kenney.nl/assets/ui-pack-sci-fi | HUD panels (`setPanelTexture`) | `ui` |
| `kenney-crosshair-pack` | https://kenney.nl/assets/crosshair-pack | crosshairs | `crosshair` |
| `kenney-interface-sounds` | https://kenney.nl/assets/interface-sounds | UI sounds (`uiSound`) | `ui-sound` |
| `kenney-ui-audio` | https://kenney.nl/assets/ui-audio | UI sounds | `ui-sound` |
| `kenney-sci-fi-sounds` | https://kenney.nl/assets/sci-fi-sounds | weapon, ship and goon sounds | `sfx` |
| `rubberduck-60-cc0-sci-fi-sfx` | https://opengameart.org/content/60-cc0-sci-fi-sfx | extra sci-fi sounds | `sfx` |

## How code finds assets

`public/assets/manifest.json` is `{ packs, assets: { id: { path, type, pack, license, tags } } }`. Ids are `<folder>/<path inside the pack without extension>`, lower-case. Code looks assets up by tag or pack instead of hard-coding file names:

```ts
import { assets } from '../core';
assets.find({ tag: 'character-part' });     // player rig parts
assets.find({ pack: 'kenney-nature-kit' }); // Thessa props (PlanetDef.kits)
await assets.instance(id);                  // a magenta placeholder if it's missing
```

What uses which tag: `character-part` and `animation-library` (player/PlayerRig), `ship` (ship/ShipEntity), `PlanetDef.kits` pack names (planets/build), `ui-sound` (ui/sound), `crosshair` (ui/Hud via `ui:crosshair`).
