// Journey: real pages translate the way they did when their baseline was
// recorded. Each page in fixtures/corpus/ (committed, openly licensed) and
// fixtures/corpus-local/ (gitignored, your own picks; skipped when absent) is
// translated end to end with the mock API, scrolled through, and every
// translation node is listed as "<layout> <parent tag>: <source text>" in
// document order. The list must equal <page>.segments.txt next to the page.
//
// Usage:
//   node .claude/skills/verify/scripts/journey-corpus.mjs [page-name...]
//   UPDATE_GOLDEN=1 node ...journey-corpus.mjs [page-name...]   # rewrite baselines
// Add a page with corpus-capture.mjs. When a change alters a baseline on
// purpose, rerun with UPDATE_GOLDEN=1 and review the .segments.txt diff.
// Exit 0 = every page matched. Evidence in the printed artifacts dir.
import { existsSync, readdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { FIXTURES, MOCK_PREFIX, launch, lineDiff, pageState } from "./harness.mjs";

const DIRS = ["corpus", "corpus-local"];
const UPDATE = !!process.env.UPDATE_GOLDEN;
const only = new Set(process.argv.slice(2));
const pages = DIRS.flatMap((dir) => {
  const abs = path.join(FIXTURES, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs)
    .filter((f) => f.endsWith(".html"))
    .map((f) => ({ dir, name: f.slice(0, -".html".length) }))
    .filter((p) => only.size === 0 || only.has(p.name));
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Scrolls the page top to bottom, then waits until no translation is pending and none appears. */
async function translateAll(page) {
  for (let i = 0; i < 400; i++) {
    const end = await page.evaluate(() => {
      window.scrollBy(0, window.innerHeight * 0.8);
      return window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
    });
    await sleep(150);
    if (end) break;
  }
  let last = -1;
  for (let i = 0; i < 120; i++) {
    const s = await pageState(page);
    const total = s.done + s.pending + s.errors;
    if (s.pending === 0 && total === last) return;
    last = total;
    await sleep(500);
  }
  throw new Error("translations still pending after 60s");
}

const segmentsOf = (page) =>
  page.evaluate(
    (prefix) =>
      [...document.querySelectorAll("llmt-translation")].map((n) => {
        const layout = n.classList.contains("llmt-inline") ? "inline" : "block";
        const at = n.parentElement?.tagName.toLowerCase();
        const state = n.matches(".llmt-error") ? "<error>" : n.matches(".llmt-pending") ? "<pending>" : null;
        return `${layout} ${at}: ${state ?? n.textContent.replace(prefix, "")}`;
      }),
    MOCK_PREFIX,
  );

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
};

if (pages.length === 0) {
  console.log("no corpus pages found");
  process.exit(only.size ? 1 : 0);
}

const run = await launch({ name: "corpus" });
try {
  // Snapshots keep remote image and font URLs; block every request except
  // the fixture server and the mocked API so a page renders the same offline.
  await run.ctx.route(
    (url) => /^https?:$/.test(url.protocol) && !url.href.startsWith(run.fixtureBase) && url.hostname !== "api.anthropic.com",
    (route) => route.abort("blockedbyclient"),
  );
  for (const { dir, name } of pages) {
    const page = await run.newPage(run.fixture(`${dir}/${name}.html`));
    const popup = await run.openPopup();
    await popup.click("#toggle");
    await translateAll(page);
    const actual = await segmentsOf(page);
    await page.close();
    await writeFile(path.join(run.artifacts, `${name}.segments.txt`), actual.join("\n") + "\n");

    const golden = path.join(FIXTURES, dir, `${name}.segments.txt`);
    if (UPDATE) {
      await writeFile(golden, actual.join("\n") + "\n");
      check(`${dir}/${name}: baseline written (${actual.length} segments)`, true);
      continue;
    }
    if (!existsSync(golden)) {
      check(`${dir}/${name}: has a baseline (run with UPDATE_GOLDEN=1)`, false);
      continue;
    }
    // A Windows checkout may turn the baseline's line ends into CRLF.
    const expected = (await readFile(golden, "utf8")).split(/\r?\n/).filter((l) => l !== "");
    const changes = lineDiff(expected, actual);
    check(`${dir}/${name} matches its baseline (${actual.length} segments)`, changes.length === 0, changes);
    if (changes.length) {
      console.log(changes.slice(0, 40).map((l) => `    ${l.slice(0, 160)}`).join("\n"));
      if (changes.length > 40) console.log(`    … ${changes.length - 40} more; full list in the artifacts dir`);
    }
  }
} catch (err) {
  check("journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.writeJson("result.json", results);
  await run.close();
}
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
process.exit(failed.length ? 1 : 0);
