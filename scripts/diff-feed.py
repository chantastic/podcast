#!/usr/bin/env python3
"""Item-by-item diff of a rebuilt feed against the source feed.
usage: scripts/diff-feed.py <source.xml> <new.xml>   (prints a report; exit 1 if a MUST-MATCH field differs)
"""
import sys, xml.etree.ElementTree as ET
NS = {'itunes': 'http://www.itunes.com/dtds/podcast-1.0.dtd', 'content': 'http://purl.org/rss/1.0/modules/content/',
      'podcast': 'https://podcastindex.org/namespace/1.0', 'atom': 'http://www.w3.org/2005/Atom'}
MUST = ['guid', 'guid@isPermaLink', 'title', 'pubDate', 'itunes:duration', 'enclosure@length', 'enclosure@type']
FIELDS = MUST + ['itunes:title', 'itunes:episode', 'itunes:episodeType', 'itunes:explicit', 'itunes:author', 'author',
                 'itunes:summary', 'itunes:subtitle', 'itunes:keywords', 'description', 'content:encoded',
                 'enclosure@url', 'link', 'itunes:image@href', 'podcast:transcript@url']
CHANNEL = ['title', 'description', 'link', 'copyright', 'language', 'pubDate', 'lastBuildDate', 'generator', 'image/url', 'image/link',
           'atom:link@href', 'itunes:type', 'itunes:summary', 'itunes:author', 'itunes:explicit', 'itunes:image@href',
           'itunes:new-feed-url', 'itunes:keywords', 'itunes:owner/itunes:name', 'itunes:owner/itunes:email',
           'itunes:category@text', 'podcast:guid', 'itunes:block']
def get(el, f):
    path, _, attr = f.partition('@')
    if path == 'atom:link':
        x = next((a for a in el.findall('atom:link', NS) if a.get('rel') == 'self'), None)
    else:
        x = el.find(path, NS)
    if x is None: return None
    return x.get(attr) if attr else (x.text or '').strip()
def short(v, n=110):
    if v is None: return '(absent)'
    v = v.replace('\n', '\\n'); return v if len(v) <= n else v[:n] + '…'
def main(a, b):
    A = ET.parse(a).getroot().find('channel'); B = ET.parse(b).getroot().find('channel')
    out = []; bad = 0
    out.append('== CHANNEL ==')
    for f in CHANNEL:
        va, vb = get(A, f), get(B, f)
        if va != vb: out.append(f'  {f}: {short(va)}  ->  {short(vb)}')
    ia = {i.find('guid').text: i for i in A.findall('item')}; ib = {i.find('guid').text: i for i in B.findall('item')}
    out.append(f'\n== ITEMS == source {len(ia)}  new {len(ib)}  missing {len(set(ia)-set(ib))}  extra {len(set(ib)-set(ia))}')
    for g in sorted(set(ia) - set(ib)): out.append(f'  MISSING guid {g}'); bad += 1
    for g in sorted(set(ib) - set(ia)): out.append(f'  EXTRA guid {g}'); bad += 1
    summary = {}
    order = [i.find('guid').text for i in A.findall('item')]
    for g in order:
        if g not in ib: continue
        x, y = ia[g], ib[g]
        diffs = []
        for f in FIELDS:
            va, vb = get(x, f), get(y, f)
            if va != vb:
                diffs.append((f, va, vb)); summary[f] = summary.get(f, 0) + 1
                if f in MUST: bad += 1
        if diffs:
            out.append(f'\n-- #{get(x, "itunes:episode")} {get(x, "title")}  [guid {g}]')
            for f, va, vb in diffs: out.append(f'  {"!! " if f in MUST else ""}{f}: {short(va)}  ->  {short(vb)}')
    head = ['== SUMMARY: items with a difference, per field ==']
    for f in FIELDS: head.append(f'  {f:24s} {summary.get(f, 0):4d}  {"MUST MATCH" if f in MUST else ""}')
    head.append(f'  must-match violations: {bad}')
    print('\n'.join(head + [''] + out))
    return 1 if bad else 0
if __name__ == '__main__': sys.exit(main(*sys.argv[1:]))
