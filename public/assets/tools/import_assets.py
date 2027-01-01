"""Build public/assets/third_party/ and manifest.json from the extracted Space Game Assets zip.
Usage: python3 -I import_assets.py <extracted 'Space Game Assets' dir> <repo public/assets dir>"""
import base64, json, os, re, shutil, struct, sys

SRC, DST = sys.argv[1], sys.argv[2]
TP = os.path.join(DST, 'third_party')

def slug(s):
    s = s.replace('(2\u20a7)', '2x').replace('(2×)', '2x')
    s = re.sub(r'[^A-Za-z0-9._-]+', '_', s).strip('_')
    return s

def read_json(path):
    b = open(path, 'rb').read()
    if b[:4] == b'glTF':
        l = struct.unpack('<I', b[12:16])[0]
        return json.loads(b[20:20 + l])
    return json.loads(b)

def gltf_to_glb(src, dst):
    j = json.load(open(src, encoding='utf-8'))
    bufs = j.get('buffers', [])
    blobs = []
    for b in bufs:
        uri = b.get('uri', '')
        if not uri.startswith('data:'):
            raise ValueError('external buffer ' + uri)
        blobs.append(base64.b64decode(uri.split(',', 1)[1]))
    for im in j.get('images', []):
        if 'uri' in im and not im['uri'].startswith('data:'):
            raise ValueError('external image ' + im['uri'])
    offsets, binb = [], bytearray()
    for data in blobs:
        while len(binb) % 4: binb.append(0)
        offsets.append(len(binb)); binb += data
    # move data-uri images into the binary chunk too
    views = j.setdefault('bufferViews', [])
    for bv in views:
        bv['byteOffset'] = bv.get('byteOffset', 0) + offsets[bv['buffer']]
        bv['buffer'] = 0
    for im in j.get('images', []):
        if 'uri' in im:
            head, data = im.pop('uri').split(',', 1)
            data = base64.b64decode(data)
            while len(binb) % 4: binb.append(0)
            views.append({'buffer': 0, 'byteOffset': len(binb), 'byteLength': len(data)})
            binb += data
            im['bufferView'] = len(views) - 1
            im['mimeType'] = head[5:].split(';')[0]
    while len(binb) % 4: binb.append(0)
    if binb:
        j['buffers'] = [{'byteLength': len(binb)}]
    else:
        j.pop('buffers', None)
    js = json.dumps(j, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    total = 12 + 8 + len(js) + (8 + len(binb) if binb else 0)
    with open(dst, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        if binb:
            f.write(struct.pack('<II', len(binb), 0x004E4942)); f.write(binb)

# pack: (slug, source dir, display name, source url, [(src subdir, dst subdir, kind)], license files)
PACKS = [
 ('ultimatespacekit', 'In between planets/Quaternius - Ultimate Space Kit', 'Quaternius Ultimate Space Kit', 'https://quaternius.com/packs/ultimatespacekit.html',
   [('Vehicles/GLTF', 'vehicles', 'model'), ('Characters/GLTF', 'characters', 'model'), ('Items/GLTF', 'items', 'model'), ('Environment/GLTF', 'environment', 'model')]),
 ('space-kit', 'On the planet/Kenney - Space Kit', 'Kenney Space Kit', 'https://kenney.nl/assets/space-kit', [('Models/GLTF format', 'models', 'model')]),
 ('space-station-kit', 'On the planet/Kenney - Space Station Kit', 'Kenney Space Station Kit', 'https://kenney.nl/assets/space-station-kit', [('Models/GLB format', 'models', 'model')]),
 ('modular-space-kit', 'On the planet/Kenney - Modular Space Kit', 'Kenney Modular Space Kit', 'https://kenney.nl/assets/modular-space-kit', [('Models/GLB format', 'models', 'model')]),
 ('nature-kit', 'On the planet/Kenney - Nature Kit', 'Kenney Nature Kit', 'https://kenney.nl/assets/nature-kit', [('Models/GLTF format', 'models', 'model')]),
 ('modular-cave-kit', 'On the planet/Kenney - Modular Cave Kit', 'Kenney Modular Cave Kit', 'https://kenney.nl/assets/modular-cave-kit', [('Models/GLB format', 'models', 'model')]),
 ('modular-dungeon-kit', 'On the planet/Kenney - Modular Dungeon Kit', 'Kenney Modular Dungeon Kit', 'https://kenney.nl/assets/modular-dungeon-kit', [('Models/GLB format', 'models', 'model')]),
 ('scifimodularguns', 'On the planet/Quaternius - Modular Sci-Fi Guns', 'Quaternius Sci-Fi Modular Guns', 'https://quaternius.com/packs/scifimodularguns.html', [('Guns/glTF', 'guns', 'model'), ('Modular Parts/glTF', 'parts', 'model')]),
 ('ultimatemodularcharacters', 'On the planet/Quaternius - Ultimate Modular Characters', 'Quaternius Ultimate Modular Characters', 'https://quaternius.com/packs/ultimatemodularcharacters.html', [('Individual Characters/glTF', 'characters', 'model')]),
 ('animatedmech', 'On the planet/Quaternius - Animated Mech', 'Quaternius Animated Mech Pack', 'https://quaternius.com/packs/animatedmech.html', [('Flat Colors/glTF', 'flat', 'model'), ('Textured/glTF', 'textured', 'model'), ('Textured/Textures', 'textured/textures', 'texture')]),
 ('ultimatemonsters', 'On the planet/Quaternius - Ultimate Monsters', 'Quaternius Ultimate Monsters', 'https://quaternius.com/packs/ultimatemonsters.html', [('Big/glTF', 'big', 'model'), ('Blob/glTF', 'blob', 'model'), ('Flying/glTF', 'flying', 'model')]),
 ('universalanimationlibrary', 'On the planet/Quaternius - Universal Animation Library', 'Quaternius Universal Animation Library', 'https://quaternius.com/packs/universalanimationlibrary.html', [('Unreal-Godot', '', 'model')]),
 ('universalanimationlibrary2', 'On the planet/Quaternius - Universal Animation Library 2', 'Quaternius Universal Animation Library 2', 'https://quaternius.com/packs/universalanimationlibrary2.html', [('Unreal-Godot', '', 'model'), ('Female Mannequin/Unreal-Godot', 'female_mannequin', 'model')]),
 ('skyboxes-space', 'UI and Audio/Kenney - Skyboxes Space', 'Kenney Space Skyboxes', 'https://kenney.nl/assets/skyboxes-space', [('Skyboxes', 'skyboxes', 'skybox')]),
 ('ui-pack-sci-fi', 'UI and Audio/Kenney - UI Pack Sci-Fi', 'Kenney UI Pack Sci-Fi', 'https://kenney.nl/assets/ui-pack-sci-fi', [('PNG', 'png', 'ui'), ('Font', 'font', 'font')]),
 ('crosshair-pack', 'UI and Audio/Kenney - Crosshair Pack', 'Kenney Crosshair Pack', 'https://kenney.nl/assets/crosshair-pack', [('PNG', 'png', 'crosshair'), ('Tilesheets', 'tilesheets', 'texture')]),
 ('interface-sounds', 'UI and Audio/Kenney - Interface Sounds', 'Kenney Interface Sounds', 'https://kenney.nl/assets/interface-sounds', [('Audio', 'audio', 'audio')]),
 ('ui-audio', 'UI and Audio/Kenney - UI Audio', 'Kenney UI Audio', 'https://kenney.nl/assets/ui-audio', [('Audio', 'audio', 'audio')]),
 ('sci-fi-sounds', 'UI and Audio/Kenney - Sci-Fi Sounds', 'Kenney Sci-fi Sounds', 'https://kenney.nl/assets/sci-fi-sounds', [('Audio', 'audio', 'audio')]),
 ('opengameart-60-cc0-sci-fi-sfx', 'UI and Audio/OpenGameArt - 60 CC0 Sci-Fi SFX', '60 CC0 Sci-Fi SFX (rubberduck, OpenGameArt)', 'https://opengameart.org/content/60-cc0-sci-fi-sfx', [('', 'audio', 'audio')]),
]
RENAME = {'ultimatespacekit': 'quaternius-ultimate-space-kit', 'scifimodularguns': 'quaternius-sci-fi-modular-guns',
 'ultimatemodularcharacters': 'quaternius-ultimate-modular-characters', 'animatedmech': 'quaternius-animated-mech',
 'ultimatemonsters': 'quaternius-ultimate-monsters', 'universalanimationlibrary': 'quaternius-universal-animation-library',
 'universalanimationlibrary2': 'quaternius-universal-animation-library-2', 'opengameart-60-cc0-sci-fi-sfx': 'opengameart-60-cc0-sci-fi-sfx'}
def out_slug(p): return RENAME.get(p, 'kenney-' + p)
KEEP = {'model': ('.glb', '.gltf'), 'texture': ('.png',), 'skybox': ('.png',), 'ui': ('.png',), 'crosshair': ('.png',), 'font': ('.ttf',), 'audio': ('.ogg', '.wav')}

def tags_for(pack, sub, stem, kind, info):
    t = []
    s = stem.lower()
    if kind == 'model':
        if info.get('anims'): t.append('animated')
        if pack == 'ultimatespacekit':
            t.append({'vehicles': 'vehicle', 'characters': 'character', 'items': 'pickup', 'environment': 'environment'}[sub])
            if s.startswith('spaceship'): t.append('ship')
            if s.startswith('rover'): t.append('rover')
            if s.startswith('enemy'): t.append('enemy')
            if s.startswith('mech'): t.append('mech')
            if s.startswith('astronaut'): t.append('astronaut')
            if s.startswith('planet'): t.append('planet')
        elif pack == 'space-kit':
            t.append('space')
            if s.startswith('craft'): t.append('ship')
        elif pack == 'space-station-kit': t.append('station')
        elif pack == 'modular-space-kit': t.append('interior')
        elif pack == 'nature-kit': t.append('nature')
        elif pack == 'modular-cave-kit': t.append('cave')
        elif pack == 'modular-dungeon-kit': t.append('dungeon')
        elif pack == 'scifimodularguns': t.append('gun' if sub == 'guns' else 'gun-part')
        elif pack == 'ultimatemodularcharacters': t += ['character', 'humanoid']
        elif pack == 'animatedmech': t += ['mech', 'mech-' + sub]
        elif pack == 'ultimatemonsters': t += ['monster', 'monster-' + sub]
        elif pack.startswith('universalanimationlibrary'):
            if sub == 'female_mannequin': t.append('mannequin')
            elif s.endswith('_rm'): t.append('animation-library-rootmotion')
            else: t.append('animation-library')
    elif kind == 'audio':
        t.append('ui-sound' if pack in ('interface-sounds', 'ui-audio') else 'sfx')
    elif kind == 'crosshair':
        t.append('crosshair'); t.append('crosshair-' + sub.split('/')[-1].lower())
    elif kind == 'ui': t.append('ui')
    elif kind == 'skybox': t.append('skybox')
    return t

if os.path.exists(TP): shutil.rmtree(TP)
os.makedirs(TP)
assets, packs = {}, {}
used = set()
def add_id(base, entry):
    i, n = base, 2
    while i in used: i = f'{base}_{n}'; n += 1
    used.add(i); assets[i] = entry; return i

for pslug, psrc, pname, url, subs in PACKS:
    proot = os.path.join(SRC, psrc)
    oslug = out_slug(pslug)
    pdst = os.path.join(TP, oslug)
    os.makedirs(pdst)
    lic = None
    for f in ('License.txt', 'LICENSE.txt', 'license.txt'):
        if os.path.exists(os.path.join(proot, f)):
            shutil.copy(os.path.join(proot, f), os.path.join(pdst, 'License.txt')); lic = 'License.txt'
    if pslug.startswith('universalanimationlibrary'):
        shutil.copy(os.path.join(proot, 'README.txt'), os.path.join(pdst, 'README.txt'))
    if not lic:
        open(os.path.join(pdst, 'License.txt'), 'w').write(
            f'{pname}\nSource: {url}\nLicense: CC0 1.0 Universal (public domain dedication), as listed on the source page.\n'
            'https://creativecommons.org/publicdomain/zero/1.0/\n')
    count = {}
    for ssub, dsub, kind in subs:
        sdir = os.path.join(proot, ssub)
        for dp, dn, fn in os.walk(sdir):
            dn.sort()
            rel = os.path.relpath(dp, sdir)
            if ssub == 'Modular Parts/glTF' and rel != '.': continue
            for f in sorted(fn):
                ext = os.path.splitext(f)[1].lower()
                if ext not in KEEP[kind]: continue
                if ssub == 'Modular Parts/glTF' and f == 'Barrel_AR_1.glb': continue  # duplicate of Barrel_AR_1.gltf
                stem = os.path.splitext(f)[0]
                reldirs = [slug(x) for x in rel.split(os.sep) if x != '.']
                out_rel = '/'.join([x for x in [dsub] + reldirs if x])
                out_dir = os.path.join(pdst, *out_rel.split('/')) if out_rel else pdst
                os.makedirs(out_dir, exist_ok=True)
                sp = os.path.join(dp, f)
                if ext == '.gltf':
                    out_name = slug(stem) + '.glb'; gltf_to_glb(sp, os.path.join(out_dir, out_name))
                else:
                    out_name = slug(stem) + ext; shutil.copy(sp, os.path.join(out_dir, out_name))
                path = '/'.join(['assets/third_party', oslug] + ([out_rel] if out_rel else []) + [out_name])
                info = {}
                if kind == 'model':
                    j = read_json(os.path.join(out_dir, out_name))
                    info['anims'] = [a.get('name') for a in j.get('animations', [])]
                    info['skinned'] = bool(j.get('skins'))
                e = {'path': path, 'type': 'model' if kind == 'model' else kind, 'pack': oslug, 'license': 'CC0-1.0'}
                tg = tags_for(pslug, out_rel.split('/')[0] if kind != 'crosshair' else out_rel, stem, kind, info)
                if tg: e['tags'] = tg
                if info.get('anims'): e['animations'] = info['anims']
                if info.get('skinned'): e['skinned'] = True
                idparts = [oslug] + [x.lower() for x in out_rel.split('/') if x and x not in ('models', 'audio', 'png', 'skyboxes')] + [slug(stem).lower()]
                add_id('.'.join(idparts), e)
                count[e['type']] = count.get(e['type'], 0) + 1
    # Kenney GLBs reference Textures/colormap.png next to them
    tex = os.path.join(proot, 'Models/GLB format/Textures')
    if os.path.isdir(tex):
        os.makedirs(os.path.join(pdst, 'models', 'Textures'), exist_ok=True)
        for f in os.listdir(tex):
            if f.lower().endswith('.png'):
                shutil.copy(os.path.join(tex, f), os.path.join(pdst, 'models', 'Textures', f))
                count['texture'] = count.get('texture', 0) + 1
    packs[oslug] = {'name': pname, 'source': url, 'license': 'CC0-1.0', 'folder': f'assets/third_party/{oslug}/', 'counts': count}

# Aliases for ids that src/ already asks for. Each alias is a full entry pointing at a pack file.
ALIASES = {
 'gun.pistol': 'scifimodularguns.guns.pistol_1', 'gun.rifle': 'scifimodularguns.guns.ar_1', 'gun.shotgun': 'scifimodularguns.guns.ar_3',
 'gun.smg': 'scifimodularguns.guns.smg_1', 'gun.sniper': 'scifimodularguns.guns.sniper_1', 'gun.launcher': 'scifimodularguns.guns.grenade_1',
 'gunpart.barrel.long': 'scifimodularguns.parts.barrel_sniper_1', 'gunpart.barrel.short': 'scifimodularguns.parts.barrel_pistol_1',
 'gunpart.stock': 'scifimodularguns.parts.stock_ar_1', 'gunpart.scope': 'scifimodularguns.parts.scope_1', 'gunpart.mag': 'scifimodularguns.parts.magazine_ar',
 'gunpart.core': 'ultimatespacekit.items.pickup_sphere',
 'char.alien.a': 'ultimatemonsters.big.alien', 'char.pirate': 'ultimatemodularcharacters.characters.punk',
 'monster.beast': 'ultimatemonsters.big.dino', 'monster.goon.small': 'ultimatemonsters.blob.greenspikyblob', 'monster.goon.big': 'ultimatemonsters.big.demon',
 'monster.goon.flyer': 'ultimatemonsters.flying.squidle', 'monster.boss.a': 'ultimatemonsters.big.mushroomking',
 'crosshair.dot': 'crosshair-pack.light.crosshair-000', 'crosshair.cross': 'crosshair-pack.light.crosshair-020',
 'crosshair.circle': 'crosshair-pack.light.crosshair-087', 'crosshair.scope': 'crosshair-pack.light.crosshair-028',
 'skybox.green': 'skyboxes-space.skybox-space-day', 'skybox.purple': 'skyboxes-space.skybox-space-nebula', 'skybox.red': 'skyboxes-space.skybox-space-galaxy',
}
alias_out = {}
for a, target in ALIASES.items():
    p0, rest = target.split('.', 1); target = out_slug(p0) + '.' + rest
    if target not in assets: raise SystemExit('missing alias target ' + target)
    e = dict(assets[target]); e['aliasOf'] = target
    e['tags'] = [t for t in e.get('tags', []) if t not in ('ship', 'ui-sound', 'animation-library', 'character-part')] + ['alias']
    alias_out[a] = e
manifest = {'version': 1, 'generatedBy': 'W1 asset import (see ASSETS.md)', 'packs': packs, 'assets': {**assets, **alias_out}}
json.dump(manifest, open(os.path.join(DST, 'manifest.json'), 'w'), indent=1)
print(len(assets), 'assets,', len(alias_out), 'aliases')
for k, v in packs.items(): print(k, v['counts'])
