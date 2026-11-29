#!/usr/bin/env python3
"""Convert an archived Simplecast feed (+ optional Simplecast API episode JSON) into
data/<show>/episodes.json. Values are copied verbatim; nothing is re-derived except
the R2 keys and ISO timestamps.

usage: scripts/import-simplecast.py <show-id> <feed.xml> [<simplecast-api-dir>]
"""
import sys, json, re, os, email.utils, datetime, xml.etree.ElementTree as ET

NS = {'itunes': 'http://www.itunes.com/dtds/podcast-1.0.dtd', 'content': 'http://purl.org/rss/1.0/modules/content/'}

def t(el, path):
    x = el.find(path, NS)
    return None if x is None else x.text

def secs(d):
    parts = [int(p) for p in d.split(':')]
    s = 0
    for p in parts: s = s * 60 + p
    return s

def main(show, feed, api_dir=None):
    show_cfg = json.load(open(f'shows/{show}.json'))
    prefix = show_cfg['r2Prefix']
    api = {}
    if api_dir:
        for f in os.listdir(api_dir):
            if f.startswith('episode-') and f.endswith('.json'):
                d = json.load(open(os.path.join(api_dir, f)))
                api[d['guid']] = d
    items = ET.parse(feed).getroot().findall('channel/item')
    out = []
    for i in items:
        n = int(t(i, 'itunes:episode'))
        enc = i.find('enclosure')
        img = i.find('itunes:image', NS)
        image_key = None
        if img is not None:
            ext = re.search(r'\.(jpe?g|png)(\?|$)', img.get('href'), re.I).group(1).lower()
            image_key = f'{prefix}artwork/{n:03d}.{ext}'
        pub = t(i, 'pubDate')
        guid_el = i.find('guid')
        a = api.get(guid_el.text, {})
        out.append({
            'number': n,
            'guid': guid_el.text,
            'guidIsPermaLink': guid_el.get('isPermaLink') == 'true',
            'title': t(i, 'title'),
            'itunesTitle': t(i, 'itunes:title'),
            'pubDate': pub,
            'publishedAt': email.utils.parsedate_to_datetime(pub).astimezone(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'duration': t(i, 'itunes:duration'),
            'durationSeconds': secs(t(i, 'itunes:duration')),
            'episodeType': t(i, 'itunes:episodeType') or 'full',
            'explicit': t(i, 'itunes:explicit') or 'no',
            'author': t(i, 'itunes:author'),
            'rssAuthor': t(i, 'author'),
            'summary': t(i, 'itunes:summary'),
            'subtitle': t(i, 'itunes:subtitle'),
            'keywords': t(i, 'itunes:keywords'),
            'descriptionHtml': t(i, 'description'),
            'contentHtml': t(i, 'content:encoded'),
            'transcriptHtml': a.get('transcription') or None,
            'audioKey': f'{prefix}audio/{n:03d}.mp3',
            'audioBytes': int(enc.get('length')),
            'audioType': enc.get('type'),
            'imageKey': image_key,
            'slug': str(n),
            'legacyToken': a.get('token'),
            'source': {'enclosureUrl': enc.get('url'), 'imageUrl': img.get('href') if img is not None else None, 'link': t(i, 'link')},
        })
    fixes_path = f'data/{show}/content-fixes.json'
    if os.path.exists(fixes_path):
        fixes = json.load(open(fixes_path))
        for e in out:
            for fx in fixes.get(str(e['number']), []):
                for f in fx['field']:
                    src = e[f] or ''
                    find, repl = fx['find'], fx['replace']
                    if repl.startswith(find) and repl != find:
                        extra = re.escape(repl[len(find):])
                        if re.search(re.escape(find) + r'(?!' + extra + r')', src) is None:
                            continue
                        e[f] = re.sub(re.escape(find) + r'(?!' + extra + r')', repl, src)
                    else:
                        assert find in src, (e['number'], f)
                        e[f] = src.replace(find, repl)
    titles_path = f'data/{show}/title-fixes.json'
    if os.path.exists(titles_path):
        titles = json.load(open(titles_path))
        for e in out:
            fx = titles.get(str(e['number']))
            if not fx:
                continue
            for f in ('title', 'itunesTitle'):
                if e[f] == fx['from']:
                    e[f] = fx['to']
                elif e[f] != fx['to']:
                    raise SystemExit(f"title-fixes.json episode {e['number']} {f} is {e[f]!r}, expected {fx['from']!r} or {fx['to']!r}")
    out.sort(key=lambda e: e['number'])
    os.makedirs(f'data/{show}', exist_ok=True)
    json.dump(out, open(f'data/{show}/episodes.json', 'w'), indent=1, ensure_ascii=False)
    print(f'wrote {len(out)} episodes to data/{show}/episodes.json')
    print(f'then run: python3 scripts/normalize-episode-data.py {show}')

if __name__ == '__main__':
    main(*sys.argv[1:])
