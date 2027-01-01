import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  for (const width of [1440, 1024]) {
    const touch = width === 1024;
    const p = await browser.newPage({
      viewport: { width, height: 768 },
      hasTouch: touch,
    });
    p.setDefaultTimeout(6000);
    await p.goto(process.env.URL || "http://localhost:5173/");
    const press = (selector) => (touch ? p.tap(selector) : p.click(selector));
    await press("#sp-ok");
    const view = '[data-heads="View Orientation"]';
    const style = '[data-heads="Display Style"]';
    await press(view);
    assert.ok(await p.isVisible("#view-selector"));
    await press(style);
    assert.ok(!(await p.isVisible("#view-selector")));
    const menu = await p.locator("#menu").boundingBox();
    assert.ok(menu.width < 300 && menu.x + menu.width <= width);
    await press(view);
    assert.ok(await p.isVisible("#view-selector"));
    assert.ok(!(await p.isVisible("#menu")));
    await press(view);
    assert.ok(!(await p.isVisible("#view-selector")));
    await press(style);
    // A touch tap can return before the synthetic click opens the menu.
    await p.locator("#menu").waitFor({ state: "visible" });
    await p.keyboard.press("Space");
    assert.ok(await p.isVisible("#view-selector"));
    assert.ok(!(await p.isVisible("#menu")));
    await p.keyboard.press("Escape");
    assert.ok(!(await p.isVisible("#view-selector")));
    await press(style);
    await press('[data-pop-fn="Shaded"]');
    assert.ok(!(await p.isVisible("#menu")));
    console.log(width, menu);
    await p.close();
  }
} finally {
  await browser.close();
}
