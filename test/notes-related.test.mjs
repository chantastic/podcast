// The page lists a guest's other episodes itself; a hand-written link to the same episode is dropped from the notes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropRelatedLinks } from '../src/notes.js';

const related = [{ slug: 'andrew-clark', name: 'Andrew Clark', episodes: [{ number: 27, title: 'React Today and Tomorrow' }, { number: 6, title: 'Async React' }] }];
const notes = `<h2>Links</h2>
<ul>
<li><a href="https://chantastic.fm/episodes/6">6: Async React with Andrew Clark</a> — Andrew on React Podcast in 2018</li>
<li><a href="https://chantastic.fm/episodes/27/">27: React Today and Tomorrow</a> — Our interview with the React Core team in 2018</li>
<li><a href="/episodes/75">75: Sunil Pai on The Future of UI Frameworks</a> on React Podcast</li>
<li><a href="https://twitter.com/sebmarkbage/">Sebastian Markbåge</a> — see also <a href="https://chantastic.fm/episodes/6">episode 6</a></li>
<li><a href="https://example.com/episodes/6">someone else's episode 6</a></li>
</ul>`;

test('list items that link to a related episode are dropped; everything else stays', () => {
  const out = dropRelatedLinks(notes, related, ['https://chantastic.fm']);
  assert.ok(!out.includes('6: Async React with Andrew Clark'));
  assert.ok(!out.includes('27: React Today and Tomorrow'));
  assert.ok(out.includes('75: Sunil Pai'), 'an episode that shares no guest is a topical link and stays');
  assert.ok(out.includes('Sebastian Markbåge'), 'an item whose first link goes elsewhere stays');
  assert.ok(out.includes("someone else's episode 6"), 'another site is not ours');
  assert.equal(out.match(/<li>/g).length, 3);
  assert.ok(out.startsWith('<h2>Links</h2>\n<ul>\n<li><a href="/episodes/75">'));
});
test('nothing related, nothing changed', () => {
  assert.equal(dropRelatedLinks(notes, [], ['https://chantastic.fm']), notes);
  assert.ok(dropRelatedLinks(notes, related).includes('6: Async React with Andrew Clark'), 'an absolute link is only ours when its origin is listed');
  assert.equal(dropRelatedLinks('', related), '');
});

// People cards (episode page) vs the plain list (feed).
import { creditsCardsHtml, creditsHtml, composeNotes, FEATURING_SLOT } from '../src/notes.js';
const cardPeople = [
  { slug: 'chantastic', name: 'chantastic', role: 'host', links: { x: 'https://x.com/chantastic' }, imageKey: 'reactpodcast/people/chantastic.jpg' },
  { slug: 'tom', name: 'Tom <PW>', role: 'guest', links: { x: 'https://twitter.com/mojombo', github: 'https://github.com/mojombo' } },
];
const cardOpts = { imageUrl: (p) => (p.imageKey ? `https://chantastic.fm/media/${p.imageKey}` : null), personHref: (p) => `/people/${p.slug}` };
test('people cards: guest first, a face and a name that both link to the person page, role, links', () => {
  const html = creditsCardsHtml(cardPeople, cardOpts);
  assert.ok(html.startsWith('<h2>Featuring</h2>\n<ul class="people">'));
  assert.ok(html.indexOf('Tom &lt;PW&gt;') < html.indexOf('>chantastic<'), 'guest before host');
  assert.ok(html.includes('<img src="https://chantastic.fm/media/reactpodcast/people/chantastic.jpg" alt="" width="56" height="56" loading="lazy" decoding="async">'));
  assert.ok(html.includes('<a class="name" href="/people/chantastic">chantastic</a><span class="meta">Host · <a href="https://x.com/chantastic">'));
  assert.ok(html.includes('<span aria-hidden="true">T</span>'), 'no photo: an initial');
  assert.equal(creditsCardsHtml([], cardOpts), '');
});
test('the feed keeps the plain list; only the page asks for cards', () => {
  const show = { notesFromEntities: true };
  const notes = `<p>Intro.</p>\n${FEATURING_SLOT}<h2>Links</h2>`;
  const feed = composeNotes(show, notes, { people: cardPeople });
  const page = composeNotes(show, notes, { people: cardPeople }, { credits: (p) => creditsCardsHtml(p, cardOpts) });
  assert.ok(feed.includes(creditsHtml(cardPeople)) && !feed.includes('<img') && !feed.includes('class='));
  assert.ok(page.includes('<ul class="people">') && page.indexOf('<ul class="people">') < page.indexOf('<h2>Links</h2>'));
});
