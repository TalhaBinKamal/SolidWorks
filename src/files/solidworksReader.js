// Only the per-stream API preserves the boundary between component caches.
// Keep the decoder pinned. The public ModelLoader merges everything into one mesh.
import { decodeTessDataStream } from "../../node_modules/@wintaru/part-viewer/dist/engine/SolidWorksDecodeEngine.js";
import { SaxesParser } from "saxes";
import { Matrix4 } from "three";
import { unzipSync } from "three/addons/libs/fflate.module.js";
import { configurationsOf, exactBodies } from "./solidworksBodies.js";
import { drawingFrom } from "./solidworksDrawing.js";
import { streamsOf } from "./solidworksContainer.js";

const utf8 = new TextDecoder();
const wide = new TextDecoder("utf-16le");
const leaf = (path) => path.split(/[\\/]/).pop();
// macOS can hand over accented names in decomposed form.
const id = (path) => leaf(path).normalize("NFC").toLowerCase();
const stem = (path) => leaf(path).replace(/\.(sld(asm|prt|lfp|drw)|(prt|asm|drw)dot)$/i, "");
const isAssembly = (name) => /\.(sldasm|asmdot)$/i.test(name);
// Library features and templates have the same content as a part.
const isPart = (name) => /\.(sldprt|sldlfp|prtdot)$/i.test(name);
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

// Resolve only names in the user-provided set. Never fetch paths stored by Windows.
function instanceTree(streams) {
  const data = streams.find((s) => s.name === treeStream)?.read();
  if (!data || data.length > 64 * 1024 * 1024) return null;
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
    parser.write(utf8.decode(data)).close();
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

// DisplayLists stores *two* descriptor-prefixed float arrays per face.
// The decoder expects positions immediately followed by normals. Feeding it
// the second descriptor as floats drops valid faces, opening the section.
function readFaces(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  const word = (i) => view.getUint32(i, true);
  const faces = [],
    ends = [];
  let vertices = 0,
    indices = 0;
  for (let i = 0; i + 36 <= data.length; i++) {
    if (
      data[i] !== 4 ||
      word(i) !== 4 ||
      word(i + 4) !== 8 ||
      word(i + 8) !== 2
    )
      continue;
    const count = word(i + 12);
    const descriptor = i + 16 + count * 4;
    if (
      !count ||
      count > 20000 ||
      descriptor + 16 > data.length ||
      word(descriptor) !== 12 ||
      word(descriptor + 4) !== 100 ||
      word(descriptor + 8) !== 2
    )
      continue;
    const n = word(descriptor + 12);
    const normals = descriptor + 16 + n * 12;
    const end = normals + 16 + n * 12;
    if (
      end > data.length ||
      word(normals) !== 12 ||
      word(normals + 4) !== 100 ||
      word(normals + 8) !== 2 ||
      word(normals + 12) !== n
    )
      continue;
    const compact = data.slice(i, end - 16);
    compact.set(data.subarray(normals + 16, end), normals - i);
    const face = decodeTessDataStream(compact);
    if (face.indices.length) {
      faces.push(face);
      vertices += face.positions.length;
      indices += face.indices.length;
      ends.push(indices / 3);
    }
    i = end - 1;
  }
  if (!faces.length) return decodeTessDataStream(data);
  const mesh = {
    positions: new Float32Array(vertices),
    normals: new Float32Array(vertices),
    indices: new Uint32Array(indices),
    faceEnds: ends,
  };
  let v = 0,
    k = 0;
  for (const face of faces) {
    mesh.positions.set(face.positions, v);
    mesh.normals.set(face.normals, v);
    for (const index of face.indices) mesh.indices[k++] = index + v / 3;
    v += face.positions.length;
  }
  return mesh;
}

// The saved appearance contains Windows COLORREF bytes followed by
// two MFC strings and six optical coefficients. An occurrence override
// precedes the part's default appearance. Neither defines its density.
function appearances(data) {
  const styles = [];
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  for (let i = 0; i + 28 < data.length; i++) {
    if (
      data[i] !== 255 ||
      view.getUint32(i, true) !== 0xffffffff ||
      data[i + 4] !== 52 ||
      data[i + 5] !== 128 ||
      data[i + 9] !== 0
    )
      continue;
    let pos = i + 18;
    const strings = [];
    for (let k = 0; k < 2; k++) {
      if (
        pos + 4 > data.length ||
        data[pos] !== 255 ||
        data[pos + 1] !== 254 ||
        data[pos + 2] !== 255
      )
        break;
      const end = pos + 4 + data[pos + 3] * 2;
      if (end > data.length) break;
      strings.push(wide.decode(data.subarray(pos + 4, end)));
      pos = end;
    }
    if (strings.length !== 2 || pos + 48 > data.length) continue;
    const props = Array.from({ length: 6 }, (_, k) =>
      view.getFloat64(pos + k * 8, true),
    );
    if (!props.every((v) => v >= 0 && v <= 1)) continue;
    const color =
      "#" +
      Array.from(data.subarray(i + 6, i + 9), (v) =>
        v.toString(16).padStart(2, "0"),
      ).join("");
    styles.push({
      color,
      finish: strings[1],
      specular: props[2],
      shininess: props[3],
      transparency: props[4],
    });
    i = pos + 47;
  }
  return styles;
}

function decode(data, style = appearances(data)[0]) {
  const mesh = readFaces(data);
  mesh.appearance = style;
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

function displayMeshes(streams, assembly) {
  const named = new Map(),
    overrides = new Map(),
    other = [];
  for (const { name, read } of streams) {
    if (
      !/^(Contents\/(DisplayLists|VBLists)|FaceTessellations\/(?!Directory))/.test(
        name,
      )
    )
      continue;
    const data = read();
    if (!data) continue;
    const markers = assembly ? splitDisplay(data) : [];
    if (markers.length) {
      markers.forEach(({ label, offset }, i) => {
        const record = data.subarray(
          offset,
          markers[i + 1]?.offset ?? data.length,
        );
        const styles = appearances(record);
        const mesh = decode(record, styles.at(-1) ?? null);
        const style = styles[0];
        if (style) overrides.set(label.toLowerCase(), style);
        if (mesh) named.set(label.toLowerCase(), mesh);
      });
    } else {
      const mesh = decode(data);
      if (mesh) other.push(mesh);
    }
  }
  return { named, other, overrides };
}

function list(names) {
  const all = [...names];
  return all.slice(0, 4).join(", ") + (all.length > 4 ? ` and ${all.length - 4} more` : "");
}

function boxOf(model) {
  const box = model?.swBoundingBox?.trim().split(/\s+/).map(Number);
  return box?.length === 6 && box.every(Number.isFinite) ? box : null;
}

// Whether the meshes together reach about the extents that the assembly saved.
// Its box can be a little larger than the faces, so this is a loose test.
function fitsBox(meshes, model) {
  const box = boxOf(model);
  const size = Math.max(...[0, 1, 2].map((i) => box[i + 3] - box[i]));
  const reach = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const { positions: p } of meshes)
    for (let i = 0; i < p.length; i++) {
      const axis = i % 3;
      reach[axis] = Math.min(reach[axis], p[i]);
      reach[axis + 3] = Math.max(reach[axis + 3], p[i]);
    }
  return box.every((v, i) => Math.abs(v - reach[i]) <= Math.max(1e-4, size * 0.05));
}

function matchesBox(mesh, model) {
  const box = boxOf(model);
  if (!box) return false;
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

// subtree(filename) reads the table of a separately supplied subassembly.
function instances(tree, subtree) {
  const leaves = [];
  let count = 0;
  function visit(model, parent, prefix, hidden, ancestors, tree) {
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
      const nested =
        !target?.refs.length && isAssembly(filename) ? subtree(filename) : null;
      if (target?.refs.length)
        visit(target, matrix, path + "/", hide, ancestors, tree);
      else if (nested && !ancestors.has(id(filename))) {
        ancestors.add(id(filename));
        visit(nested.root, matrix, path + "/", hide, ancestors, nested);
        ancestors.delete(id(filename));
      } else
        leaves.push({
          label,
          path: path.toLowerCase(),
          filename,
          target,
          matrix,
          hidden: hide,
          configuration: target?.swConfigurationName || ref.swConfigurationName,
          key:
            id(filename) +
            "|" +
            (target?.swConfigurationName || ref.swConfigurationName || ""),
        });
    }
    ancestors.delete(model);
  }
  visit(tree.root, new Matrix4(), "", false, new Set(), tree);
  return leaves;
}

function selectAssembly(files) {
  const assemblies = files.filter((f) => isAssembly(f.name));
  if (assemblies.length === 1) return assemblies[0];
  if (!assemblies.length) {
    if (files.length === 1) return files[0];
    throw Error(
      "Choose the top-level .SLDASM file together with its .SLDPRT files.",
    );
  }
  const referenced = new Set();
  for (const file of assemblies) {
    const tree = instanceTree(streamsOf(file.bytes));
    for (const child of tree?.children || []) referenced.add(child);
  }
  const roots = assemblies.filter((f) => !referenced.has(id(f.name)));
  if (roots.length === 1) return roots[0];
  throw Error(
    "Several assemblies found. Select just the top-level .SLDASM and its .SLDPRT files together.",
  );
}

// The configuration that was active at the last save. Its display mesh is the
// one that the file keeps. A file without a manifest has only one.
function activeConfiguration(streams) {
  const all = configurationsOf(streams);
  const active = all.find((c) => c.active) || all[0];
  if (active) return active;
  const ids = streams
    .map((s) => /(?:^|\/)Config-(\d+)-(?:Partition|Body)$/.exec(s.name)?.[1])
    .filter(Boolean)
    .map(Number);
  return ids.length ? { id: Math.min(...ids), name: "", active: true } : null;
}

// The meshes of one part file in the wanted configuration.
function partMeshes(bytes, { configuration, model } = {}) {
  const streams = streamsOf(bytes);
  const all = configurationsOf(streams);
  const active = activeConfiguration(streams);
  const wanted = all.find((c) => c.name === configuration) || active;
  const { named, other } = displayMeshes(streams, false);
  const display = [...named.values(), ...other];
  if (model) {
    const matched = display.filter((mesh) => matchesBox(mesh, model));
    if (matched.length === 1) return { meshes: matched, retries: [] };
  }
  if (display.length && wanted === active) return { meshes: display, retries: [] };
  const exact = wanted && exactBodies(streams, wanted.id);
  if (exact?.meshes) return { ...exact, exact: true };
  // Another configuration's shape is not this one's.
  if (display.length && configuration && wanted !== active)
    return { meshes: [], retries: [], otherConfiguration: true };
  if (display.length) return { meshes: display, retries: [] };
  return { meshes: [], retries: [], empty: !!exact?.empty };
}

function readSheets(streams, name, filename) {
  const found = drawingFrom(streams);
  if (!found)
    throw Error(`${filename} holds no readable sheets. Open it in SOLIDWORKS and save it again, or export it as DXF (.dxf).`);
  const warnings = [], { pictured, missing, unplaced, unsized, empty } = found;
  const views = (n) => `${n} of ${found.views} view${found.views === 1 ? "" : "s"}`;
  if (pictured)
    warnings.push(`The lines of ${views(pictured)} are not saved in the file. The file's own low-resolution picture is shown there, marked in orange.`);
  if (missing)
    warnings.push(`${views(missing)} could not be shown, because the file holds no lines or picture for them. They are marked on the sheet.`);
  if (unplaced) warnings.push(`${views(unplaced)} could not be assigned to a sheet and are left out.`);
  if (unsized.length) warnings.push(`The paper size of ${list(unsized)} could not be read. A3 is used.`);
  if (empty.length) warnings.push(`Nothing could be read on ${list(empty)}.`);
  if (warnings.length) warnings.push("In SOLIDWORKS, rebuild the drawing, save it and open it here again.");
  return { items: [], name, drawing: found.drawing, sheets: found.sheets, views: found.views, warnings, retries: [] };
}

// With top, the first file is the one to open and the others are its parts.
export function readSolidWorks(files, { top = false } = {}) {
  if (files.length === 1 && /\.zip$/i.test(files[0].name))
    files = filesFromZip(files[0].bytes);
  const root = top ? files[0] : selectAssembly(files);
  const assembly = isAssembly(root.name);
  const name = stem(root.name);
  const streams = streamsOf(root.bytes);
  if (!streams.length)
    throw Error(
      leaf(root.name) +
        (root.bytes.length < 1024 && /^version https:\/\/git-lfs/.test(utf8.decode(root.bytes))
          ? " is only a download pointer, not the file itself. Download the real file and open it."
          : root.bytes.length
            ? " is damaged, or is not a SOLIDWORKS file. If SOLIDWORKS opens it, save it there again or as STEP (.step)."
            : " is empty (0 bytes). Copy the file again, or save it as STEP (.step) in SOLIDWORKS."),
    );
  if (/\.(slddrw|drwdot)$/i.test(root.name)) return readSheets(streams, name, leaf(root.name));
  const tree = assembly && instanceTree(streams);
  const items = [],
    warnings = [],
    retries = new Set();
  let triangles = 0;
  function add(mesh, label, matrix, hidden = false, style = mesh.appearance) {
    triangles += mesh.indices.length / 3;
    if (triangles > 3000000 || items.length >= 5000)
      throw Error(
        "This model is too large to display. Open smaller subassemblies or save at lower image quality.",
      );
    items.push({
      name: label,
      mesh,
      style,
      sourceMatrix: matrix?.toArray(),
      hidden,
    });
  }
  function review(part, label) {
    part.retries.forEach((retry) => retries.add(retry));
    if (part.failed)
      warnings.push(`${part.failed} of the bodies in ${label} could not be read and are missing.`);
    if (part.doubtful)
      warnings.push(
        `The volume of ${label} differs from the value SOLIDWORKS saved with it. Check its shape before you use it.`,
      );
  }
  let empty = false;
  if (!assembly) {
    const part = partMeshes(root.bytes);
    empty = part.empty;
    review(part, name);
    part.meshes.forEach((mesh, i) =>
      add(mesh, part.meshes.length > 1 ? name + "-" + (i + 1) : name),
    );
  } else if (!tree) {
    const { named, other } = displayMeshes(streams, true);
    const meshes = [...named.values(), ...other];
    if (meshes.length > 1)
      throw Error(
        "The assembly placement table is missing or unreadable. Open a resolved STEP export to preserve component positions.",
      );
    meshes.forEach((mesh) => add(mesh, name));
    // A template has no components yet.
    empty = !meshes.length && /\.asmdot$/i.test(root.name);
    if (meshes.length)
      warnings.push(
        "No component table was found. Only a single unplaced display mesh is available.",
      );
  } else {
    const { named, other, overrides } = displayMeshes(streams, true);
    const supplied = new Map();
    for (const file of files.filter((f) => f !== root)) {
      const k = id(file.name);
      supplied.set(k, [...(supplied.get(k) || []), file]);
    }
    // Several folders can hold a file of this name. Those nearest to the
    // assembly come first, as in the desktop search order.
    const folder = root.name.split(/[\\/]/).slice(0, -1);
    const nearness = ({ name }) => {
      const path = name.split(/[\\/]/).slice(0, -1);
      const shared = path.findIndex((part, i) => part !== folder[i]);
      return path.length + folder.length - 2 * (shared < 0 ? Math.min(path.length, folder.length) : shared);
    };
    for (const same of supplied.values()) same.sort((a, b) => nearness(a) - nearness(b));
    const refs = instances(tree, (filename) => {
      const file = supplied.get(id(filename))?.[0];
      return file && instanceTree(streamsOf(file.bytes));
    });
    empty = !refs.length;
    const cache = new Map(),
      missing = [],
      changed = new Set(),
      otherConfiguration = new Set();
    for (const ref of refs) {
      const mesh = named.get(ref.path);
      if (mesh) cache.set(ref.key, [mesh]);
    }
    // Newer FaceTessellations records may lack component names. Match only
    // unambiguous local extents. Never stack unmatched meshes at the origin.
    const unique = new Map(refs.map((ref) => [ref.key, ref]));
    for (const mesh of other) {
      const hits = [...unique.values()].filter((ref) =>
        matchesBox(mesh, ref.target),
      );
      if (hits.length === 1 && !cache.has(hits[0].key))
        cache.set(hits[0].key, [mesh]);
    }
    if (unique.size === 1 && other.length === 1 && !cache.size)
      cache.set(refs[0].key, [other[0]]);
    for (const ref of refs) {
      if (!cache.has(ref.key)) {
        const embedded = streams.find(
          (s) =>
            s.name.startsWith("VirtualComp/") &&
            id(s.name) === id(stem(ref.filename).split("^")[0]),
        );
        const sources = (supplied.get(id(ref.filename)) || []).map((f) => f.bytes);
        if (!sources.length && embedded) sources.push(embedded.read());
        let part = null;
        for (const bytes of sources) {
          const option = partMeshes(bytes, {
            configuration: ref.configuration,
            model: ref.target,
          });
          part ??= option;
          if (!boxOf(ref.target) || !option.meshes.length) continue;
          if (!part.meshes.length) part = option;
          if (fitsBox(option.meshes, ref.target)) {
            part = option;
            break;
          }
        }
        cache.set(ref.key, part?.meshes.length || part?.empty ? part.meshes : null);
        if (part) review(part, ref.filename);
        if (part?.otherConfiguration) otherConfiguration.add(ref.filename);
        // The component was saved again after the assembly, as in SOLIDWORKS
        // its present shape is shown.
        if (part?.meshes.length && !part.retries.length && boxOf(ref.target) &&
            !fitsBox(part.meshes, ref.target)) changed.add(ref.filename);
      }
      const own = named.get(ref.path);
      const meshes = own ? [own] : cache.get(ref.key);
      if (!meshes || !ref.matrix) {
        missing.push(ref.filename);
        continue;
      }
      for (const mesh of meshes)
        add(
          mesh,
          ref.label,
          ref.matrix,
          ref.hidden,
          overrides.get(ref.path) ?? mesh.appearance,
        );
    }
    if (tree.stale)
      warnings.push("The saved configuration needs a rebuild in SOLIDWORKS.");
    if (changed.size)
      warnings.push(
        `${list(changed)} changed after the assembly was saved. The present shape is shown at the saved position.`,
      );
    if (otherConfiguration.size)
      warnings.push(
        `${list(otherConfiguration)} does not contain the configuration that the assembly uses. Open it in SOLIDWORKS in that configuration and save it.`,
      );
    if (missing.length)
      warnings.push(
        `${missing.length} of ${refs.length} components are not shown because their files are missing or hold no shape (${list(new Set(missing))}). ${advice}`,
      );
    if (!items.length && !empty && missing.length)
      return { items, name, assembly, warnings, retries: [], missing: [...new Set(missing)] };
    return { items, name, assembly, warnings, retries: [...retries], empty, missing: [...new Set(missing)] };
  }
  if (!items.length && !retries.size && !empty)
    throw Error(
      `${leaf(root.name)} holds no readable shape. ` +
        (assembly
          ? advice
          : "Rebuild the part in SOLIDWORKS and save it again, or save it as STEP (.step)."),
    );
  return { items, name, assembly, warnings, retries: [...retries], empty };
}
