#!/usr/bin/env python3
"""Extract people (hosts, guests) and sponsors for a show into data/<show>/entities.json.

usage: scripts/extract-entities.py <show-id> <episodes.json | git:<ref>:<path>>
  Links and sponsors are read from notes that still carry their credits and sponsor reads. Since PR C the
  stored notes do not (scripts/strip-entity-notes.mjs), so pass the last unstripped version:
    scripts/extract-entities.py reactpodcast git:a95f085:data/reactpodcast/episodes.json
  (or the archive export). Stripped notes are refused.
  roles/names: data/<show>/guests.json (transcripts pipeline: Featuring blocks + titles, typo fixes)
  links:       "Name — Twitter, GitHub, Website" lines in the show notes
  sponsors:    Sponsor(s)/Sponsored By sections of the show notes
  curation:    data/<show>/entities-overrides.json
Slugs already in entities.json are kept (they are speaker ids); new people get slugify(name).
Only durable fields: name, slug, personal links (x, github, website), episode relations. No employer data.
Anything uncertain goes to the "review" list instead of being guessed.
"""
import html, json, re, sys, unicodedata
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

show, notes_path = sys.argv[1], sys.argv[2]
root = Path(__file__).resolve().parent.parent
D = root / 'data' / show

def load_notes(path):
    """Accept the archive export ({episode, content_encoded, ...}) or repo episodes.json."""
    if path.startswith('git:'):
        import subprocess
        _, ref, rel = path.split(':', 2)
        rows = json.loads(subprocess.run(['git', 'show', f'{ref}:{rel}'], cwd=root, capture_output=True, text=True, check=True).stdout)
    else:
        rows = json.load(open(path))
    if any('<!--featuring-->' in (e.get('contentHtml') or '') for e in rows):
        sys.exit(f'{path}: notes are stripped (PR C); pass git:a95f085:data/<show>/episodes.json')
    out = {}
    for e in rows:
        if 'number' in e and 'contentHtml' in e:
            out[int(e['number'])] = {
                'episode': e['number'], 'guid': e['guid'],
                'content_encoded': e.get('contentHtml'), 'description': e.get('descriptionHtml'),
            }
        else:
            out[int(e['episode'])] = e
    return out

eps = load_notes(notes_path)
guests = {g['episode']: g for g in json.load(open(D / 'guests.json'))}
ov = json.load(open(D / 'entities-overrides.json'))
repo_guids = {e['guid'] for e in json.load(open(D / 'episodes.json'))}
prev = json.load(open(D / 'entities.json')) if (D / 'entities.json').exists() else {'people': []}
review = []

# same transliteration as transcripts-pipeline/scripts/people_slugs.py (NFKD leaves these alone)
TRANSLIT = str.maketrans({'ł': 'l', 'Ł': 'L', 'ø': 'o', 'Ø': 'O', 'æ': 'ae', 'Æ': 'AE', 'ß': 'ss', 'ð': 'd', 'Ð': 'D', 'þ': 'th', 'Þ': 'TH'})
def slugify(s):
    s = unicodedata.normalize('NFKD', s.translate(TRANSLIT)).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-')

canon = ov.get('canonicalNames', {})
prev_slug = {}
for p in prev['people']:
    for n in [p['name'], *p.get('aliases', [])]:
        prev_slug[n.lower()] = p['slug']
def person_slug(name):
    return prev_slug.get(name.lower()) or slugify(name)

# ---------- links from "Name — <a>Twitter</a>, <a>GitHub</a>" lines ----------
A = re.compile(r'<a\s+href="([^"]*)"[^>]*>(.*?)</a>', re.S)
SOCIAL = re.compile(r'https?://(?:www\.|mobile\.)?(twitter\.com|x\.com|github\.com)/([A-Za-z0-9_.-]+)/?$', re.I)
KIND = {'twitter': 'x', 'x': 'x', 'github': 'github', 'website': 'website', 'site': 'website', 'blog': 'website', 'medium': 'website'}
def canon_social(url, kind):
    """Profile URLs only: strip mobile., repo/gist paths, and query strings."""
    u = html.unescape(url).strip()
    m = re.match(r'https?://gist\.github\.com/([A-Za-z0-9-]+)', u, re.I)
    if kind == 'github' and m:
        return f'https://github.com/{m.group(1)}'
    m = re.match(r'https?://(?:www\.)?github\.com/([A-Za-z0-9-]+)', u, re.I)
    if kind == 'github' and m:
        return f'https://github.com/{m.group(1)}'
    m = re.match(r'https?://(?:www\.|mobile\.)?(twitter\.com|x\.com)/([A-Za-z0-9_]{1,15})', u, re.I)
    if kind == 'x' and m:
        host = 'x.com' if m.group(1).lower() == 'x.com' else 'twitter.com'
        return f'https://{host}/{m.group(2)}'
    return u

def notes(e):
    return e['content_encoded'] or e['description'] or ''
def person_lines(h):
    h = re.sub(r'<(li|br\s*/?|p|/p|/li|ul|/ul|h\d|/h\d)[^>]*>', '\n', h)
    for l in (x.strip() for x in h.split('\n')):
        m = re.match(r'^([^<>—–]{2,60}?)\s*[—–]\s*(.*)$', l)
        if not m: continue
        links = A.findall(m.group(2))
        rest = re.sub(r'[\s,.&;|·/]|and', '', html.unescape(A.sub('', m.group(2))))
        if links and not rest and any(SOCIAL.match(html.unescape(u)) for u, _ in links):
            yield html.unescape(m.group(1)).strip().strip(':').strip(), [(html.unescape(u).strip(), re.sub('<[^>]+>', '', t).strip()) for u, t in links]

dropped_labels = {}
links = {}   # slug -> kind -> (episode, url)
votes = {}   # slug -> kind -> url -> [episodes]
drop = {(d['episode'], d['name'], d['url']) for d in ov.get('dropLinks', [])}
for n, e in sorted(eps.items()):
    fixes = {c['from']: c['to'] for c in guests.get(n, {}).get('corrections', [])}
    for raw, ls in person_lines(notes(e)):
        if raw in ov.get('notPeople', []): continue
        name = canon.get(fixes.get(raw, raw), fixes.get(raw, raw))
        slug = person_slug(name)
        seen = set()
        for url, label in ls:
            kind = KIND.get(label.lower())
            if not kind:
                dropped_labels[label] = dropped_labels.get(label, 0) + 1
                continue
            if (n, raw, url.rstrip('/')) in drop or (n, raw, url) in drop: continue
            if kind == 'website' and label.lower() != 'website' and ('website' in seen): continue
            if kind in seen and kind != 'website': continue
            seen.add(kind)
            if kind == 'website' and label.lower() != 'website' and links.get(slug, {}).get('website', (0, ''))[0] == n: continue
            url = canon_social(url, kind)
            votes.setdefault(slug, {}).setdefault(kind, {}).setdefault(url.rstrip('/') if kind != 'website' else url, []).append(n)
# x/github: the URL seen most often (ties -> most recent); website: the most recent (people move sites)
for slug, ks in votes.items():
    for kind, urls in ks.items():
        best = max(urls.items(), key=lambda kv: (0 if kind == 'website' else len(kv[1]), max(kv[1])))
        links.setdefault(slug, {})[kind] = (max(best[1]), best[0])

# ---------- people + episode roles from guests.json ----------
people, rels = {}, []
def add_person(name):
    name = canon.get(name, name)
    slug = person_slug(name)
    p = people.setdefault(slug, {'slug': slug, 'name': name, 'aliases': set()})
    return slug
for n, g in sorted(guests.items()):
    guid = g['guid']
    if guid not in repo_guids:
        review.append({'kind': 'episode', 'episode': n, 'text': f'guid {guid} not in data/{show}/episodes.json; relations skipped'}); continue
    roles = []
    ro = ov.get('roleOverrides', {}).get(str(n), {})
    hosts = ([g['host']] if g['host'] not in ('unconfirmed', None, '') else []) + g.get('cohosts', [])
    for h in hosts: roles.append((h, 'host'))
    for x in g.get('guests', []):
        r = ro.get(x, {}).get('role', 'guest')
        roles.append((x, r))
        if x in ro: review.append({'kind': 'role', 'episode': n, 'text': f'{x} set to {r}: {ro[x]["why"]}'})
    if g['host'] in ('unconfirmed', None, '') and not any(r == 'host' for _, r in roles):
        review.append({'kind': 'role', 'episode': n, 'text': 'no host recorded'})
    if g.get('needs_review'):
        review.append({'kind': 'role', 'episode': n, 'text': f'guests.json needs_review ({", ".join(g.get("flags", []))}): hosts {[h for h, r in roles if r == "host"]}, guests {[h for h, r in roles if r == "guest"]}'})
    seen = set()
    order = sorted(roles, key=lambda t: t[1] != 'host')
    for i, (name, role) in enumerate(order):
        slug = add_person(name)
        if slug in seen: continue
        seen.add(slug)
        rels.append({'episode': n, 'guid': guid, 'person': slug, 'role': role, 'position': i})
    # guests.json (transcripts pipeline) carries its own slugs; they must agree with ours (GLI-22 speaker ids)
    theirs = {x for x in [g.get('host_slug')] + g.get('cohost_slugs', []) + g.get('guest_slugs', []) if x}
    if theirs and theirs != seen:
        sys.exit(f'episode {n}: slugs differ from guests.json: ours {sorted(seen)}, theirs {sorted(theirs)}')
    for c in g.get('corrections', []):
        people[person_slug(canon.get(c['to'], c['to']))]['aliases'].add(c['from']) if person_slug(canon.get(c['to'], c['to'])) in people else None

for slug, al in ov.get('aliases', {}).items():
    if slug in people: people[slug]['aliases'].update(al)
for name, to in canon.items():
    s = person_slug(to)
    if s in people and name != people[s]['name']: people[s]['aliases'].add(name)

# alias that is also another person's name (e.g. a corrected typo pointing at a real guest) is not an alias
names = {p['name'].lower(): s for s, p in people.items()}
for s, p in people.items():
    for a in list(p['aliases']):
        if names.get(a.lower(), s) != s: p['aliases'].discard(a)

# ---------- checks ----------
handles = {}
for slug, ks in links.items():
    if slug not in people:
        review.append({'kind': 'person', 'text': f'links found for "{slug}" but no episode role in guests.json; not stored'}); continue
    for kind in ('x', 'github'):
        if kind in ks:
            h = SOCIAL.match(ks[kind][1])
            if h: handles.setdefault((kind, h.group(2).lower()), set()).add(slug)
for (kind, h), ss in handles.items():
    if len(ss) > 1: review.append({'kind': 'link', 'text': f'{kind} handle "{h}" on several people: {sorted(ss)}'})
for s, p in people.items():
    if ' ' not in p['name'] or re.search(r'(?i)\bon code\b', p['name']):
        review.append({'kind': 'name', 'person': s, 'text': f'"{p["name"]}" looks like a handle or nickname; full name not in the notes'})
    if s not in links:
        review.append({'kind': 'link', 'person': s, 'text': f'no personal links found for {p["name"]}'})
for d in ov.get('dropLinks', []):
    review.append({'kind': 'link', 'episode': d['episode'], 'text': f'dropped {d["url"]} from {d["name"]}: {d["why"]}'})
for x in ov.get('notPeople', []):
    review.append({'kind': 'person', 'text': f'"{x}" is listed in a Featuring block but is an organisation; not a person'})
for label, c in sorted(dropped_labels.items()):
    review.append({'kind': 'link', 'text': f'links labelled "{label}" not stored ({c}x): only x/github/personal site are kept'})

# ---------- sponsors ----------
# Section headings: <h2>, a <p><strong> line, a stray Markdown heading line ("## Sponsers" in ep 63), or any
# <h1>-<h6> whose text names a sponsor section. <h3> is otherwise a sponsor's own sub-heading inside the section.
SEC = re.compile(r'<h2>(.*?)</h2>|<p><strong>([^<]*)</strong></p>|^[ \t]*#{1,6}[ \t]+([^<\n]+)$|<h[1-6]>([^<]*spons[^<]*)</h[1-6]>', re.S | re.M | re.I)
SPONSOR_HEADING = re.compile(r'(?i)\bspons(?:e|o)r|\bsponsored\b|brought to you by|supported by')
def sponsor_sections(h):
    marks = [(m.start(), html.unescape(re.sub('<[^>]+>', '', next(g for g in m.groups() if g is not None) or ''))) for m in SEC.finditer(h)]
    out = []
    for i, (s, t) in enumerate(marks):
        end = marks[i + 1][0] if i + 1 < len(marks) else len(h)
        if SPONSOR_HEADING.search(t):
            sec = h[s:end]
            # an <h3>Sponsor</h3> section ends at the next <h3> (ep 99: "<h3>Black Lives Matter</h3>" follows)
            lvl = re.match(r'<h([3-6])>', sec)
            if lvl and (nxt := re.search(rf'<h[1-{lvl.group(1)}]>', sec[4:])): sec = sec[:4 + nxt.start()]
            out.append(sec)
    return out
def clean(u):
    p = urlsplit(html.unescape(u)); return urlunsplit((p.scheme or 'https', p.netloc, p.path, '', ''))
sponsors, srels = {}, []
for n, e in sorted(eps.items()):
    if e['guid'] not in repo_guids: continue
    secs = sponsor_sections(notes(e))
    if not secs:
        # sponsor reads with no Sponsors heading at all (ep 73): an <h3> naming a known sponsor whose block links to it
        for m in re.finditer(r'<h3>(.*?)</h3>(.*?)(?=<h[1-3]>|$)', notes(e), re.S):
            t = html.unescape(re.sub('<[^>]+>', '', m.group(1)))
            sp = next((sp for sp in ov['sponsors'] if re.search(sp['match'], t)), None)
            if sp and any(re.search(sp['match'], u) for u, _ in A.findall(m.group(2))):
                secs.append(m.group(0))
                review.append({'kind': 'sponsor', 'episode': n, 'text': f'{sp["name"]} credited from a sponsor read with no Sponsors heading ("<h3>{t}</h3>")'})
    found = []
    for sec in secs:
        # in the order the notes list them
        hits = sorted((m.start(), k) for k, sp in enumerate(ov['sponsors']) if (m := re.search(sp['match'], sec)))
        for _, k in hits:
            sp = ov['sponsors'][k]
            rx = re.compile(sp['match'])
            if sp['slug'] not in found:
                found.append(sp['slug'])
                url = next((clean(u) for u, t in A.findall(sec) if rx.search(u) or rx.search(t)), None)
                s = sponsors.setdefault(sp['slug'], {'slug': sp['slug'], 'name': sp['name'], 'url': None, 'urls': {}})
                if url: s['urls'][url] = s['urls'].get(url, 0) + 1
        for h3 in re.findall(r'<h3>(.*?)</h3>', sec):
            t = html.unescape(re.sub('<[^>]+>', '', h3))
            if not SPONSOR_HEADING.search(t) and not any(re.search(sp['match'], t) for sp in ov['sponsors']):
                review.append({'kind': 'sponsor', 'episode': n, 'text': f'unrecognised item in Sponsors section: "{t}"'})
    if secs and not found: review.append({'kind': 'sponsor', 'episode': n, 'text': 'Sponsors section with no recognised sponsor'})
    for i, slug in enumerate(found):
        srels.append({'episode': n, 'guid': e['guid'], 'sponsor': slug, 'position': i})
for s in sponsors.values():
    if s['urls']:
        # most common link, preferring the shortest (bare homepage) on ties
        s['url'] = sorted(s['urls'].items(), key=lambda kv: (-kv[1], len(kv[0])))[0][0]
    del s['urls']
# one approved call to action per sponsor (data/<show>/sponsor-ctas.json), shown on every episode it sponsored
ctas = json.load(open(D / 'sponsor-ctas.json'))['sponsors'] if (D / 'sponsor-ctas.json').exists() else {}
for slug, s in sponsors.items():
    if slug in ctas: s['cta'], s['cta_url'] = ctas[slug]['cta'], ctas[slug].get('cta_url')
for x in ov.get('notSponsors', []):
    review.append({'kind': 'sponsor', 'episode': x['episode'], 'text': f'not recorded as a sponsor: {x["text"]} ({x["why"]})'})

# person photos (data/<show>/person-photos.json): { key } of the R2 copy in the show's media + source profile;
# exclude = linked profiles a human ruled out as photo sources (e.g. a reused X handle), honoured by the refresh job
photos = json.load(open(D / 'person-photos.json'))['people'] if (D / 'person-photos.json').exists() else {}
# alias kinds (entities-overrides.json aliasKinds): spoken | former_name are transcription key terms; typo | variant are not
alias_kinds = {k: v for k, v in ov.get('aliasKinds', {}).items() if not k.startswith('_')}
for _s, _m in alias_kinds.items():
    for _a, _k in _m.items():
        assert _k in ('spoken', 'former_name', 'typo', 'variant'), (_s, _a, _k)
# extra per-episode transcription seeds (entities-overrides.json episodeTerms) -> D1 episode_terms
guid_by_num = {r['episode']: r['guid'] for r in rels}
eterms = [{'episode': int(n), 'guid': guid_by_num[int(n)], 'term': t}
          for n, ts in sorted(ov.get('episodeTerms', {}).items(), key=lambda kv: (len(kv[0]), kv[0])) if not n.startswith('_') for t in ts]
out = {
    'source': {'archive': str(notes_path), 'guests': f'data/{show}/guests.json', 'overrides': f'data/{show}/entities-overrides.json'},
    'people': [{'slug': s, 'name': p['name'], 'aliases': sorted(p['aliases']),
                'links': {k: v[1] for k, v in sorted(links.get(s, {}).items())},
                **({'profileLinks': ov['profileLinks'][s]} if ov.get('profileLinks', {}).get(s) else {}),
                **({'image': {k: photos[s][k] for k in ('key', 'source')}} if photos.get(s, {}).get('key') else {}),
                **({'photoExclude': photos[s]['exclude']} if photos.get(s, {}).get('exclude') else {}),
                **({'aliasKinds': {al: alias_kinds[s][al] for al in sorted(p['aliases']) if al in alias_kinds.get(s, {})}} if any(al in alias_kinds.get(s, {}) for al in p['aliases']) else {})} for s, p in sorted(people.items())],
    'episodePeople': rels,
    'sponsors': sorted(sponsors.values(), key=lambda s: s['slug']),
    'episodeSponsors': srels,
    **({'episodeTerms': eterms} if eterms else {}),
    'review': review,
}
json.dump(out, open(D / 'entities.json', 'w'), indent=2, ensure_ascii=False)
open(D / 'entities.json', 'a').write('\n')
hosts = {r['person'] for r in rels if r['role'] == 'host'}
print(f"people {len(out['people'])} (hosts {len(hosts)}: {sorted(hosts)}), guest appearances {sum(r['role'] == 'guest' for r in rels)}, "
      f"sponsors {len(out['sponsors'])}, sponsorships {len(srels)}, review items {len(review)}")
