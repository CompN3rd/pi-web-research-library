import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Only the host navigation boundary is recorded. Keep Chromium's native confirm.
export async function smokeTaskSession({ browser, url, host, errors, operations }) {
  const output = process.env.RESEARCH_SCREENSHOTS || ".smoke/task-session";
  await mkdir(output, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1040, height: 900 } });
  page.on("pageerror", error => errors.push(String(error)));
  const panel = page.locator("pi-web-library-workbench");
  const field = name => panel.getByLabel(name, { exact: true });
  const button = name => panel.getByRole("button", { name, exact: true });
  const idle = async () => {
    await panel.locator('[aria-busy="false"]').waitFor();
    assert.equal((await panel.getByRole("alert", { includeHidden: true }).textContent()).trim(), "");
  };
  const click = async name => { await button(name).click(); await idle(); };
  const destinations = () => page.evaluate(() => window.destinations);
  const capture = async name => {
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(output, name), fullPage: true, animations: "disabled", caret: "hide" });
  };
  const dialogs = [];
  async function open(accept) {
    await Promise.all([
      page.waitForEvent("dialog", { timeout: 5000 }).then(async dialog => {
        dialogs.push({ type: dialog.type(), message: dialog.message(), accepted: accept });
        if (accept) await dialog.accept(); else await dialog.dismiss();
        assert.equal(dialog.type(), "confirm");
        assert.match(dialog.message(), /discard unsaved Library edits/iu);
      }),
      button("Open task session").click(),
    ]);
    await idle();
  }
  try {
    await page.goto(`${url}?task-session`); await idle();
    await click("New reference");
    const title = "Urban tree cover and summer heat";
    await field("Title").fill(title); await field("Citekey").fill("Rivera2026");
    await field("Authors (one per line)").fill("Rivera, Alex"); await field("Year").fill("2026");
    await click("Save metadata");
    await panel.getByRole("checkbox", { name: `Select ${title}`, exact: true }).check();
    await panel.locator(".workspace-tools > summary").click(); await click("Research");
    await field("Research goal").fill("Summarize the evidence for cooling from urban trees.");
    await click("Preview model disclosure");
    await field("I consent to running this task with this disclosed corpus.").check();
    assert.equal(host.runs.length, 0);
    await click("Confirm and start model task");
    await button("Open task session").waitFor();
    await panel.getByRole("button", { name: /^Stop watching/ }).click(); await idle();
    await capture("01-task-session.png");
    const note = "Compare the results with shaded streets in coastal cities.";
    await field("Research goal").fill(note);
    assert.deepEqual(await destinations(), []);
    await open(false);
    assert.deepEqual(await destinations(), []);
    assert.equal(await field("Research goal").inputValue(), note);
    await panel.getByText("Unsaved edits", { exact: true }).waitFor();
    await panel.getByText("Session & frozen corpus identity", { exact: true }).click();
    await capture("02-cancelled-edits-retained.png");
    await open(true);
    const routes = await destinations();
    assert.deepEqual(routes, [{ machineId: "review-target", projectId: "p", workspaceId: "w", sessionId: "synthetic-native-host-session", view: "chat" }]);
    assert.equal(host.runs.length, 1);
    assert.equal(operations.filter(op => op.operation === "tasks.start").length, 1);
    assert(!operations.some(op => op.operation === "tasks.review"));
    await writeFile(join(output, "navigation.json"), JSON.stringify({ dialogs, routes, syntheticRuns: host.runs.length }, null, 2) + "\n");
    return ["running task", "native unsaved warning", "cancel retains edits", "exact remote chat destination", "no retry or review"];
  } finally { await page.close(); }
}
