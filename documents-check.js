import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 780 } });
  p.setDefaultTimeout(14000);
  const errors = [];
  p.on("pageerror", (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  await p.goto(process.env.URL || "http://localhost:5173");
  const click = (s) => p.locator(s).first().click();
  const state = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const tabs = () => p.locator("[data-design] > span").allTextContents();
  const recent = (name) =>
    p
      .locator(".recent-list:visible button")
      .filter({ hasText: name })
      .first()
      .click();
  await p.waitForSelector("#sp-ok");
  assert.deepEqual(await tabs(), []);
  await p.fill("#sp-name", "Bearing");
  await click("#sp-ok");
  await click('#ribbon [data-act="Block"]');
  await click("#prop-form .pm-ok");
  await click("#new-design");
  await click('[data-dtype="Drawing"]');
  await p.fill('#modal input[name="name"]', "Layout");
  await click("#modal .primary");
  assert.equal((await state()).docType, "Drawing");
  assert.deepEqual(await tabs(), ["Bearing", "Layout"]);
  await click('[data-design="0"]');
  assert.equal((await state()).items[0].type, "Block");
  await click('[data-act="Undo"]');
  assert.equal((await state()).items.length, 0);
  await click('[data-design="1"]');
  await click('[data-act="Undo"]');
  assert.equal((await state()).docType, "Drawing");
  await click('[data-design="0"]');
  await click('[data-act="Redo"]');
  assert.equal((await state()).items.length, 1);
  console.log("Independent tabs and undo histories passed");
  await click('[data-close-design="1"]');
  await p.waitForSelector('[data-design="1"]', { state: "detached" });
  await click("#new-design");
  await recent("Layout");
  await p.waitForSelector("#sheet2d");
  await click('[data-menu="File"]');
  await click('#menu [data-act="Close"]');
  await p.waitForSelector('[data-design="1"]', { state: "detached" });
  await click('[data-close-design="0"]');
  await p.waitForSelector("#sp-ok");
  assert.deepEqual(await tabs(), []);
  await p.reload();
  await p.waitForSelector("#sp-ok");
  assert.deepEqual(await tabs(), []);
  assert.equal(await p.locator('#tree [data-act="id0"]').count(), 0);
  await recent("Bearing");
  await p.waitForSelector('#tree [data-act="id0"]');
  assert.equal((await state()).items[0].type, "Block");
  console.log("Close, recent files and fresh startup passed");
  const input = (name, items = []) => ({
    name: name + ".scadweb",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(JSON.stringify({ docType: "Part", name, items })),
  });
  await p.locator("#file").setInputFiles([input("Plate"), input("Panel")]);
  await p.waitForSelector('[data-design="2"]');
  assert.deepEqual(await tabs(), ["Bearing", "Plate", "Panel"]);
  await click("#new-design");
  await recent("Bearing");
  assert.deepEqual(await tabs(), ["Bearing", "Plate", "Panel"]);
  assert.equal((await state()).name, "Bearing");
  const mesh = (offset) => ({
    name: "Mesh" + offset,
    type: "Imported",
    format: "STL",
    scale: 1,
    positions: Array.from({ length: 350 }, (_, i) => {
      const x = offset + (i % 25),
        y = Math.floor(i / 25);
      return [x, y, 0, x + 0.8, y, 0, x, y + 0.8, 0];
    }).flat(),
  });
  await p
    .locator("#file")
    .setInputFiles([
      input("Keep", [mesh(0)]),
      input("Discard", [mesh(0), mesh(30)]),
    ]);
  await p.waitForSelector('[data-design="4"]');
  await click('[data-close-design="4"]');
  await p.waitForSelector('[data-design="4"]', { state: "detached" });
  await click("#new-design");
  const deleteButton = (name) =>
    p
      .locator(".recent-row:visible")
      .filter({ hasText: name })
      .locator("[data-delete-recent]");
  const countStore = (store) =>
    p.evaluate(
      (store) =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open("solidworks_local_disk_v1");
          open.onsuccess = () => {
            const req = open.result
              .transaction(store)
              .objectStore(store)
              .count();
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
            open.result.close();
          };
        }),
      store,
    );
  assert.ok(await deleteButton("Keep").isDisabled());
  assert.equal(await countStore("meshes"), 2);
  p.once("dialog", (d) => d.dismiss());
  await deleteButton("Discard").click();
  assert.equal(await countStore("meshes"), 2);
  p.once("dialog", (d) => d.accept());
  await deleteButton("Discard").click();
  await deleteButton("Discard").waitFor({ state: "hidden" });
  assert.equal(await countStore("meshes"), 1);
  await p.reload();
  await deleteButton("Keep").waitFor();
  assert.equal(await deleteButton("Discard").count(), 0);
  const historyBefore = await countStore("history");
  p.once("dialog", (d) => d.accept());
  await deleteButton("Bearing").click();
  await deleteButton("Bearing").waitFor({ state: "hidden" });
  assert.ok((await countStore("history")) < historyBefore);
  await recent("Keep");
  await p.waitForSelector("[data-design]");
  assert.equal((await state()).items[0].positions.length, 3150);
  console.log("Deletion, cancellation, shared geometry and history passed");
  const legacy = await browser.newPage();
  await legacy.addInitScript(() =>
    localStorage.setItem(
      "cad1",
      JSON.stringify({
        name: "Earlier project",
        docType: "Part",
        units: "MMGS",
        items: [],
      }),
    ),
  );
  await legacy.goto(process.env.URL || "http://localhost:5173");
  await legacy.waitForSelector("#startup-picker [data-recent]");
  assert.equal(await legacy.locator("[data-design]").count(), 0);
  await legacy.click("#startup-picker [data-recent]");
  await legacy.waitForSelector("[data-design]");
  assert.match(await legacy.textContent("#title"), /Earlier project/);
  await legacy.click("[data-close-design]");
  await legacy.waitForSelector("#sp-ok");
  legacy.once("dialog", (d) => d.accept());
  await legacy.click("#startup-picker [data-delete-recent]");
  await legacy.waitForSelector("#startup-picker .recent-list p");
  assert.equal(await legacy.evaluate(() => localStorage.getItem("cad1")), null);
  // The init script reinserts an old mirror. An empty index must stay empty.
  await legacy.reload();
  await legacy.waitForSelector("#startup-picker .recent-list p");
  assert.equal(await legacy.locator("[data-recent]").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Multi-file open and activation of already open documents passed",
  );
} finally {
  await browser.close();
}
