"use strict";
// The Project window: open another project, make a new one, or save a copy.
// Uses $, P, dirty, save, setStatus and esc from app.js.

async function openProjectBox() {
  const r = await fetch("/api/projects", { cache: "no-store" });
  const info = await r.json();
  const row = (p) => {
    const when = new Date(p.modified * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
    const here = p.path === info.current;
    return `<li class="${here ? "here" : ""}" data-path="${esc(p.path)}" title="${esc(p.path)}">
      <span class="pname">${esc(p.name)}</span>
      <span class="pfolder">${esc(p.path.split("/").pop())}</span>
      <span class="pwhen">${here ? "open now" : "saved " + esc(when)}</span></li>`;
  };
  const list = (items, empty) => items.length ? `<ul class="plist">${items.map(row).join("")}</ul>`
                                               : `<p class="hint">${empty}</p>`;
  $("projectbox").hidden = false;
  $("projectpanel").innerHTML = `
    <h2>Open a project</h2>
    ${info.recent.length ? `<p class="hint">Opened recently, elsewhere:</p>${list(info.recent, "")}` : ""}
    <div class="browser">
      <div class="row">
        <button id="brup" class="small" title="The folder above">&uarr; Up</button>
        <button id="brhome" class="small">Home</button>
        <button id="brprojects" class="small" title="${esc(info.folder)}">Projects folder</button>
      </div>
      <div class="crumbs" id="brcrumbs"></div>
      <ul class="plist folders" id="brlist"></ul>
      <div id="brhere"></div>
      <div class="row">
        <input id="brpath" size="44" placeholder="or type a folder, like ~/Documents">
        <button id="brgo" class="small">Go</button>
      </div>
    </div>
    <h2>New project</h2>
    <div class="row">
      <input id="newname" placeholder="Name" size="28">
      <button id="newbtn">Create</button>
      <span class="hint">Starts from the demo, in ${esc(info.folder)}.</span>
    </div>
    <h2>Save as</h2>
    <div class="row">
      <input id="saveasname" placeholder="Name for the copy" size="28" value="${esc(P.name)} copy">
      <button id="saveasbtn">Save copy</button>
      <span class="hint">Saves what's on screen as a new project and switches to it.</span>
    </div>
    <p class="err" id="projecterr"></p>
    <div class="row"><button id="closeprojects">Close</button></div>`;
  $("projectpanel").querySelectorAll("li[data-path]").forEach((li) => {
    li.onclick = () => { if (li.dataset.path !== info.current) switchProject("/api/open", { path: li.dataset.path }); };
  });
  browser.current = info.current;
  browser.projects = info.folder;
  $("brup").onclick = () => { if (browser.parent) browseTo(browser.parent); };
  $("brhome").onclick = () => browseTo(browser.home || "~");
  $("brprojects").onclick = () => browseTo(info.folder);
  $("brgo").onclick = () => browseTo($("brpath").value);
  $("brpath").onkeydown = (e) => { if (e.key === "Enter") $("brgo").click(); };
  let start = info.folder;
  try { start = localStorage.getItem("nes-studio-browse") || start; } catch (e) { /* no storage */ }
  browseTo(start, info.folder);
  $("newbtn").onclick = () => switchProject("/api/new", { name: $("newname").value });
  $("newname").onkeydown = (e) => { if (e.key === "Enter") $("newbtn").click(); };
  $("saveasbtn").onclick = () => switchProject("/api/saveas", { name: $("saveasname").value, project: P }, true);
  $("closeprojects").onclick = closeProjectBox;
}

function closeProjectBox() { $("projectbox").hidden = true; }

// ---------------------------------------------------------------- folder browser

const browser = { path: null, parent: null, home: null, current: null, projects: null };

// Show the folders in `path`; NES Studio projects get their name and an Open
// button. If the folder can't be listed, fall back to `fallback`.
async function browseTo(path, fallback) {
  const r = await fetch(`/api/browse?path=${encodeURIComponent(path || "")}`, { cache: "no-store" });
  const j = await r.json();
  if (!r.ok) {
    if (fallback && fallback !== path) return browseTo(fallback);
    $("projecterr").textContent = j.error;
    return;
  }
  $("projecterr").textContent = "";
  Object.assign(browser, { path: j.path, parent: j.parent, home: j.home });
  try { localStorage.setItem("nes-studio-browse", j.path); } catch (e) { /* no storage */ }
  $("brup").disabled = !j.parent;
  $("brpath").value = j.path;

  // the path as clickable steps
  const parts = j.path.split("/").filter(Boolean);
  const crumbs = [`<button class="crumb" data-path="/">/</button>`];
  parts.forEach((name, i) => {
    const to = "/" + parts.slice(0, i + 1).join("/");
    crumbs.push(`<button class="crumb${i === parts.length - 1 ? " last" : ""}" data-path="${esc(to)}">${esc(name)}</button>`);
  });
  $("brcrumbs").innerHTML = crumbs.join('<span class="sep">/</span>');
  $("brcrumbs").querySelectorAll(".crumb").forEach((b) => { b.onclick = () => browseTo(b.dataset.path); });

  // this folder itself may be a project
  $("brhere").innerHTML = j.project
    ? `<div class="row here-project">This folder is the project <b>${esc(j.project)}</b>
        ${j.path === browser.current ? '<span class="hint">(open now)</span>' : '<button id="bropenhere">Open</button>'}</div>`
    : "";
  if ($("bropenhere")) $("bropenhere").onclick = () => switchProject("/api/open", { path: j.path });

  const list = $("brlist");
  if (!j.folders.length) {
    list.innerHTML = `<li class="empty">No folders in here.</li>`;
    return;
  }
  list.innerHTML = j.folders.map((f) => f.project
    ? `<li class="project${f.path === browser.current ? " here" : ""}" data-path="${esc(f.path)}" title="${esc(f.path)}">
         <span class="ficon">&#9632;</span><span class="pname">${esc(f.project)}</span>
         <span class="pfolder">${esc(f.name)}</span>
         ${f.path === browser.current ? '<span class="pwhen">open now</span>' : '<button class="small open">Open</button>'}</li>`
    : `<li class="folder" data-path="${esc(f.path)}" title="${esc(f.path)}">
         <span class="ficon">&#9656;</span><span class="pname">${esc(f.name)}</span></li>`).join("") +
    (j.more ? `<li class="empty">and ${j.more} more folders</li>` : "");
  list.querySelectorAll("li.folder").forEach((li) => { li.onclick = () => browseTo(li.dataset.path); });
  list.querySelectorAll("li.project").forEach((li) => {
    const open = li.querySelector(".open");
    if (open) open.onclick = (e) => { e.stopPropagation(); switchProject("/api/open", { path: li.dataset.path }); };
    li.onclick = () => browseTo(li.dataset.path);       // look inside a project folder too
  });
}

// Ask the server to switch projects, then load the new one.
async function switchProject(url, body, keepsChanges) {
  if (dirty && !keepsChanges) {
    if (confirm(`Save your changes to "${P.name}" first?`)) {
      if (!(await save())) return;
    } else if (!confirm("Open the other project and lose your unsaved changes?")) {
      return;
    }
  }
  const r = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!j.ok) { $("projecterr").textContent = j.error; return; }
  dirty = false;                      // nothing of the old project is lost now
  location.reload();
}

function wireProjects() {
  $("projects").onclick = openProjectBox;
  $("projectbox").onclick = (e) => { if (e.target === $("projectbox")) closeProjectBox(); };
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("projectbox").hidden) closeProjectBox();
  });
}
