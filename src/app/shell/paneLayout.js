// Collapsing and resizing the left pane.
import * as T from "three";
import { $ } from "../dom";
import { state } from "../state";
import { resize } from "../viewport/camera";

let resizing = false;

// Connects the page to the functions above. Called once at startup.
export function wirePaneLayout() {
  // Left Pane Resizer & Collapse Arrow
  $("#pane-collapse").onclick = () => {
    const lp = $("#left-pane");
    lp.classList.toggle("collapsed");
    $("#pane-collapse").textContent = lp.classList.contains("collapsed")
      ? "▶"
      : "◀";
    resize();
  };
  $("#pane-splitter").onpointerdown = (e) => {
    if (e.target === $("#pane-collapse")) return;
    resizing = true;
    document.body.style.cursor = "ew-resize";
  };
  window.addEventListener("pointermove", (e) => {
    state.lastMouse = [e.clientX, e.clientY];
    if (resizing) {
      const w = T.MathUtils.clamp(e.clientX, 196, 440);
      $("#left-pane").style.width = w + "px";
      resize();
    }
  });
  window.addEventListener("pointerup", () => {
    if (resizing) {
      resizing = false;
      document.body.style.cursor = "";
    }
  });
}
