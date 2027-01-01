// Command activation and prerequisites. Geometry, exports and multi-step
// workflows have separate suites. Count repeated buttons on each tab.
import { flyouts } from "../../src/ui/partRibbon.js";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({
    deviceScaleFactor: 0.3,
    viewport: { width: 1120, height: 740 },
  });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "log" && m.text().startsWith("Audit "))
      console.log(m.text());
  });
  await p.goto(process.env.URL || "http://localhost:5173");
  await p.click("#sp-ok");
  await p.click('#ribbon [data-act="Block"]');
  await p.click("#prop-form .pm-ok");
  await p.click('[data-mtab="3D Views"]');
  assert.ok(await p.isVisible("#view-selector"));
  await p.click('[data-mtab="Motion Study 1"]');
  assert.ok(!(await p.isVisible("#view-selector")));
  assert.match(await p.textContent("#hint"), /Motion Study/);
  await p.click('[data-mtab="Model"]');
  assert.ok(await p.isVisible('[data-mtab="Model"].active'));
  const rows = await p.evaluate(async () => {
    const $ = (q) => document.querySelector(q);
    const all = (q) => Array.from(document.querySelectorAll(q));
    const click = (q) => {
      const el = $(q);
      if (!el || !el.getClientRects().length || el.disabled)
        throw Error("Unavailable " + q);
      el.click();
    };
    const tab = (t) => click('#tabs [data-act="' + t + '"]');
    const cmd = (n) => click('#ribbon [data-act="' + n + '"]');
    const esc = () =>
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    const tabs = all("#tabs [data-act]").map((n) => n.dataset.act);
    const rows = [];
    let file = false,
      download = false;
    $("#file").addEventListener("click", (e) => {
      e.preventDefault();
      file = true;
    });
    HTMLAnchorElement.prototype.click = function () {
      download = this.download;
    };
    let draws = 0;
    const gl = WebGL2RenderingContext.prototype,
      draw = gl.drawElements;
    gl.drawElements = function (...args) {
      draws++;
      return draw.apply(this, args);
    };
    const save = () => localStorage.cad1;
    const draft = () => $("#draft").style.display === "block";
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    tab("Assembly");
    cmd("Duplicate");
    for (const t of tabs) {
      tab(t);
      const actions = all("#ribbon [data-act]").map((b) => [b.dataset.act]);
      for (const parent of all("#ribbon [data-tools]").map(
        (b) => b.dataset.tools,
      )) {
        click('#ribbon [data-tools="' + parent + '"]');
        if (!$("#menu [data-act]")) throw Error("Empty dropdown " + parent);
        for (const b of all("#menu [data-act]"))
          actions.push([b.dataset.act, parent]);
        tab(t);
      }
      if (t === "Sketch") {
        cmd("Rectangle");
        const rect = $("#draft").getBoundingClientRect();
        for (const [x, y] of [
          [-80, -40],
          [80, 40],
        ])
          $("#draft").dispatchEvent(
            new MouseEvent("click", {
              bubbles: true,
              clientX: rect.x + rect.width / 2 + x,
              clientY: rect.y + rect.height / 2 + y,
            }),
          );
        esc();
      }
      if (
        t === "Sheet Metal" ||
        t === "Surfaces" ||
        t === "Structure System" ||
        t === "Weldments"
      ) {
        const seed = {
          "Sheet Metal": "Base Flange/Tab",
          Surfaces: "Planar Surface",
          "Structure System": "Frame",
          Weldments: "Structural Member",
        }[t];
        cmd(seed);
        if ($("#prop-form .pm-ok:enabled")) click("#prop-form .pm-ok");
        else $("#prop-form .pm-cancel")?.click();
        tab(t);
      }
      actions.sort(
        ([a], [b]) =>
          Number(["New 2D Drawing", "Exit Sketch", "Delete"].includes(a)) -
          Number(["New 2D Drawing", "Exit Sketch", "Delete"].includes(b)),
      );
      for (const [name, parent] of actions) {
        tab(t);
        if (t === "Sketch" && !draft() && name !== "Sketch") {
          const i = JSON.parse(save()).items.findIndex(
            (f) => f.type === "Sketch",
          );
          if (i >= 0) {
            click('#tree [data-act="id' + i + '"]');
            tab("Features");
            cmd("Edit Sketch");
            tab(t);
          }
        }
        if (
          (actions[0][0] === name ||
            [
              "Export Selected STL",
              "Delete",
              "Hide/Show",
              "Edit Feature",
            ].includes(name)) &&
          [
            "Features",
            "Assembly",
            "Evaluate",
            "DimXpert",
            "Drawing",
            "Mold Tools",
            "View",
          ].includes(t) &&
          !draft()
        )
          click('#tree [data-act="id0"]');
        const before = save(),
          was = draft(),
          prev = $("#viewname").textContent;
        const drawn = draws,
          on = all("#ribbon .active").some((el) => el.dataset.act === name);
        file = download = false;
        $("#hint").textContent = "";
        if (parent) {
          click('#ribbon [data-tools="' + parent + '"]');
          click('#menu [data-act="' + name + '"]');
        } else cmd(name);
        const active = all("#ribbon .active").some(
          (el) => el.dataset.act === name,
        );
        function response() {
          if (file) return "picker";
          if (download) return "download " + download;
          if ($("#prop-form .pm-ok")) return "panel";
          if ($("dialog[open]")) return "dialog";
          if ($("#measure-window")) return "measure";
          if (!$("#plane-chooser").hidden) return "plane";
          if (!$("#task-drawer").hidden) return "drawer";
          if (before !== save()) return "model";
          if (draft() !== was) return "sketch";
          if (active !== on) return "toggle";
          if (
            parent &&
            $('#ribbon .current-choice [data-tools="' + parent + '"]')
          )
            return "choice";
          if (prev !== $("#viewname").textContent) return "view";
          if (
            ["Isometric", "NormalTo", "Zoom to Fit", "Previous View"].includes(
              name,
            ) &&
            draws > drawn
          )
            return "redraw";
          return $("#hint").textContent || "no response";
        }
        const state = response();
        rows.push({ t, name, parent, state });
        console.log("Audit " + t + " / " + name + " -> " + state);
        if (
          t === "Assembly" &&
          ["Move Component", "Rotate Component"].includes(name)
        ) {
          const key = name === "Move Component" ? "x" : "rz";
          const value = key === "x" ? 42 : 30;
          const field = $('#prop-form [name="' + key + '"]');
          field.value = value;
          field.dispatchEvent(new Event("input", { bubbles: true }));
          click("#prop-form .pm-ok");
          if (
            !JSON.parse(save()).items.some(
              (item) => Math.abs(item[key] - value) < 1e-6,
            )
          )
            throw Error("Failed " + name);
        }
        if ($("#prop-form .pm-cancel")) click("#prop-form .pm-cancel");
        $("dialog[open]")?.close();
        if ($("#measure-window")) esc();
        if (!$("#plane-chooser").hidden) esc();
        if (draft() && t !== "Sketch")
          click('#corner [data-act="Cancel Sketch"]');
        if (draft() && t === "Sketch") esc();
        if (
          [
            "Zebra Stripes",
            "Curvature",
            "Exploded View",
            "Wireframe",
            "Zoom to Area",
          ].includes(name) &&
          active
        )
          cmd(name);
        if (
          name === "Hide/Show" ||
          name === "Delete" ||
          name === "Clear Analysis" ||
          name === "Flatten"
        ) {
          if (save() !== before) click('[data-act="Undo"]');
        }
        if (name === "New 2D Drawing") click('[data-design="0"]');
        if (!$("#task-drawer").hidden) $("#td-close")?.click();
        if (state === "dialog" || rows.length % 8 === 0) await tick();
      }
    }
    return rows;
  });
  console.log(
    "Ribbon checks",
    rows.length,
    new Set(rows.map((r) => r.name)).size,
  );
  assert.equal(new Set(rows.map((r) => r.t)).size, 12);
  assert.deepEqual(errors, []);
  for (const [parent, names] of Object.entries(flyouts)) {
    const shown = rows.filter((r) => r.parent === parent);
    assert.ok(shown.length, parent);
    for (const t of new Set(shown.map((r) => r.t)))
      assert.deepEqual(shown.filter((r) => r.t === t).map((r) => r.name), names, t + " " + parent);
  }
  const prompts = new Set([
    "Closed Corner",
    "Copy Scheme",
    "TolAnalyst",
    "Core",
    "Helix and Spiral",
    "Projected Curve",
    "Indent",
    "Wrap",
    "Curve Driven Pattern",
    "Sketch Driven Pattern",
    "Fill Pattern",
    "Edit Feature",
    "Edit Sketch",
    "Convert Entities",
    "Select",
    "Convert Selected Edges",
    "Display/Delete Relations",
    "Section Properties",
    "Convert to Sheet Metal",
    "Lofted Bend",
    "Unfold",
    "Fold",
    "Flatten",
    "Offset Surface",
    "Ruled Surface",
    "Filled Surface",
    "End Cap",
    "Gusset",
    "Show Tolerance Status",
    "Delete All Tolerances",
    "Zoom to Selection",
    "Export Flat DXF",
    "Knit Surface",
    "Clear Analysis",
    "Shut-off Surfaces",
    "Hide/Show",
  ]);
  const bad = rows.filter((r) => /^(Select |Create |Draw |Add |Make |No )/.test(r.state) && !prompts.has(r.name)).map((r) => r.t + " / " + r.name + ": " + r.state);
  assert.deepEqual(bad, []);
  for (const { t, name, state } of rows) {
    const label = t + " / " + name;
    if (name === "New Motion Study") assert.match(state, /^Motion Study 1/, label);
    else if (["Export STL", "Export Selected STL"].includes(name))
      assert.match(state, /^download .+\.stl$/i, label);
    else if (
      !/^(panel|toggle|choice|dialog|model|sketch|plane|measure|download .+|redraw|picker|drawer|view)$/.test(
        state,
      )
    ) {
      assert.ok(
        prompts.has(name) && /^(Select |Create |Draw |Add |Make |No )/.test(state),
        label + " produced " + state,
      );
    }
  }
} finally {
  await browser.close();
}
