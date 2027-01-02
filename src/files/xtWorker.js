import { indexParasolid } from "./xtNormalize";
import { readBody, readParasolid } from "./xtReader";
import { writeXT } from "./xtWriter";

// A large file stays open in one worker, which gives out its bodies one at a
// time. Other workers of this kind mesh them.
let index;
const encode = (text) => {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
};

const jobs = {
  open({ bytes, large }) {
    if (large)
      try {
        index = indexParasolid(bytes);
        return { index: { faces: index.faces, placements: index.placements } };
      } catch {
        // Some other layout. The reader for smaller files knows more of them.
      }
    return { result: readParasolid(bytes) };
  },
  bodyFile({ body, fixes }) {
    const { text, ...rest } = index.bodyFile(body, fixes);
    return { text: encode(text), ...rest };
  },
  read: ({ file, how }) => readBody(file, how),
  write: ({ bodies }) => ({ result: writeXT(bodies) }),
};

function buffersOf({ text, parts = [] }) {
  const arrays = parts.flatMap(({ item }) => [item.positions, item.normals, item.indices]);
  return [text, ...arrays].filter(ArrayBuffer.isView).map((array) => array.buffer);
}

self.onmessage = ({ data }) => {
  try {
    const answer = jobs[data.job](data);
    self.postMessage(answer, buffersOf(answer));
  } catch (error) {
    self.postMessage({ error: error.message || "Cannot convert this Parasolid model." });
  }
};
