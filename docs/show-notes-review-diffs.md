# Show notes review diffs

Before/after diffs for the chantastic.fm show-notes review (wrong link targets, leftover Simplecast self-links, leaked markdown, structure, and verified name typos). Item GUIDs, pubDates, audio, and transcripts were not changed. Episode 44 `simplecast.com` and `graphqlpatterns.simplecast.fm` links were left in place as requested.

## Grep counts

| Check | Before | After |
| --- | --- | --- |
| `simplecast` URL hits in notes | 2 in episodes [44] | 2 in episodes [44] (ep 44 left as requested) |
| Leaked markdown (`](`, `**`, `<li>[`, `[text](`) | 10 episodes (19, 44, 50, 61, 67, 83, 87, 88, 94, 104) | 0 episodes (none) |

37 episodes changed: 8, 10, 19, 31, 34, 36, 42, 43, 44, 50, 52, 54, 56, 58, 60, 61, 62, 63, 64, 67, 68, 69, 75, 77, 83, 84, 86, 87, 88, 90, 93, 94, 98, 99, 102, 104, 106.

## Episode 8: 8: React Perf Devtool with Nitin Tulswani

Changes:
- descriptionHtml, contentHtml: Featuring label was Kurt Kemple but the links, title, and episode are Nitin Tulswani (Kurt is the guest on episode 13)

### descriptionHtml

```diff
--- episode 8 descriptionHtml (before)
+++ episode 8 descriptionHtml (after)
@@ -1,7 +1,7 @@
 <p>Nitin Tulswani is a prolific developer and the creator of react-perf-devtool, a library that helps with profiling the performance of your React components since react-addons-perf was deprecated in React 16. In this episode we discuss Nitin's approach to writing code and the motivation behind several of his open source projects.</p>
 <h2>Featuring</h2>
 <ul>
-<li>Kurt Kemple — <a href="https://twitter.com/NTulswani">Twitter</a>, <a href="https://github.com/nitin42">GitHub</a></li>
+<li>Nitin Tulswani — <a href="https://twitter.com/NTulswani">Twitter</a>, <a href="https://github.com/nitin42">GitHub</a></li>
 <li>Michael Jackson — <a href="https://twitter.com/mjackson">Twitter</a>, <a href="https://github.com/mjackson">GitHub</a>, <a href="https://mjackson.me/">Website</a></li>
 </ul>
 <p><strong>Notes</strong></p>
```

## Episode 10: 10: Codesandbox with Ives van Hoorne

Changes:
- descriptionHtml, contentHtml: Remove the duplicate Featuring heading

### descriptionHtml

```diff
--- episode 10 descriptionHtml (before)
+++ episode 10 descriptionHtml (after)
@@ -1,5 +1,4 @@
 <p>Ives van Hoorne is the creator of Codesandbox; an online code editor written completely in React. Although Codesandbox is written in React, it can be used to build applications for any front-end framework.</p>
-<h2>Featuring</h2>
 <h2>Featuring</h2>
 <ul>
 <li>Ives van Hoorne — <a href="https://twitter.com/compuives">Twitter</a>, <a href="https://github.com/CompuIves">GitHub</a>, <a href="https://ivesvh.com">Website</a></li>
```

## Episode 19: 19: Supporting Open Source with Michael Jackson

Changes:
- descriptionHtml, contentHtml: Broken markdown for Michael Jackson's React Rally 2017 talk; video is https://www.youtube.com/watch?v=2rhkgB8Cohc

### descriptionHtml

```diff
--- episode 19 descriptionHtml (before)
+++ episode 19 descriptionHtml (after)
@@ -9,7 +9,7 @@
 <li><a href="https://www.shadowbox-js.com">Shadowbox.js</a> — Michael's first open source project</li>
 <li><a href="https://reacttraining.com/react-router/">React Router</a></li>
 <li><a href="https://unpkg.com/">UNPKG</a> — A CDN for NPM</li>
-<li>[UNPKG: The CDN for everything on npm] — Michael's 2017 React Rally talk on web modules</li>
+<li><a href="https://www.youtube.com/watch?v=2rhkgB8Cohc">UNPKG: The CDN for everything on npm</a> — Michael's 2017 React Rally talk on web modules</li>
 <li><a href="https://caniuse.com/#search=modules">Can I use <code>modules</code></a> — Browser support for <code>script type=&quot;module&quot;</code></li>
 <li><a href="https://opencollective.com/babel">Babel on Open Collective</a> — Support JavaScript innovation by donating</li>
 </ul>
```

## Episode 31: 31: Hooks are Mixins with Ryan Florence

Changes:
- descriptionHtml, contentHtml: Typo in the visible @handle; twitter.com status URL left unchanged

### descriptionHtml

```diff
--- episode 31 descriptionHtml (before)
+++ episode 31 descriptionHtml (after)
@@ -16,6 +16,6 @@
 <li><a href="https://www.npmjs.com/package/react-cache">react-cache</a></li>
 <li><a href="https://reactjs.org/blog/2018/03/29/react-v-16-3.html#component-lifecycle-changes">Component Lifecycle Changes</a></li>
 <li><a href="https://reactjs.org/docs/hooks-overview.html">Hooks docs</a></li>
-<li><a href="https://twitter.com/dan_abramov/status/980365369360769024">&quot;Mixins are the future of React&quot; — @dan_abromov</a></li>
+<li><a href="https://twitter.com/dan_abramov/status/980365369360769024">&quot;Mixins are the future of React&quot; — @dan_abramov</a></li>
 <li><a href="https://www.youtube.com/watch?v=wXLf18DsV-I">Ryan's talk &quot;90% Cleaner React with Hooks&quot;</a></li>
 </ul>
```

## Episode 34: 34: Just Use a Button with Jen Luker

Changes:
- descriptionHtml, contentHtml: Remove unbalanced trailing ')' on the 99% Invisible link line

### descriptionHtml

```diff
--- episode 34 descriptionHtml (before)
+++ episode 34 descriptionHtml (after)
@@ -8,7 +8,7 @@
 <ul>
 <li><a href="https://www.pscp.tv/chantastic/1yNGaXbXzRlKj">Fiber Arts Circle on  Periscope</a></li>
 <li><a href="https://en.wikipedia.org/wiki/Jacquard_loom">Jacquard loom on Wikipedia</a></li>
-<li>99% Invisible Podcast <a href="https://99percentinvisible.org/episode/kids-clothes-articles-of-interest-1/">Kids: Articles of Interest #1</a> — discussing Jacquard Loom and connection to software)</li>
+<li>99% Invisible Podcast <a href="https://99percentinvisible.org/episode/kids-clothes-articles-of-interest-1/">Kids: Articles of Interest #1</a> — discussing Jacquard Loom and connection to software</li>
 <li><a href="https://www.youtube.com/watch?v=dbZQwTvlBN4">Knitting Is Coding | Lindiwe Matlali | TEDxBeaconStreet</a></li>
 <li><a href="https://www.youtube.com/watch?v=8E9AEZjglqI">Accessibility: Beyond the Basics</a> — Jen's talk on accessibility</li>
 <li><a href="https://www.youtube.com/watch?v=cfzFZIouydY">Chain React 2018: Be a React Native A11y</a> —  Jen's talk on accessibility in React Native</li>
```

## Episode 36: 36: Be Wrong with Shawn Swyx Wang. On what's new in React, how best to learn, and what's going on in r/reactjs

Changes:
- descriptionHtml, contentHtml: Intro typo: he uses Shawn / swyx; Featuring and summary already said Shawn
- descriptionHtml, contentHtml: Matching Sean→Shawn in the intro sentence

### descriptionHtml

```diff
--- episode 36 descriptionHtml (before)
+++ episode 36 descriptionHtml (after)
@@ -1,6 +1,6 @@
-<p>Sean Swyx Wang moderates and organizes r/reactjs on Reddit.<br />
+<p>Shawn Swyx Wang moderates and organizes r/reactjs on Reddit.<br />
 He also works on developer experience at Netlify.<br />
-Sean is a voracious learner and loves to share what he's learning and believes that everyone — regardless of experience — should &quot;learn in public&quot;.</p>
+Shawn is a voracious learner and loves to share what he's learning and believes that everyone — regardless of experience — should &quot;learn in public&quot;.</p>
 <p>Chantastic asks him about what's new in React and how r/reactjs is helping developers learn React, get connected in the community, and find jobs.</p>
 <p>They discuss strategies for being a lifelong learner, how to get started in React, the growth of React's API surface area, Hooks, Suspense, Concurrent Mode, designing APIs, and the future of React.</p>
 <h2>Featuring</h2>
```

## Episode 42: 42: Build Dumb Shit with Sara Vieira. On being you, "change the world" bullshit, succeeding against mental illness, and teaching what you know.

Changes:
- descriptionHtml, contentHtml: Typo: Sara Vieira's meme site is titled Sara's Meme Photos (meme.iamsaravieira.com)

### descriptionHtml

```diff
--- episode 42 descriptionHtml (before)
+++ episode 42 descriptionHtml (after)
@@ -10,7 +10,7 @@
 <h2>Links</h2>
 <ul>
 <li><a href="https://www.youtube.com/watch?v=bovBQtB_PDo">Your brain doesn't have a fix flag</a></li>
-<li><a href="https://meme.iamsaravieira.com">Sarah Memes</a></li>
+<li><a href="https://meme.iamsaravieira.com">Sara Memes</a></li>
 <li><a href="https://makefrontendshitagain.party">Make Frontend Shit Again</a></li>
 <li><a href="https://brainfork.wtf">Brainfork.wtf</a> — A podcast about mental health &amp; tech</li>
 <li><a href="https://github.com/SaraVieira/cssx">CSSX</a> — CSS in MDX</li>
```

## Episode 43: 43: Dive In with Jamon Holmgren. On Career, Consultancy, Conference Organization, Open Source, and Courageous Entrepreneurship

Changes:
- descriptionHtml, contentHtml: Michael Chan's secondCareerDevs episode was wrongly linked to Jamon Holmgren's; match episode 39's URL

### descriptionHtml

```diff
--- episode 43 descriptionHtml (before)
+++ episode 43 descriptionHtml (after)
@@ -15,7 +15,7 @@
 <h2>Links</h2>
 <ul>
 <li><a href="https://secondcareerdevs.com/episodes/jamon-holmgren">Construction Worker &amp; Home Designer Turned Software Engineer and Business Owner</a> — Jamon Holmgren on secondCareerDevs</li>
-<li><a href="https://secondcareerdevs.com/episodes/jamon-holmgren">Home Grown Accountant to Software Engineer</a> — Michael Chan on secondCareerDevs</li>
+<li><a href="https://secondcareerdevs.com/episodes/michael-chan">Home Grown Accountant to Software Engineer</a> — Michael Chan on secondCareerDevs</li>
 <li><a href="https://infinite.red">Infinite Red</a> — Experts in mobile &amp; web technologies. We create beautiful, functional mobile apps and websites</li>
 <li><a href="https://academy.infinite.red">Infinite Red Academy</a> — Engaging, Hands-On React Native Training</li>
 <li><a href="https://github.com/infinitered">Infinite Red on GitHub</a> — Engaging, Hands-On React Native Training
```

## Episode 44: 44: Create Value for Others with Nader Dabit. On podcasting, speaking, mobile devrel at AWS Amplify, AppSync for simple GraphQL servers, and his new book React Native in Action.

Changes:
- descriptionHtml, contentHtml: Convert leaked ** podreact19** markdown to a strong tag

### descriptionHtml

```diff
--- episode 44 descriptionHtml (before)
+++ episode 44 descriptionHtml (after)
@@ -13,7 +13,7 @@
 Chantastic is doing a free React primer in the month of May.<br />
 Signup to learn more: <a href="https://reactpodcast.com/news">https://reactpodcast.com/news</a>.</p>
 <h2>Manning Discount for React</h2>
-<p>Use the discount code ** podreact19** for a discount on all <a href="https://manning.com">Manning</a> books, including <a href="https://www.manning.com/books/react-native-in-action">React Native in Action</a>.</p>
+<p>Use the discount code <strong>podreact19</strong> for a discount on all <a href="https://manning.com">Manning</a> books, including <a href="https://www.manning.com/books/react-native-in-action">React Native in Action</a>.</p>
 <h2>Links</h2>
 <ul>
 <li><a href="https://devchat.tv/react-native-radio/">React Native Radio</a></li>
```

## Episode 50: 50: Code and Trust with Saron Yitbarek

Changes:
- descriptionHtml, contentHtml: Broken markdown (closing ] instead of ) ) for CodeNewbie; URL verified

### descriptionHtml

```diff
--- episode 50 descriptionHtml (before)
+++ episode 50 descriptionHtml (after)
@@ -14,7 +14,7 @@
 <li><a href="https://www.npr.org/people/5201175/michel-martin">Michel Martin</a> — Weekend Host, All Things Considered</li>
 <li><a href="https://www.wnycstudios.org/story/htt-howard-schultz">Starbucks’ Howard Schultz Doesn’t Sleep—But Don’t Blame the Coffee</a> — Alec Baldwin’s abrupt interview style on Here’s the Thing</li>
 <li><a href="https://www.vox.com/recode-decode-podcast-kara-swisher">Recode Decode</a> — <a href="https://twitter.com/karaswisher">Kara Swisher</a>’s podcast on Vox</li>
-<li>[CodeNewbie](https://www.codenewbie.org] — Most supportive community of programmers and people learning to code</li>
+<li><a href="https://www.codenewbie.org">CodeNewbie</a> — Most supportive community of programmers and people learning to code</li>
 <li><a href="https://www.codenewbie.org/chat">#CodeNewbie Twitter Chats</a> — Join our weekly #CodeNewbie twitter chat, every Wed @ 9PM EST</li>
 <li><a href="https://www.youtube.com/watch?v=NYaj-CDSqzI">Saron Yitbarek of CodeNewbie at Red Hat Summit 2018</a> — “Code and…”</li>
 <li><a href="https://codelandconf.com">Codeland</a> — The only conference designed for new and growing developers, July 22 in New York</li>
```

## Episode 52: 52: Be Visible with Sophia Shoemaker

Changes:
- descriptionHtml, contentHtml: Remove the empty Links heading

### descriptionHtml

```diff
--- episode 52 descriptionHtml (before)
+++ episode 52 descriptionHtml (after)
@@ -16,7 +16,6 @@
 <li>Sophia Shoemaker — <a href="https://twitter.com/wisecobbler">Twitter</a>, <a href="https://www.fullstackreact.com/">Fullstack React</a>, <a href="http://newsletter.fullstackreact.com/">Newsletter</a></li>
 <li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
 </ul>
-<h2>Links</h2>
 <h2>Sponsors</h2>
 <p><a href="https://www.g2i.co/?utm_source=React_radio_podcast&amp;utm_medium=Podcast%20Link">G2i</a> is a hiring platform for remote developers devoted exclusively to React and React Native.</p>
 <p>Check out <a href="https://www.g2i.co/?utm_source=React_radio_podcast&amp;utm_medium=Podcast%20Link">G2i</a> today and get matched with React &amp; React Native roles that are fully remote at companies who are serious about quality engineering.</p>
```

## Episode 54: 54: Get Access with Aaron Cannon

Changes:
- descriptionHtml, contentHtml, summary, subtitle: Intro typo: Featuring and his site (cannonaccess.com, twitter.com/cannona) already use Cannon

### descriptionHtml

```diff
--- episode 54 descriptionHtml (before)
+++ episode 54 descriptionHtml (after)
@@ -1,4 +1,4 @@
-<p>This week, we talk accessibility pitfalls with Aaron Canon.</p>
+<p>This week, we talk accessibility pitfalls with Aaron Cannon.</p>
 <p>Aaron is the co-founder and chief accessibility engineer at Accessible360 — where he uses his experience as a blind developer to improve real-world accessibility for all citizens of the web.</p>
 <p>He shares his first-hand experience on which practices work, which ones are bogus, where to focus our accessibility efforts, and which libraries provide the best starting point.</p>
 <p>I learned a ton. You will too.</p>
```

### summary

```diff
--- episode 54 summary (before)
+++ episode 54 summary (after)
@@ -1,4 +1,4 @@
-This week, we talk accessibility pitfalls with Aaron Canon.
+This week, we talk accessibility pitfalls with Aaron Cannon.
 
 Aaron is the co-founder and chief accessibility engineer at Accessible360 — where he uses his experience as a blind developer to improve real-world accessibility for all citizens of the web.
 
```

### subtitle

```diff
--- episode 54 subtitle (before)
+++ episode 54 subtitle (after)
@@ -1,4 +1,4 @@
-This week, we talk accessibility pitfalls with Aaron Canon.
+This week, we talk accessibility pitfalls with Aaron Cannon.
 
 Aaron is the co-founder and chief accessibility engineer at Accessible360 — where he uses his experience as a blind developer to improve real-world accessibility for all citizens of the web.
 
```

## Episode 56: 56: Paul Henschel on React Spring

Changes:
- descriptionHtml, contentHtml: Remove the dangling dash after the Three.js Fundamentals link (no description was present)

### descriptionHtml

```diff
--- episode 56 descriptionHtml (before)
+++ episode 56 descriptionHtml (after)
@@ -17,7 +17,7 @@
 <li><a href="https://github.com/drcmda/react-three-fiber">react-three-fiber</a>—👌A React-renderer for Three.js</li>
 <li><a href="https://www.npmjs.com/package/react-reconciler">react-reconciler</a> — an experimental package for creating custom React renderers</li>
 <li><a href="https://www.awwwards.com">awwwards</a> — The awards of design, creativity and innovation on the internet</li>
-<li><a href="https://threejsfundamentals.org/threejs/lessons/threejs-fundamentals.html">Three.js Fundamentals</a> —</li>
+<li><a href="https://threejsfundamentals.org/threejs/lessons/threejs-fundamentals.html">Three.js Fundamentals</a></li>
 <li><a href="https://github.com/Yomguithereal/react-blessed">react-blessed</a> — A react renderer for blessed</li>
 <li><a href="https://reactpodcast.com/35">React Podcast episode 35 with Matt Perry on Pose and Popmotion</a></li>
 <li>alec larson's react europe talk</li>
```

## Episode 58: 58: Eve Porcello on Learning GraphQL

Changes:
- descriptionHtml, contentHtml, summary, subtitle: Typo: Eve Porcello's co-author/husband is Alex Banks

### descriptionHtml

```diff
--- episode 58 descriptionHtml (before)
+++ episode 58 descriptionHtml (after)
@@ -1,5 +1,5 @@
 <p>This week we talk with Eve Porcello about getting started with GraphQL.</p>
-<p>She is the co-author of Learning React and Learning GraphQL. She travels the world with husband Alex bank teaching JavaScript and telling jokes.</p>
+<p>She is the co-author of Learning React and Learning GraphQL. She travels the world with husband Alex Banks teaching JavaScript and telling jokes.</p>
 <p>We talk about comedy and code and how to engage audiences with a little bit of funny.</p>
 <p>This is a great episode if you want to add a little GraphQL to your stack or learn how to give a hilarious conference talks.</p>
 <hr />
```

### summary

```diff
--- episode 58 summary (before)
+++ episode 58 summary (after)
@@ -1,6 +1,6 @@
 This week we talk with Eve Porcello about getting started with GraphQL.
 
-She is the co-author of Learning React and Learning GraphQL. She travels the world with husband Alex bank teaching JavaScript and telling jokes.
+She is the co-author of Learning React and Learning GraphQL. She travels the world with husband Alex Banks teaching JavaScript and telling jokes.
 
 We talk about comedy and code and how to engage audiences with a little bit of funny.
 
```

### subtitle

```diff
--- episode 58 subtitle (before)
+++ episode 58 subtitle (after)
@@ -1,6 +1,6 @@
 This week we talk with Eve Porcello about getting started with GraphQL.
 
-She is the co-author of Learning React and Learning GraphQL. She travels the world with husband Alex bank teaching JavaScript and telling jokes.
+She is the co-author of Learning React and Learning GraphQL. She travels the world with husband Alex Banks teaching JavaScript and telling jokes.
 
 We talk about comedy and code and how to engage audiences with a little bit of funny.
 
```

## Episode 60: 60: James K Nelson on React with the Buzzwords

Changes:
- descriptionHtml, contentHtml: Typo: Derek Sivers (sivers.org); twitter/URL left unchanged
- descriptionHtml, contentHtml: Typo in Dan Abramov's name in link text; twitter.com URL left unchanged

### descriptionHtml

```diff
--- episode 60 descriptionHtml (before)
+++ episode 60 descriptionHtml (after)
@@ -8,8 +8,8 @@
 </ul>
 <h2>Links</h2>
 <ul>
-<li><a href="https://www.ted.com/talks/derek_sivers_weird_or_just_different/transcript?language=en">Weird, or just different?</a> — Derek Siver’s TED talk on Japanese vs American street naming</li>
-<li><a href="https://twitter.com/dan_abramov/status/707194615359741952?s=20">Dan Abromov’s tweet about React without buzzwords</a></li>
+<li><a href="https://www.ted.com/talks/derek_sivers_weird_or_just_different/transcript?language=en">Weird, or just different?</a> — Derek Sivers’ TED talk on Japanese vs American street naming</li>
+<li><a href="https://twitter.com/dan_abramov/status/707194615359741952?s=20">Dan Abramov’s tweet about React without buzzwords</a></li>
 <li><a href="https://jamesknelson.com/learn-react-fundamentals-sans-buzzwords/">Learn React’s fundamentals without the buzzwords</a></li>
 <li><a href="https://amzn.to/2ZeRTCo">The Little Schemer</a> — The book we mention that uses the Socratic method to teach functional programming</li>
 <li><a href="https://www.railstutorial.org/">railstutorial.org</a> — How chantastic learned Rails</li>
```

## Episode 61: 61: Phani Raju on the GitHub Package Registry

Changes:
- descriptionHtml, contentHtml: Broken markdown with 'About releases' as a fake URL; link the 2013 GitHub blog announcement of Releases
- descriptionHtml, contentHtml: Close the unclosed parenthesis in the LFS link text

### descriptionHtml

```diff
--- episode 61 descriptionHtml (before)
+++ episode 61 descriptionHtml (after)
@@ -11,8 +11,8 @@
 <h2>Links</h2>
 <ul>
 <li><a href="https://github.blog/2019-05-10-introducing-github-package-registry/">Introducing GitHub Package Registry</a></li>
-<li>[GitHub Releases](About releases) on the GitHub blog</li>
-<li><a href="https://github.blog/2015-04-08-announcing-git-large-file-storage-lfs/">Announcing Git Large File Storage (LFS</a> on The GitHub Blog</li>
+<li><a href="https://github.blog/2013-07-02-release-your-software/">GitHub Releases</a> on the GitHub blog</li>
+<li><a href="https://github.blog/2015-04-08-announcing-git-large-file-storage-lfs/">Announcing Git Large File Storage (LFS)</a> on The GitHub Blog</li>
 <li><a href="https://en.wikipedia.org/wiki/Supply_chain_attack">Supply chain attack</a> on Wikipedia</li>
 <li><a href="https://haacked.com/archive/2018/11/28/package-manager-trust/">The Problem of Package Manager Trust</a> by Phil Haack</li>
 <li><a href="https://github.com/dear-github/dear-github">Dear GitHub</a> — 📨 An open letter to GitHub from the maintainers of open source projects</li>
```

## Episode 62: 62: Chris Biscardi on Gatsby Themes and Developing a Content Pipeline

Changes:
- descriptionHtml, contentHtml: Typo in the egghead profile link text; Featuring already said Chris Biscardi

### descriptionHtml

```diff
--- episode 62 descriptionHtml (before)
+++ episode 62 descriptionHtml (after)
@@ -9,7 +9,7 @@
 </ul>
 <h2>Links</h2>
 <ul>
-<li><a href="https://egghead.io/instructors/chris-biscardi">Chris Biscardy</a> — Egghead instructor profile</li>
+<li><a href="https://egghead.io/instructors/chris-biscardi">Chris Biscardi</a> — Egghead instructor profile</li>
 <li><a href="https://github.com/ChristopherBiscardi/gatsby-mdx">gatsby-mdx</a> — Gatsby+MDX • Transformers, CMS UI Extensions, and Ecosystem Components for ambitious projects</li>
 <li><a href="https://mdxjs.com">MDX</a> — Markdown for the component era</li>
 <li><a href="https://www.gatsbyjs.org/docs/themes/what-are-gatsby-themes/">What Are Gatsby Themes?</a>, Gatsby doc</li>
```

## Episode 63: 63: Val Geisler on Communicating with Your Audience

Changes:
- descriptionHtml, contentHtml: Remove consecutive <br /> tags between the notes list and Sponsors

### descriptionHtml

```diff
--- episode 63 descriptionHtml (before)
+++ episode 63 descriptionHtml (after)
@@ -24,8 +24,6 @@
 <li><a href="https://valgeisler.com/tdps">The Dinner Party Strategy</a> — Val's strategy for writing email people actually read</li>
 <li><a href="https://joelhooks.com">Joel Hooks</a> at <a href="https://egghead.io">Egghead</a> — because we mentioned him a few times 😻</li>
 </ul>
-<br />
-<br />
 <h2>Sponsors</h2>
 <h3>Level Up Tutorials</h3>
 <p>Become a better web developer with <a href="https://www.leveluptutorials.com">Level Up Tutorials</a>.<br />
```

## Episode 64: 64: Chris Toomey on TypeScript, GraphQL, and Product Thinking

Changes:
- descriptionHtml, contentHtml: Remove the dangling dash after the Bike Shed 204 link (no description was present)

### descriptionHtml

```diff
--- episode 64 descriptionHtml (before)
+++ episode 64 descriptionHtml (after)
@@ -26,7 +26,7 @@
 <li><a href="https://code.visualstudio.com/api/language-extensions/language-server-extension-guide">Language Server Extension Guide</a></li>
 <li><a href="https://neovim.io">neovim</a></li>
 <li><a href="https://www.onivim.io">onivim</a></li>
-<li><a href="https://bikeshed.fm/episodes/204">204: I Don't Like Rest</a> —</li>
+<li><a href="https://bikeshed.fm/episodes/204">204: I Don't Like Rest</a></li>
 <li><a href="https://bikeshed.fm/episodes/206">206: No-One Wants to be the Canary</a> — Chris on GraphQL and designing endpoints vs exposing types</li>
 <li><a href="https://reactpodcast.com/58">58: Eve Porcello on Learning GraphQL</a></li>
 </ul>
```

## Episode 67: 67: Swizec Teller on Hustle and Focus

Changes:
- descriptionHtml, contentHtml: Remove a stray opening bracket before a quoted Ethel Barrett line (not a markdown link)

### descriptionHtml

```diff
--- episode 67 descriptionHtml (before)
+++ episode 67 descriptionHtml (after)
@@ -19,7 +19,7 @@
 <h3>Other links</h3>
 <ul>
 <li><a href="https://www.youtube.com/watch?v=v5ZvL4as2y0">Rocks, Pebbles, Sand Story</a> — on YouTube</li>
-<li>[&quot;We would worry less about what others think of us if we realized how seldom they do.&quot; — <a href="https://www.goodreads.com/quotes/78288-we-would-worry-less-about-what-others-think-of-us">Ethel Barrett</a></li>
+<li>&quot;We would worry less about what others think of us if we realized how seldom they do.&quot; — <a href="https://www.goodreads.com/quotes/78288-we-would-worry-less-about-what-others-think-of-us">Ethel Barrett</a></li>
 <li><a href="https://twitter.com/search?q=%40swizec%20income&amp;src=typed_query">Candid @swizec tweets on &quot;income&quot;</a></li>
 <li><a href="https://en.wikipedia.org/wiki/FIRE_movement">FIRE movement</a> — on Wikipedia</li>
 <li><a href="https://www.mrmoneymustache.com">Mr. Money Mustache</a></li>
```

## Episode 68: 68: Lara Schenck on CSS Algorithms and Turd-Driven Development

Changes:
- descriptionHtml, contentHtml: Featuring typo: Lara Schenck (notlaura.com, CSS-Tricks / laras126); intro already correct

### descriptionHtml

```diff
--- episode 68 descriptionHtml (before)
+++ episode 68 descriptionHtml (after)
@@ -6,7 +6,7 @@
 It's — hands down — my favorite talk of 2019.</p>
 <h2>Featuring</h2>
 <ul>
-<li>Lara Schenk — <a href="https://twitter.com/laras126">Twitter</a>, <a href="https://notlaura.com">Website</a>, <a href="https://github.com/laras126">GitHub</a></li>
+<li>Lara Schenck — <a href="https://twitter.com/laras126">Twitter</a>, <a href="https://notlaura.com">Website</a>, <a href="https://github.com/laras126">GitHub</a></li>
 <li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://chan.dev/blog">Website</a>, <a href="https://github.com/chantastic">GitHub</a></li>
 </ul>
 <h2>Links</h2>
```

## Episode 69: 69: The Suspense is Almost Over — A Pre-ReactConf Concurrent React Rundown with Swyx

Changes:
- descriptionHtml, contentHtml: Andrew Clark's Fiber Architecture write-up was linked to Dan Abramov's Twitter; acdlite is Andrew's handle (repo github.com/acdlite/react-fiber-architecture already correct)
- descriptionHtml, contentHtml: Move/remove the <br /> that was inside the Ivy article anchor

### descriptionHtml

```diff
--- episode 69 descriptionHtml (before)
+++ episode 69 descriptionHtml (after)
@@ -16,7 +16,7 @@
 Create fast and secure sites and dynamic apps with JavaScript, APIs, and prerendered Markup, served without web servers</li>
 <li><a href="https://www.youtube.com/watch?v=nLF0n9SACd4">Beyond React 16 | JSConf Iceland 2018</a> Dan Abramov's introduction to Async React (eventually Concurrent React) at JSConf Iceland 2018</li>
 <li><a href="https://reactjs.org/docs/codebase-overview.html#fiber-reconciler">Fiber Reconciler</a> doc on reactjs.org</li>
-<li><a href="https://github.com/acdlite/react-fiber-architecture">React Fiber Architecture</a> — a gist by <a href="https://twitter.com/dan_abramov">Andrew Clark</a></li>
+<li><a href="https://github.com/acdlite/react-fiber-architecture">React Fiber Architecture</a> — a gist by <a href="https://twitter.com/acdlite">Andrew Clark</a></li>
 <li><a href="https://www.youtube.com/watch?time_continue=3&amp;v=ZCuYPiUIONs">A Cartoon Intro to Fiber</a> — a talk by <a href="https://twitter.com/linclark">Lin Clark</a> at React Conf 2017</li>
 <li><a href="https://twitter.com/dan_abramov/status/1184987041676845056">Dan's Tweet</a> on ConcurrentMode and how it informs other React APIs</li>
 <li><a href="https://conf2019.reactjs.org/event.html?frank">Building The New Facebook With React and Relay</a> — an upcoming talk by <a href="https://twitter.com/frankyan">Frank Yan</a> and <a href="https://twitter.com/catchingash">Ashley Watkins</a> on Building The New Facebook With React and Relay</li>
@@ -33,8 +33,7 @@
 <li><a href="https://svelte.dev">SVELTE</a> — Cybernetically enhanced web apps</li>
 <li><a href="https://glimmerjs.com">glimmer</a> — Fast and light-weight UI components for the web<br />
 With the attention to detail you've come to expect from Ember</li>
-<li><a href="https://blog.angularindepth.com/all-you-need-to-know-about-ivy-the-new-angular-engine-9cde471f42cf">All you need to know about Ivy, The new Angular engine!<br />
-</a> — An article that seems to suggest it has everything you need to know about a thing I know nothing about</li>
+<li><a href="https://blog.angularindepth.com/all-you-need-to-know-about-ivy-the-new-angular-engine-9cde471f42cf">All you need to know about Ivy, The new Angular engine!</a> — An article that seems to suggest it has everything you need to know about a thing I know nothing about</li>
 </ul>
 <h2>Sponsors</h2>
 <h3>Infinite Red</h3>
```

## Episode 75: 75: Sunil Pai on The Future of UI Frameworks

Changes:
- summary, subtitle: Summary typo: Sunil Pai (twitter.com/threepointone); body and Featuring already correct

### summary

```diff
--- episode 75 summary (before)
+++ episode 75 summary (after)
@@ -1,4 +1,4 @@
-React Core Team member Suil Pai in the chair today.
+React Core Team member Sunil Pai in the chair today.
 
 React is a complicated project. It's open source but lead by facebook. That's a hard pill for many to swollow. But, for it, we get a framework that's battle-tested at facebook scale — every experimental API tested by billions of users.
 
```

### subtitle

```diff
--- episode 75 subtitle (before)
+++ episode 75 subtitle (after)
@@ -1,4 +1,4 @@
-React Core Team member Suil Pai in the chair today.
+React Core Team member Sunil Pai in the chair today.
 
 React is a complicated project. It's open source but lead by facebook. That's a hard pill for many to swollow. But, for it, we get a framework that's battle-tested at facebook scale — every experimental API tested by billions of users.
 
```

## Episode 77: 77: Lee Byron — From PHP to React and GraphQL

Changes:
- descriptionHtml, contentHtml: PHP link reused the Web Foundation URL; point it at the Wikipedia PHP page the text claims

### descriptionHtml

```diff
--- episode 77 descriptionHtml (before)
+++ episode 77 descriptionHtml (after)
@@ -15,7 +15,7 @@
 <ul>
 <li><a href="https://www.youtube.com/watch?v=vG8WpLr6y_U&amp;t=2s">Let's Program Like It's 1999 | Lee Byron</a> — from React  Conf 2019</li>
 <li><a href="https://en.wikipedia.org/wiki/Links_(web_browser)">Links (web browser)</a> on Wikipedia</li>
-<li><a href="https://webfoundation.org/2019/03/web-birthday-30/">PHP</a> on Wikipedia</li>
+<li><a href="https://en.wikipedia.org/wiki/PHP">PHP</a> on Wikipedia</li>
 <li><a href="https://en.wikipedia.org/wiki/LAMP_(software_bundle)">LAMP stack</a> on Wikipedia</li>
 <li><a href="https://www.w3.org/People/Berners-Lee/">Tim Berners-Lee</a> on w3.org</li>
 <li><a href="https://webfoundation.org/2019/03/web-birthday-30/">30 years on, what’s next #ForTheWeb?</a> on webfoundatios.org</li>
```

## Episode 83: 83: David Khourshid on XState, Statecharts, and the Future of Designer—Coder Collaboration

Changes:
- descriptionHtml, contentHtml: Broken markdown for the Cucumber syntax Wikipedia page; URL verified

### descriptionHtml

```diff
--- episode 83 descriptionHtml (before)
+++ episode 83 descriptionHtml (after)
@@ -49,7 +49,7 @@
 <li><a href="https://github.com/davidkpiano/xstate/tree/master/packages/xstate-test">@xstate/test</a></li>
 <li><a href="https://github.com/davidkpiano/xstate-test-demo">xstate-test-demo</a></li>
 <li><a href="https://en.wikipedia.org/wiki/Given-When-Then">Given-When-Then</a> on Wikipedia</li>
-<li>[Cucumber syntax]https://en.wikipedia.org/wiki/Cucumber_(software)#Syntax) on Wikipedia</li>
+<li><a href="https://en.wikipedia.org/wiki/Cucumber_(software)#Syntax">Cucumber syntax</a> on Wikipedia</li>
 </ul>
 </li>
 <li><a href="https://www.adobe.com/products/xd.html">Adobe Xd</a></li>
```

## Episode 84: 84: Max Stoiber on Finding Luck in Open Source

Changes:
- descriptionHtml, contentHtml: Typo: Nik Graf (twitter.com/nikgraf left unchanged)
- descriptionHtml, contentHtml: Typo: Glen Maddern (twitter.com/glenmaddern left unchanged)

### descriptionHtml

```diff
--- episode 84 descriptionHtml (before)
+++ episode 84 descriptionHtml (after)
@@ -16,10 +16,10 @@
 <li><a href="https://news.ycombinator.com">hackernews</a></li>
 <li><a href="https://www.youtube.com/watch?v=hwdeUG_gySI">I want you to contribute to open source</a> — Max's Talk at React Rally 2017</li>
 <li><a href="https://stripe.com/open-source">Stripe open source</a></li>
-<li><a href="https://twitter.com/nikgraf">Nick Graph</a></li>
+<li><a href="https://twitter.com/nikgraf">Nik Graf</a></li>
 <li><a href="https://twitter.com/JedWatson">Jed Watson</a></li>
 <li><a href="https://www.thinkmill.com.au/">thinkmill</a></li>
-<li><a href="https://twitter.com/glenmaddern">Glen Madden</a></li>
+<li><a href="https://twitter.com/glenmaddern">Glen Maddern</a></li>
 <li><a href="https://github.com/css-modules/css-modules">CSS Modules</a></li>
 <li><a href="https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Template_literals">tagged-template literal</a></li>
 <li><a href="https://twitter.com/mxstbr/status/1037245204812759040">styled-components v4 announcement tweet</a></li>
```

## Episode 86: 86: Maggie Appleton on the Power of Mental Models

Changes:
- descriptionHtml, contentHtml: Wrap unlinked Maintainers Anonymous in an anchor to the show's site

### descriptionHtml

```diff
--- episode 86 descriptionHtml (before)
+++ episode 86 descriptionHtml (after)
@@ -46,7 +46,7 @@
 <li><a href="https://illustrated.dev/resources">illustrated.dev</a></li>
 <li><a href="https://twitter.com/jhooks">Joel Hooks</a></li>
 <li><a href="https://maggieappleton.com/meat-planet">Meat Planet — The Illustrated Notes</a></li>
-<li><a href="https://maintainersanonymous.com/gift/">Maggie Appleton on Open Source as a Gift</a> on [Maintainers Anonymous] with <a href="https://twitter.com/left_pad">Henry Zhu</a></li>
+<li><a href="https://maintainersanonymous.com/gift/">Maggie Appleton on Open Source as a Gift</a> on <a href="https://maintainersanonymous.com">Maintainers Anonymous</a> with <a href="https://twitter.com/left_pad">Henry Zhu</a></li>
 </ul>
 <h2>Sponsors</h2>
 <p>Build a beautiful functional React or React Native app with <a href="https://reactpodcast.infinite.red">Infinite Red</a>.<br />
```

## Episode 87: 87: Chris Biscardi on a Post-Webpack Web Development

Changes:
- descriptionHtml, contentHtml: illustrated.dev was unlinked markdown and the live domain has been hijacked; link a Wayback snapshot of Maggie Appleton's original site

### descriptionHtml

```diff
--- episode 87 descriptionHtml (before)
+++ episode 87 descriptionHtml (after)
@@ -15,7 +15,7 @@
 <li><a href="https://aws.amazon.com/lambda/">AWS Lambda</a></li>
 <li><a href="https://store.egghead.io/product/party-corgi-tank-top">Party Corgi Tank Top</a></li>
 <li><a href="https://twitter.com/jhooks">Joel Hooks</a> on Twitter</li>
-<li>[illustrated.dev] — Illastrated Explanations &amp; Notes by <a href="https://twitter.com/mappletons">Maggie Appleton</a></li>
+<li><a href="https://web.archive.org/web/20250824201941/https://illustrated.dev/">illustrated.dev</a> — Illastrated Explanations &amp; Notes by <a href="https://twitter.com/mappletons">Maggie Appleton</a></li>
 <li><a href="https://reactpodcast.com/86">86: Maggie Appleton on the Power of Mental Models</a> — last week’s episode with Maggie on illustrated.dev and the power of cognative metaphors</li>
 <li><a href="https://egghead.io/courses/composable-gatsby-themes?af=1x80ad">Composable Gatsby Themes</a> course on <a href="https://egghead.io/s/1gc8y">egghead</a></li>
 <li><a href="https://egghead.io/courses/build-an-app-with-react-suspense?af=1x80ad">Build an App with React Suspense</a> course on <a href="https://egghead.io/s/1gc8y">egghead</a></li>
```

## Episode 88: 88: Adam Wathan on Making Your Own Money, Refactoring UI, and tailwindcss

Changes:
- descriptionHtml, contentHtml: Adam Wathan's egghead instructor link pointed at Chris Biscardi
- descriptionHtml, contentHtml: Convert leaked [tailwindui] (url) markdown to a proper anchor
- descriptionHtml, contentHtml: Un-nest the broken markdown link for Adam Wathan's first book; URL verified

### descriptionHtml

```diff
--- episode 88 descriptionHtml (before)
+++ episode 88 descriptionHtml (after)
@@ -3,13 +3,13 @@
 He shares a look into what it took to make Refactoring UI and Tailwind CSS smash hits.</p>
 <h2>Featuring</h2>
 <ul>
-<li>Adam Wathan — <a href="https://twitter.com/adamwathan">Twitter</a>, <a href="https://adamwathan.me">Website</a>, <a href="https://github.com/adamwathan">GitHub</a>, <a href="https://egghead.io/instructors/chris-biscardi?af=1x80ad">egghead</a></li>
+<li>Adam Wathan — <a href="https://twitter.com/adamwathan">Twitter</a>, <a href="https://adamwathan.me">Website</a>, <a href="https://github.com/adamwathan">GitHub</a>, <a href="https://egghead.io/instructors/adam-wathan?af=1x80ad">egghead</a></li>
 <li>chantastic — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://chan.dev/blog">Website</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://egghead.io/instructors/michael-chan?af=1x80ad">egghead</a></li>
 </ul>
 <h2>Links</h2>
 <ul>
 <li><a href="https://tailwindcss.com">tailwindcss</a> — A utility-first CSS framework for rapidly building custom designs</li>
-<li>[tailwindui] (https://tailwindui.com/) — Beautiful UI components, crafted by the creators of Tailwind CSS</li>
+<li><a href="https://tailwindui.com/">tailwindui</a> — Beautiful UI components, crafted by the creators of Tailwind CSS</li>
 <li><a href="https://refactoringui.com">Refactoring UI</a> — Design awesome UIs by yourself using specific tactics explained from a developer’s point-of-view</li>
 <li><a href="https://twitter.com/adamwathan/status/1233517884619546631">tailwindui launch tweet</a></li>
 <li><a href="https://tailwindcss.com/docs/utility-first/">Utility-First</a> — description on tailwindcss.com</li>
@@ -20,7 +20,7 @@
 <li><a href="https://course.testdrivenlaravel.com">Test Driven Laravel</a> — A course by Adam Wathan</li>
 <li><a href="https://www.reaper.fm">Reaper</a> — A complete digital audio production application</li>
 <li><a href="https://twitter.com/steveschoger">Steve Schoger</a></li>
-<li>[Refactoring to Collections](https://adamwathan.me/refactoring-to-collections](https://adamwathan.me/refactoring-to-collections/) — Adam’s first book</li>
+<li><a href="https://adamwathan.me/refactoring-to-collections/">Refactoring to Collections</a> — Adam’s first book</li>
 <li><a href="https://nathanbarry.com">Nathan Berry</a></li>
 <li><a href="https://app.convertkit.com/referrals/l/d1832c9f-f4a0-40f6-94a8-e87e7e9f95f6">ConvertKit</a></li>
 <li>Full Stack Radio episodes mentioned
```

## Episode 90: 90: chantastic on Faith, Family, and Finding Your Place

Changes:
- descriptionHtml, contentHtml: Typo: Jed Watson (twitter.com/jedwatson left unchanged)

### descriptionHtml

```diff
--- episode 90 descriptionHtml (before)
+++ episode 90 descriptionHtml (after)
@@ -28,7 +28,7 @@
 <li>Original React Podcast squad
 <ul>
 <li><a href="https://twitter.com/zachcodes">Zach Silveira</a></li>
-<li><a href="https://twitter.com/jedwatson">Jed Waston</a></li>
+<li><a href="https://twitter.com/jedwatson">Jed Watson</a></li>
 <li><a href="https://twitter.com/naman34">Naman Goel</a></li>
 </ul>
 </li>
```

## Episode 93: 93: Domitrius Clark on Building Community and Surviving Code Bootcamp

Changes:
- descriptionHtml, contentHtml, summary, subtitle: Intro typo: his own Twitter, GitHub, and egghead profiles use Domitrius; Featuring already did
- descriptionHtml, contentHtml: Typo in Chris Biscardi's name (twitter.com/chrisbiscardi)

### descriptionHtml

```diff
--- episode 93 descriptionHtml (before)
+++ episode 93 descriptionHtml (after)
@@ -1,4 +1,4 @@
-<p>Dimitrius Clark joins us to drop some good nuggets on building community.<br />
+<p>Domitrius Clark joins us to drop some good nuggets on building community.<br />
 We talk about his meetup Reactadelphia, tips for finding the best Code Bootcamps, and how to supercharge your career after graduation — using all the corniest career advice.</p>
 <h2>Featuring</h2>
 <ul>
@@ -27,7 +27,7 @@
 <li><a href="https://www.youtube.com/watch?v=tpNmPKjPSFQ">Write Fewer Tests! From Automation to Autogeneration - David Khourshid - React Rally 2019</a></li>
 <li><a href="https://discordapp.com/invite/S9Gdagv">Party Corgi Network</a>
 <ul>
-<li><a href="https://twitter.com/chrisbiscardi">Chris Biscrdi</a></li>
+<li><a href="https://twitter.com/chrisbiscardi">Chris Biscardi</a></li>
 </ul>
 </li>
 <li><a href="https://www.codenewbie.org">CodeNewbie</a> — the most supportive community of programmers<br />
```

### summary

```diff
--- episode 93 summary (before)
+++ episode 93 summary (after)
@@ -1,2 +1,2 @@
-Dimitrius Clark joins us to drop some good nuggets on building community.
+Domitrius Clark joins us to drop some good nuggets on building community.
 We talk about his meetup Reactadelphia, tips for finding the best Code Bootcamps, and how to supercharge your career after graduation — using all the corniest career advice.
```

### subtitle

```diff
--- episode 93 subtitle (before)
+++ episode 93 subtitle (after)
@@ -1,2 +1,2 @@
-Dimitrius Clark joins us to drop some good nuggets on building community.
+Domitrius Clark joins us to drop some good nuggets on building community.
 We talk about his meetup Reactadelphia, tips for finding the best Code Bootcamps, and how to supercharge your career after graduation — using all the corniest career advice.
```

## Episode 94: 94: Matt Perry on Magic Motion and React Performance Anxiety

Changes:
- descriptionHtml, contentHtml: Convert broken markdown/backticks for the SyncLayout source file; the blob URL still 200s

### descriptionHtml

```diff
--- episode 94 descriptionHtml (before)
+++ episode 94 descriptionHtml (after)
@@ -19,7 +19,7 @@
 <li><a href="https://twitter.com/search?q=%40framer%20magic%20motion&amp;src=typed_query">@framer magic motion</a> search on Twitter</li>
 <li><a href="https://aerotwist.com/blog/flip-your-animations/">FLIP Your Animations</a> by <a href="https://twitter.com/aerotwist">Paul Lewis</a></li>
 <li><a href="https://github.com/framer/motion/blob/0cda664f5f8bce82ae16dbacb5f1560426e465d5/src/components/AnimatePresence/index.tsx">Framer Motion <code>AnimatePresence</code> implementation</a> on GitHub</li>
-<li>[Framer Motion `SyncLayout] implementation](https://github.com/framer/motion/blob/07bc47044780a0399c0e2bd02f74719c22bcaa52/src/components/SyncLayout.tsx) on GitHub</li>
+<li><a href="https://github.com/framer/motion/blob/07bc47044780a0399c0e2bd02f74719c22bcaa52/src/components/SyncLayout.tsx">Framer Motion SyncLayout implementation</a> on GitHub</li>
 <li><a href="https://github.com/react-spring/react-three-fiber">react-three-fiber</a></li>
 </ul>
 <h2>Sponsors</h2>
```

## Episode 98: 98: Joel Hooks on Building egghead.io

Changes:
- descriptionHtml, contentHtml: Egghead Instructors was linked to twitter.com/johnlindquist; no stable instructors index remains (egghead.io/instructors redirects to a generic search), so unlink

### descriptionHtml

```diff
--- episode 98 descriptionHtml (before)
+++ episode 98 descriptionHtml (after)
@@ -1 +1 @@
-<p>Joel Hooks shares the story of <a href="https://egghead.io/s/1gc8y">egghead.io</a>.</p><p>Joel and chantastic talk about doing the work, the overrated role of passion, the power of a grudge, and building yourself into your own boss...</p><h2>Featuring</h2><p>Joel Hooks — <a href="https://twitter.com/jhooks">Twitter</a>, <a href="https://github.com/joelhooks">GitHub</a>, <a href="https://joelhooks.com">Website</a></p><p>chantastic — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev/blog">Website</a></p><h2>Links</h2><ul><li><a href="https://amzn.to/2y9yz25">Rich Dad Poor Dad</a></li><li><a href="https://en.wikipedia.org/wiki/Adobe_Flash">Adobe Flash</a></li><li><a href="https://amzn.to/3d9bzia">So Good They Can’t Ignore You</a> book by Cal Newport</li><li><a href="https://chicago.suntimes.com/bulls/2020/4/17/21223951/michael-jordan-takes-final-shots-at-hall-of-fame-induction">Michael Jordan takes final shots at Hall of Fame induction</a></li><li><a href="https://30x500.com/academy/">30x500</a> product framework by <a href="https://twitter.com/amyhoy">Amy Hoy</a> and <a href="https://twitter.com/alexhillman">Alex Hillman</a></li><li><a href="https://twitter.com/brennandunn">Brennan Dunn</a></li><li><a href="https://twitter.com/nathanbarry">Nathan Berry</a></li><li><a href="https://twitter.com/patio11">Patrick McKenzie</a></li><li><a href="https://www.adobe.com/devnet/actionscript/articles/intro-robotlegs-pt1.html">Introduction to Robotlegs</a> by Joel</li><li><a href="https://angularjs.org">AngularJS</a> — Superheroic JavaScript MVW Framework</li><li><a href="https://baconbiz.com">BaconBiz</a></li><li><a href="https://gumroad.com/l/baconbiz2013sketchnotes">BaconBizConf 2013 Sketchnotes</a> by Joel</li><li><a href="https://gumroad.com/l/consultancyclass">Brennan Dunn’s Consultancy Masterclass Sketchnotes</a> by Joel</li><li><a href="https://twitter.com/johnlindquist">John Lindquist</a></li><li><a href="https://www.railstutorial.org">Rails Tutorial</a></li><li><a href="https://github.com/heartcombo/devise">Devise</a> — Flexible authentication solution for Rails with Warden</li><li><a href="https://twitter.com/johnlindquist">Egghead Instructors</a></li><li><a href="https://amzn.to/3aZa7xn">Stumbling on Happiness</a> book by Daniel Gilbert</li><li><a href="https://twitter.com/cpytel">Chad Pytel</a> — <a href="https://thoughtbot.com">thoughtbot</a> CEO</li><li><a href="https://www.urbandictionary.com/define.php?term=JFDI">JFDI</a> on Urbn Dictionary — “Just fucking do it”</li><li><a href="https://stackingthebricks.com/how-i-increased-conversion-2-4x-with-better-copywriting/">How I increased conversion 2.4x with better copywriting</a> article by Amy Hoy on the Pain, Dream, Fix writing framework</li><li><a href="https://twitter.com/wesbos/status/1055157684855549952">Wes Bos as a Service</a> tweet by <a href="https://twitter.com/wesbos">Wes Bos</a></li><li><a href="https://twitter.com/chrisbiscardi">Chris Biscardi</a></li><li><a href="https://twitter.com/kentcdodds">Kent C Dodds</a></li><li><a href="https://twitter.com/vjthlk">Vojta Holik</a></li><li><a href="https://store.egghead.io">Egghead Swag Store</a><ul><li><a href="https://store.egghead.io/product/party-corgi-tank-top">Party Corgi Tank Top</a></li><li><a href="https://store.egghead.io/product/knit-beanie">Egghead Knit Beanie</a></li></ul></li><li><a href="https://twitter.com/TheLarkInn">Sean Larkin</a></li><li><a href="https://app.convertkit.com/referrals/l/d1832c9f-f4a0-40f6-94a8-e87e7e9f95f6">ConvertKit</a> — Connect with your audience. Make a living doing work you love</li><li><a href="https://justjavascript.com">Just JavaScript</a> — A course by Dan Abramov and Maggie Appleton</li><li><a href="https://www.buildingasecondbrain.com">Building a Second Brain</a> by <a href="https://twitter.com/fortelabs">Tiago Forte</a></li><li><a href="https://roamresearch.com">Roam Research</a></li><li><a href="https://joelhooks.com">My blog is a digital garden, not a blog</a> on joelhooks.com</li></ul><h2>Sponsors</h2><p>Build a beautiful functional React or React Native app with <a href="https://reactpodcast.infinite.red">Infinite Red</a>.</p><p>Get two tickets to the 2021 Chain React conference when you start or refer a new project.</p><p>Visit <a href="https://reactpodcast.infinite.red">reactpodcast.infinite.red</a> for details.</p>
+<p>Joel Hooks shares the story of <a href="https://egghead.io/s/1gc8y">egghead.io</a>.</p><p>Joel and chantastic talk about doing the work, the overrated role of passion, the power of a grudge, and building yourself into your own boss...</p><h2>Featuring</h2><p>Joel Hooks — <a href="https://twitter.com/jhooks">Twitter</a>, <a href="https://github.com/joelhooks">GitHub</a>, <a href="https://joelhooks.com">Website</a></p><p>chantastic — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev/blog">Website</a></p><h2>Links</h2><ul><li><a href="https://amzn.to/2y9yz25">Rich Dad Poor Dad</a></li><li><a href="https://en.wikipedia.org/wiki/Adobe_Flash">Adobe Flash</a></li><li><a href="https://amzn.to/3d9bzia">So Good They Can’t Ignore You</a> book by Cal Newport</li><li><a href="https://chicago.suntimes.com/bulls/2020/4/17/21223951/michael-jordan-takes-final-shots-at-hall-of-fame-induction">Michael Jordan takes final shots at Hall of Fame induction</a></li><li><a href="https://30x500.com/academy/">30x500</a> product framework by <a href="https://twitter.com/amyhoy">Amy Hoy</a> and <a href="https://twitter.com/alexhillman">Alex Hillman</a></li><li><a href="https://twitter.com/brennandunn">Brennan Dunn</a></li><li><a href="https://twitter.com/nathanbarry">Nathan Berry</a></li><li><a href="https://twitter.com/patio11">Patrick McKenzie</a></li><li><a href="https://www.adobe.com/devnet/actionscript/articles/intro-robotlegs-pt1.html">Introduction to Robotlegs</a> by Joel</li><li><a href="https://angularjs.org">AngularJS</a> — Superheroic JavaScript MVW Framework</li><li><a href="https://baconbiz.com">BaconBiz</a></li><li><a href="https://gumroad.com/l/baconbiz2013sketchnotes">BaconBizConf 2013 Sketchnotes</a> by Joel</li><li><a href="https://gumroad.com/l/consultancyclass">Brennan Dunn’s Consultancy Masterclass Sketchnotes</a> by Joel</li><li><a href="https://twitter.com/johnlindquist">John Lindquist</a></li><li><a href="https://www.railstutorial.org">Rails Tutorial</a></li><li><a href="https://github.com/heartcombo/devise">Devise</a> — Flexible authentication solution for Rails with Warden</li><li>Egghead Instructors</li><li><a href="https://amzn.to/3aZa7xn">Stumbling on Happiness</a> book by Daniel Gilbert</li><li><a href="https://twitter.com/cpytel">Chad Pytel</a> — <a href="https://thoughtbot.com">thoughtbot</a> CEO</li><li><a href="https://www.urbandictionary.com/define.php?term=JFDI">JFDI</a> on Urbn Dictionary — “Just fucking do it”</li><li><a href="https://stackingthebricks.com/how-i-increased-conversion-2-4x-with-better-copywriting/">How I increased conversion 2.4x with better copywriting</a> article by Amy Hoy on the Pain, Dream, Fix writing framework</li><li><a href="https://twitter.com/wesbos/status/1055157684855549952">Wes Bos as a Service</a> tweet by <a href="https://twitter.com/wesbos">Wes Bos</a></li><li><a href="https://twitter.com/chrisbiscardi">Chris Biscardi</a></li><li><a href="https://twitter.com/kentcdodds">Kent C Dodds</a></li><li><a href="https://twitter.com/vjthlk">Vojta Holik</a></li><li><a href="https://store.egghead.io">Egghead Swag Store</a><ul><li><a href="https://store.egghead.io/product/party-corgi-tank-top">Party Corgi Tank Top</a></li><li><a href="https://store.egghead.io/product/knit-beanie">Egghead Knit Beanie</a></li></ul></li><li><a href="https://twitter.com/TheLarkInn">Sean Larkin</a></li><li><a href="https://app.convertkit.com/referrals/l/d1832c9f-f4a0-40f6-94a8-e87e7e9f95f6">ConvertKit</a> — Connect with your audience. Make a living doing work you love</li><li><a href="https://justjavascript.com">Just JavaScript</a> — A course by Dan Abramov and Maggie Appleton</li><li><a href="https://www.buildingasecondbrain.com">Building a Second Brain</a> by <a href="https://twitter.com/fortelabs">Tiago Forte</a></li><li><a href="https://roamresearch.com">Roam Research</a></li><li><a href="https://joelhooks.com">My blog is a digital garden, not a blog</a> on joelhooks.com</li></ul><h2>Sponsors</h2><p>Build a beautiful functional React or React Native app with <a href="https://reactpodcast.infinite.red">Infinite Red</a>.</p><p>Get two tickets to the 2021 Chain React conference when you start or refer a new project.</p><p>Visit <a href="https://reactpodcast.infinite.red">reactpodcast.infinite.red</a> for details.</p>
```

## Episode 99: 99: Michael Jackson and Ryan Florence on Remix

Changes:
- descriptionHtml, contentHtml: Typo: Yehuda Katz (twitter.com/wycats left unchanged)

### descriptionHtml

```diff
--- episode 99 descriptionHtml (before)
+++ episode 99 descriptionHtml (after)
@@ -1 +1 @@
-<ul><li><a href="https://remix.run">Remix</a> — a killer React framework from the creators of React router</li><li><a href="https://reacttraining.com/react-router/">React router</a> — Declarative Routing for React</li><li><a href="https://chantastic.fm/episodes/85">85: Michael Jackson on React router v6 and Empathy in Open Source</a> on React Podcast</li><li><a href="https://rubyonrails.org">Ruby on Rails</a></li><li><a href="https://twitter.com/dhh">DHH</a> — David Heinemeier Hansson, inventor or Rails</li><li><a href="https://github.com/turbolinks/turbolinks">Turbolinks</a></li><li><a href="https://github.com/MoOx/pjax">PJAX</a></li><li><a href="https://codeigniter.com">CodeIgniter</a></li><li><a href="https://guides.emberjs.com/release/routing/">Ember routing</a> — inspiration for nested UI</li><li><a href="https://twitter.com/marcysutton">Marcy Sutton</a></li><li><a href="https://reactpodcast.com/episodes/75">75: Sunil Pai on The Future of UI Frameworks</a> on React Podcast</li><li><a href="https://github.com/ReactTraining/react-router/releases/tag/v6.0.0-alpha.4">React Router useLocationPending</a> in v6.0.0-alpha.4 release</li><li><a href="https://reactjs.org/docs/concurrent-mode-intro.html">Concurrent Mode</a> in React</li><li><a href="https://unpkg.com">unpkg</a></li><li><a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching">HTTP caching</a></li><li><a href="https://twitter.com/wycats">Yahuda Katz</a> — creator of ember</li><li><a href="https://twitter.com/tomdale">Tom Dale</a> — creator of ember</li></ul><h2>Sponsors</h2><h3>Infinite Red</h3><p>In over your head with a React or React Native app? Infinite Red can help.<br />They're React Native core contributors who've been designing, building and shipping apps for over 10 years. Head to <a href="https://reactpodcast.infinite.red/">reactpodcast.infinite.red</a> to learn more.</p>
+<ul><li><a href="https://remix.run">Remix</a> — a killer React framework from the creators of React router</li><li><a href="https://reacttraining.com/react-router/">React router</a> — Declarative Routing for React</li><li><a href="https://chantastic.fm/episodes/85">85: Michael Jackson on React router v6 and Empathy in Open Source</a> on React Podcast</li><li><a href="https://rubyonrails.org">Ruby on Rails</a></li><li><a href="https://twitter.com/dhh">DHH</a> — David Heinemeier Hansson, inventor or Rails</li><li><a href="https://github.com/turbolinks/turbolinks">Turbolinks</a></li><li><a href="https://github.com/MoOx/pjax">PJAX</a></li><li><a href="https://codeigniter.com">CodeIgniter</a></li><li><a href="https://guides.emberjs.com/release/routing/">Ember routing</a> — inspiration for nested UI</li><li><a href="https://twitter.com/marcysutton">Marcy Sutton</a></li><li><a href="https://reactpodcast.com/episodes/75">75: Sunil Pai on The Future of UI Frameworks</a> on React Podcast</li><li><a href="https://github.com/ReactTraining/react-router/releases/tag/v6.0.0-alpha.4">React Router useLocationPending</a> in v6.0.0-alpha.4 release</li><li><a href="https://reactjs.org/docs/concurrent-mode-intro.html">Concurrent Mode</a> in React</li><li><a href="https://unpkg.com">unpkg</a></li><li><a href="https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching">HTTP caching</a></li><li><a href="https://twitter.com/wycats">Yehuda Katz</a> — creator of ember</li><li><a href="https://twitter.com/tomdale">Tom Dale</a> — creator of ember</li></ul><h2>Sponsors</h2><h3>Infinite Red</h3><p>In over your head with a React or React Native app? Infinite Red can help.<br />They're React Native core contributors who've been designing, building and shipping apps for over 10 years. Head to <a href="https://reactpodcast.infinite.red/">reactpodcast.infinite.red</a> to learn more.</p>
```

## Episode 102: 102: Eve and Alex on Learning React

Changes:
- descriptionHtml, contentHtml: Featuring labeled Alex Banks as Adam Banks; links (moontahoe, moonhighway) are already Alex's

### descriptionHtml

```diff
--- episode 102 descriptionHtml (before)
+++ episode 102 descriptionHtml (after)
@@ -1 +1 @@
-<h2>Featuring</h2><ul><li>Eve Porcello — <a href="https://twitter.com/eveporcello">Twitter</a>, <a href="https://moonhighway.com">Website</a>, <a href="https://github.com/eveporcello/">GitHub</a></li><li>Adam Banks — <a href="https://twitter.com/moontahoe">Twitter</a>, <a href="https://moonhighway.com">Website</a>, <a href="https://github.com/moontahoe">GitHub</a></li><li>chantastic — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://chan.dev/blog">Website</a>, <a href="https://github.com/chantastic">GitHub</a></li></ul><h2>Links</h2><ul><li><a href="https://www.oreilly.com/library/view/learning-react-2nd/9781492051718/">Learning React, 2nd Edition</a></li><li><a href="https://moonhighway.com">Moon Highway</a> - professional web development trainings</li><li><a href="https://bit.ly/learningreact">30 Day Free Trial for O’Reilly</a></li><li><a href="https://moonhighway.com/graphql/everyone">GraphQL is for Everyone monthly webinars</a></li></ul><h2>Sponsors</h2><h3>Infinite Red</h3><p>In over your head with a React or React Native app? Infinite Red can help.<br />They are React Native core contributors who've been designing, building and shipping apps for over 10 years. Head to <a href="https://reactpodcast.infinite.red/">reactpodcast.infinite.red</a> to learn more.</p><h3>TestCafe</h3><p>A node.js tool to automate end-to-end web testing.<br />Write tests in JS or TypeScript.<br />TestCafe works with all popular OS &amp; browsers and takes 1 minute to setup: no WebDriver or other tools required.<br />It's free, open source, and will help you enjoy writing end-to-end tests.<br />Visit <a href="https://devexpress.github.io/testcafe/">testcafe.io</a> to automate your code testing — free!</p>
+<h2>Featuring</h2><ul><li>Eve Porcello — <a href="https://twitter.com/eveporcello">Twitter</a>, <a href="https://moonhighway.com">Website</a>, <a href="https://github.com/eveporcello/">GitHub</a></li><li>Alex Banks — <a href="https://twitter.com/moontahoe">Twitter</a>, <a href="https://moonhighway.com">Website</a>, <a href="https://github.com/moontahoe">GitHub</a></li><li>chantastic — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://chan.dev/blog">Website</a>, <a href="https://github.com/chantastic">GitHub</a></li></ul><h2>Links</h2><ul><li><a href="https://www.oreilly.com/library/view/learning-react-2nd/9781492051718/">Learning React, 2nd Edition</a></li><li><a href="https://moonhighway.com">Moon Highway</a> - professional web development trainings</li><li><a href="https://bit.ly/learningreact">30 Day Free Trial for O’Reilly</a></li><li><a href="https://moonhighway.com/graphql/everyone">GraphQL is for Everyone monthly webinars</a></li></ul><h2>Sponsors</h2><h3>Infinite Red</h3><p>In over your head with a React or React Native app? Infinite Red can help.<br />They are React Native core contributors who've been designing, building and shipping apps for over 10 years. Head to <a href="https://reactpodcast.infinite.red/">reactpodcast.infinite.red</a> to learn more.</p><h3>TestCafe</h3><p>A node.js tool to automate end-to-end web testing.<br />Write tests in JS or TypeScript.<br />TestCafe works with all popular OS &amp; browsers and takes 1 minute to setup: no WebDriver or other tools required.<br />It's free, open source, and will help you enjoy writing end-to-end tests.<br />Visit <a href="https://devexpress.github.io/testcafe/">testcafe.io</a> to automate your code testing — free!</p>
```

## Episode 104: 104: Jani Eväkallio on Foam

Changes:
- descriptionHtml, contentHtml: Fix broken markdown wrapping a nested anchor for Roam Research

### descriptionHtml

```diff
--- episode 104 descriptionHtml (before)
+++ episode 104 descriptionHtml (after)
@@ -1 +1 @@
-<h2>Featuring</h2><ul><li>Jani Eväkallio — <a href="https://twitter.com/jevakallio">Twitter</a>, <a href="https://jevakallio.dev">Website</a>, <a href="https://github.com/jevakallio">GitHub</a></li><li>chantastic — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://chan.dev/blog">Website</a>, <a href="https://github.com/chantastic">GitHub</a></li></ul><h2>Links</h2><ul><li><a href="https://foambubble.github.io/foam/">Foam</a> — a personal knowledge management and sharing system inspired by Roam Research, built on Visual Studio Code and GitHub</li><li><a href="https://discord.com/invite/rtdZKgj">Foam Discord</a></li><li><a href="https://www.youtube.com/watch?v=mVcMAtaAwsA">This is a Talk About You</a>, React Native 2018 talk</li><li>[Roam Research](<a href="https://roamresearch.com">https://roamresearch.com</a> — a note-taking tool for networked thought</li><li><a href="https://www.buildingasecondbrain.com">Building a Second Brain</a> by Tiago Forte</li></ul><h2>Sponsors</h2><h3>Infinite Red</h3><p>In over your head with a React or React Native app? Infinite Red can help.<br />They are React Native core contributors who've been designing, building and shipping apps for over 10 years. Head to <a href="https://reactpodcast.infinite.red/">reactpodcast.infinite.red</a> to learn more.</p><h3>Honeybadger</h3><p>When you push code with errors, and those error makes it all the way to a user, you want Honeybadger monitoring at your back.</p><p>Get 30% off for 6 months Honeybadger by mentioning React Podcast at sign-up. There's no credit card required.</p><p>Just visit <a href="https://www.honeybadger.io">Honeybadger.io</a>.</p>
+<h2>Featuring</h2><ul><li>Jani Eväkallio — <a href="https://twitter.com/jevakallio">Twitter</a>, <a href="https://jevakallio.dev">Website</a>, <a href="https://github.com/jevakallio">GitHub</a></li><li>chantastic — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://chan.dev/blog">Website</a>, <a href="https://github.com/chantastic">GitHub</a></li></ul><h2>Links</h2><ul><li><a href="https://foambubble.github.io/foam/">Foam</a> — a personal knowledge management and sharing system inspired by Roam Research, built on Visual Studio Code and GitHub</li><li><a href="https://discord.com/invite/rtdZKgj">Foam Discord</a></li><li><a href="https://www.youtube.com/watch?v=mVcMAtaAwsA">This is a Talk About You</a>, React Native 2018 talk</li><li><a href="https://roamresearch.com">Roam Research</a> — a note-taking tool for networked thought</li><li><a href="https://www.buildingasecondbrain.com">Building a Second Brain</a> by Tiago Forte</li></ul><h2>Sponsors</h2><h3>Infinite Red</h3><p>In over your head with a React or React Native app? Infinite Red can help.<br />They are React Native core contributors who've been designing, building and shipping apps for over 10 years. Head to <a href="https://reactpodcast.infinite.red/">reactpodcast.infinite.red</a> to learn more.</p><h3>Honeybadger</h3><p>When you push code with errors, and those error makes it all the way to a user, you want Honeybadger monitoring at your back.</p><p>Get 30% off for 6 months Honeybadger by mentioning React Podcast at sign-up. There's no credit card required.</p><p>Just visit <a href="https://www.honeybadger.io">Honeybadger.io</a>.</p>
```

## Episode 106: 106: Nikolas Burk on Prisma 2

Changes:
- summary, subtitle: Summary typo: the guest's own profiles (twitter.com/nikolasburk, github.com/nikolasburk) and Featuring already use Burk

### summary

```diff
--- episode 106 summary (before)
+++ episode 106 summary (after)
@@ -1,3 +1,3 @@
-Nikolas Burke tells us about Prisma 2 — "modern database access for typescript and node"
+Nikolas Burk tells us about Prisma 2 — "modern database access for typescript and node"
 
 We talk about the history of database ORMs (object-relational mappers), the product journey of graph.cool to Prisma 2, and how Prisma is powering new full stack frameworks like Redwood and Blitz.js.
```

### subtitle

```diff
--- episode 106 subtitle (before)
+++ episode 106 subtitle (after)
@@ -1,3 +1,3 @@
-Nikolas Burke tells us about Prisma 2 — "modern database access for typescript and node"
+Nikolas Burk tells us about Prisma 2 — "modern database access for typescript and node"
 
 We talk about the history of database ORMs (object-relational mappers), the product journey of graph.cool to Prisma 2, and how Prisma is powering new full stack frameworks like Redwood and Blitz.js.
```

