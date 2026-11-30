#!/usr/bin/env python3
"""Fetch (or refresh) a photo for every person in data/<show>/entities.json from their OWN linked profiles, never by search.

Priority (Chan, 2026-11-29): X first (avatars change more often there), GitHub fallback, else no photo.
  X:      the linked handle's avatar. With --x-profiles (an X API users lookup: {"data":[{username, name, created_at,
          profile_image_url, ...}]}) the 400x400 pbs.twimg.com image is fetched directly and the profile is cross-checked;
          otherwise unavatar.io/x/<handle>?fallback=false (free tier: 25 lookups/day).
          Skipped when it is X's default/blank avatar, the account no longer exists, or the person's record excludes x
          (a reused handle, decided by a human: "exclude": ["x"] in person-photos.json, kept across runs).
  GitHub: github.com/<login>.png at 400px, unless the account is an organisation or the avatar is a generated identicon.
Every photo is served from R2 (no hotlinking): <show>/people/<slug>.jpg, 400x400 JPEG q85, centre-cropped.
The scheduled job (src/jobs/person-photos.js) keeps those R2 objects fresh in production with the same rules.

Writes:
  data/<show>/person-photos.json  {people: {slug: {key, source, exclude?}}}  (then run extract-entities.py + seed-entities.py)
  <out>/400/<slug>.jpg            the R2 copies (upload with --print-upload)
  <out>/manifest.json             source, what was tried, and flags for a human (name mismatch, new account, ...)
usage: fetch-person-photos.py <show> <out-dir> [--x-profiles FILE] [--exclude slug:x ...] [--only slug ...] [--print-upload]
(In production the person-photos job does the same on demand: scripts/run-job.mjs, docs/jobs.md.)"""
from collections import Counter
import argparse, json, os, io, re, subprocess, hashlib, unicodedata, urllib.request, urllib.error
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('show'); ap.add_argument('out')
ap.add_argument('--x-profiles'); ap.add_argument('--exclude', action='append', default=[])
ap.add_argument('--only', action='append', default=[], help='fetch only these slugs; everyone else keeps their current entry')
ap.add_argument('--print-upload', action='store_true', help='print the wrangler commands that upload <out>/400 to R2')
a = ap.parse_args()
show, out = a.show, a.out
ent = json.load(open(f'data/{show}/entities.json'))
photos_path = f'data/{show}/person-photos.json'
prev = json.load(open(photos_path))['people'] if os.path.exists(photos_path) else {}
excl = {s: set(v.get('exclude', [])) for s, v in prev.items()}
for e in a.exclude:
    s, k = e.split(':'); excl.setdefault(s, set()).add(k)
xprof = {}
if a.x_profiles:
    for u in json.load(open(a.x_profiles)).get('data', []): xprof[u['username'].lower()] = u
    missing = {e['value'].lower() for e in json.load(open(a.x_profiles)).get('errors', [])}
os.makedirs(f'{out}/400', exist_ok=True)
UA = {'User-Agent': 'chantastic.fm podcast-host (person photos)'}

# Last appearance per person, to spot X handles registered after the interview (possible reuse).
pub = {e['guid']: e['publishedAt'] for e in json.load(open(f'data/{show}/episodes.json'))}
last = {}
for ep in ent['episodePeople']: last[ep['person']] = max(last.get(ep['person'], ''), pub.get(ep['guid'], ''))

def get(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
            return r.status, r.headers.get('content-type', ''), r.read()
    except urllib.error.HTTPError as e:
        return e.code, '', b''

def fold(s): return ''.join(c for c in unicodedata.normalize('NFKD', s or '').lower() if c.isalnum() or c == ' ')
def name_match(a, b):
    ta, tb = set(fold(a).split()), set(fold(b).split())
    fa, fb = fold(a).replace(' ', ''), fold(b).replace(' ', '')
    return bool(ta & tb) or (fa and fb and (fa in fb or fb in fa))

def blank(im):
    """Generated or empty avatars (GitHub identicons, X's default silhouette, flat fills). Same rule as the refresh job
    (src/jobs/person-photos.js isBlank): in a 32x32 thumbnail quantised to 3 bits per channel, at most 2 colours hold
    >= 3% of the pixels and the top 3 cover >= 94%."""
    small = im.convert('RGB').resize((32, 32), Image.BILINEAR)
    b = small.tobytes()
    c = sorted(Counter((b[i] >> 5, b[i + 1] >> 5, b[i + 2] >> 5) for i in range(0, len(b), 3)).values(), reverse=True)
    return sum(1 for n in c if n >= 31) <= 2 and sum(c[:3]) / 1024 >= 0.94

def square400(data):
    im = Image.open(io.BytesIO(data)); im.load()
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA'); bg = Image.new('RGBA', im.size, (255, 255, 255, 255)); bg.alpha_composite(im); im = bg
    im = im.convert('RGB'); w, h = im.size; s = min(w, h)
    return im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((400, 400), Image.LANCZOS)

def try_x(p, h, rec):
    u = xprof.get(h.lower())
    if a.x_profiles:
        if not u: return rec['tried'].append(f'x @{h}: no such account' if h.lower() in missing else f'x @{h}: not in profiles file')
        if 'default_profile_images' in u.get('profile_image_url', ''): return rec['tried'].append(f'x @{h}: default avatar')
        url = u['profile_image_url'].replace('_normal.', '_400x400.')
    else:
        url = f'https://unavatar.io/x/{h}?fallback=false'
    st, ct, data = get(url)
    if st != 200 or not ct.startswith('image/'): return rec['tried'].append(f'x @{h}: no avatar (HTTP {st})')
    im = Image.open(io.BytesIO(data))
    if blank(im): return rec['tried'].append(f'x @{h}: blank/default avatar')
    flags = []
    if u:
        rec['profileName'] = u.get('name')
        if not name_match(u.get('name'), p['name']) and not any(name_match(al, u.get('name')) for al in p.get('aliases', [])):
            flags.append(f'X name "{u.get("name")}" differs from "{p["name"]}"')
        if last.get(p['slug']) and u.get('created_at', '') > last[p['slug']]:
            flags.append(f'X account created {u["created_at"][:10]}, after their last episode ({last[p["slug"]][:10]}): handle may be reused')
    else: flags.append('X via unavatar: no profile name to cross-check')
    return dict(source='x', profile=f'https://x.com/{h}', fetched=url, data=data, flags=flags)

def try_github(p, login, rec):
    r = subprocess.run(['gh', 'api', f'users/{login}'], capture_output=True, text=True)
    u = json.loads(r.stdout) if r.returncode == 0 else None
    if not u: return rec['tried'].append(f'github {login}: no such account')
    if u.get('type') == 'Organization': return rec['tried'].append(f'github {login}: organisation account')
    url = f'https://avatars.githubusercontent.com/u/{u["id"]}?s=400&v=4'
    st, ct, data = get(url)
    if st != 200 or not data: return rec['tried'].append(f'github {login}: avatar HTTP {st}')
    if blank(Image.open(io.BytesIO(data))): return rec['tried'].append(f'github {login}: generated identicon')
    flags = []
    if u.get('name') and not name_match(u['name'], p['name']) and not any(name_match(al, u['name']) for al in p.get('aliases', [])):
        flags.append(f'GitHub name "{u["name"]}" differs from "{p["name"]}"')
    if not u.get('name'): flags.append('GitHub profile has no name to compare')
    rec['profileName'] = u.get('name')
    return dict(source='github', profile=f'https://github.com/{login}', fetched=url, data=data, flags=flags)

prev_manifest = json.load(open(f'{out}/manifest.json')) if a.only and os.path.exists(f'{out}/manifest.json') else {}
manifest, photos = {}, {}
for p in ent['people']:
    slug, links = p['slug'], p.get('links', {})
    if a.only and slug not in a.only:
        if slug in prev: photos[slug] = prev[slug]
        if slug in prev_manifest: manifest[slug] = prev_manifest[slug]
        continue
    rec = {'name': p['name'], 'photo': None, 'source': None, 'profile': None, 'flags': [], 'tried': [], 'exclude': sorted(excl.get(slug, []))}
    got = None
    h = re.match(r'https?://(?:www\.)?(?:twitter|x)\.com/([^/?#]+)', links.get('x') or '')
    if h and 'x' not in excl.get(slug, ()): got = try_x(p, h.group(1), rec)
    elif h: rec['tried'].append(f'x @{h.group(1)}: excluded (reviewed)')
    if not got:
        g = re.match(r'https?://github\.com/([^/?#]+)', links.get('github') or '')
        if g and 'github' not in excl.get(slug, ()): got = try_github(p, g.group(1), rec)
    if got:
        data = got.pop('data'); rec['flags'] += got.pop('flags'); rec.update(got)
        im = square400(data); im.save(f'{out}/400/{slug}.jpg', 'JPEG', quality=85, optimize=True, progressive=True)
        if min(Image.open(io.BytesIO(data)).size) < 200: rec['flags'].append(f'low resolution source {Image.open(io.BytesIO(data)).size}')
        rec['photo'] = f'400/{slug}.jpg'; rec['rawSha256'] = hashlib.sha256(data).hexdigest()
        photos[slug] = {'key': f'{show}/people/{slug}.jpg', 'source': rec['profile']}
    elif os.path.exists(f'{out}/400/{slug}.jpg'): os.remove(f'{out}/400/{slug}.jpg')
    if excl.get(slug): photos.setdefault(slug, {})['exclude'] = sorted(excl[slug])
    manifest[slug] = rec
    print(slug, rec['source'], '; '.join(rec['flags'] + rec['tried']), flush=True)
by = {}
for s, r in manifest.items():
    if r.get('rawSha256'): by.setdefault(r['rawSha256'], []).append(s)
for ss in by.values():
    for s in ss if len(ss) > 1 else []:
        if any(f.startswith('same image as') for f in manifest[s]['flags']): continue
        manifest[s]['flags'].append(f'same image as {", ".join(x for x in ss if x != s)}')
json.dump(manifest, open(f'{out}/manifest.json', 'w'), indent=1, ensure_ascii=False)
json.dump({'_about': 'Person photos. From each person\'s own linked profile only: X avatar first, GitHub avatar fallback, never default/blank '
           'avatars; "exclude" lists linked profiles a human ruled out (e.g. a reused X handle). Every photo is an R2 copy at key '
           '(400x400 JPEG); src/jobs/person-photos.js refreshes them. Generated by scripts/fetch-person-photos.py; review the contact sheet before changing.',
           'people': dict(sorted(photos.items()))}, open(photos_path, 'w'), indent=1, ensure_ascii=False)
open(photos_path, 'a').write('\n')
if a.print_upload:
    for s, v in sorted(photos.items()):
        if 'key' in v:
            print(f"npx wrangler r2 object put 'reactpodcast-media/{v['key']}' --file '{out}/400/{s}.jpg' --content-type image/jpeg "
                  f"--cache-control 'public, max-age=86400' --remote")
