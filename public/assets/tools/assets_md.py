import json, os, re, collections, sys
repo = sys.argv[1]
m = json.load(open(os.path.join(repo, 'public/assets/manifest.json')))
RENAME = {'ultimatespacekit': 'quaternius-ultimate-space-kit', 'scifimodularguns': 'quaternius-sci-fi-modular-guns',
 'ultimatemodularcharacters': 'quaternius-ultimate-modular-characters', 'animatedmech': 'quaternius-animated-mech',
 'ultimatemonsters': 'quaternius-ultimate-monsters', 'universalanimationlibrary': 'quaternius-universal-animation-library',
 'universalanimationlibrary2': 'quaternius-universal-animation-library-2', 'opengameart-60-cc0-sci-fi-sfx': 'opengameart-60-cc0-sci-fi-sfx'}
def S(p): return RENAME.get(p, 'kenney-' + p)
A = {k: v for k, v in m['assets'].items() if 'aliasOf' not in v}
def names(pack, sub=None):
    out = []
    for k, v in A.items():
        if v['pack'] != pack or v['type'] != 'model': continue
        parts = v['path'].split('/')
        if sub and parts[3] != sub: continue
        out.append(os.path.splitext(parts[-1])[0])
    return out
def groups(pack):
    c = collections.Counter(re.split(r'[-_]', n)[0] for n in names(pack))
    return ', '.join(f'{k} ({v})' for k, v in sorted(c.items(), key=lambda x: (-x[1], x[0])))
def sz(pack):
    t = 0
    for dp, dn, fn in os.walk(os.path.join(repo, 'public/assets/third_party', pack)):
        t += sum(os.path.getsize(os.path.join(dp, f)) for f in fn)
    return f'{t/1e6:.1f} MB'
P = m['packs']
def head(slug):
    p = P[slug]
    c = ', '.join(f'{v} {k}' for k, v in p['counts'].items())
    return f"### {p['name']}\n\n- **Folder:** `public/{p['folder']}` ({sz(slug)})\n- **License:** CC0 1.0 (public domain), `License.txt` in the folder\n- **Source:** {p['source']}\n- **Files:** {c}\n"
def j(l): return ', '.join(l)
usk_v = names(S('ultimatespacekit'), 'vehicles'); usk_c = names(S('ultimatespacekit'), 'characters'); usk_i = names(S('ultimatespacekit'), 'items')
usk_e = collections.Counter(re.sub(r'_?\d+$', '', n) for n in names(S('ultimatespacekit'), 'environment'))
total = sum(os.path.getsize(os.path.join(dp, f)) for dp, dn, fn in os.walk(os.path.join(repo, 'public/assets/third_party')) for f in fn)
nfiles = sum(len(fn) for dp, dn, fn in os.walk(os.path.join(repo, 'public/assets/third_party')))
aliases = {k: v['aliasOf'] for k, v in m['assets'].items() if 'aliasOf' in v}
ual1 = next(v['animations'] for k, v in A.items() if k == S('universalanimationlibrary') + '.ual1_standard')
ual2 = next(v['animations'] for k, v in A.items() if k == S('universalanimationlibrary2') + '.ual2_standard')
umc = next(v['animations'] for k, v in A.items() if k == S('ultimatemodularcharacters') + '.characters.spacesuit')
mech = next(v['animations'] for k, v in A.items() if k == S('animatedmech') + '.flat.george')
txt = f"""# Assets

Third-party art and audio for Manifest Destiny. Every pack here is on the "assets" tab of the Space Game doc, and every one is **CC0 1.0 (public domain)**: no attribution needed, but each folder keeps its `License.txt`.

- **Where:** `public/assets/third_party/<pack>/`, served at `/assets/third_party/<pack>/...`. Pack folders are named `<maker>-<pack>` (for example `kenney-nature-kit`), the same names `src/data/defs/planets.ts` uses in `kits`, so `assets.find({{ pack }})` works with them.
- **Index:** `public/assets/manifest.json` lists every file by id. Load models with `assets.instance(id)` and other files with `assets.url(id)`.
- **Size:** {total/1e6:.0f} MB in {nfiles} files. Only web-ready copies are kept: glTF binary (`.glb`) models, PNG textures and UI images, OGG audio, and 2 TTF fonts. Blend, FBX, OBJ, DAE, STL, SVG and preview renders were left out.
- **Git LFS:** not used. The largest file is under 10 MB and the total is about 200 MB, which plain Git handles. LFS on a free GitHub account has a small monthly download quota, and every fresh clone by each Claude session would count against it; once it runs out, clones get pointer files instead of models. If the repo grows past about 1 GB, move `*.glb`, `*.png` and `*.ogg` under `public/assets/` to LFS.

## manifest.json

```json
{{ "version": 1, "packs": {{ "<pack>": {{ "name", "source", "license", "folder", "counts" }} }},
  "assets": {{ "<id>": {{ "path", "type", "pack", "license", "tags"?, "animations"?, "skinned"?, "aliasOf"? }} }} }}
```

- **Ids:** `<pack>.<subfolder>.<file name>`, lowercase, for example `quaternius-ultimate-space-kit.vehicles.spaceship_finnthefrog`, `quaternius-sci-fi-modular-guns.guns.ar_1`, `kenney-nature-kit.tree_oak`, `kenney-ui-audio.click1`.
- **type:** `model`, `texture`, `skybox`, `ui`, `crosshair`, `font` or `audio`.
- **Tags** used by `assets.find({{ tag }})`: `ship`, `vehicle`, `rover`, `character`, `humanoid`, `astronaut`, `enemy`, `mech`, `monster`, `monster-big`, `monster-blob`, `monster-flying`, `gun`, `gun-part`, `pickup`, `environment`, `planet`, `space`, `station`, `interior`, `nature`, `cave`, `dungeon`, `animation-library`, `animation-library-rootmotion`, `mannequin`, `animated`, `skybox`, `ui`, `crosshair`, `ui-sound`, `sfx`, `alias`.
- **animations:** clip names inside a model, so code can pick clips without loading the file first. **skinned:** the model has a skeleton.
- **Aliases:** ids that code in `src/` already asks for. Each is a copy of a real entry with `aliasOf` naming it. Change the mapping in the manifest if a better pick turns up.

| Alias | Points at |
| --- | --- |
""" + '\n'.join(f'| `{a}` | `{t}` |' for a, t in aliases.items()) + f"""

The Sci-Fi Modular Guns pack has no shotgun, so `gun.shotgun` uses an assault rifle, and there is no gun "core" part, so `gunpart.core` uses the Space Kit's glowing sphere pickup. The skybox pack has no green or red sky: all five are blue and purple, so planets should tint them.

## Answers the card asked for

- **Does the Quaternius Ultimate Space Kit have ships?** Yes. It has 4 spaceships ({j(n for n in usk_v if n.startswith('Spaceship'))}) and 3 rovers, all tagged `vehicle`, with the spaceships also tagged `ship`. Kenney Space Kit adds 8 more craft (`craft_*`, also tagged `ship`).
- **Do the animation libraries' rigs match the modular characters?** No. The Universal Animation Library clips use an Unreal-style skeleton (`pelvis`, `spine_01`, `upperarm_l`, 65 bones). The Ultimate Modular Characters glTF files use Quaternius's own skeleton (`Hips`, `Torso`, `UpperArm.L`, 62 bones), so UAL clips won't bind to them by bone name. The pack's "Humanoid Rig" versions, which are built for UAL, only come as FBX and Blend, so they aren't here. Two ways forward for the player card: use the 24 clips already inside each modular character ({j(umc)}), or convert the Humanoid Rig FBX files to GLB in Blender on a later card. The UAL files include their own mannequin mesh, so the clips can also be used on that.
- **Are the modular characters split into parts?** Only in the FBX and Blend folders. The glTF versions are 11 whole characters, each with its skeleton and clips. `src/player/PlayerRig.ts` looks for the tag `character-part`; nothing has that tag, so the rig keeps its placeholder until the player card picks a character id.

## Packs

### On the planet

{head(S('scifimodularguns'))}- **Inside:** 20 assembled guns ({j(names(S('scifimodularguns'),'guns'))}) and 58 separate parts: barrels, bodies, grips, stocks, magazines, scopes, sights and one accessory. No animations.

{head(S('ultimatemodularcharacters'))}- **Inside:** 11 rigged, animated characters: {j(names(S('ultimatemodularcharacters')))}. Each has these clips: {j(umc)}.

{head(S('animatedmech'))}- **Inside:** 4 rigged, animated mechs ({j(names(S('animatedmech'),'flat'))}), each in a flat-color version (`flat/`) and a textured version (`textured/`), plus 4 base textures and 16 color variations in `textured/textures/`. Clips: {j(mech)}.

{head(S('ultimatemonsters'))}- **Inside:** 50 rigged, animated monsters in three groups.
  - **Big (16):** {j(names(S('ultimatemonsters'),'big'))}.
  - **Blob (17):** {j(names(S('ultimatemonsters'),'blob'))}.
  - **Flying (17):** {j(names(S('ultimatemonsters'),'flying'))}.

{head(S('universalanimationlibrary'))}- **Inside:** `UAL1_Standard.glb` (root motion off, tagged `animation-library`) and `UAL1_Standard_RM.glb` (root motion baked in, tagged `animation-library-rootmotion`), each with a mannequin mesh and {len(ual1)} clips: {j(ual1)}.

{head(S('universalanimationlibrary2'))}- **Inside:** `UAL2_Standard.glb` and `UAL2_Standard_RM.glb` on the same skeleton as UAL 1, with {len(ual2)} clips: {j(ual2)}. Also a female mannequin mesh (`female_mannequin/Mannequin_F.glb`, no clips).

{head(S('nature-kit'))}- **Inside:** {groups(S('nature-kit'))}.

{head(S('modular-cave-kit'))}- **Inside:** cave rooms, corridors, gates, stairs and a ladder, plus 15 template pieces: {groups(S('modular-cave-kit'))}. Models share `models/Textures/colormap.png`.

{head(S('modular-dungeon-kit'))}- **Inside:** dungeon rooms, corridors, gates and stairs, plus template pieces: {groups(S('modular-dungeon-kit'))}. The cave, dungeon and modular space kits use the same piece layout, so a room generator can swap themes. Models share `models/Textures/colormap.png`.

{head(S('space-kit'))}- **Inside:** {groups(S('space-kit'))}.

{head(S('space-station-kit'))}- **Inside:** {groups(S('space-station-kit'))}. Models share `models/Textures/colormap.png`.

{head(S('modular-space-kit'))}- **Inside:** sci-fi interior rooms, corridors, gates, stairs and cables: {groups(S('modular-space-kit'))}. Models share `models/Textures/colormap.png`.

### In between planets

{head(S('ultimatespacekit'))}- **Inside:**
  - **Vehicles (7):** {j(usk_v)}.
  - **Characters (12, rigged and animated):** {j(usk_c)}.
  - **Pickups (7):** {j(usk_i)}.
  - **Environment (66):** """ + ', '.join(f'{k} ({v})' if v > 1 else k for k, v in sorted(usk_e.items())) + f""".

### UI and audio

{head(S('skyboxes-space'))}- **Inside:** 5 equirectangular 4096×2048 skies: band, dark, day, galaxy and nebula. Load with `assets.loadTexture(id)` and set `mapping = THREE.EquirectangularReflectionMapping`.

{head(S('ui-pack-sci-fi'))}- **Inside:** panels, buttons, bars and icons in blue, green, grey, red and yellow plus extras, each at normal and double size (`png/<color>/Default|Double/`), and 2 fonts (`font/`).

{head(S('crosshair-pack'))}- **Inside:** 200 crosshairs in dark, light, glow and outline styles, each at normal and double size (`png/<style>/` and `png/<style>2x/`), plus tilesheets.

{head(S('interface-sounds'))}- **Inside:** UI sounds (tagged `ui-sound`): back, bong, click, close, confirmation, drop, error, glass, glitch, maximize, minimize, open, pluck, question, scratch, scroll, select, switch, tick, toggle.

{head(S('ui-audio'))}- **Inside:** UI sounds (tagged `ui-sound`): click, mouseclick, mouserelease, rollover, switch.

{head(S('sci-fi-sounds'))}- **Inside:** sound effects (tagged `sfx`): computer noise, doors, engines, explosions, force field, metal impacts, lasers, slime, thrusters.

{head(S('opengameart-60-cc0-sci-fi-sfx'))}- **Inside:** 60 sound effects (`sfx_01a` to `sfx_22b`, tagged `sfx`): lasers, beeps, warps and terminal sounds. The download had no license file, so `License.txt` records the CC0 license from the pack's page.

## How these files were made

The source was one zip of the official pack downloads, supplied by Anay on Jan 1, 2027. `public/assets/tools/import_assets.py` rebuilt everything from it:

```sh
python3 -I public/assets/tools/import_assets.py "<unzipped>/Space Game Assets" public/assets
```

It copies the web-ready files, writes `manifest.json` (ids, tags, clip names and the alias table live in the script), and replaces `third_party/` each time it runs. Regenerate this file with `public/assets/tools/assets_md.py` afterwards.

Models that came as `.gltf` with embedded data were repacked into `.glb` without changing their contents, and every repacked file passes the Khronos glTF validator with no errors. Kenney's own `.glb` files were copied unchanged; the validator flags the Nature Kit and Space Kit ones for a node-hierarchy quirk (`SCENE_NON_ROOT_NODE`) that three.js loads without trouble.
"""
open(os.path.join(repo, 'ASSETS.md'), 'w').write(txt)
print(len(txt))
