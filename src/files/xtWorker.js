import { readParasolid } from "./xtReader";
import { writeXT } from "./xtWriter";

self.onmessage = ({ data }) => {
  try {
    const result = data.bytes
      ? readParasolid(data.bytes)
      : writeXT(data.bodies);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({
      error: error.message || "Cannot convert this Parasolid model.",
    });
  }
};
