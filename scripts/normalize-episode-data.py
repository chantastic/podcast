#!/usr/bin/env python3
"""Consistency and typo/malformed-data pass over data/<show>/episodes.json.

The verbatim Simplecast import (and the original show notes) stay in the archive.
This script is the reviewed cleanup: heading structure, typo/link repairs, HTTPS
upgrades, and HTML well-formedness. It is idempotent.

It also applies any still-matching entries in data/<show>/content-fixes.json
(the same file import-simplecast.py applies at import time).

usage: scripts/normalize-episode-data.py <show-id>

Does not change GUIDs, enclosure URLs/length, pubDate, duration, or titles
(title changes belong in a review list for the host; this script never edits title
or itunesTitle).
"""
import json, re, sys
from collections import defaultdict
from pathlib import Path

SHOW = sys.argv[1]
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data' / SHOW / 'episodes.json'
FIXES = ROOT / 'data' / SHOW / 'content-fixes.json'

# Hosts where HTTPS was checked and failed (cert, 403/410/timeout). Leave http:// as written.
HTTP_LEAVE_HOSTS = {
    'newsletter.fullstackreact.com',
    'nightowlsbook.com',
    'rachelnabors.com',
    'tom.thesnail.org',
    'useez.dev',
    'www.blackgirlscode.com', 'blackgirlscode.com',
    'www.cracked.com', 'cracked.com',
    'www.famfamfam.com', 'famfamfam.com',
    'www.inf.ed.ac.uk', 'inf.ed.ac.uk',
    'www.rubymotion.com', 'rubymotion.com',
    'reactivex.io',  # this specific old docs path 404s on https
}

# Invalid or superseded hrefs (exact match on the href value).
HREF_REPLACE = {
    'http://conf2016': 'https://conf2016.reactjs.org',
    'http://facebook.github.io/react-native/': 'https://reactnative.dev/',
}

# Bare <a>text</a> (no href) → official URL, or None to unwrap to plain text.
BARE_A_HREF = {
    'Tribe of Mentors': 'https://tribeofmentors.com',
    'Yarn Workspaces': 'https://yarnpkg.com/features/workspaces',
    'Apollo 3.0': 'https://www.apollographql.com/docs/react',
    'Apollo Server': 'https://www.apollographql.com/docs/apollo-server',
    'Prisma': 'https://www.prisma.io',
    'Jest': 'https://jestjs.io',
    'Storybook': 'https://storybook.js.org',
    'AWS Fargate': 'https://aws.amazon.com/fargate',
    # People / videos: do not invent profile or video URLs.
    'Chris Wanstrath': None,
    'Rob Cameron': None,
    'David Price': None,
    'RedwoodJS Authentication in 5 minutes': None,
    'Redwood deploy targets': None,
}

THANKYOU_H2 = re.compile(
    r'<h2>\s*Thank [Yy]ou [Tt]o [Oo]ur [Ss]ponsors?:\s*(?:<a href="[^"]*">)?([^<]+?)(?:</a>)?\s*</h2>',
    re.I,
)
SPONSOR_H2 = re.compile(
    r'<h2>\s*(?:Sponsers?|Sponser|Sponsor|Sponsored\s+By:?)\s*</h2>',
    re.I,
)
LINKS_H2 = re.compile(
    r'<h2>\s*(?:Notes\s*(?:&amp;|&)\s*Links|Links\s+and\s+Notes|Notes\s+and\s+Links)\s*</h2>',
    re.I,
)
MD_SPONSERS = re.compile(r'^[ \t]*#{1,6}[ \t]+Sponsers?[ \t]*$', re.M | re.I)
BARE_AMP = re.compile(r'&(?!(?:[a-zA-Z][a-zA-Z0-9]*|#\d+|#x[0-9a-fA-F]+);)')
HTTP_HREF = re.compile(r'''href=(["'])(http://[^"']+)\1''')
BARE_A = re.compile(r'<a>([^<]*)</a>')
HOST_RE = re.compile(r'^https?://([^/]+)')

log = defaultdict(list)  # issue-type → list of (episode, detail)


def record(kind, n, detail=''):
    log[kind].append((n, detail))


def apply_content_fixes(e, fixes):
    for fx in fixes.get(str(e['number']), []):
        if fx.get('field') == ['_skip']:
            continue
        for f in fx['field']:
            if f in ('title', 'itunesTitle'):
                raise SystemExit(f'refused to apply a content-fix to {f} on episode {e["number"]}')
            v = e.get(f) or ''
            find, repl = fx['find'], fx['replace']
            if find not in v:
                continue  # already applied or field mismatch
            # If the replacement extends the find (Tillman → Tillmann), skip
            # occurrences that are already the corrected form.
            if repl.startswith(find):
                extra = re.escape(repl[len(find):])
                if extra and re.search(re.escape(find) + r'(?!' + extra + r')', v) is None:
                    continue
            e[f] = v.replace(find, repl)
            # The naive replace above can still hit a prefix of the corrected
            # form when find is a prefix of replace. Do those with a regex.
            if repl.startswith(find) and repl != find:
                extra = re.escape(repl[len(find):])
                e[f] = re.sub(re.escape(find) + r'(?!' + extra + r')', repl, v)
            record('content-fix', e['number'], fx.get('why', fx['find'][:60]))


def normalize_headings(html, n):
    orig = html

    def thankyou(m):
        name = m.group(1).strip()
        record('heading-thankyou', n, name)
        return f'<h3>{name}</h3>'

    html, c = THANKYOU_H2.subn(thankyou, html)
    if c:
        html = insert_sponsors_h2_before_first_converted_h3(html, orig, n)

    def sp(m):
        record('heading-sponsor-section', n, m.group(0))
        return '<h2>Sponsors</h2>'
    html = SPONSOR_H2.sub(sp, html)
    html = MD_SPONSERS.sub(lambda m: (record('heading-sponsor-section', n, m.group(0)) or '<h2>Sponsors</h2>'), html)

    html = LINKS_H2.sub(lambda m: (record('heading-links', n, m.group(0)) or '<h2>Links</h2>'), html)

    html, c = re.subn(r'<p><strong>Featuring</strong></p>', '<h2>Featuring</h2>', html)
    if c:
        record('heading-featuring', n, f'{c}x <p><strong>Featuring</strong></p>')

    # imgIX is the same sponsor as imgix
    html, c = re.subn(r'<h3>imgIX</h3>', '<h3>imgix</h3>', html)
    if c:
        record('heading-imgix', n, '')

    # ep 99: <h3>Sponsor</h3><p>Infinite Red</p> → standard section
    html, c = re.subn(
        r'<h3>\s*Sponsor\s*</h3>\s*<p>Infinite Red</p>',
        '<h2>Sponsors</h2><h3>Infinite Red</h3>',
        html,
    )
    if c:
        record('heading-ep99-sponsor', n, '')
    # ep 99: BLM was a sibling of <h3>Sponsor</h3>. After that becomes an h2 section,
    # promote BLM to h2 so it matches episodes 100–104 and is not inside Sponsors.
    if n == 99:
        html, c2 = re.subn(
            r'<h3>\s*Black Lives Matter\s*</h3>',
            '<h2>Black Lives Matter</h2>',
            html,
            count=1,
        )
        if c2:
            record('heading-ep99-blm', n, '')
    return html


def insert_sponsors_h2_before_first_converted_h3(html, orig, n):
    """After thank-you h2s become h3s, add a single <h2>Sponsors</h2> before the first one
    if it isn't already there. Only for headings we actually converted (present as thank-you in orig).
    """
    names = [m.group(1).strip() for m in THANKYOU_H2.finditer(orig)]
    if not names:
        # orig already converted (idempotent) or no thank-you headings
        return html
    first = names[0]
    needle = f'<h3>{first}</h3>'
    i = html.find(needle)
    if i == -1:
        return html
    prefix = html[max(0, i - 40):i]
    if '<h2>Sponsors</h2>' in prefix:
        return html
    record('heading-sponsors-wrap', n, first)
    return html[:i] + '<h2>Sponsors</h2>\n' + html[i:]


def upgrade_http(html, n):
    def repl(m):
        q, url = m.group(1), m.group(2)
        if url in HREF_REPLACE:
            new = HREF_REPLACE[url]
            record('href-replace', n, f'{url} -> {new}')
            return f'href={q}{new}{q}'
        host = HOST_RE.search(url)
        host = host.group(1).lower() if host else ''
        if host in HTTP_LEAVE_HOSTS:
            record('http-left', n, url)
            return m.group(0)
        if url.startswith('http://'):
            new = 'https://' + url[len('http://'):]
            record('http-to-https', n, url)
            return f'href={q}{new}{q}'
        return m.group(0)
    return HTTP_HREF.sub(repl, html)


def fix_bare_anchors(html, n):
    def repl(m):
        text = m.group(1)
        if text in BARE_A_HREF:
            href = BARE_A_HREF[text]
            if href:
                record('bare-a-href', n, f'{text} -> {href}')
                return f'<a href="{href}">{text}</a>'
            record('bare-a-unwrap', n, text)
            return text
        record('bare-a-unknown', n, text)
        return text  # unwrap unknowns so they are not broken links
    return BARE_A.sub(repl, html)


def escape_bare_amps(html, n):
    # First, the "&&" typo between names (ep 57)
    if '&&' in html:
        html = html.replace('&&', '&')
        record('amp-double', n, '&& -> &')
    def repl(m):
        record('bare-ampersand', n, html[max(0, m.start() - 20):m.end() + 20])
        return '&amp;'
    return BARE_AMP.sub(repl, html)


def dedupe_toptal(html, n):
    block = (
        '<h3>Toptal</h3>\n'
        '<p>Plug into jobs with top Silicon Valley and Fortune 500 clients.<br />\n'
        "You can work however and wherever like — at a rate that you set.<br />\n"
        "Do you have what it takes to join the world's top 3% of of freelance developers.<br />\n"
        '<a href="https://www.toptal.com/freelance/jobs?utm_source=influencer_campaigns&amp;utm_medium=talent&amp;utm_content=toptaljobs.com">Toptal</a>'
    )
    # Count complete identical "<h3>Toptal</h3>\n<p>…career.</p>" blocks
    pat = re.compile(
        r'(<h3>Toptal</h3>\s*<p>Plug into jobs with top Silicon Valley and Fortune 500 clients\.<br />\s*'
        r'You can work however and wherever (?:you )?like — at a rate that you set\.<br />\s*'
        r"Do you have what it takes to join the world's top 3% of (?:of )?freelance developers\.<br />\s*"
        r'Get started with <a href="[^"]+">Toptal</a> today\.<br />\s*'
        r'Go to <a href="[^"]+">toptaljobs.com</a> and take back control of your career\.</p>\s*){2}',
        re.S,
    )
    def keep_one(m):
        # return a single copy (first match of one block)
        one = re.search(
            r'<h3>Toptal</h3>\s*<p>Plug into jobs.*?career\.</p>\s*',
            m.group(0),
            re.S,
        )
        record('duplicate-sponsor-block', n, 'removed duplicate Toptal paragraph')
        return one.group(0) if one else m.group(0)
    return pat.sub(keep_one, html, count=1)


def global_text_typos(s, n, field):
    """Typos safe to apply in any non-title text field (not URLs)."""
    if not s:
        return s
    orig = s
    # Do not touch titles here (caller won't pass them).
    # Lookahead so "Weststrate" / "Tillmann" (already correct) are not rewritten.
    regex_reps = [
        (r'Michel Westrate(?!e)', 'Michel Weststrate'),
        (r'Nikolai Tillman(?!n)', 'Nikolai Tillmann'),  # author/rssAuthor; notes already use Tillmann
    ]
    for a, b in regex_reps:
        if re.search(a, s):
            s = re.sub(a, b, s)
            record('typo', n, f'{field}: {a} -> {b}')
    reps = [
        ('Level Up Totorials', 'Level Up Tutorials'),
        ('web developmer', 'web developer'),
        ('Honebadger.io', 'Honeybadger.io'),
        ('using using', 'using'),
        ('of of freelance', 'of freelance'),
        ('wherever like', 'wherever you like'),
        ('join us a donating', 'join us in donating'),
        ('Checkout Alex', 'Check out Alex'),
        ('what he things declarative', 'what he thinks declarative'),
        ("They’re discussion goes", 'Their discussion goes'),
        ("Let's Program Like It's  1999", "Let's Program Like It's 1999"),
    ]
    for a, b in reps:
        if a in s:
            s = s.replace(a, b)
            record('typo', n, f'{field}: {a} -> {b}')
    # Product name spelling, but not inside URLs or already-GitHub
    def github_word(m):
        # leave if this is inside an href or already "GitHub"
        return 'GitHub'
    # Replace "Github" when not preceded by / or . (path/host)
    s2, c = re.subn(r'(?<![./])Github\b', 'GitHub', s)
    if c:
        s = s2
        record('github-spelling', n, f'{field}: {c}x')
    return s


def point_html_fixes(html, n):
    """Episode-specific link repairs in show notes (also listed in content-fixes.json)."""
    reps = {
        35: [
            ('<a href="https://mattperry.photography">Github</a>, <a href="https://github.com/InventingWithMonster">Website</a>',
             '<a href="https://github.com/InventingWithMonster">GitHub</a>, <a href="https://mattperry.photography">Website</a>'),
        ],
        49: [
            ('href="https://twitter.com/mweststrate"', 'href="https://twitter.com/stolinski"'),
        ],
        50: [
            ('href=""', 'href="https://www.youtube.com/watch?v=nOscsODuol4"'),
        ],
        77: [
            ('<a href="https://github.com/leebyron">Website</a>, <a href="https://leebyron.com">GitHub</a>',
             '<a href="https://github.com/leebyron">GitHub</a>, <a href="https://leebyron.com">Website</a>'),
        ],
        95: [
            ('<a href="https://mastery.games/">Twitter</a>',
             '<a href="https://twitter.com/geddski">Twitter</a>'),
        ],
        14: [
            ('href="https://github.com/hshoff/vx">GitHub</a>',
             'href="https://github.com/hshoff">GitHub</a>'),
        ],
        71: [
            ('href="https://twitter.com/en_js?lang=en"',
             'href="https://twitter.com/en_js"'),
        ],
        118: [
            ('href="https://gist.github.com/jcreighton"',
             'href="https://github.com/jcreighton"'),
        ],
        121: [
            ('Tim Neutkens — <a href="https://twitter.com/timneutkens">Twitter</a>, <a href="https://github.com/tylermcginnis">GitHub</a>',
             'Tim Neutkens — <a href="https://twitter.com/timneutkens">Twitter</a>, <a href="https://github.com/timneutkens">GitHub</a>'),
            ('chantastic — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/timneutkens">GitHub</a>',
             'chantastic — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>'),
        ],
    }
    for find, repl in reps.get(n, []):
        if find in html:
            html = html.replace(find, repl)
            record('link-repair', n, find[:80])
    return html


def canonicalize_social_hrefs(html, n):
    """mobile.twitter.com → twitter.com; drop ?lang= query strings on profile URLs."""
    def mobile(m):
        q, url = m.group(1), m.group(2)
        rest = url[len('https://mobile.twitter.com'):]  # '' or '/...'
        new = 'https://twitter.com' + (rest if rest else '')
        record('mobile-twitter', n, url)
        return f'href={q}{new}{q}'
    html = re.sub(r'href=(["\'])(https://mobile\.twitter\.com(?:/[^"\']*)?)\1', mobile, html)
    def lang(m):
        q, url = m.group(1), m.group(2)
        new = re.sub(r'\?lang=[a-zA-Z_-]+$', '', url)
        if new != url:
            record('twitter-query', n, url)
        return f'href={q}{new}{q}'
    html = re.sub(r'href=(["\'])(https://(?:twitter|x)\.com/[^"\'?]+\?lang=[^"\']+)\1', lang, html)
    return html


def normalize_html(html, n):
    if not html:
        return html
    html = point_html_fixes(html, n)
    html = global_text_typos(html, n, 'html')
    html = normalize_headings(html, n)
    html = dedupe_toptal(html, n)
    html = fix_bare_anchors(html, n)
    html = upgrade_http(html, n)
    html = canonicalize_social_hrefs(html, n)
    html = escape_bare_amps(html, n)
    return html


def main():
    eps = json.load(open(DATA))
    fixes = json.load(open(FIXES)) if FIXES.exists() else {}
    identity = {}
    for e in eps:
        identity[e['number']] = {
            'guid': e['guid'],
            'title': e['title'],
            'itunesTitle': e['itunesTitle'],
            'pubDate': e['pubDate'],
            'duration': e['duration'],
            'durationSeconds': e['durationSeconds'],
            'audioBytes': e['audioBytes'],
            'audioKey': e['audioKey'],
            'source.enclosureUrl': e.get('source', {}).get('enclosureUrl'),
        }
        apply_content_fixes(e, fixes)
        # HTML fields stay in sync (they were identical in the source feed).
        html = normalize_html(e['descriptionHtml'], e['number'])
        e['descriptionHtml'] = html
        e['contentHtml'] = html
        for f in ('author', 'rssAuthor', 'summary', 'subtitle', 'keywords'):
            new = global_text_typos(e.get(f), e['number'], f)
            if new != e.get(f):
                e[f] = new
        # identity check
        idn = identity[e['number']]
        assert e['guid'] == idn['guid']
        assert e['title'] == idn['title']
        assert e['itunesTitle'] == idn['itunesTitle']
        assert e['pubDate'] == idn['pubDate']
        assert e['duration'] == idn['duration']
        assert e['durationSeconds'] == idn['durationSeconds']
        assert e['audioBytes'] == idn['audioBytes']
        assert e['audioKey'] == idn['audioKey']
        assert e.get('source', {}).get('enclosureUrl') == idn['source.enclosureUrl']

    blob = json.dumps(eps)
    for bad in ('Tillmannn', 'Weststratee'):
        if bad in blob:
            raise SystemExit(f'refused to write: corrupted spelling {bad!r} present')
    for e in eps:
        for f, v in e.items():
            if isinstance(v, str) and any(ord(ch) < 32 and ch not in '\n\t\r' for ch in v):
                raise SystemExit(f'refused to write: control character in episode {e["number"]} {f}')

    json.dump(eps, open(DATA, 'w'), indent=1, ensure_ascii=False)
    open(DATA, 'a').write('\n')

    print(f'wrote {len(eps)} episodes to {DATA.relative_to(ROOT)}')
    print('\n== changes by type ==')
    for kind in sorted(log):
        eps_n = sorted({n for n, _ in log[kind]})
        print(f'  {kind}: {len(log[kind])} on {len(eps_n)} episodes {eps_n[:20]}{"..." if len(eps_n)>20 else ""}')
        for n, d in log[kind][:6]:
            if d:
                print(f'      ep{n}: {d[:120]}')


if __name__ == '__main__':
    main()
