#!/usr/bin/env python3
"""Emit SQL that upserts data/<show>/episodes.json into D1.
usage: scripts/seed-d1.py <show-id> > seed.sql   (then: wrangler d1 execute podcast-host --remote --file seed.sql)
"""
import sys, json
def q(v):
    if v is None: return 'NULL'
    if isinstance(v, bool): return '1' if v else '0'
    if isinstance(v, int): return str(v)
    return "'" + str(v).replace("'", "''") + "'"
COLS = ['show_id','number','guid','guid_is_permalink','title','itunes_title','pub_date','published_at','duration','duration_seconds','episode_type','explicit','author','rss_author','summary','subtitle','keywords','description_html','content_html','transcript_html','audio_key','audio_bytes','audio_type','image_key','slug','legacy_token']
KEYS = [None,'number','guid','guidIsPermaLink','title','itunesTitle','pubDate','publishedAt','duration','durationSeconds','episodeType','explicit','author','rssAuthor','summary','subtitle','keywords','descriptionHtml','contentHtml','transcriptHtml','audioKey','audioBytes','audioType','imageKey','slug','legacyToken']
def statements(show):
    for e in json.load(open(f'data/{show}/episodes.json')):
        vals = [q(show)] + [q(e[k]) for k in KEYS[1:]]
        yield f"INSERT OR REPLACE INTO episodes ({','.join(COLS)}) VALUES ({','.join(vals)});"
if __name__ == '__main__':
    for s in statements(sys.argv[1]): print(s)
