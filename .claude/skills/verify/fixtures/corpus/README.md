# Page corpus

Snapshots of real pages for `journey-corpus.mjs`, which translates each one with the mock API and compares the result with `<page>.segments.txt`. A change to segmenting, hidden-text filtering, layout or placement shows up there as a diff, page by page.

Each snapshot was taken by `corpus-capture.mjs` after the page's own JavaScript had rendered it. Scripts and frames are removed and stylesheets are inlined, so the files are modified copies of the originals. Every file keeps the license of its source, listed below, not the license of this repository.

| File | Source | License |
|---|---|---|
| `kubernetes-blog.html` | https://kubernetes.io/blog/2025/04/23/kubernetes-v1-33-release/ | CC BY 4.0, The Kubernetes Authors |
| `kubernetes-docs.html` | https://kubernetes.io/docs/concepts/overview/ | CC BY 4.0, The Kubernetes Authors |
| `mdn-reference.html` | https://developer.mozilla.org/en-US/docs/Web/API/MutationObserver | CC BY-SA 2.5, Mozilla Contributors |
| `python-tutorial.html` | https://docs.python.org/3/tutorial/introduction.html | PSF License Agreement, Python Software Foundation |
| `react-docs.html` | https://react.dev/learn/thinking-in-react | CC BY 4.0, Meta Platforms, Inc. |
| `wikinews-front.html` | https://en.wikinews.org/wiki/Main_Page | CC BY 2.5, Wikinews contributors |
| `wikipedia-article.html` | https://en.wikipedia.org/wiki/Bilingual_dictionary | CC BY-SA 4.0, Wikipedia contributors (authors in the page history) |
| `wikipedia-ja.html` | https://ja.wikipedia.org/wiki/機械翻訳 | CC BY-SA 4.0, ウィキペディアの執筆者 (authors in the page history) |

All captured on 2026-12-05.

## Adding a page

Only pages whose license allows redistribution go here; this repository is public. Anything else goes to `../corpus-local/` (gitignored, run on your machine only) with `--local`.

```bash
node .claude/skills/verify/scripts/corpus-capture.mjs [--local] <name> <url> "<license>"
npm run build:e2e
UPDATE_GOLDEN=1 node .claude/skills/verify/scripts/journey-corpus.mjs <name>
```

The capture prints a fidelity line: the segmenter runs on the live page and on the snapshot, and the two must agree (`0 differ`). A difference means the snapshot is not the page, for example a stylesheet that did not come along or a consent dialog that locks scrolling. Fix the capture before recording a baseline. Then add the page to the table above.

## When a baseline changes

A failing page prints the segments that differ (`- baseline`, `+ now`). If the change is intended, rerun with `UPDATE_GOLDEN=1` and commit the `.segments.txt` diff with the change, so the review shows what moved on real pages.

Snapshots have no JavaScript, so behavior that needs the page's own scripts (a framework re-rendering, Lexical deleting foreign nodes) is not covered here. Those have their own journeys with fixtures that model the behavior.
