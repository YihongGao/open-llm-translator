// Journey: rich text rendered by a read-only Lexical editor keeps its
// translations. Lexical deletes DOM nodes it did not create unless they carry
// __lexicalUnmanaged; the fixture models that rule.
// Usage: node .claude/skills/verify/scripts/journey-lexical-editor.mjs
// Exit 0 = every check passed. Evidence in the printed artifacts dir.
import { MOCK_PREFIX, launch, waitForPage } from "./harness.mjs";

const IN_EDITOR = [
  "Upgrading Priority: Explosive Grenade > Flash Grenade",
  "Renly: Frost Bomb",
  "Clearfell: Explosive Grenade",
  "Weapon (in set 1): Click here for a very detailed guide on how to get great weapons throughout the campaign.",
];

const run = await launch({ name: "lexical-editor" });
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
};

try {
  const page = await run.newPage(run.fixture("lexical-editor.html"));
  const popup = await run.openPopup();
  await popup.click("#toggle");
  await waitForPage(page, (st) => st.byHost.some((n) => n.host === "outside" && n.state === "done"), {
    label: "paragraph outside the editor translated",
  });
  // Lexical removes a foreign node within a microtask; give a removal (and a
  // possible re-insert loop) time to show before reading the result.
  await page.waitForTimeout(1500);
  const s = await waitForPage(page, (st) => st.pending === 0, { label: "nothing pending" });
  await run.writeJson("01-page-state.json", s);
  await run.screenshot(page, "01-translated.png");

  const editor = s.byHost.filter((n) => n.host === "editor");
  check(
    "every block inside the editor shows its translation",
    IN_EDITOR.every((t) => editor.some((n) => n.state === "done" && n.text === MOCK_PREFIX + t)),
    editor,
  );
  check("the paragraph outside the editor is translated", s.byHost.some((n) => n.host === "outside" && n.state === "done"), s.byHost);
  check("no translation is duplicated", new Set(editor.map((n) => n.text)).size === editor.length, editor);
} catch (err) {
  check("journey ran to completion", false, String(err?.stack ?? err));
} finally {
  await run.writeJson("result.json", results);
  await run.close();
}
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `${failed.length} check(s) failed` : "all checks passed");
process.exit(failed.length ? 1 : 0);
