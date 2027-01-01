// Opens STEP, IGES and BREP files with OpenCascade, in a worker.
export async function openIges(file) {
  const ext = (file.name.split(".").pop() || "IGES").toUpperCase();
  const label = /^ST(EP|P)$/.test(ext)
    ? "STEP"
    : /^BR(EP|P)$/.test(ext)
      ? "BREP"
      : "IGES";
  const progress = document.createElement("dialog");
  progress.textContent = `Opening ${label} model… `;
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  progress.append(cancel);
  document.body.append(progress);
  const worker = new Worker("./iges-worker.js");
  try {
    progress.showModal();
    const items = await new Promise((resolve, reject) => {
      cancel.onclick = progress.oncancel = () => resolve(null);
      worker.onerror = () =>
        reject(Error(`Could not load the ${label} reader. Reload and try again.`));
      worker.onmessage = ({ data }) =>
        data.error ? reject(Error(data.error)) : resolve(data.items);
      worker.postMessage(file);
    });
    if (!items) return null;
    if (!items.length)
      throw Error(
        `No solids or surfaces found. Check the ${label} file or export it with faces.`,
      );
    return {
      name: file.name.replace(/\.(ige?s|ste?p|bre?p)$/i, "") || "Imported",
      items,
      customProps: { Description: `${label} import` },
      docType: "Part",
    };
  } finally {
    worker.terminate();
    progress.remove();
  }
}
