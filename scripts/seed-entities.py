#!/usr/bin/env python3
"""Emit SQL that loads data/<show>/entities.json (people, sponsors, episode relations) into D1.

usage: scripts/seed-entities.py <show-id> [--replace] > entities.sql
       wrangler d1 execute podcast-host --remote --file entities.sql

D1 is the source of truth once seeded. By default rows that already exist are left alone (edits made in D1
win) and only missing people/sponsors/links/relations are added. --replace makes the JSON win: it updates
names/links/urls and rewrites this show's episode relations. Slugs are never changed by either mode.
"""
import json, sys

def q(v):
    if v is None: return 'NULL'
    if isinstance(v, int): return str(v)
    return "'" + str(v).replace("'", "''") + "'"

def statements(show, replace=False):
    d = json.load(open(f'data/{show}/entities.json'))
    upd = lambda cols: f"DO UPDATE SET {', '.join(f'{c} = excluded.{c}' for c in cols)}" if replace else 'DO NOTHING'
    for p in d['people']:
        yield f"INSERT INTO people (slug, name) VALUES ({q(p['slug'])}, {q(p['name'])}) ON CONFLICT (slug) {upd(['name'])};"
        for a in p['aliases']:
            yield f"INSERT INTO person_aliases (alias, person_slug) VALUES ({q(a)}, {q(p['slug'])}) ON CONFLICT DO NOTHING;"
            if p.get('aliasKinds', {}).get(a):
                # 0007 column: a separate statement so older databases still seed
                yield f"UPDATE person_aliases SET kind = {q(p['aliasKinds'][a])} WHERE alias = {q(a)} AND person_slug = {q(p['slug'])}{'' if replace else ' AND kind IS NULL'};"
        img, ex = p.get('image') or {}, ','.join(p.get('photoExclude', [])) or None
        if img or ex:
            # A separate statement (0006 columns): the JSON wins with --replace, else only fills an empty record.
            yield (f"UPDATE people SET image_key = {q(img.get('key'))}, image_source = {q(img.get('source'))}, image_exclude = {q(ex)} "
                   f"WHERE slug = {q(p['slug'])}{'' if replace else ' AND image_key IS NULL AND image_exclude IS NULL'};")
        for kind, url in p['links'].items():
            yield f"INSERT INTO person_links (person_slug, kind, url) VALUES ({q(p['slug'])}, {q(kind)}, {q(url)}) ON CONFLICT (person_slug, kind) {upd(['url'])};"
        for i, l in enumerate(p.get('profileLinks', [])):
            yield (f"INSERT INTO person_profile_links (person_slug, url, label, position) VALUES ({q(p['slug'])}, {q(l['url'])}, {q(l['label'])}, {i}) "
                   f"ON CONFLICT (person_slug, url) {upd(['label', 'position'])};")
    for s in d['sponsors']:
        yield (f"INSERT INTO sponsors (slug, name, url, cta, cta_url) VALUES ({q(s['slug'])}, {q(s['name'])}, {q(s['url'])}, {q(s.get('cta'))}, {q(s.get('cta_url'))}) "
               f"ON CONFLICT (slug) {upd(['name', 'url', 'cta', 'cta_url'])};")
    if replace:
        yield f"DELETE FROM episode_people WHERE show_id = {q(show)};"
        yield f"DELETE FROM episode_sponsors WHERE show_id = {q(show)};"
    for r in d['episodePeople']:
        yield (f"INSERT INTO episode_people (show_id, episode_guid, person_slug, role, position) VALUES "
               f"({q(show)}, {q(r['guid'])}, {q(r['person'])}, {q(r['role'])}, {r['position']}) ON CONFLICT DO NOTHING;")
    for r in d['episodeSponsors']:
        yield (f"INSERT INTO episode_sponsors (show_id, episode_guid, sponsor_slug, position) VALUES "
               f"({q(show)}, {q(r['guid'])}, {q(r['sponsor'])}, {r['position']}) ON CONFLICT DO NOTHING;")
    for r in d.get('episodeTerms', []):
        yield f"INSERT INTO episode_terms (show_id, episode_guid, term) VALUES ({q(show)}, {q(r['guid'])}, {q(r['term'])}) ON CONFLICT DO NOTHING;"

if __name__ == '__main__':
    for s in statements(sys.argv[1], '--replace' in sys.argv[2:]): print(s)
