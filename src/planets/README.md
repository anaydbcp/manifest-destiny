# src/planets — procedural planets: Thessa, Obrun, Kessrel

Dev scene: `?scene=planet&planet=thessa&seed=42` (or `obrun`, `kessrel`). You land on the hub pad. E on a beacon turns it on, 1–9 fast travels to beacons that are on, N rerolls the seed. Going down respawns you at the nearest beacon.

- `generateLayout(planetDef, seed)` is deterministic, so every machine builds the same planet from `(planetId, seed)`. It gives a heightmap (flattened 26 m hub at the origin) and slots: `hub`, `village` (npcs/ fills), `poi` (tagged wreck, ruin, relay, camp, shrine, crater), `dungeon` entrances (dungeons/ fills), `bossArena` (a handmade scene goes here), `puzzle` (puzzles/), `resource` nodes (tagged with a material id) and `beacon`s. Counts come from `PlanetDef.seedRules`. `sampleHeight(layout, x, z)` matches the mesh and collider.
- Profiles by `PlanetDef.type`: **Thessa** rolling verdant hills with forest and toxic swamps; **Obrun** ridged cavern floor, rock spires, darkness (short fog, dim light) and cave-ins; **Kessrel** terraced foundry with heat vents (pulsing) and live wires.
- `buildPlanet(layout, def, world, scene)`: flat-shaded toon terrain with vertex colors from the palette, instanced props, slot markers, hazard decals, sky/fog/sun from the palette, and a Rapier trimesh collider plus prop/hut/beacon colliders. It swaps in kit models from `def.kits` packs once the asset manifest has them.
- `Planet(planetId, seed, world, scene)`: runtime. `actors` (id, health, position, teleport) take hazard damage in `update(dt)` (host). `activateBeacon`, `nearestBeacon(p)` (respawn), `fastTravel(actor, beaconId)`, `slots(kind)`, `heightAt`, `spawnPoint(i)`. Sets world gravity from the def. `getState()` / `setState()` (`{ planetId, seed, beacons }`) is the save hook.

Events: `planets:loaded`, `planets:hazard`, `planets:caveIn`, `planets:beaconActivated`, `planets:fastTravel`.
