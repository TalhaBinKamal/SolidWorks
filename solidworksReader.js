// Only the per-stream API preserves the boundary between component caches.
// Keep the decoder pinned. The public ModelLoader merges everything into one mesh.
import { decodeTessDataStream } from "./node_modules/@wintaru/part-viewer/dist/engine/SolidWorksDecodeEngine.js";
import { extractModernContainerChunks } from "./node_modules/@wintaru/part-viewer/dist/utility/SolidWorksContainerUtil.js";
import CFB from "cfb";
import { SaxesParser } from "saxes";
import { Matrix4 } from "three";
import { unzipSync, unzlibSync } from "three/addons/libs/fflate.module.js";

const utf8 = new TextDecoder();
const wide = new TextDecoder("utf-16le");
const leaf = (path) => path.split(/[\\/]/).pop();
const id = (path) => leaf(path).toLowerCase();
const stem = (path) => leaf(path).replace(/\.sld(asm|prt)$/i, "");
const isAssembly = (name) => /\.sldasm$/i.test(name);
const isPart = (name) => /\.sldprt$/i.test(name);
const isCad = (name) =>
  (isPart(name) || isAssembly(name)) && !/^(~\$|\._)/.test(leaf(name));
const treeStream = "swXmlContents/COMPINSTANCETREE";
const MAX_BYTES = 512 * 1024 * 1024;
const advice =
  "Open the assembly together with its referenced .SLDPRT files or a Pack and Go ZIP. If that fails, resolve the components in SOLIDWORKS and save the assembly as STEP (.step).";

function filesFromZip(bytes) {
  let total = 0;
  let count = 0;
  let tooLarge = false;
  try {
    const entries = unzipSync(bytes, {
      filter: (entry) => {
        if (!isCad(entry.name)) return false;
        total += Math.max(entry.originalSize, entry.size);
        if (
          !Number.isSafeInteger(total) ||
          total > MAX_BYTES ||
          ++count > 5000
        ) {
          tooLarge = true;
          throw Error();
        }
        return true;
      },
    });
    return Object.entries(entries).map(([name, data]) => ({
      name,
      bytes: data,
    }));
  } catch {
    throw Error(
      tooLarge
        ? "Assembly package exceeds 512 MiB or 5,000 CAD files. Try opening the top-level .SLDASM alone."
        : "Could not read the assembly ZIP. Extract it and open the .SLDASM and its parts together.",
    );
  }
}

// SOLIDWORKS 2014 and earlier used a compound document. Compressed __ZLB
// entries have a 16-byte tag and two little-endian lengths before zlib data.
function legacyChunks(bytes) {
  const compound = CFB.read(bytes, { type: "array" });
  const chunks = [];
  let total = 0;
  compound.FileIndex.forEach((entry, index) => {
    const path = compound.FullPaths[index].replace(/^[^/]+\//, "");
    const name = path.replace(/__ZLB$/, "");
    if (
      name !== treeStream &&
      !/^(Contents\/(DisplayLists|VBLists)|FaceTessellations\/)/i.test(name)
    )
      return;
    let data = new Uint8Array(entry.content);
    if (path !== name) {
      if (data.length < 24) return;
      const header = new DataView(data.buffer);
      const size = header.getUint32(16, true);
      if (
        !size ||
        (total += size) > MAX_BYTES ||
        header.getUint32(20, true) > data.length - 24
      )
        return;
      try {
        data = unzlibSync(data.subarray(24, 24 + header.getUint32(20, true)), {
          out: new Uint8Array(size),
        });
        if (data.length !== size) return;
      } catch {
        return;
      }
    }
    chunks.push({ name, data });
  });
  return chunks;
}

function chunksOf(bytes) {
  try {
    return bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0
      ? legacyChunks(bytes)
      : extractModernContainerChunks(bytes);
  } catch {
    return [];
  }
}

// Resolve only names in the user-provided set. Never fetch paths stored by Windows.
function instanceTree(chunks) {
  const stream = chunks.find((c) => c.name === treeStream);
  if (!stream || stream.data.length > 32 * 1024 * 1024) return null;
  const files = new Map(),
    models = new Map(),
    configs = [];
  let model;
  const parser = new SaxesParser();
  parser.on("opentag", ({ name, attributes: a }) => {
    if (name === "swFile") files.set(a.id, leaf(a.swPath || ""));
    if (name === "swModel") {
      model = { ...a, refs: [] };
      models.set(a.id, model);
    }
    if (name === "swReference" && model) model.refs.push(a);
    if (name === "swConfiguration") configs.push(a);
  });
  parser.on("closetag", ({ name }) => {
    if (name === "swModel") model = null;
  });
  try {
    parser.write(utf8.decode(stream.data)).close();
  } catch {
    return null;
  }
  const config =
    configs.find((c) => c.swMostRecentConfiguration === "YES") || configs[0];
  const root =
    models.get(config?.swModelRef) ||
    [...models.values()].find((m) => m.refs.length);
  if (!root) return null;
  const children = new Set(
    [...files]
      .filter(([k]) => k !== root.swFileRef)
      .map(([, name]) => id(name)),
  );
  return {
    files,
    models,
    root,
    children,
    stale: config?.swConfigurationNeedsUpdate === "YES",
  };
}

// MFC serializes Unicode strings as FF FE FF, a length, then UTF-16LE.
// A DisplayLists stream can contain many parts, each at its own local origin.
// Repeated occurrences typically have just a label and no second mesh.
function splitDisplay(data) {
  const markers = [];
  for (let i = 0; i + 4 < data.length; i++) {
    if (data[i] !== 255 || data[i + 1] !== 254 || data[i + 2] !== 255) continue;
    let start = i + 4,
      n = data[i + 3];
    if (n === 255) {
      n = data[start] | (data[start + 1] << 8);
      start += 2;
    }
    if (n < 5 || n > 4096 || start + 2 * n > data.length) continue;
    const label = wide.decode(data.subarray(start, start + 2 * n));
    if (/-\d+@/.test(label) && !label.includes("\0")) {
      markers.push({ label, offset: i });
      i = start + 2 * n - 1;
    }
  }
  return markers;
}

function decode(data) {
  const mesh = decodeTessDataStream(data);
  if (!mesh.indices.length) return null;
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const p = mesh.positions;
  for (let i = 0; i < p.length; i++) {
    const axis = i % 3;
    box[axis] = Math.min(box[axis], p[i]);
    box[axis + 3] = Math.max(box[axis + 3], p[i]);
  }
  return { ...mesh, box };
}

function displayMeshes(chunks, assembly) {
  const named = new Map(),
    other = [];
  for (const { name, data } of chunks) {
    if (
      !/^(Contents\/(DisplayLists|VBLists)|FaceTessellations\/(?!Directory))/.test(
        name,
      )
    )
      continue;
    const markers = assembly ? splitDisplay(data) : [];
    if (markers.length) {
      markers.forEach(({ label, offset }, i) => {
        const mesh = decode(
          data.subarray(offset, markers[i + 1]?.offset ?? data.length),
        );
        if (mesh) named.set(label.toLowerCase(), mesh);
      });
    } else {
      const mesh = decode(data);
      if (mesh) other.push(mesh);
    }
  }
  return { named, other };
}

function matchesBox(mesh, model) {
  const box = model?.swBoundingBox?.trim().split(/\s+/).map(Number);
  if (box?.length !== 6 || !box.every(Number.isFinite)) return false;
  const tol = Math.max(
    1e-6,
    ...[0, 1, 2].map((i) => (box[i + 3] - box[i]) * 0.002),
  );
  return mesh.box.every((v, i) => Math.abs(v - box[i]) <= tol);
}

function transform(text) {
  const m = text?.trim().split(/\s+/).map(Number);
  if (
    m?.length !== 16 ||
    !m.every(Number.isFinite) ||
    m[3] ||
    m[7] ||
    m[11] ||
    m[15] !== 1
  )
    return null;
  // swTransform and Three use the same serialized ordering, translation last.
  for (let i = 12; i < 15; i++) m[i] *= 1000;
  const matrix = new Matrix4().fromArray(m);
  return Math.abs(Math.abs(matrix.determinant()) - 1) < 1e-5 ? matrix : null;
}

function instances(tree) {
  const leaves = [];
  let count = 0;
  function visit(model, parent, prefix, hidden, ancestors) {
    if (ancestors.size >= 48 || ancestors.has(model))
      throw Error(
        "Invalid recursive assembly structure. Open a resolved STEP export.",
      );
    ancestors.add(model);
    for (const ref of model.refs) {
      if (ref.swSuppressed === "YES") continue;
      if (++count > 10000)
        throw Error(
          "Too many assembly components. Open a smaller subassembly.",
        );
      const target = tree.models.get(ref.swModelRef);
      const name = ref.swName || target?.swName || "Component";
      const filename = tree.files.get(target?.swFileRef) || name + ".SLDPRT";
      const label = name + "-" + ref.swReferenceNumber;
      const path = prefix + label + "@" + model.swName;
      const local = transform(ref.swTransform);
      const matrix = parent && local && parent.clone().multiply(local);
      const hide = hidden || ref.swHidden === "YES";
      if (target?.refs.length)
        visit(target, matrix, path + "/", hide, ancestors);
      else
        leaves.push({
          label,
          path: path.toLowerCase(),
          filename,
          target,
          matrix,
          hidden: hide,
          key:
            id(filename) +
            "|" +
            (target?.swConfigurationName || ref.swConfigurationName || ""),
        });
    }
    ancestors.delete(model);
  }
  visit(tree.root, new Matrix4(), "", false, new Set());
  return leaves;
}

function selectAssembly(files) {
  const assemblies = files.filter((f) => isAssembly(f.name));
  if (assemblies.length === 1) return assemblies[0];
  if (!assemblies.length) {
    if (files.length === 1 && isPart(files[0].name)) return files[0];
    throw Error(
      "Choose the top-level .SLDASM file together with its .SLDPRT files.",
    );
  }
  const referenced = new Set();
  for (const file of assemblies) {
    const tree = instanceTree(chunksOf(file.bytes));
    for (const child of tree?.children || []) referenced.add(child);
  }
  const roots = assemblies.filter((f) => !referenced.has(id(f.name)));
  if (roots.length === 1) return roots[0];
  throw Error(
    "Several assemblies found. Select just the top-level .SLDASM and its .SLDPRT files together.",
  );
}

export function readSolidWorks(files) {
  if (files.length === 1 && /\.zip$/i.test(files[0].name))
    files = filesFromZip(files[0].bytes);
  const root = selectAssembly(files);
  const assembly = isAssembly(root.name);
  const name = stem(root.name);
  const chunks = chunksOf(root.bytes);
  const tree = assembly && instanceTree(chunks);
  const { named, other } = displayMeshes(chunks, assembly);
  const items = [],
    warnings = [];
  let triangles = 0;
  function add(mesh, label, matrix, hidden = false) {
    triangles += mesh.indices.length / 3;
    if (triangles > 3000000 || items.length >= 5000)
      throw Error(
        "This model is too large to display. Open smaller subassemblies or save at lower image quality.",
      );
    items.push({ name: label, mesh, sourceMatrix: matrix?.toArray(), hidden });
  }
  if (!tree) {
    const meshes = [...named.values(), ...other];
    if (assembly && meshes.length > 1)
      throw Error(
        "The assembly placement table is missing or unreadable. Open a resolved STEP export to preserve component positions.",
      );
    meshes.forEach((mesh, i) =>
      add(mesh, meshes.length > 1 ? name + "-" + (i + 1) : name),
    );
    if (assembly && meshes.length)
      warnings.push(
        "No component table was found. Only a single unplaced display mesh is available.",
      );
  } else {
    const refs = instances(tree);
    const cache = new Map(),
      supplied = new Map(),
      missing = [];
    for (const file of files.filter((f) => isPart(f.name))) {
      const k = id(file.name);
      supplied.set(k, supplied.has(k) ? null : file.bytes);
    }
    for (const ref of refs) {
      const mesh = named.get(ref.path);
      if (mesh) cache.set(ref.key, mesh);
    }
    // Newer FaceTessellations records may lack component names. Match only
    // unambiguous local extents. Never stack unmatched meshes at the origin.
    const unique = new Map(refs.map((ref) => [ref.key, ref]));
    for (const mesh of other) {
      const hits = [...unique.values()].filter((ref) =>
        matchesBox(mesh, ref.target),
      );
      if (hits.length === 1 && !cache.has(hits[0].key))
        cache.set(hits[0].key, mesh);
    }
    if (unique.size === 1 && other.length === 1 && !cache.size)
      cache.set(refs[0].key, other[0]);
    for (const ref of refs) {
      if (!cache.has(ref.key)) {
        const bytes =
          supplied.get(id(ref.filename)) ||
          chunks.find(
            (c) =>
              c.name.startsWith("VirtualComp/") &&
              id(c.name) === stem(ref.filename).split("^")[0].toLowerCase(),
          )?.data;
        const candidates = bytes
          ? displayMeshes(chunksOf(bytes), false).other
          : [];
        const matched = candidates.filter((mesh) =>
          matchesBox(mesh, ref.target),
        );
        cache.set(ref.key, matched.length === 1 ? matched[0] : null);
      }
      const mesh = named.get(ref.path) || cache.get(ref.key);
      if (!mesh || !ref.matrix) {
        missing.push(ref.filename);
        continue;
      }
      add(mesh, ref.label, ref.matrix, ref.hidden);
    }
    if (tree.stale)
      warnings.push("The saved configuration needs a rebuild in SOLIDWORKS.");
    if (missing.length) {
      const names = [...new Set(missing)];
      warnings.push(
        missing.length +
          " of " +
          refs.length +
          " instances could not be placed or displayed (" +
          names.slice(0, 4).join(", ") +
          (names.length > 4 ? "…" : "") +
          "). " +
          advice,
      );
    }
  }
  if (!items.length)
    throw Error(
      "No usable display geometry in " +
        leaf(root.name) +
        ". " +
        (warnings.join(" ") ||
          (assembly
            ? advice
            : "Rebuild the part in SOLIDWORKS and save as STEP (.step).")),
    );
  return { items, name, assembly, warnings };
}
