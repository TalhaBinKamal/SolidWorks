import { indexParasolid } from "./xtNormalize";
import { readParasolid, streamParasolid } from "./xtReader";
import { writeXT } from "./xtWriter";

function open({ bytes, limit, repairText }) {
  let index;
  try {
    index = limit && indexParasolid(bytes);
  } catch {
    // Some other layout. The reader for smaller files knows more of them.
  }
  if (!index) return readParasolid(bytes);
  let shown = 0,
    room = repairText;
  const sent = new Set();
  return streamParasolid(index, {
    limit,
    // The page repairs faces after this worker is gone. Each body's failed
    // faces are sent once, while there is room for them.
    onItem: (item, repair) => {
      if (repair && sent.has(repair.key)) delete repair.step;
      else if (repair && repair.step.length <= room) {
        room -= repair.step.length;
        sent.add(repair.key);
      } else if (repair) delete repair.step;
      self.postMessage(
        { item, repair },
        [item.positions, item.normals, item.indices].filter(ArrayBuffer.isView).map((a) => a.buffer),
      );
    },
    onProgress: (done, total) => {
      if (Date.now() - shown < 250) return;
      shown = Date.now();
      self.postMessage({ progress: { done, total } });
    },
  });
}

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ result: data.bytes ? open(data) : writeXT(data.bodies) });
  } catch (error) {
    self.postMessage({
      error: error.message || "Cannot convert this Parasolid model.",
    });
  }
};
