# Sponsor CTAs: DRAFT for Chan's approval (not applied)

One normalized call to action per sponsor (name, short pitch, link), shown on **every** episode that sponsor
sponsored, replacing the 111 stored sponsor reads (28 distinct wordings). Source: `data/reactpodcast/sponsor-ctas.draft.json`.
Nothing is applied in PR A: `sponsors.cta` / `cta_url` exist (migration 0005) but are NULL, and the stored reads
still render. PR B writes the approved text; the switch happens in PR C.

Rendered as `<h3>{name}</h3><p>{pitch} <a href="{link}">{link without https://www.}</a></p>` under one
`<h2>Sponsors</h2>`. Every row of `data/reactpodcast/entities-review.csv` with action `cta_replaces_read`
shows the exact read each episode loses and the CTA it gets.

Drafting rules: evergreen wording taken from the sponsor's own read; **dated offers are dropped** (promo codes,
credits, discounts, conference tickets: react2019 $20 credit, 30% off Honeybadger, $300 imgix credit, 2 months
free Clubhouse, Chain React tickets, GitPrime's printed book, AWS tutorial push). Links were checked Nov 29, 2026
(PT); four stored links no longer work, so those get a `cta_url`.

| Sponsor | Episodes | Pitch (draft) | Link | Link check |
|---|---:|---|---|---|
| AWS Amplify | 7 | AWS Amplify is the fastest, easiest way to build web and mobile apps that scale. | https://aws.amazon.com/amplify/ | stored awsamplify.info/react does not respond |
| Clubhouse | 3 | Clubhouse (now Shortcut) is project management that brings everyone, on every team, together. | https://www.shortcut.com | stored clubhouse.io/react → 404 on shortcut.com |
| G2i | 13 | G2i is a hiring platform for remote developers devoted exclusively to React and React Native. We vet, you get hired. | https://www.g2i.co/ | 200 |
| GitPrime | 6 | GitPrime turns historical git data into easy-to-understand insights and reports that help engineering teams succeed. | https://www.gitprime.com | redirects to Appfire Flow (GitPrime was acquired) |
| Honeybadger | 6 | When errors make it all the way to a user, you want Honeybadger monitoring at your back. | https://www.honeybadger.io | 200 |
| imgix | 3 | imgix delivers sharp, snappy images with powerful image processing and a simple API, on a global CDN. | https://www.imgix.com | stored imgix.com/reactpodcast → 404 |
| Infinite Red | 47 | In over your head with a React or React Native app? Infinite Red can help. They're React Native core contributors who've been designing, building and shipping apps for over 10 years. | https://reactpodcast.infinite.red/ | 200 (→ infinite.red) |
| Level Up Tutorials | 2 | Become a better web developer with Level Up Tutorials. | https://www.leveluptutorials.com | 200 (→ levelup.video) |
| Linode | 13 | Instantly deploy and manage an SSD server in the Linode Cloud, with your choice of Linux distro, resources and location. | https://linode.com/react/ | 403 to scripts (bot check); Linode is now Akamai |
| Retool | 3 | Build internal tools, remarkably fast, with Retool. Connect to anything with an API, drag and drop React components, and write JS anywhere. | https://retool.com/reactpodcast | 200 |
| TestCafe | 3 | TestCafe is a free, open-source Node.js tool for end-to-end web testing in JavaScript or TypeScript, with no WebDriver required. | https://testcafe.io | 200 (the reads already said testcafe.io) |
| Toptal | 3 | Join Toptal's network of top freelance developers and work with leading companies, however and wherever you like. | https://www.toptal.com/freelance/jobs | 200 |

Questions for Chan:
1. Drop the dated offers (recommended), or keep each episode's original offer as episode text?
2. Use the replacement links for AWS Amplify, Clubhouse, imgix (and TestCafe's own domain), or keep the stored vanity links?

Not sponsors (approved; stay as episode text): ep 31 GoFundMe for Gabe, ep 44 Manning code, ep 66 React Day Berlin discount.
