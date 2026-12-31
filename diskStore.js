// ============================================================================
// SOLIDWORKS 2014 WEB — LOCAL DISK STORAGE ENGINE (IndexedDB)
// Stores large binary CAD meshes (Float32Array / Uint32Array), dehydrated
// project manifests, and undo/redo history directly on the device's local
// storage instead of duplicating huge JSON copies in RAM.
// ============================================================================

const DB_NAME = "solidworks_local_disk_v1";
const DB_VERSION = 1;
const STORE_MESHES = "meshes";
const STORE_PROJECT = "project";
const STORE_HISTORY = "history";

// Threshold (float count in positions) above which meshes are compacted into
// binary Float32Array/Uint32Array and offloaded to IndexedDB local storage.
// Keeps small parametric/test meshes fast and backward-compatible.
export const DISK_MESH_THRESHOLD = 3000;

// In-memory LRU cache of active binary mesh records (deduplicated by hash).
// Hidden or inactive meshes can be evicted from RAM and reloaded from disk.
const ramMeshes = new Map(); // meshRef -> { positions, normals, indices, faceEnds, bytes, persisted, lastUsed }
const itemRefMap = new WeakMap(); // live item object -> meshRef (avoids mutating Object.keys on live items)
const pendingWrites = new Map(); // meshRef -> Promise<void>
let dbPromise = null;
let persistentGranted = false;

export function getItemMeshRef(item) {
  return item?.meshRef || (item && itemRefMap.get(item)) || null;
}

export function hasIndexedDB() {
  return typeof indexedDB !== "undefined";
}

function openDB() {
  if (!hasIndexedDB()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MESHES)) {
          db.createObjectStore(STORE_MESHES, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORE_PROJECT)) {
          db.createObjectStore(STORE_PROJECT, { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains(STORE_HISTORY)) {
          db.createObjectStore(STORE_HISTORY, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function requestPersistentStorage() {
  try {
    if (navigator?.storage?.persist) {
      persistentGranted = await navigator.storage.persist();
    }
  } catch {
    persistentGranted = false;
  }
  return persistentGranted;
}

function toFloat32(arr) {
  if (!arr || !arr.length) return null;
  return arr instanceof Float32Array ? arr : new Float32Array(arr);
}

function toUint32(arr) {
  if (!arr || !arr.length) return null;
  return arr instanceof Uint32Array ? arr : new Uint32Array(arr);
}

function toInt32(arr) {
  if (!arr || !arr.length) return null;
  return arr instanceof Int32Array ? arr : new Int32Array(arr);
}

// Fast content fingerprint for deduplicating repeated parts in large assemblies
function hashMesh(pos, norm, idx, faceEnds) {
  let h1 = 2166136261 >>> 0;
  let h2 = 374761393 >>> 0;
  const mix = (v) => {
    const n = Number.isFinite(v) ? Math.round(v * 1000) : 0;
    h1 = Math.imul(h1 ^ (n & 0xffff), 16777619) >>> 0;
    h2 = Math.imul(h2 ^ ((n >>> 16) & 0xffff), 2246822519) >>> 0;
  };
  const stepP = Math.max(1, Math.floor(pos.length / 96));
  for (let i = 0; i < pos.length; i += stepP) mix(pos[i]);
  mix(pos[pos.length - 1]);
  if (idx?.length) {
    mix(idx.length);
    const stepI = Math.max(1, Math.floor(idx.length / 48));
    for (let i = 0; i < idx.length; i += stepI) mix(idx[i]);
    mix(idx[idx.length - 1]);
  }
  if (norm?.length) {
    mix(norm[0]);
    mix(norm[Math.floor(norm.length / 2)]);
    mix(norm[norm.length - 1]);
  }
  if (faceEnds?.length) for (const end of faceEnds) mix(end);
  return (
    "m_" +
    pos.length +
    "_" +
    (idx?.length || 0) +
    "_" +
    h1.toString(36) +
    h2.toString(36)
  );
}

function persistMeshRecord(id, rec) {
  if (rec.persisted || pendingWrites.has(id)) return pendingWrites.get(id) || Promise.resolve();
  const p = openDB()
    .then((db) => {
      if (!db) return;
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_MESHES, "readwrite");
          tx.objectStore(STORE_MESHES).put({
            id,
            positions: rec.positions,
            normals: rec.normals,
            indices: rec.indices,
            faceEnds: rec.faceEnds,
            bytes: rec.bytes,
            savedAt: Date.now(),
          });
          tx.oncomplete = () => {
            rec.persisted = true;
            resolve();
          };
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    })
    .finally(() => {
      pendingWrites.delete(id);
    });
  pendingWrites.set(id, p);
  return p;
}

/**
 * Interns a heavy imported mesh into compact binary typed arrays (Float32Array / Uint32Array),
 * deduplicates identical assembly instances by content hash, and persists it directly to
 * IndexedDB local disk storage.
 */
export function internMeshFromItem(item) {
  if (!item) return null;
  const existingRef = getItemMeshRef(item);
  if (existingRef && ramMeshes.has(existingRef)) {
    const rec = ramMeshes.get(existingRef);
    rec.lastUsed = Date.now();
    itemRefMap.set(item, existingRef);
    if (item.positions && !(item.positions instanceof Float32Array)) {
      item.positions = rec.positions;
    }
    if (item.normals && !(item.normals instanceof Float32Array) && rec.normals) {
      item.normals = rec.normals;
    }
    if (item.indices && !(item.indices instanceof Uint32Array) && rec.indices) {
      item.indices = rec.indices;
    }
    return existingRef;
  }
  const posLen = item.positions?.length || 0;
  if (posLen <= DISK_MESH_THRESHOLD) return existingRef || null;

  const positions = toFloat32(item.positions);
  const normals = toFloat32(item.normals);
  const indices = toUint32(item.indices);
  const faceEnds = toInt32(item.faceEnds);
  const id = hashMesh(positions, normals, indices, faceEnds);

  let rec = ramMeshes.get(id);
  if (!rec) {
    const bytes =
      (positions?.byteLength || 0) +
      (normals?.byteLength || 0) +
      (indices?.byteLength || 0) +
      (faceEnds?.byteLength || 0);
    rec = {
      positions,
      normals,
      indices,
      faceEnds,
      bytes,
      persisted: false,
      lastUsed: Date.now(),
    };
    ramMeshes.set(id, rec);
    persistMeshRecord(id, rec);
  } else {
    rec.lastUsed = Date.now();
  }

  // Replace heavy plain JS arrays on the live item with shared compact TypedArrays
  // while tracking meshRef in WeakMap so Object.keys(item) stays untouched.
  itemRefMap.set(item, id);
  item.positions = rec.positions;
  if (rec.normals) item.normals = rec.normals;
  if (rec.indices) item.indices = rec.indices;
  return id;
}

export function resolveMeshSync(meshRef) {
  if (!meshRef) return null;
  const rec = ramMeshes.get(meshRef);
  if (rec) rec.lastUsed = Date.now();
  return rec || null;
}

export async function loadMeshFromDisk(meshRef) {
  if (!meshRef) return null;
  const cached = ramMeshes.get(meshRef);
  if (cached) {
    cached.lastUsed = Date.now();
    return cached;
  }
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MESHES, "readonly");
      const req = tx.objectStore(STORE_MESHES).get(meshRef);
      req.onsuccess = () => {
        const row = req.result;
        if (!row?.positions) return resolve(null);
        const rec = {
          positions: toFloat32(row.positions),
          normals: toFloat32(row.normals),
          indices: toUint32(row.indices),
          faceEnds: toInt32(row.faceEnds),
          bytes: row.bytes || row.positions.byteLength,
          persisted: true,
          lastUsed: Date.now(),
        };
        ramMeshes.set(meshRef, rec);
        resolve(rec);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Strips heavy mesh arrays from an item, leaving only its lightweight meshRef pointer.
 * Used for disk-backed project manifests and near-zero-RAM undo/redo snapshots.
 */
function dehydrateItem(item) {
  if (!item || typeof item !== "object") return item;
  const ref = internMeshFromItem(item);
  if (!ref) {
    if (Array.isArray(item.ops)) {
      return {
        ...item,
        ops: item.ops.map((op) =>
          op?.item ? { ...op, item: dehydrateItem(op.item) } : op,
        ),
      };
    }
    return item;
  }
  const copy = { ...item, meshRef: ref };
  delete copy.positions;
  delete copy.normals;
  delete copy.indices;
  delete copy.faceEnds;
  if (Array.isArray(copy.ops)) {
    copy.ops = copy.ops.map((op) =>
      op?.item ? { ...op, item: dehydrateItem(op.item) } : op,
    );
  }
  return copy;
}

export function dehydrateDoc(doc) {
  if (!doc || !Array.isArray(doc.items)) return doc;
  return {
    ...doc,
    items: doc.items.map(dehydrateItem),
  };
}

/**
 * Synchronously creates a lightweight JSON snapshot of a document by replacing
 * any large mesh arrays with disk-backed meshRef pointers.
 */
export function snapshotDoc(doc) {
  return JSON.stringify(dehydrateDoc(doc), (_, v) =>
    ArrayBuffer.isView(v) ? Array.from(v) : v,
  );
}

function hydrateItemSync(item) {
  if (!item || typeof item !== "object") return item;
  if (item.meshRef && !item.positions) {
    const rec = resolveMeshSync(item.meshRef);
    if (rec) {
      item.positions = rec.positions;
      if (rec.normals) item.normals = rec.normals;
      if (rec.indices) item.indices = rec.indices;
      if (rec.faceEnds) item.faceEnds = Array.from(rec.faceEnds);
    }
  }
  if (Array.isArray(item.ops)) {
    for (const op of item.ops) {
      if (op?.item) hydrateItemSync(op.item);
    }
  }
  return item;
}

export function restoreSnapshotSync(json) {
  const parsed = JSON.parse(json);
  if (Array.isArray(parsed?.items)) {
    for (const it of parsed.items) hydrateItemSync(it);
  }
  return parsed;
}

async function hydrateItemAsync(item) {
  if (!item || typeof item !== "object") return item;
  if (item.meshRef && !item.positions) {
    const rec = await loadMeshFromDisk(item.meshRef);
    if (rec) {
      item.positions = rec.positions;
      if (rec.normals) item.normals = rec.normals;
      if (rec.indices) item.indices = rec.indices;
      if (rec.faceEnds) item.faceEnds = Array.from(rec.faceEnds);
    }
  }
  if (Array.isArray(item.ops)) {
    for (const op of item.ops) {
      if (op?.item) await hydrateItemAsync(op.item);
    }
  }
  return item;
}

export async function hydrateDocFromDisk(doc, { includeHidden = false } = {}) {
  if (!doc || !Array.isArray(doc.items)) return doc;
  for (const it of doc.items) {
    if (!includeHidden && it.hidden && it.meshRef) continue;
    await hydrateItemAsync(it);
  }
  return doc;
}

/**
 * Ensures all meshes in a document are interned & compact, and offloads hidden
 * or inactive meshes from RAM once safely written to local IndexedDB disk.
 */
export async function offloadInactiveMeshes(doc) {
  if (!doc || !Array.isArray(doc.items)) return 0;
  const activeVisibleRefs = new Set();
  const hiddenItems = [];
  for (const it of doc.items) {
    const ref = internMeshFromItem(it);
    if (!ref) continue;
    if (it.hidden) hiddenItems.push(it);
    else activeVisibleRefs.add(ref);
  }
  if (pendingWrites.size) {
    await Promise.all([...pendingWrites.values()]);
  }
  let freedBytes = 0;
  // Drop RAM references on hidden items whose mesh is safely persisted on disk
  for (const it of hiddenItems) {
    const ref = getItemMeshRef(it);
    if (ref && !activeVisibleRefs.has(ref)) {
      const rec = ramMeshes.get(ref);
      if (rec?.persisted) {
        it.meshRef = ref;
        delete it.positions;
        delete it.normals;
        delete it.indices;
        delete it.faceEnds;
      }
    }
  }
  // Evict any cached mesh not currently needed by a visible body
  for (const [id, rec] of ramMeshes.entries()) {
    if (!activeVisibleRefs.has(id) && rec.persisted) {
      freedBytes += rec.bytes;
      ramMeshes.delete(id);
    }
  }
  return freedBytes;
}

// ============================================================================
// DISK-BACKED PROJECT AUTOSAVE & RESTORE
// ============================================================================
// Store the lightweight list and the corresponding document in one transaction.
// Opening the picker never reads the geometry of recent assemblies.
export async function recentProjects(missing = []) {
  const db = await openDB();
  if (!db) return [];
  const store = db.transaction(STORE_PROJECT).objectStore(STORE_PROJECT);
  return new Promise((resolve) => {
    const req = store.get("recent");
    req.onsuccess = () => resolve(req.result?.entries ?? missing);
    req.onerror = () => resolve([]);
  });
}

let writeQueue = Promise.resolve();
export function saveProjectToDisk(doc, key) {
  const manifest = dehydrateDoc(doc);
  const entry = {
    key,
    name: doc.name,
    type: doc.docType || "Part",
    savedAt: Date.now(),
  };
  const writes = [...pendingWrites.values()];
  writeQueue = writeQueue
    .then(async () => {
      const db = await openDB();
      if (!db) return false;
      await Promise.all(writes);
      const failed = (item) =>
        (item.meshRef && ramMeshes.get(item.meshRef)?.persisted === false) ||
        item.ops?.some((op) => op.item && failed(op.item));
      if (manifest.items.some(failed)) return false;
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_PROJECT, "readwrite");
        const store = tx.objectStore(STORE_PROJECT);
        store.put({ key, doc: manifest, savedAt: entry.savedAt });
        const req = store.get("recent");
        req.onsuccess = () => {
          const entries = [
            entry,
            ...(req.result?.entries || []).filter((e) => e.key !== key),
          ];
          for (const old of entries.splice(15)) store.delete(old.key);
          store.put({ key: "recent", entries });
        };
        tx.oncomplete = () => resolve(true);
        tx.onabort = () => resolve(false);
      });
    })
    .catch(() => false);
  return writeQueue;
}

export async function loadProjectFromDisk(key, hydrate = true) {
  const db = await openDB();
  if (!db) return null;
  const entry = await new Promise((resolve) => {
    const req = db
      .transaction(STORE_PROJECT)
      .objectStore(STORE_PROJECT)
      .get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  if (!Array.isArray(entry?.doc?.items)) return null;
  if (!hydrate) return entry.doc;
  await hydrateDocFromDisk(entry.doc, { includeHidden: true });
  const missing = (item) =>
    (item.meshRef && !item.positions) ||
    item.ops?.some((op) => op.item && missing(op.item));
  if (entry.doc.items.some(missing))
    throw Error(
      "Some geometry is missing from browser storage. Open the original file instead.",
    );
  return entry.doc;
}

// ============================================================================

// DISK-BACKED UNDO / REDO HISTORY
// ============================================================================
let nextHistoryId = 1;

export function pushHistoryToDisk(snapshotJson, projectKey) {
  const id = `h_${Date.now()}_${nextHistoryId++}`;
  openDB().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_HISTORY, "readwrite");
      tx.objectStore(STORE_HISTORY).put({ id, projectKey, json: snapshotJson, savedAt: Date.now() });
    } catch {}
  });
  return id;
}

export async function readHistoryFromDisk(id) {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_HISTORY, "readonly");
      const req = tx.objectStore(STORE_HISTORY).get(id);
      req.onsuccess = () => resolve(req.result?.json || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function deleteHistoryFromDisk(id) {
  if (!id) return;
  openDB().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(STORE_HISTORY, "readwrite");
      tx.objectStore(STORE_HISTORY).delete(id);
    } catch {}
  });
}

export async function clearHistoryOnDisk() {
  const db = await openDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_HISTORY, "readwrite");
      tx.objectStore(STORE_HISTORY).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ============================================================================
// STORAGE DIAGNOSTICS & CLEANUP
// ============================================================================
export async function getDiskStats() {
  let ramBytes = 0;
  for (const rec of ramMeshes.values()) ramBytes += rec.bytes || 0;
  let diskMeshes = 0;
  let diskMeshBytes = 0;
  let historyCount = 0;
  const db = await openDB();
  if (db) {
    await new Promise((resolve) => {
      try {
        const tx = db.transaction([STORE_MESHES, STORE_HISTORY], "readonly");
        const mReq = tx.objectStore(STORE_MESHES).getAll();
        const hReq = tx.objectStore(STORE_HISTORY).count();
        mReq.onsuccess = () => {
          const rows = mReq.result || [];
          diskMeshes = rows.length;
          for (const r of rows) diskMeshBytes += r.bytes || 0;
        };
        hReq.onsuccess = () => {
          historyCount = hReq.result || 0;
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  let quota = 0;
  let usage = 0;
  try {
    if (navigator?.storage?.estimate) {
      const est = await navigator.storage.estimate();
      quota = est.quota || 0;
      usage = est.usage || 0;
    }
  } catch {}
  return {
    available: !!db,
    persistent: persistentGranted,
    ramMeshCount: ramMeshes.size,
    ramBytes,
    diskMeshes,
    diskMeshBytes,
    historyCount,
    quota,
    usage,
  };
}

function collectMeshRefs(doc, refs) {
  function collect(item) {
    const ref = getItemMeshRef(item);
    if (ref) refs.add(ref);
    for (const op of item.ops || []) if (op.item) collect(op.item);
  }
  doc?.items?.forEach(collect);
}

// Serialize with autosaves. Only reclaim meshes belonging to the deleted design,
// including earlier versions, and protect open tabs outside the recent list.
export function deleteRecentProject(entry, openTabs) {
  const deletion = writeQueue.then(async () => {
    const db = await openDB();
    if (!db) throw Error("Local storage unavailable.");
    await Promise.all(pendingWrites.values());
    const keep = new Set();
    const candidates = new Set();
    for (const tab of openTabs) {
      if (tab.key === entry.key) throw Error("Close this design first.");
      collectMeshRefs(tab.doc, keep);
      for (const snapshot of [...(tab.undo || []), ...(tab.redo || [])])
        collectMeshRefs(JSON.parse(snapshot), keep);
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_PROJECT, STORE_HISTORY, STORE_MESHES], "readwrite");
      const projects = tx.objectStore(STORE_PROJECT);
      const index = projects.get("recent");
      index.onsuccess = () => {
        const entries = index.result?.entries || [];
        if (!entries.some(e => e.key === entry.key && e.savedAt === entry.savedAt)) {
          reject(Error("Recent files changed. Reopen the list and try again."));
          return;
        }
        projects.put({ key: "recent", entries: entries.filter(e => e.key !== entry.key) });
        const records = projects.openCursor();
        records.onsuccess = () => {
          const cursor = records.result;
          if (cursor) {
            const remove = cursor.key === entry.key;
            collectMeshRefs(cursor.value.doc, remove ? candidates : keep);
            if (remove) cursor.delete();
            cursor.continue();
            return;
          }
          const history = tx.objectStore(STORE_HISTORY).openCursor();
          history.onsuccess = () => {
            const row = history.result;
            if (row) {
              const remove = row.value.projectKey === entry.key;
              if (row.value.projectKey)
                collectMeshRefs(JSON.parse(row.value.json), remove ? candidates : keep);
              if (remove) row.delete();
              row.continue();
              return;
            }
            const meshes = tx.objectStore(STORE_MESHES);
            for (const ref of candidates) if (!keep.has(ref)) meshes.delete(ref);
          };
        };
      };
      tx.onabort = () => reject(Error("Could not delete the local copy. Try again."));
      tx.oncomplete = () => {
        for (const ref of candidates) if (!keep.has(ref)) ramMeshes.delete(ref);
        resolve();
      };
    });
  });
  writeQueue = deletion.catch(() => false);
  return deletion;
}

export async function clearUnusedDiskMeshes(doc) {
  await writeQueue;
  const keep = new Set();
  collectMeshRefs(doc, keep);
  const db = await openDB();
  if (!db) return 0;
  return new Promise(resolve => {
    const tx = db.transaction([STORE_PROJECT, STORE_MESHES], "readwrite");
    let removed = 0;
    const projects = tx.objectStore(STORE_PROJECT).openCursor();
    projects.onsuccess = () => {
      const cursor = projects.result;
      if (cursor) {
        collectMeshRefs(cursor.value.doc, keep);
        cursor.continue();
        return;
      }
      const store = tx.objectStore(STORE_MESHES);
      const keys = store.getAllKeys();
      keys.onsuccess = () => {
        for (const key of keys.result) {
          if (keep.has(key)) continue;
          store.delete(key);
          ramMeshes.delete(key);
          removed++;
        }
      };
    };
    tx.oncomplete = () => resolve(removed);
    tx.onabort = () => resolve(0);
  });
}

export async function clearAllLocalDisk() {
  ramMeshes.clear();
  const db = await openDB();
  if (!db) return;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(
        [STORE_MESHES, STORE_PROJECT, STORE_HISTORY],
        "readwrite",
      );
      tx.objectStore(STORE_MESHES).clear();
      tx.objectStore(STORE_PROJECT).clear();
      tx.objectStore(STORE_HISTORY).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
