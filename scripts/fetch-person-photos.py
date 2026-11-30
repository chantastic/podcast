#!/usr/bin/env python3
"""Fetch a photo for every person in data/<show>/entities.json from their own linked profiles, never by search:
  1. GitHub (the person's linked github.com/<login>): the account's avatar, unless it is a generated identicon
     or the account is an organisation. Hotlinked (img = avatars.githubusercontent.com/u/<id>, which follows
     the account, not the login), not copied;
  2. else their linked X account via unavatar.io/x/<handle> (fallback=false, so a missing avatar is a 404,
     not a placeholder). Copied: img = R2 key <show>/people/<slug>.jpg (upload <out>/400/<slug>.jpg there).
No reliable source -> no photo. Writes <out>/400/<slug>.jpg for every photo (400x400 JPEG, center-cropped; the
GitHub ones only for the contact sheet) and <out>/manifest.json with the source of each, plus flags for a human
to check (name mismatch, org, ...).
usage: fetch-person-photos.py <show> <out-dir>"""
import json, sys, os, io, re, subprocess, hashlib, unicodedata, urllib.request
from PIL import Image

show, out = sys.argv[1], sys.argv[2]
ent = json.load(open(f'data/{show}/entities.json'))
os.makedirs(f'{out}/raw', exist_ok=True); os.makedirs(f'{out}/400', exist_ok=True)
UA = {'User-Agent': 'chantastic.fm podcast-host (person photos)'}

def get(url):
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.headers.get('content-type', ''), r.read(), r.geturl()
    except urllib.error.HTTPError as e:
        return e.code, '', b'', url

def gh_user(login):
    r = subprocess.run(['gh', 'api', f'users/{login}'], capture_output=True, text=True)
    return json.loads(r.stdout) if r.returncode == 0 else None

def fold(s): return ''.join(c for c in unicodedata.normalize('NFKD', s or '').lower() if c.isalnum() or c == ' ')
def name_match(a, b):
    ta, tb = set(fold(a).split()), set(fold(b).split())
    return bool(ta & tb) or fold(a).replace(' ', '') in fold(b).replace(' ', '') or fold(b).replace(' ', '') in fold(a).replace(' ', '')

def is_identicon(im):
    # GitHub's generated avatars: a 5x5 grid of one colour on a light background.
    small = im.convert('RGB').resize((50, 50), Image.NEAREST)
    return len(set(small.getdata())) <= 3

def square400(data):
    im = Image.open(io.BytesIO(data)); im.load()
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA'); bg = Image.new('RGBA', im.size, (255, 255, 255, 255)); bg.alpha_composite(im); im = bg
    im = im.convert('RGB'); w, h = im.size; s = min(w, h)
    im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))
    return im, im.resize((400, 400), Image.LANCZOS) if s >= 400 else im.resize((400, 400), Image.LANCZOS)

manifest = {}
for p in ent['people']:
    slug, links = p['slug'], p.get('links', {})
    rec = {'name': p['name'], 'photo': None, 'source': None, 'sourceUrl': None, 'profile': None, 'flags': [], 'tried': []}
    gh = links.get('github')
    login = re.match(r'https?://github\.com/([^/?#]+)', gh or '')
    if login:
        login = login.group(1)
        u = gh_user(login)
        if not u: rec['tried'].append(f'github {login}: no such account')
        else:
            url = u['avatar_url'] + ('&' if '?' in u['avatar_url'] else '?') + 's=460'
            st, ct, data, _ = get(url)
            if st == 200 and data:
                im = Image.open(io.BytesIO(data))
                if u.get('type') == 'Organization': rec['tried'].append(f'github {login}: organisation account')
                elif is_identicon(im): rec['tried'].append(f'github {login}: generated identicon, no photo')
                else:
                    rec.update(source='github', sourceUrl=f'https://github.com/{login}.png', profile=f'https://github.com/{login}', data=data,
                               profileName=u.get('name'), img={'url': f'https://avatars.githubusercontent.com/u/{u["id"]}?v=4'})
                    if u.get('name') and not name_match(u['name'], p['name']) and not any(name_match(a, u['name']) for a in p.get('aliases', [])):
                        rec['flags'].append(f'GitHub name "{u["name"]}" differs from "{p["name"]}"')
                    if not u.get('name'): rec['flags'].append('GitHub profile has no name to compare')
            else: rec['tried'].append(f'github {login}: avatar HTTP {st}')
    if 'data' not in rec and links.get('x'):
        h = re.match(r'https?://(?:www\.)?(?:twitter|x)\.com/([^/?#]+)', links['x'])
        if h:
            h = h.group(1)
            st, ct, data, _ = get(f'https://unavatar.io/x/{h}?fallback=false')
            if st == 200 and data and ct.startswith('image/'):
                rec.update(source='x', sourceUrl=f'https://unavatar.io/x/{h}', profile=f'https://x.com/{h}', data=data,
                           img={'key': f'{show}/people/{slug}.jpg'})
                rec['flags'].append('from X via unavatar (no profile name to cross-check)')
            else: rec['tried'].append(f'x {h}: no avatar (HTTP {st})')
    if 'data' in rec:
        data = rec.pop('data')
        ext = 'png' if data[:4] == b'\x89PNG' else 'jpg'
        open(f'{out}/raw/{slug}.{ext}', 'wb').write(data)
        orig, im = square400(data)
        if min(Image.open(io.BytesIO(data)).size) < 200: rec['flags'].append(f'low resolution source {Image.open(io.BytesIO(data)).size}')
        im.save(f'{out}/400/{slug}.jpg', 'JPEG', quality=85, optimize=True, progressive=True)
        rec['photo'] = f'400/{slug}.jpg'
        rec['sha256'] = hashlib.sha256(open(f'{out}/400/{slug}.jpg', 'rb').read()).hexdigest()
        rec['rawSha256'] = hashlib.sha256(data).hexdigest()
    manifest[slug] = rec
    print(slug, rec['source'], '; '.join(rec['flags'] + rec['tried']), flush=True)
# identical images across people
by = {}
for s, r in manifest.items():
    if r.get('rawSha256'): by.setdefault(r['rawSha256'], []).append(s)
for ss in by.values():
    if len(ss) > 1:
        for s in ss: manifest[s]['flags'].append(f'same image as {", ".join(x for x in ss if x != s)}')
json.dump(manifest, open(f'{out}/manifest.json', 'w'), indent=1, ensure_ascii=False)
