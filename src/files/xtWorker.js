import { readParasolid } from "./xtReader";
import { writeXT } from "./xtWriter";

self.onmessage = ({ data }) => {
  let shown = 0;
  const onProgress = (done, total) => {
    if (Date.now() - shown < 250) return;
    shown = Date.now();
    self.postMessage({ progress: { done, total } });
  };
  try {
    const result = data.bytes
      ? readParasolid(data.bytes, onProgress)
      : writeXT(data.bodies);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({
      error: error.message || "Cannot convert this Parasolid model.",
    });
  }
};
