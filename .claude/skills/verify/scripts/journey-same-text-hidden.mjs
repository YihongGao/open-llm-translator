// Journey: a translation that is the source again, apart from punctuation width
// ("Renly: Frost Bomb" -> "Renly：Frost Bomb"), is not shown as a second line.
// Usage: node .claude/skills/verify/scripts/journey-same-text-hidden.mjs
// Exit 0 = every check passed. Evidence in the printed artifacts dir.
import { launch, segmentsOf, waitForPage } from "./harness.mjs";

const ECHOED = ["Renly: Frost Bomb", "Clearfell: Explosive Grenade"];

const run = await launch({ name: "same-text-hidden", mock: "fullwidth-echo" });
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
};

try {
  const page = await run.newPage(run.fixture("lexical-editor.html"));
  const popup = await run.openPopup();
  await popup.click("#toggle");
  const s = await waitForPage(page, (st) => st.byHost.some((n) => n.host === "outside" && n.state === "done") && st.pending === 0, {
    label: "page translated",
  });
  await run.writeJson("01-page-state.json", s);
  await run.screenshot(page, "01-translated.png");

  const sent = run.calls.flatMap((c) => segmentsOf(c.body));
  await run.writeJson("02-segments-sent.json", sent);
  check("the echoed segments were sent to the API", ECHOED.every((t) => sent.includes(t)), sent);

  const shown = await page.evaluate(() =>
    [...document.querySelectorAll("li llmt-translation")].map((n) => n.textContent),
  );
  check("no list item shows its source again as a translation", shown.length === 0, shown);
  check("text that was really translated is still shown", s.byHost.some((n) => n.host === "outside" && n.state === "done"), s.byHost);
} catch (err) {
  check("journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.writeJson("result.json", results);
  await run.close();
}
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
process.exit(failed.length ? 1 : 0);
