// The New SOLIDWORKS Document window shown at startup.
import { SHEET_FORMATS } from "../drawing/drawing2d";
import { example } from "../features/model";
import { act } from "./commands";
import { createNewDocument, nextName, openDesign, populateRecent } from "./documents";
import { $, escape, ico, startupPicker } from "./dom";

export function showStartupPicker() {
  const descriptions = {
    Part: "A 3D representation of a single design component.",
    Assembly: "A 3D arrangement of parts and/or other assemblies.",
    Drawing: "A 2D engineering drawing, typically of a part or assembly (standalone 2D drafting & annotations).",
  };
  let selected = "Part";
  startupPicker.hidden = false;
  startupPicker.innerHTML = `
    <div class="sp-head">
      <span>New SOLIDWORKS Document</span>
      <button type="button" id="sp-close" title="Dismiss">×</button>
    </div>
    <div class="sp-body">
      <div class="sp-sub">Create a document or open a recent file.</div>
      <div class="sp-cards">
        <button type="button" class="sp-card selected" data-sp-type="Part">
          ${ico("PartDoc")}<span>Part</span>
        </button>
        <button type="button" class="sp-card" data-sp-type="Assembly">
          ${ico("AssemblyDoc")}<span>Assembly</span>
        </button>
        <button type="button" class="sp-card" data-sp-type="Drawing">
          ${ico("DrawingDoc")}<span>Drawing</span>
        </button>
      </div>
      <div class="sp-desc" id="sp-desc">${descriptions.Part}</div>
      <div class="sp-opts">
        <div class="pm-row"><label>Name</label><input id="sp-name" type="text" value="Part1"/></div>
        <div class="pm-row" id="sp-fmt-row" hidden><label>Sheet Size</label><select id="sp-fmt">${Object.keys(SHEET_FORMATS)
          .map((f) => `<option value="${escape(f)}">${escape(f)}</option>`)
          .join("")}</select></div>
      </div>
    </div>
    <section class="recent-panel"><strong>Recent Files</strong><div class="recent-list"></div></section>
    <div class="sp-foot">
      <button type="button" id="sp-open">Open…</button>
      <button type="button" id="sp-sample">Open Sample Part</button>
      <div class="sp-foot-right">
        <button type="button" class="primary" id="sp-ok">Start Document</button>
        <button type="button" id="sp-cancel">Cancel</button>
      </div>
    </div>`;

  const applySelection = (t) => {
    selected = t;
    startupPicker
      .querySelectorAll(".sp-card")
      .forEach((c) => c.classList.toggle("selected", c.dataset.spType === t));
    $("#sp-desc").textContent = descriptions[t];
    $("#sp-name").value =
      nextName(t);
    $("#sp-fmt-row").hidden = t !== "Drawing";
  };

  startupPicker.querySelectorAll(".sp-card").forEach((c) => {
    c.onclick = () => applySelection(c.dataset.spType);
    c.ondblclick = () => {
      applySelection(c.dataset.spType);
      createNewDocument(
        selected,
        $("#sp-name").value.trim(),
        $("#sp-fmt").value,
      );
    };
  });
  $("#sp-ok").onclick = () =>
    createNewDocument(
      selected,
      $("#sp-name").value.trim(),
      $("#sp-fmt").value,
    );
  $("#sp-sample").onclick = () => openDesign(example());
  $("#sp-open").onclick = () => act("Open");
  populateRecent(startupPicker.querySelector(".recent-list"));
  $("#sp-close").onclick = () => (startupPicker.hidden = true);
  $("#sp-cancel").onclick = () => (startupPicker.hidden = true);
}
