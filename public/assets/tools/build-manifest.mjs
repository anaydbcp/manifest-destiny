#!/usr/bin/env node
// Builds public/assets/manifest.json from the packs in public/assets/third_party/<pack>/.
// Run from the repo root:  node public/assets/tools/build-manifest.mjs
// Ids are "<pack>/<relative path without extension>", lower-case. Tags tell code what each file is.
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, extname, sep } from 'node:path';

const ROOT = 'public/assets/third_party';
const KEEP = { '.glb': 'model', '.gltf': 'model', '.png': 'texture', '.jpg': 'texture', '.ogg': 'audio', '.wav': 'audio', '.mp3': 'audio' };

/** Pack folder -> tags for every file in it, plus per-file rules. */
const PACK_TAGS = {
  'quaternius-ultimate-modular-characters': ['character-part'],
  'quaternius-universal-animation-library': ['animation-library'],
  'quaternius-universal-animation-library-2': ['animation-library'],
  'quaternius-sci-fi-modular-guns': ['gun'],
  'quaternius-animated-mech': ['mech'],
  'quaternius-ultimate-monsters': ['monster'],
  'quaternius-ultimate-space-kit': ['space'],
  'kenney-space-kit': ['space'],
  'kenney-space-station-kit': ['station'],
  'kenney-modular-space-kit': ['station'],
  'kenney-nature-kit': ['nature'],
  'kenney-modular-cave-kit': ['cave'],
  'kenney-modular-dungeon-kit': ['dungeon'],
  'kenney-skyboxes-space': ['skybox'],
  'kenney-ui-pack-sci-fi': ['ui'],
  'kenney-crosshair-pack': ['crosshair'],
  'kenney-interface-sounds': ['ui-sound'],
  'kenney-ui-audio': ['ui-sound'],
  'kenney-sci-fi-sounds': ['sfx'],
  'rubberduck-60-cc0-sci-fi-sfx': ['sfx'],
};
const FILE_RULES = [
  [/(ship|craft|fighter|spaceship)/, 'ship'],
  [/(asteroid|rock|meteor)/, 'asteroid'],
  [/(tree|pine|palm|bush|plant|flower|grass)/, 'foliage'],
  [/(wall|floor|corner|door|stairs|column)/, 'tile'],
];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const assets = {};
let packs = [];
try { packs = readdirSync(ROOT).filter((p) => statSync(join(ROOT, p)).isDirectory()); } catch { /* no packs yet */ }
for (const pack of packs) {
  for (const file of walk(join(ROOT, pack))) {
    const ext = extname(file).toLowerCase();
    const type = KEEP[ext];
    if (!type) continue;
    const rel = relative(join(ROOT, pack), file).split(sep).join('/');
    const id = `${pack}/${rel.slice(0, -ext.length)}`.toLowerCase().replace(/\s+/g, '-');
    const tags = [...(PACK_TAGS[pack] ?? [])];
    const lower = rel.toLowerCase();
    for (const [re, tag] of FILE_RULES) if (re.test(lower) && !tags.includes(tag)) tags.push(tag);
    if (type === 'audio' && !tags.includes('ui-sound') && !tags.includes('sfx')) tags.push('sfx');
    assets[id] = { path: `assets/third_party/${pack}/${rel}`, type, pack, license: 'CC0', tags };
  }
}
writeFileSync('public/assets/manifest.json', JSON.stringify({ generated: new Date().toISOString(), packs, assets }, null, 1) + '\n');
console.log(`manifest.json: ${Object.keys(assets).length} assets from ${packs.length} packs`);
