import { indexParasolid } from "./xtNormalize";
import { readParasolid, streamParasolid } from "./xtReader";
import { writeXT } from "./xtWriter";

function open({ bytes, limit }) {
  let index;
  try {
    index = limit && indexParasolid(bytes);
  } catch {
    // Some other layout. The reader for smaller files knows more of them.
  }
  if (!index) return readParasolid(bytes);
  let shown = 0;
  return streamParasolid(index, {
    limit,
    onItem: (item) =>
      self.postMessage(
        { item },
        [item.positions, item.normals, item.indices].filter(ArrayBuffer.isView).map((a) => a.buffer),
      ),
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
