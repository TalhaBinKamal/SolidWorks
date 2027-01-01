// Unit systems and the contents of a new, empty document.
import { createDefaultDrawing } from "../drawing/drawing2d";

export const UNITS = {
  MMGS: { label: "MMGS", len: "mm", factor: 1, mass: "g", massFactor: 1 },
  IPS: {
    label: "IPS",
    len: "in",
    factor: 1 / 25.4,
    mass: "lb",
    massFactor: 1 / 453.592,
  },
  CGS: { label: "CGS", len: "cm", factor: 0.1, mass: "g", massFactor: 1 },
  MKS: {
    label: "MKS",
    len: "m",
    factor: 0.001,
    mass: "kg",
    massFactor: 0.001,
  },
};

export function blankDocument(docType = "Part", name = "", sheetFormat = "A3 (ISO)") {
  return {
    name,
    docType,
    units: "MMGS",
    material: "Plain Carbon Steel",
    customProps: {
      Description: docType === "Drawing" ? "2D Engineering Drawing" : "",
      PartNo: "SW2014-001",
      DrawnBy: "Engineer",
      Revision: "A",
    },
    planes: [],
    items: [],
    drawing: createDefaultDrawing(sheetFormat),
  };
}
