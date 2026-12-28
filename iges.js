export async function openIges(file) {
  const progress = document.createElement("dialog");
  progress.textContent = "Opening IGES model… ";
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
        reject(Error("Could not load the IGES reader. Reload and try again."));
      worker.onmessage = ({ data }) =>
        data.error ? reject(Error(data.error)) : resolve(data.items);
      worker.postMessage(file);
    });
    if (!items) return null;
    if (!items.length)
      throw Error(
        "No solids or surfaces found. Check the IGES file or export it with faces.",
      );
    return {
      name: file.name.replace(/\.ige?s$/i, "") || "Imported",
      items,
      customProps: { Description: "IGES import" },
      docType: "Part",
    };
  } finally {
    worker.terminate();
    progress.remove();
  }
}
