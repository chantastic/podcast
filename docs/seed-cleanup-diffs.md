# Seed-data cleanup: before/after diffs

Applied 2026-11-29 (PT) per Chan's brief (sections A-G) and his section H decision (chan.dev everywhere). Source of truth: D1 `podcast-host` `episodes` (summary, subtitle, description_html, content_html) plus repo `data/reactpodcast/episodes.json` via `content-fixes.json` + `scripts/normalize-episode-data.py`. GUIDs, dates, titles, audio, transcripts and episode numbers unchanged.

79 episodes changed: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 62, 66, 69, 75, 77, 80, 81, 83, 85, 86, 88, 92, 93, 96, 98, 101, 102, 105, 106, 109, 119, 120.

`contentHtml` (content:encoded) is identical to `descriptionHtml` on every episode and received the same change; `subtitle` equals `summary` and received the same change. Diffs below show `summary` and `descriptionHtml` only (HTML split at block tags for readability).


## Episode 1: 1: React Native for web with Nicolas Gallagher

- G: bold Notes label -> Links heading

### descriptionHtml

```diff
--- ep1 descriptionHtml (before)
+++ ep1 descriptionHtml (after)
@@ -7 +7 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
```

## Episode 2: 2: Razzle, After.js, and Formik with Jared Palmer

- F: TypeScript
- G: bold Notes label -> Links heading

### summary

```diff
--- ep2 summary (before)
+++ ep2 summary (after)
@@ -1 +1 @@
-In this episode Michael Jackson talks with Jared Palmer about Razzle, After.js, Formik, several other open source libraries from Jared, as well as Typescript and the implications of the upcoming async APIs in React.
+In this episode Michael Jackson talks with Jared Palmer about Razzle, After.js, Formik, several other open source libraries from Jared, as well as TypeScript and the implications of the upcoming async APIs in React.
```

### descriptionHtml

```diff
--- ep2 descriptionHtml (before)
+++ ep2 descriptionHtml (after)
@@ -1 +1 @@
-<p>In this episode Michael Jackson talks with Jared Palmer about Razzle, After.js, Formik, several other open source libraries from Jared, as well as Typescript and the implications of the upcoming async APIs in React.</p>
+<p>In this episode Michael Jackson talks with Jared Palmer about Razzle, After.js, Formik, several other open source libraries from Jared, as well as TypeScript and the implications of the upcoming async APIs in React.</p>
@@ -7 +7 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
```

## Episode 3: 3: The Future of React with Dan Abramov

- G: bold Notes label -> Links heading

### descriptionHtml

```diff
--- ep3 descriptionHtml (before)
+++ ep3 descriptionHtml (after)
@@ -7 +7 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
```

## Episode 4: 4: Babel and open source sustainability with Henry Zhu

- G: bold Notes label -> Links heading

### descriptionHtml

```diff
--- ep4 descriptionHtml (before)
+++ ep4 descriptionHtml (after)
@@ -7 +7 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
```

## Episode 5: 5: Finite State Machines with David Khourshid

- F: XState
- G: bold Notes label -> Links heading

### descriptionHtml

```diff
--- ep5 descriptionHtml (before)
+++ ep5 descriptionHtml (after)
@@ -7 +7 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
@@ -9 +9 @@
-<li><a href="https://github.com/davidkpiano/xstate">xstate</a></li>
+<li><a href="https://github.com/davidkpiano/xstate">XState</a></li>
```

## Episode 6: 6: Async React with Andrew Clark

- G: bold Notes label -> Links heading

### descriptionHtml

```diff
--- ep6 descriptionHtml (before)
+++ ep6 descriptionHtml (after)
@@ -7 +7 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
```

## Episode 7: 7: React and Electron with James Long

- G: bold Notes label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep7 descriptionHtml (before)
+++ ep7 descriptionHtml (after)
@@ -6 +6 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -9 +9 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
```

## Episode 8: 8: React Perf Devtool with Nitin Tulswani

- G: bold Notes label -> Links heading

### descriptionHtml

```diff
--- ep8 descriptionHtml (before)
+++ ep8 descriptionHtml (after)
@@ -7 +7 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
```

## Episode 9: 9: Emotion with Kye Hohenberger

- G: bold Notes label -> Links heading

### descriptionHtml

```diff
--- ep9 descriptionHtml (before)
+++ ep9 descriptionHtml (after)
@@ -7 +7 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
```

## Episode 10: 10: Codesandbox with Ives van Hoorne

- F: CodeSandbox
- F: CodeSandbox
- F: CodeSandbox
- G: bold Notes label -> Links heading

### summary

```diff
--- ep10 summary (before)
+++ ep10 summary (after)
@@ -1 +1 @@
-Ives van Hoorne is the creator of Codesandbox; an online code editor written completely in React. Although Codesandbox is written in React, it can be used to build applications for any front-end framework.
+Ives van Hoorne is the creator of CodeSandbox; an online code editor written completely in React. Although CodeSandbox is written in React, it can be used to build applications for any front-end framework.
```

### descriptionHtml

```diff
--- ep10 descriptionHtml (before)
+++ ep10 descriptionHtml (after)
@@ -1 +1 @@
-<p>Ives van Hoorne is the creator of Codesandbox; an online code editor written completely in React. Although Codesandbox is written in React, it can be used to build applications for any front-end framework.</p>
+<p>Ives van Hoorne is the creator of CodeSandbox; an online code editor written completely in React. Although CodeSandbox is written in React, it can be used to build applications for any front-end framework.</p>
@@ -7 +7 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
@@ -9 +9 @@
-<li><a href="https://codesandbox.io">Codesandbox</a></li>
+<li><a href="https://codesandbox.io">CodeSandbox</a></li>
```

## Episode 11: 11: Inside React with Sophie Alpert

- G: bold Notes label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep11 descriptionHtml (before)
+++ ep11 descriptionHtml (after)
@@ -6 +6 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -8 +8 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
```

## Episode 12: 12: Coming to React with Sara Vieira

- G: bold Notes label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep12 descriptionHtml (before)
+++ ep12 descriptionHtml (after)
@@ -6 +6 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -8 +8 @@
-<p><strong>Notes</strong></p>
+<h2>Links</h2>
```

## Episode 13: 13: Gatsby and GraphQL with Kurt Kemple

- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep13 descriptionHtml (before)
+++ ep13 descriptionHtml (after)
@@ -6 +6 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -8 +8 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
```

## Episode 14: 14: VX and D3 Charting with Harrison Shoff

- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep14 descriptionHtml (before)
+++ ep14 descriptionHtml (after)
@@ -6 +6 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -8 +8 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
```

## Episode 15: 15: Data Visualization with Shirley Wu

- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep15 descriptionHtml (before)
+++ ep15 descriptionHtml (after)
@@ -6 +6 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -8 +8 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
```

## Episode 16: 16: The Good, Bad, and Ugly of Open Source with Ken Wheeler

- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep16 descriptionHtml (before)
+++ ep16 descriptionHtml (after)
@@ -6 +6 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -8 +8 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
```

## Episode 17: 17: Fast, Accessible, and Beautiful Drag and Drop with Alex Reardon

- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep17 descriptionHtml (before)
+++ ep17 descriptionHtml (after)
@@ -6 +6 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -8 +8 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
```

## Episode 18: 18: Prepack and the Future of JavaScript Performance with Nikolai Tillmann

- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep18 descriptionHtml (before)
+++ ep18 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -7 +7 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
```

## Episode 19: 19: Supporting Open Source with Michael Jackson

- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep19 descriptionHtml (before)
+++ ep19 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -7 +7 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
```

## Episode 20: 20: Foster Vibrant and Inclusive Communities with Devon Lindsey

- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep20 descriptionHtml (before)
+++ ep20 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -7 +7 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
```

## Episode 21: 21: Delete Your Components with Kent C. Dodds

- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep21 descriptionHtml (before)
+++ ep21 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -7 +7 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
```

## Episode 22: 22: Promise Accessibility with Ryan Florence

- F: macOS
- F: Firefox
- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep22 descriptionHtml (before)
+++ ep22 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -7 +7 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
@@ -11,2 +11,2 @@
-<li><a href="https://help.apple.com/voiceover/mac/10.14/">Voice Over</a> — The screen Reader built into MacOS.</li>
-<li><a href="https://www.nvaccess.org/download/">NVDA</a> — The screen reader typically paired with FireFox.</li>
+<li><a href="https://help.apple.com/voiceover/mac/10.14/">Voice Over</a> — The screen Reader built into macOS.</li>
+<li><a href="https://www.nvaccess.org/download/">NVDA</a> — The screen reader typically paired with Firefox.</li>
```

## Episode 23: 23: Ditch Authority with Sunil Pai

- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep23 descriptionHtml (before)
+++ ep23 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -7 +7 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
```

## Episode 24: 24: Chase Whimsy with Burke Holland

- A: Jasmine Greenaway
- G: bold Notes & Links label -> Links heading
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep24 descriptionHtml (before)
+++ ep24 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -7 +7 @@
-<p><strong>Notes &amp; Links</strong></p>
+<h2>Links</h2>
@@ -18 +18 @@
-<li><a href="https://twitter.com/paladique">Jasmine Greenway</a></li>
+<li><a href="https://twitter.com/paladique">Jasmine Greenaway</a></li>
```

## Episode 25: 25: Make Brilliant Messes with Diana Mounter and Emily Plummer

- C: Matt McVickar
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep25 descriptionHtml (before)
+++ ep25 descriptionHtml (after)
@@ -9 +9 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -16 +16 @@
-<li><a href="https://twitter.com/donutjs">Donut.js</a> — Emily's web development meetup in Portland. Organized by <a href="https://twitter.com/matthewmcvickar">Matt McVicker</a></li>
+<li><a href="https://twitter.com/donutjs">Donut.js</a> — Emily's web development meetup in Portland. Organized by <a href="https://twitter.com/matthewmcvickar">Matt McVickar</a></li>
```

## Episode 26: 26: Chill Out and Listen with Brad Frost

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep26 descriptionHtml (before)
+++ ep26 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 28: 28: Be Healthy and Love Gatsby with Jason Lengstorf

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep28 descriptionHtml (before)
+++ ep28 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 29: 29: Don't Rewrite Your App for Hooks and Suspense with Jared Palmer

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep29 descriptionHtml (before)
+++ ep29 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 30: 30: Develop in the Cloud with Christina Holland

- D: duplicated word
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### summary

```diff
--- ep30 summary (before)
+++ ep30 summary (after)
@@ -1 +1 @@
-Christina is a developer at Google and speaker at React Conf 2018. Chantastic asks her about her cloud development process. They talk about changing careers, building brains, cheating imposter syndrome, speaking at conferences, and all the services you'll need to create your next app with with less software and fewer servers.
+Christina is a developer at Google and speaker at React Conf 2018. Chantastic asks her about her cloud development process. They talk about changing careers, building brains, cheating imposter syndrome, speaking at conferences, and all the services you'll need to create your next app with less software and fewer servers.
```

### descriptionHtml

```diff
--- ep30 descriptionHtml (before)
+++ ep30 descriptionHtml (after)
@@ -5 +5 @@
-<p>Christina is a developer at Google and speaker at React Conf 2018. Chantastic asks her about her cloud development process. They talk about changing careers, building brains, cheating imposter syndrome, speaking at conferences, and all the services you'll need to create your next app with with less software and fewer servers.</p>
+<p>Christina is a developer at Google and speaker at React Conf 2018. Chantastic asks her about her cloud development process. They talk about changing careers, building brains, cheating imposter syndrome, speaking at conferences, and all the services you'll need to create your next app with less software and fewer servers.</p>
@@ -9 +9 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 31: 31: Hooks are Mixins with Ryan Florence

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep31 descriptionHtml (before)
+++ ep31 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 32: 32: Steal the Platform with Vincent Riemer

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep32 descriptionHtml (before)
+++ ep32 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 33: 33: Transcendence and the Future of React with Laurie Voss

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep33 descriptionHtml (before)
+++ ep33 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 34: 34: Just Use a Button with Jen Luker

- F: Firefox
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep34 descriptionHtml (before)
+++ ep34 descriptionHtml (after)
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -15 +15 @@
-<li>Axe Developer Tools by Deque —<a href="https://chrome.google.com/webstore/detail/axe/lhdoppojpmngadmnindnejefpokejbdd?hl=en-US">Chrome</a>, <a href="https://addons.mozilla.org/en-US/firefox/addon/axe-devtools/">FireFox</a></li>
+<li>Axe Developer Tools by Deque —<a href="https://chrome.google.com/webstore/detail/axe/lhdoppojpmngadmnindnejefpokejbdd?hl=en-US">Chrome</a>, <a href="https://addons.mozilla.org/en-US/firefox/addon/axe-devtools/">Firefox</a></li>
```

## Episode 35: 35: Make the Web Look Great with Matt Perry. On declarative animation, open source management, and importance of the open web

- F: Popmotion
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### summary

```diff
--- ep35 summary (before)
+++ ep35 summary (after)
@@ -1 +1 @@
-Matt Perry is the developer behind PopMotion, a declarative animation library for the web. Chantastic asks his inspiration for PopMotion, the difficulties of maintaining a low-level open source library, what he thinks declarative APIs might look like in the future. Their discussion goes all over the place. You kinda just have to listen…
+Matt Perry is the developer behind Popmotion, a declarative animation library for the web. Chantastic asks his inspiration for Popmotion, the difficulties of maintaining a low-level open source library, what he thinks declarative APIs might look like in the future. Their discussion goes all over the place. You kinda just have to listen…
```

### descriptionHtml

```diff
--- ep35 descriptionHtml (before)
+++ ep35 descriptionHtml (after)
@@ -1 +1 @@
-<p>Matt Perry is the developer behind PopMotion, a declarative animation library for the web. Chantastic asks his inspiration for PopMotion, the difficulties of maintaining a low-level open source library, what he thinks declarative APIs might look like in the future. Their discussion goes all over the place. You kinda just have to listen…</p>
+<p>Matt Perry is the developer behind Popmotion, a declarative animation library for the web. Chantastic asks his inspiration for Popmotion, the difficulties of maintaining a low-level open source library, what he thinks declarative APIs might look like in the future. Their discussion goes all over the place. You kinda just have to listen…</p>
@@ -5 +5 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 36: 36: Be Wrong with Shawn Swyx Wang. On what's new in React, how best to learn, and what's going on in r/reactjs

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep36 descriptionHtml (before)
+++ ep36 descriptionHtml (after)
@@ -9 +9 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 37: 37: Decide with Your Human Brain, with Brian Vaughn. On the new React profiler, windowing, and intelligent performance tuning.

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep37 descriptionHtml (before)
+++ ep37 descriptionHtml (after)
@@ -7 +7 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 38: 38: Learn to Learn with Kyle Shevlin. Building a great career, finding your tribe, learning how to learn, and shipping your side projects.

- F: Webflow
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### summary

```diff
--- ep38 summary (before)
+++ ep38 summary (after)
@@ -1 +1 @@
-Kyle is a JavaScript engineer at webflow, speaker, educator, and Twitch streamer.
+Kyle is a JavaScript engineer at Webflow, speaker, educator, and Twitch streamer.
```

### descriptionHtml

```diff
--- ep38 descriptionHtml (before)
+++ ep38 descriptionHtml (after)
@@ -1 +1 @@
-<p>Kyle is a JavaScript engineer at webflow, speaker, educator, and Twitch streamer.</p>
+<p>Kyle is a JavaScript engineer at Webflow, speaker, educator, and Twitch streamer.</p>
@@ -7 +7 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 39: 39: Take Your Time with Kyle Shevlin. On healing from burnout, interviewing as a senior dev, building your brand, knowing your worth, and overcoming the desire for more.

- F: Webflow
- F: Webflow
- F: Webflow
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### summary

```diff
--- ep39 summary (before)
+++ ep39 summary (after)
@@ -1 +1 @@
-Kyle is a JavaScript engineer at webflow, speaker, educator, and Twitch streamer.
+Kyle is a JavaScript engineer at Webflow, speaker, educator, and Twitch streamer.
```

### descriptionHtml

```diff
--- ep39 descriptionHtml (before)
+++ ep39 descriptionHtml (after)
@@ -1 +1 @@
-<p>Kyle is a JavaScript engineer at webflow, speaker, educator, and Twitch streamer.</p>
+<p>Kyle is a JavaScript engineer at Webflow, speaker, educator, and Twitch streamer.</p>
@@ -7 +7 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -14,2 +14,2 @@
-<li><a href="https://webflow.com">webflow</a> — The awesome partnership that Kyle landed on</li>
-<li><a href="https://twitter.com/callmevlad">Vlad Magdalin</a> — The Co-founder and CEO of webflow</li>
+<li><a href="https://webflow.com">Webflow</a> — The awesome partnership that Kyle landed on</li>
+<li><a href="https://twitter.com/callmevlad">Vlad Magdalin</a> — The Co-founder and CEO of Webflow</li>
```

## Episode 40: 40: Lift as you Climb with Cassidy Williams. On React, Redux, and GraphQL at CodePen, teaching, @smkmeetup, following your dreams (literally), and building your dream network.

- E: British Airways
- E: Building
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep40 descriptionHtml (before)
+++ ep40 descriptionHtml (after)
@@ -7 +7 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -13 +13 @@
-<li><a href="https://techcrunch.com/2013/06/13/the-mile-high-hackathon/">Britis Always' In-Flight Hackathon Spawns Solutions To The Engineering Crunch</a> — TechCrunch article on Ungrounded &quot;Innovation Lab In The Sky&quot; and AdvisHer.</li>
+<li><a href="https://techcrunch.com/2013/06/13/the-mile-high-hackathon/">British Airways' In-Flight Hackathon Spawns Solutions To The Engineering Crunch</a> — TechCrunch article on Ungrounded &quot;Innovation Lab In The Sky&quot; and AdvisHer.</li>
@@ -17 +17 @@
-<li><a href="https://amzn.to/2Ojqr2C">Bulding Your Dream Network: Forging Powerful Relationships in a Hyper-Connected World</a> — by J. Kelly Hoey</li>
+<li><a href="https://amzn.to/2Ojqr2C">Building Your Dream Network: Forging Powerful Relationships in a Hyper-Connected World</a> — by J. Kelly Hoey</li>
```

## Episode 41: 41: Be Super with TypeScript and Jared Palmer. On the when, where, what, why, and how much of TypeScript in React.

- F: TypeScript
- F: OCaml
- F: OCaml
- F: Elm
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### summary

```diff
--- ep41 summary (before)
+++ ep41 summary (after)
@@ -1 +1 @@
-Typescript. What is it? How does it help you write better code? Will it help you sleep better at night?
+TypeScript. What is it? How does it help you write better code? Will it help you sleep better at night?
@@ -7 +7 @@
-They discuss the joys and pains of Typescript in 2019 and how it compares to languages like Reason, Ocaml, Fable, and Elm.
+They discuss the joys and pains of TypeScript in 2019 and how it compares to languages like Reason, OCaml, Fable, and Elm.
```

### descriptionHtml

```diff
--- ep41 descriptionHtml (before)
+++ ep41 descriptionHtml (after)
@@ -1 +1 @@
-<p>Typescript. What is it? How does it help you write better code? Will it help you sleep better at night?</p>
+<p>TypeScript. What is it? How does it help you write better code? Will it help you sleep better at night?</p>
@@ -5 +5 @@
-They discuss the joys and pains of Typescript in 2019 and how it compares to languages like Reason, Ocaml, Fable, and Elm.</p>
+They discuss the joys and pains of TypeScript in 2019 and how it compares to languages like Reason, OCaml, Fable, and Elm.</p>
@@ -9 +9 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -29 +29 @@
-<li><a href="https://www.ocaml.org">Ocaml</a> — OCaml is an industrial strength programming language supporting functional, imperative and object-oriented styles</li>
+<li><a href="https://www.ocaml.org">OCaml</a> — OCaml is an industrial strength programming language supporting functional, imperative and object-oriented styles</li>
@@ -31 +31 @@
-<li><a href="https://elm-lang.org">elm</a> — A delightful language for reliable webapps. Generate JavaScript with great performance and no runtime exceptions.</li>
+<li><a href="https://elm-lang.org">Elm</a> — A delightful language for reliable webapps. Generate JavaScript with great performance and no runtime exceptions.</li>
```

## Episode 42: 42: Build Dumb Shit with Sara Vieira. On being you, "change the world" bullshit, succeeding against mental illness, and teaching what you know.

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep42 descriptionHtml (before)
+++ ep42 descriptionHtml (after)
@@ -8 +8 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 43: 43: Dive In with Jamon Holmgren. On Career, Consultancy, Conference Organization, Open Source, and Courageous Entrepreneurship

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep43 descriptionHtml (before)
+++ ep43 descriptionHtml (after)
@@ -7 +7 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 44: 44: Create Value for Others with Nader Dabit. On podcasting, speaking, mobile devrel at AWS Amplify, AppSync for simple GraphQL servers, and his new book React Native in Action.

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep44 descriptionHtml (before)
+++ ep44 descriptionHtml (after)
@@ -7 +7 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 45: 45: Version Responsibly with Michael Jackson

- E: Carlsbad
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep45 descriptionHtml (before)
+++ ep45 descriptionHtml (after)
@@ -8 +8 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -28 +28 @@
-<li><a href="https://2019.jsconf.us">JSConfUS 2019, Carl</a> — in Carlsbad, CA.</li>
+<li><a href="https://2019.jsconf.us">JSConfUS 2019, Carlsbad</a> — in Carlsbad, CA.</li>
```

## Episode 46: 46: Progress with Houssein Djirdeh, on Progressive Web Apps and the Story of Building GitPoint with React Native

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep46 descriptionHtml (before)
+++ ep46 descriptionHtml (after)
@@ -8 +8 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 47: 47: Develop Your Career with Kent C. Dodds

- E: eslint-plugin-react
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep47 descriptionHtml (before)
+++ ep47 descriptionHtml (after)
@@ -7 +7 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -12 +12 @@
-<li><a href="https://github.com/yannickcr/eslint-plugin-react">eslant-plugin-react</a></li>
+<li><a href="https://github.com/yannickcr/eslint-plugin-react">eslint-plugin-react</a></li>
```

## Episode 48: 48: Open Source It with Jon Rohan

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep48 descriptionHtml (before)
+++ ep48 descriptionHtml (after)
@@ -7 +7 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 49: 49: Break In with Scott Tolinski

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep49 descriptionHtml (before)
+++ ep49 descriptionHtml (after)
@@ -9 +9 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 50: 50: Code and Trust with Saron Yitbarek

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep50 descriptionHtml (before)
+++ ep50 descriptionHtml (after)
@@ -9 +9 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 51: 51: Michel Weststrate Wants You To Stop Writing State Reducers

- F: MobX
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep51 descriptionHtml (before)
+++ ep51 descriptionHtml (after)
@@ -15 +15 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -20 +20 @@
-<li><a href="https://github.com/mobxjs/mobx">Mobx</a> — Simple, scalable state management</li>
+<li><a href="https://github.com/mobxjs/mobx">MobX</a> — Simple, scalable state management</li>
```

## Episode 52: 52: Be Visible with Sophia Shoemaker

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep52 descriptionHtml (before)
+++ ep52 descriptionHtml (after)
@@ -17 +17 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 53: 53: Embrace the PHP with Next.js, Featuring Tim Neutkens

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep53 descriptionHtml (before)
+++ ep53 descriptionHtml (after)
@@ -18 +18 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 54: 54: Get Access with Aaron Cannon

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep54 descriptionHtml (before)
+++ ep54 descriptionHtml (after)
@@ -8 +8 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 55: 55: Erik Rasmussen on Final Form

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep55 descriptionHtml (before)
+++ ep55 descriptionHtml (after)
@@ -8 +8 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 56: 56: Paul Henschel on React Spring

- E: react-use-gesture
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep56 descriptionHtml (before)
+++ ep56 descriptionHtml (after)
@@ -7 +7 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
@@ -16 +16 @@
-<li><a href="https://github.com/react-spring/react-use-gesture">react-use-geature</a> — 👇Bread n butter utility for component-tied mouse/touch gestures in React</li>
+<li><a href="https://github.com/react-spring/react-use-gesture">react-use-gesture</a> — 👇Bread n butter utility for component-tied mouse/touch gestures in React</li>
```

## Episode 57: 57: Emma Bostian on Mentorship and codingcoach.io

- D: summary name matches title (Emma Bostian)
- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### summary

```diff
--- ep57 summary (before)
+++ ep57 summary (after)
@@ -1 +1 @@
-We sit down with venerable  Emma Wedekind to talk mentorship.  
+We sit down with venerable  Emma Bostian to talk mentorship.  
```

### descriptionHtml

```diff
--- ep57 descriptionHtml (before)
+++ ep57 descriptionHtml (after)
@@ -7 +7 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 58: 58: Eve Porcello on Learning GraphQL

- H: Chan's website link chantastic.org -> chan.dev (Chan decision)

### descriptionHtml

```diff
--- ep58 descriptionHtml (before)
+++ ep58 descriptionHtml (after)
@@ -9 +9 @@
-<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chantastic.org/">Website</a></li>
+<li>Michael Chan — <a href="https://twitter.com/chantastic">Twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://chan.dev">Website</a></li>
```

## Episode 62: 62: Chris Biscardi on Gatsby Themes and Developing a Content Pipeline

- E: Yarn Workspaces

### descriptionHtml

```diff
--- ep62 descriptionHtml (before)
+++ ep62 descriptionHtml (after)
@@ -25 +25 @@
-<li><a href="https://yarnpkg.com/lang/en/docs/workspaces/">Yarn Workpsaces</a></li>
+<li><a href="https://yarnpkg.com/lang/en/docs/workspaces/">Yarn Workspaces</a></li>
```

## Episode 66: 66: Jonathan Cutrell on The Future of Work — Part 2

- E: Meditations

### descriptionHtml

```diff
--- ep66 descriptionHtml (before)
+++ ep66 descriptionHtml (after)
@@ -19 +19 @@
-<li>“Never let the future disturb you. You will meet it, if you have to, with the same weapons of reason which today arm you against the present.” — Marcus Aurelius, <a href="https://www.goodreads.com/quotes/126752-never-let-the-future-disturb-you-you-will-meet-it">Medetations</a></li>
+<li>“Never let the future disturb you. You will meet it, if you have to, with the same weapons of reason which today arm you against the present.” — Marcus Aurelius, <a href="https://www.goodreads.com/quotes/126752-never-let-the-future-disturb-you-you-will-meet-it">Meditations</a></li>
```

## Episode 69: 69: The Suspense is Almost Over — A Pre-ReactConf Concurrent React Rundown with Swyx

- A: Nicolas Gallagher

### descriptionHtml

```diff
--- ep69 descriptionHtml (before)
+++ ep69 descriptionHtml (after)
@@ -30 +30 @@
-<li><a href="https://github.com/necolas/react-native-web">React Native for Web</a> — Run React Native components and APIs on the web using React DOM. A library by <a href="https://twitter.com/necolas">Nicholas Gallagher</a></li>
+<li><a href="https://github.com/necolas/react-native-web">React Native for Web</a> — Run React Native components and APIs on the web using React DOM. A library by <a href="https://twitter.com/necolas">Nicolas Gallagher</a></li>
```

## Episode 75: 75: Sunil Pai on The Future of UI Frameworks

- F: Webflow
- F: Webflow

### descriptionHtml

```diff
--- ep75 descriptionHtml (before)
+++ ep75 descriptionHtml (after)
@@ -22 +22 @@
-<li><a href="https://webflow.com">webflow</a> — Break the code barrier</li>
+<li><a href="https://webflow.com">Webflow</a> — Break the code barrier</li>
@@ -31 +31 @@
-<li><a href="https://webflow.com/grid">webflow grid editor</a></li>
+<li><a href="https://webflow.com/grid">Webflow grid editor</a></li>
```

## Episode 77: 77: Lee Byron — From PHP to React and GraphQL

- E: webfoundation.org

### descriptionHtml

```diff
--- ep77 descriptionHtml (before)
+++ ep77 descriptionHtml (after)
@@ -21 +21 @@
-<li><a href="https://webfoundation.org/2019/03/web-birthday-30/">30 years on, what’s next #ForTheWeb?</a> on webfoundatios.org</li>
+<li><a href="https://webfoundation.org/2019/03/web-birthday-30/">30 years on, what’s next #ForTheWeb?</a> on webfoundation.org</li>
```

## Episode 80: 80: Daria Caraway on Building Considerate React Component APIs with TypeScript

- A: Jafar Husain

### descriptionHtml

```diff
--- ep80 descriptionHtml (before)
+++ ep80 descriptionHtml (after)
@@ -43 +43 @@
-<li>Forking vs Spooning — A snippet  from Jafar Hussain's React.js Conf 2015 talk <a href="https://youtu.be/eNC0mRYGWgc?t=1038">Beyond the DOM: How Netflix plans to enhance your television experience</a></li>
+<li>Forking vs Spooning — A snippet  from Jafar Husain's React.js Conf 2015 talk <a href="https://youtu.be/eNC0mRYGWgc?t=1038">Beyond the DOM: How Netflix plans to enhance your television experience</a></li>
```

## Episode 81: 81: Evan Bacon on Expo and the Future of "Build Once; Run Anywhere"

- A: Nicolas Gallagher (missing N)

### descriptionHtml

```diff
--- ep81 descriptionHtml (before)
+++ ep81 descriptionHtml (after)
@@ -29 +29 @@
-<li><a href="https://github.com/necolas/react-native-web">React Native for Web</a> by <a href="https://twitter.com/necolas">icolas Gallagher</a>
+<li><a href="https://github.com/necolas/react-native-web">React Native for Web</a> by <a href="https://twitter.com/necolas">Nicolas Gallagher</a>
```

## Episode 83: 83: David Khourshid on XState, Statecharts, and the Future of Designer—Coder Collaboration

- E: Wikipedia (x2)
- F: XState

### descriptionHtml

```diff
--- ep83 descriptionHtml (before)
+++ ep83 descriptionHtml (after)
@@ -27,2 +27,2 @@
-<li><a href="https://en.wikipedia.org/wiki/Finite-state_machine">Finite-state machine</a> on Wikipedie</li>
-<li><a href="https://en.wikipedia.org/wiki/State_diagram">State diagram</a> on Wikipedie</li>
+<li><a href="https://en.wikipedia.org/wiki/Finite-state_machine">Finite-state machine</a> on Wikipedia</li>
+<li><a href="https://en.wikipedia.org/wiki/State_diagram">State diagram</a> on Wikipedia</li>
@@ -31 +31 @@
-<li><a href="https://vuejsexamples.com/a-javascript-calculator-built-with-xstate-and-vue/">A javascript calculator built with Xstate and Vue</a> — built on the statechart above</li>
+<li><a href="https://vuejsexamples.com/a-javascript-calculator-built-with-xstate-and-vue/">A javascript calculator built with XState and Vue</a> — built on the statechart above</li>
```

## Episode 85: 85: Michael Jackson on React Router v6 and Empathy in Open Source

- E: history.block()
- E: React Suspense

### descriptionHtml

```diff
--- ep85 descriptionHtml (before)
+++ ep85 descriptionHtml (after)
@@ -20 +20 @@
-<li><a href="https://twitter.com/mjackson/status/1192622433208946688">Navigation Blocking in history v5</a> — Michael's screencast illustrating <code>histoyr.block()</code></li>
+<li><a href="https://twitter.com/mjackson/status/1192622433208946688">Navigation Blocking in history v5</a> — Michael's screencast illustrating <code>history.block()</code></li>
@@ -29 +29 @@
-<li><a href="https://egghead.io/courses/build-an-app-with-react-suspense">Build an App with React Suspens</a> — Chantastic's course on Suspense</li>
+<li><a href="https://egghead.io/courses/build-an-app-with-react-suspense">Build an App with React Suspense</a> — Chantastic's course on Suspense</li>
```

## Episode 86: 86: Maggie Appleton on the Power of Mental Models

- A: Edward de Bono

### descriptionHtml

```diff
--- ep86 descriptionHtml (before)
+++ ep86 descriptionHtml (after)
@@ -33 +33 @@
-<li><a href="https://amzn.to/2TTGXLa">Lateral Thinking: Creativity Step by Step</a> by Edward De Bono</li>
+<li><a href="https://amzn.to/2TTGXLa">Lateral Thinking: Creativity Step by Step</a> by Edward de Bono</li>
```

## Episode 88: 88: Adam Wathan on Making Your Own Money, Refactoring UI, and tailwindcss

- A: Nathan Barry

### descriptionHtml

```diff
--- ep88 descriptionHtml (before)
+++ ep88 descriptionHtml (after)
@@ -24 +24 @@
-<li><a href="https://nathanbarry.com">Nathan Berry</a></li>
+<li><a href="https://nathanbarry.com">Nathan Barry</a></li>
```

## Episode 92: 92: Chance Strickland on Reach UI and Building Composable Open Source

- F: XState

### descriptionHtml

```diff
--- ep92 descriptionHtml (before)
+++ ep92 descriptionHtml (after)
@@ -20 +20 @@
-<li><a href="https://xstate.js.org">xstate</a> by <a href="https://twitter.com/davidkpiano">David Khourshid</a>
+<li><a href="https://xstate.js.org">XState</a> by <a href="https://twitter.com/davidkpiano">David Khourshid</a>
```

## Episode 93: 93: Domitrius Clark on Building Community and Surviving Code Bootcamp

- F: GitHub

### descriptionHtml

```diff
--- ep93 descriptionHtml (before)
+++ ep93 descriptionHtml (after)
@@ -5,2 +5,2 @@
-<li>Domitrius Clark — <a href="https://twitter.com/domitriusclark">twitter</a>, <a href="https://github.com/domitriusclark">github</a>, <a href="https://egghead.io/instructors/domitrius-clark?af=1x80ad">egghead</a></li>
-<li>chantastic — <a href="https://twitter.com/chantastic">twitter</a>, <a href="https://github.com/chantastic">github</a>, <a href="https://egghead.io/instructors/michael-chan?af=1x80ad">egghead</a></li>
+<li>Domitrius Clark — <a href="https://twitter.com/domitriusclark">twitter</a>, <a href="https://github.com/domitriusclark">GitHub</a>, <a href="https://egghead.io/instructors/domitrius-clark?af=1x80ad">egghead</a></li>
+<li>chantastic — <a href="https://twitter.com/chantastic">twitter</a>, <a href="https://github.com/chantastic">GitHub</a>, <a href="https://egghead.io/instructors/michael-chan?af=1x80ad">egghead</a></li>
```

## Episode 96: 96: Pete Hunt on Seven Years of Reconsidering Best Practices

- A: Paul O'Shannessy (backtick -> apostrophe)

### descriptionHtml

```diff
--- ep96 descriptionHtml (before)
+++ ep96 descriptionHtml (after)
@@ -21 +21 @@
-<li><a href="https://twitter.com/zpao">Paul O`Shannessy</a></li>
+<li><a href="https://twitter.com/zpao">Paul O'Shannessy</a></li>
```

## Episode 98: 98: Joel Hooks on Building egghead.io

- A: Nathan Barry
- A: Kent C. Dodds

### descriptionHtml

```diff
--- ep98 descriptionHtml (before)
+++ ep98 descriptionHtml (after)
@@ -14 +14 @@
-<li><a href="https://twitter.com/nathanbarry">Nathan Berry</a></li>
+<li><a href="https://twitter.com/nathanbarry">Nathan Barry</a></li>
@@ -31 +31 @@
-<li><a href="https://twitter.com/kentcdodds">Kent C Dodds</a></li>
+<li><a href="https://twitter.com/kentcdodds">Kent C. Dodds</a></li>
```

## Episode 101: 101: Chris on Code on Scotch.io and Learning by Building

- F: RedwoodJS

### descriptionHtml

```diff
--- ep101 descriptionHtml (before)
+++ ep101 descriptionHtml (after)
@@ -18 +18 @@
-<li><a href="https://redwoodjs.com">Redwoodjs</a></li>
+<li><a href="https://redwoodjs.com">RedwoodJS</a></li>
```

## Episode 102: 102: Eve and Alex on Learning React

- D: missing word

### summary

```diff
--- ep102 summary (before)
+++ ep102 summary (after)
@@ -3 +3 @@
-We talk about how Learning React has changed over the years, the patterns and practices that have stood the test of time, and why streaming is still the next big.
+We talk about how Learning React has changed over the years, the patterns and practices that have stood the test of time, and why streaming is still the next big thing.
```

## Episode 105: 105: Tom Coleman on Storybook v6

- D: missing verb

### summary

```diff
--- ep105 summary (before)
+++ ep105 summary (after)
@@ -4 +4 @@
-We Storybook's history, it's relationship to Chromatic visual testing tools, and the power of component-driven development.
+We discuss Storybook's history, it's relationship to Chromatic visual testing tools, and the power of component-driven development.
```

## Episode 106: 106: Nikolas Burk on Prisma 2

- F: TypeScript

### summary

```diff
--- ep106 summary (before)
+++ ep106 summary (after)
@@ -1 +1 @@
-Nikolas Burk tells us about Prisma 2 — "modern database access for typescript and node"
+Nikolas Burk tells us about Prisma 2 — "modern database access for TypeScript and node"
```

## Episode 109: 109: Gant Laborde on Machine Learning

- D: duplicated words
- D: Nicolas Cage

### summary

```diff
--- ep109 summary (before)
+++ ep109 summary (after)
@@ -3 +3 @@
-Then we take a 180 degree turn to talk about talk about machine learning and leveraging it to find Nicholas Cage.
+Then we take a 180 degree turn to talk about machine learning and leveraging it to find Nicolas Cage.
```

## Episode 119: 119: Henry Zhu on Building Babel

- E: Liturgy

### descriptionHtml

```diff
--- ep119 descriptionHtml (before)
+++ ep119 descriptionHtml (after)
@@ -15 +15 @@
-<li><a href="https://hopeinsource.com/city/">11: City as Litergy (Bonus)</a> episode on Source</li>
+<li><a href="https://hopeinsource.com/city/">11: City as Liturgy (Bonus)</a> episode on Source</li>
```

## Episode 120: 120: Tyler McGinnis on ui.dev and Early React

- D: remove leftover "Correction from Michael Chan" heading fragment

### summary

```diff
--- ep120 summary (before)
+++ ep120 summary (after)
@@ -4,2 +3,0 @@
-
-Correction from Michael Chan (11/30)
```
