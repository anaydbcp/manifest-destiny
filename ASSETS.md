# Assets

Third-party art and audio for Manifest Destiny. Every pack here is on the "assets" tab of the Space Game doc, and every one is **CC0 1.0 (public domain)**: no attribution needed, but each folder keeps its `License.txt`.

- **Where:** `public/assets/third_party/<pack>/`, served at `/assets/third_party/<pack>/...`. Pack folders are named `<maker>-<pack>` (for example `kenney-nature-kit`), the same names `src/data/defs/planets.ts` uses in `kits`, so `assets.find({ pack })` works with them.
- **Index:** `public/assets/manifest.json` lists every file by id. Load models with `assets.instance(id)` and other files with `assets.url(id)`.
- **Size:** 196 MB in 3627 files. Only web-ready copies are kept: glTF binary (`.glb`) models, PNG textures and UI images, OGG audio, and 2 TTF fonts. Blend, FBX, OBJ, DAE, STL, SVG and preview renders were left out.
- **Git LFS:** not used. The largest file is under 10 MB and the total is about 200 MB, which plain Git handles. LFS on a free GitHub account has a small monthly download quota, and every fresh clone by each Claude session would count against it; once it runs out, clones get pointer files instead of models. If the repo grows past about 1 GB, move `*.glb`, `*.png` and `*.ogg` under `public/assets/` to LFS.

## manifest.json

```json
{ "version": 1, "packs": { "<pack>": { "name", "source", "license", "folder", "counts" } },
  "assets": { "<id>": { "path", "type", "pack", "license", "tags"?, "animations"?, "skinned"?, "aliasOf"? } } }
```

- **Ids:** `<pack>.<subfolder>.<file name>`, lowercase, for example `quaternius-ultimate-space-kit.vehicles.spaceship_finnthefrog`, `quaternius-sci-fi-modular-guns.guns.ar_1`, `kenney-nature-kit.tree_oak`, `kenney-ui-audio.click1`.
- **type:** `model`, `texture`, `skybox`, `ui`, `crosshair`, `font` or `audio`.
- **Tags** used by `assets.find({ tag })`: `ship`, `vehicle`, `rover`, `character`, `humanoid`, `astronaut`, `enemy`, `mech`, `monster`, `monster-big`, `monster-blob`, `monster-flying`, `gun`, `gun-part`, `pickup`, `environment`, `planet`, `space`, `station`, `interior`, `nature`, `cave`, `dungeon`, `animation-library`, `animation-library-rootmotion`, `mannequin`, `animated`, `skybox`, `ui`, `crosshair`, `ui-sound`, `sfx`, `alias`.
- **animations:** clip names inside a model, so code can pick clips without loading the file first. **skinned:** the model has a skeleton.
- **Aliases:** ids that code in `src/` already asks for. Each is a copy of a real entry with `aliasOf` naming it. Change the mapping in the manifest if a better pick turns up.

| Alias | Points at |
| --- | --- |
| `gun.pistol` | `quaternius-sci-fi-modular-guns.guns.pistol_1` |
| `gun.rifle` | `quaternius-sci-fi-modular-guns.guns.ar_1` |
| `gun.shotgun` | `quaternius-sci-fi-modular-guns.guns.ar_3` |
| `gun.smg` | `quaternius-sci-fi-modular-guns.guns.smg_1` |
| `gun.sniper` | `quaternius-sci-fi-modular-guns.guns.sniper_1` |
| `gun.launcher` | `quaternius-sci-fi-modular-guns.guns.grenade_1` |
| `gunpart.barrel.long` | `quaternius-sci-fi-modular-guns.parts.barrel_sniper_1` |
| `gunpart.barrel.short` | `quaternius-sci-fi-modular-guns.parts.barrel_pistol_1` |
| `gunpart.stock` | `quaternius-sci-fi-modular-guns.parts.stock_ar_1` |
| `gunpart.scope` | `quaternius-sci-fi-modular-guns.parts.scope_1` |
| `gunpart.mag` | `quaternius-sci-fi-modular-guns.parts.magazine_ar` |
| `gunpart.core` | `quaternius-ultimate-space-kit.items.pickup_sphere` |
| `char.alien.a` | `quaternius-ultimate-monsters.big.alien` |
| `char.pirate` | `quaternius-ultimate-modular-characters.characters.punk` |
| `monster.beast` | `quaternius-ultimate-monsters.big.dino` |
| `monster.goon.small` | `quaternius-ultimate-monsters.blob.greenspikyblob` |
| `monster.goon.big` | `quaternius-ultimate-monsters.big.demon` |
| `monster.goon.flyer` | `quaternius-ultimate-monsters.flying.squidle` |
| `monster.boss.a` | `quaternius-ultimate-monsters.big.mushroomking` |
| `crosshair.dot` | `kenney-crosshair-pack.light.crosshair-000` |
| `crosshair.cross` | `kenney-crosshair-pack.light.crosshair-020` |
| `crosshair.circle` | `kenney-crosshair-pack.light.crosshair-087` |
| `crosshair.scope` | `kenney-crosshair-pack.light.crosshair-028` |
| `skybox.green` | `kenney-skyboxes-space.skybox-space-day` |
| `skybox.purple` | `kenney-skyboxes-space.skybox-space-nebula` |
| `skybox.red` | `kenney-skyboxes-space.skybox-space-galaxy` |

The Sci-Fi Modular Guns pack has no shotgun, so `gun.shotgun` uses an assault rifle, and there is no gun "core" part, so `gunpart.core` uses the Space Kit's glowing sphere pickup. The skybox pack has no green or red sky: all five are blue and purple, so planets should tint them.

## Answers the card asked for

- **Does the Quaternius Ultimate Space Kit have ships?** Yes. It has 4 spaceships (Spaceship_BarbaraTheBee, Spaceship_FernandoTheFlamingo, Spaceship_FinnTheFrog, Spaceship_RaeTheRedPanda) and 3 rovers, all tagged `vehicle`, with the spaceships also tagged `ship`. Kenney Space Kit adds 8 more craft (`craft_*`, also tagged `ship`).
- **Do the animation libraries' rigs match the modular characters?** No. The Universal Animation Library clips use an Unreal-style skeleton (`pelvis`, `spine_01`, `upperarm_l`, 65 bones). The Ultimate Modular Characters glTF files use Quaternius's own skeleton (`Hips`, `Torso`, `UpperArm.L`, 62 bones), so UAL clips won't bind to them by bone name. The pack's "Humanoid Rig" versions, which are built for UAL, only come as FBX and Blend, so they aren't here. Two ways forward for the player card: use the 24 clips already inside each modular character (Death, Gun_Shoot, HitRecieve, HitRecieve_2, Idle, Idle_Gun, Idle_Gun_Pointing, Idle_Gun_Shoot, Idle_Neutral, Idle_Sword, Interact, Kick_Left, Kick_Right, Punch_Left, Punch_Right, Roll, Run, Run_Back, Run_Left, Run_Right, Run_Shoot, Sword_Slash, Walk, Wave), or convert the Humanoid Rig FBX files to GLB in Blender on a later card. The UAL files include their own mannequin mesh, so the clips can also be used on that.
- **Are the modular characters split into parts?** Only in the FBX and Blend folders. The glTF versions are 11 whole characters, each with its skeleton and clips. `src/player/PlayerRig.ts` looks for the tag `character-part`; nothing has that tag, so the rig keeps its placeholder until the player card picks a character id.

## Packs

### On the planet

### Quaternius Sci-Fi Modular Guns

- **Folder:** `public/assets/third_party/quaternius-sci-fi-modular-guns/` (3.2 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://quaternius.com/packs/scifimodularguns.html
- **Files:** 78 model
- **Inside:** 20 assembled guns (AR_1, AR_2, AR_3, AR_4, AR_5, AR_6, Crossbow_1, Crossbow_2, Grenade, Grenade_1, Grenade_2, Grenade_3, Pistol_1, Pistol_2, Pistol_3, SMG_1, SMG_2, Sniper_1, Sniper_2, Sniper_3) and 58 separate parts: barrels, bodies, grips, stocks, magazines, scopes, sights and one accessory. No animations.

### Quaternius Ultimate Modular Characters

- **Folder:** `public/assets/third_party/quaternius-ultimate-modular-characters/` (19.6 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://quaternius.com/packs/ultimatemodularcharacters.html
- **Files:** 11 model
- **Inside:** 11 rigged, animated characters: Adventurer, Beach, Casual_2, Casual_Hoodie, Farmer, King, Punk, Spacesuit, Suit, Swat, Worker. Each has these clips: Death, Gun_Shoot, HitRecieve, HitRecieve_2, Idle, Idle_Gun, Idle_Gun_Pointing, Idle_Gun_Shoot, Idle_Neutral, Idle_Sword, Interact, Kick_Left, Kick_Right, Punch_Left, Punch_Right, Roll, Run, Run_Back, Run_Left, Run_Right, Run_Shoot, Sword_Slash, Walk, Wave.

### Quaternius Animated Mech Pack

- **Folder:** `public/assets/third_party/quaternius-animated-mech/` (55.4 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://quaternius.com/packs/animatedmech.html
- **Files:** 8 model, 20 texture
- **Inside:** 4 rigged, animated mechs (George, Leela, Mike, Stan), each in a flat-color version (`flat/`) and a textured version (`textured/`), plus 4 base textures and 16 color variations in `textured/textures/`. Clips: Dance, Death, Hello, HitRecieve_1, HitRecieve_2, Idle, Jump, Kick, No, Pickup, Punch, Run, Run_Holding, Run_Tall, Shoot, SwordSlash, Walk, Walk_Holding, Walk_Tall, Yes.

### Quaternius Ultimate Monsters

- **Folder:** `public/assets/third_party/quaternius-ultimate-monsters/` (17.4 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://quaternius.com/packs/ultimatemonsters.html
- **Files:** 50 model
- **Inside:** 50 rigged, animated monsters in three groups.
  - **Big (16):** Alien, Birb, BlueDemon, Bunny, Cactoro, Demon, Dino, Fish, Frog, Monkroose, MushroomKing, Ninja, Orc, Orc_Skull, Tribal, Yeti.
  - **Blob (17):** Alien, Birb, Cactoro, Cat, Chicken, Dog, Fish, GreenBlob, GreenSpikyBlob, Mushnub, Mushnub_Evolved, Ninja, Orc, Pigeon, PinkBlob, Wizard, Yeti.
  - **Flying (17):** Alpaking, Alpaking_Evolved, Armabee, Armabee_Evolved, Demon, Dragon, Dragon_Evolved, Ghost, Ghost_Skull, Glub, Glub_Evolved, Goleling, Goleling_Evolved, Hywirl, Pigeon, Squidle, Tribal.

### Quaternius Universal Animation Library

- **Folder:** `public/assets/third_party/quaternius-universal-animation-library/` (15.2 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://quaternius.com/packs/universalanimationlibrary.html
- **Files:** 2 model
- **Inside:** `UAL1_Standard.glb` (root motion off, tagged `animation-library`) and `UAL1_Standard_RM.glb` (root motion baked in, tagged `animation-library-rootmotion`), each with a mannequin mesh and 43 clips: A_TPose, Crouch_Fwd_Loop, Crouch_Idle_Loop, Dance_Loop, Death01, Driving_Loop, Fixing_Kneeling, Hit_Chest, Hit_Head, Idle_Loop, Idle_Talking_Loop, Idle_Torch_Loop, Interact, Jog_Fwd_Loop, Jump_Land, Jump_Loop, Jump_Start, PickUp_Table, Pistol_Aim_Down, Pistol_Aim_Neutral, Pistol_Aim_Up, Pistol_Idle_Loop, Pistol_Reload, Pistol_Shoot, Punch_Cross, Punch_Jab, Push_Loop, Roll, Sitting_Enter, Sitting_Exit, Sitting_Idle_Loop, Sitting_Talking_Loop, Spell_Simple_Enter, Spell_Simple_Exit, Spell_Simple_Idle_Loop, Spell_Simple_Shoot, Sprint_Loop, Swim_Fwd_Loop, Swim_Idle_Loop, Sword_Attack, Sword_Idle, Walk_Formal_Loop, Walk_Loop.

### Quaternius Universal Animation Library 2

- **Folder:** `public/assets/third_party/quaternius-universal-animation-library-2/` (17.6 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://quaternius.com/packs/universalanimationlibrary2.html
- **Files:** 3 model
- **Inside:** `UAL2_Standard.glb` and `UAL2_Standard_RM.glb` on the same skeleton as UAL 1, with 43 clips: A_TPose, Chest_Open, ClimbUp_1m, Consume, Farm_Harvest, Farm_PlantSeed, Farm_Watering, Hit_Knockback, Idle_FoldArms_Loop, Idle_Lantern_Loop, Idle_No_Loop, Idle_Rail_Call, Idle_Rail_Loop, Idle_Shield_Break, Idle_Shield_Loop, Idle_TalkingPhone_Loop, LayToIdle, Melee_Hook, Melee_Hook_Rec, NinjaJump_Idle_Loop, NinjaJump_Land, NinjaJump_Start, OverhandThrow, Shield_Dash, Shield_OneShot, Slide_Exit, Slide_Loop, Slide_Start, Sword_Block, Sword_Dash, Sword_Heavy_Combo, Sword_Regular_A, Sword_Regular_A_Rec, Sword_Regular_B, Sword_Regular_B_Rec, Sword_Regular_C, Sword_Regular_Combo, TreeChopping_Loop, Walk_Carry_Loop, Yes, Zombie_Idle_Loop, Zombie_Scratch, Zombie_Walk_Fwd_Loop. Also a female mannequin mesh (`female_mannequin/Mannequin_F.glb`, no clips).

### Kenney Nature Kit

- **Folder:** `public/assets/third_party/kenney-nature-kit/` (3.0 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/nature-kit
- **Files:** 329 model
- **Inside:** tree (61), cliff (56), rock (30), stone (30), ground (29), crops (17), bridge (16), fence (12), flower (9), plant (8), path (7), stump (7), mushroom (6), statue (6), campfire (4), crop (4), grass (4), log (4), tent (4), platform (3), bed (2), cactus (2), canoe (2), lily (2), pot (2), hanging (1), sign (1).

### Kenney Modular Cave Kit

- **Folder:** `public/assets/third_party/kenney-modular-cave-kit/` (6.3 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/modular-cave-kit
- **Files:** 40 model, 1 texture
- **Inside:** cave rooms, corridors, gates, stairs and a ladder, plus 15 template pieces: template (15), corridor (11), room (7), gate (4), stairs (2), ladder (1). Models share `models/Textures/colormap.png`.

### Kenney Modular Dungeon Kit

- **Folder:** `public/assets/third_party/kenney-modular-dungeon-kit/` (7.4 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/modular-dungeon-kit
- **Files:** 39 model, 1 texture
- **Inside:** dungeon rooms, corridors, gates and stairs, plus template pieces: template (15), corridor (11), room (7), gate (4), stairs (2). The cave, dungeon and modular space kits use the same piece layout, so a room generator can swap themes. Models share `models/Textures/colormap.png`.

### Kenney Space Kit

- **Folder:** `public/assets/third_party/kenney-space-kit/` (2.0 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/space-kit
- **Files:** 153 model
- **Inside:** pipe (18), corridor (14), terrain (14), platform (13), monorail (12), rocket (10), craft (8), hangar (7), desk (6), machine (6), rock (6), rail (4), structure (4), meteor (3), satelliteDish (3), stairs (3), barrels (2), chimney (2), gate (2), rocks (2), supports (2), turret (2), weapon (2), alien (1), astronautA (1), astronautB (1), barrel (1), bones (1), crater (1), craterLarge (1), rover (1).

### Kenney Space Station Kit

- **Folder:** `public/assets/third_party/kenney-space-station-kit/` (1.0 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/space-station-kit
- **Files:** 97 model, 1 texture
- **Inside:** wall (21), stairs (13), floor (7), pipe (7), table (7), balcony (6), chair (6), door (6), container (5), bed (4), computer (4), structure (4), display (2), rail (2), skip (2), rocks (1). Models share `models/Textures/colormap.png`.

### Kenney Modular Space Kit

- **Folder:** `public/assets/third_party/kenney-modular-space-kit/` (8.1 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/modular-space-kit
- **Files:** 40 model, 1 texture
- **Inside:** sci-fi interior rooms, corridors, gates, stairs and cables: template (15), corridor (11), room (7), gate (4), stairs (2), cables (1). Models share `models/Textures/colormap.png`.

### In between planets

### Quaternius Ultimate Space Kit

- **Folder:** `public/assets/third_party/quaternius-ultimate-space-kit/` (12.5 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://quaternius.com/packs/ultimatespacekit.html
- **Files:** 92 model
- **Inside:**
  - **Vehicles (7):** Rover_1, Rover_2, Rover_Round, Spaceship_BarbaraTheBee, Spaceship_FernandoTheFlamingo, Spaceship_FinnTheFrog, Spaceship_RaeTheRedPanda.
  - **Characters (12, rigged and animated):** Astronaut_BarbaraTheBee, Astronaut_FernandoTheFlamingo, Astronaut_FinnTheFrog, Astronaut_RaeTheRedPanda, Enemy_ExtraSmall, Enemy_Flying, Enemy_Large, Enemy_Small, Mech_BarbaraTheBee, Mech_FernandoTheFlamingo, Mech_FinnTheFrog, Mech_RaeTheRedPanda.
  - **Pickups (7):** Pickup_Bullets, Pickup_Crate, Pickup_Health, Pickup_Jar, Pickup_KeyCard, Pickup_Sphere, Pickup_Thunder.
  - **Environment (66):** Base_Large, Building_L, Bush (3), Connector, GeodesicDome, Grass (3), House_Cylinder, House_Long, House_Open, House_OpenBack, House_Single, House_Single_Support, MetalSupport, Planet (11), Plant (3), Ramp, Rock (4), Rock_Large (3), Roof_Antenna, Roof_Opening, Roof_Radar, Roof_VentL, Roof_VentR, SolarPanel_Ground, SolarPanel_Roof, SolarPanel_Structure, Stairs, Tree_Blob (3), Tree_Floating (3), Tree_Lava (3), Tree_Light (2), Tree_Spikes (2), Tree_Spiral (3), Tree_Swirl (2).

### UI and audio

### Kenney Space Skyboxes

- **Folder:** `public/assets/third_party/kenney-skyboxes-space/` (7.7 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/skyboxes-space
- **Files:** 5 skybox
- **Inside:** 5 equirectangular 4096×2048 skies: band, dark, day, galaxy and nebula. Load with `assets.loadTexture(id)` and set `mapping = THREE.EquirectangularReflectionMapping`.

### Kenney UI Pack Sci-Fi

- **Folder:** `public/assets/third_party/kenney-ui-pack-sci-fi/` (0.4 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/ui-pack-sci-fi
- **Files:** 740 ui, 2 font
- **Inside:** panels, buttons, bars and icons in blue, green, grey, red and yellow plus extras, each at normal and double size (`png/<color>/Default|Double/`), and 2 fonts (`font/`).

### Kenney Crosshair Pack

- **Folder:** `public/assets/third_party/kenney-crosshair-pack/` (2.6 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/crosshair-pack
- **Files:** 1600 crosshair, 8 texture
- **Inside:** 200 crosshairs in dark, light, glow and outline styles, each at normal and double size (`png/<style>/` and `png/<style>2x/`), plus tilesheets.

### Kenney Interface Sounds

- **Folder:** `public/assets/third_party/kenney-interface-sounds/` (1.0 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/interface-sounds
- **Files:** 100 audio
- **Inside:** UI sounds (tagged `ui-sound`): back, bong, click, close, confirmation, drop, error, glass, glitch, maximize, minimize, open, pluck, question, scratch, scroll, select, switch, tick, toggle.

### Kenney UI Audio

- **Folder:** `public/assets/third_party/kenney-ui-audio/` (0.3 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/ui-audio
- **Files:** 51 audio
- **Inside:** UI sounds (tagged `ui-sound`): click, mouseclick, mouserelease, rollover, switch.

### Kenney Sci-fi Sounds

- **Folder:** `public/assets/third_party/kenney-sci-fi-sounds/` (6.0 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://kenney.nl/assets/sci-fi-sounds
- **Files:** 73 audio
- **Inside:** sound effects (tagged `sfx`): computer noise, doors, engines, explosions, force field, metal impacts, lasers, slime, thrusters.

### 60 CC0 Sci-Fi SFX (rubberduck, OpenGameArt)

- **Folder:** `public/assets/third_party/opengameart-60-cc0-sci-fi-sfx/` (9.3 MB)
- **License:** CC0 1.0 (public domain), `License.txt` in the folder
- **Source:** https://opengameart.org/content/60-cc0-sci-fi-sfx
- **Files:** 60 audio
- **Inside:** 60 sound effects (`sfx_01a` to `sfx_22b`, tagged `sfx`): lasers, beeps, warps and terminal sounds. The download had no license file, so `License.txt` records the CC0 license from the pack's page.

## How these files were made

The source was one zip of the official pack downloads, supplied by Anay on Jan 1, 2027. `public/assets/tools/import_assets.py` rebuilt everything from it:

```sh
python3 -I public/assets/tools/import_assets.py "<unzipped>/Space Game Assets" public/assets
```

It copies the web-ready files, writes `manifest.json` (ids, tags, clip names and the alias table live in the script), and replaces `third_party/` each time it runs. Regenerate this file with `public/assets/tools/assets_md.py` afterwards.

Models that came as `.gltf` with embedded data were repacked into `.glb` without changing their contents, and every repacked file passes the Khronos glTF validator with no errors. Kenney's own `.glb` files were copied unchanged; the validator flags the Nature Kit and Space Kit ones for a node-hierarchy quirk (`SCENE_NON_ROOT_NODE`) that three.js loads without trouble.
