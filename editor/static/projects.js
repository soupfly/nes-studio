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
    <p class="hint">Projects in ${esc(info.folder)}:</p>
    ${list(info.projects, "None yet.")}
    ${info.recent.length ? `<p class="hint">Opened recently, elsewhere:</p>${list(info.recent, "")}` : ""}
    <div class="row">
      <input id="openpath" placeholder="or type a project folder, like ~/Documents/castle-quest" size="44">
      <button id="openbtn">Open</button>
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
  $("openbtn").onclick = () => switchProject("/api/open", { path: $("openpath").value });
  $("openpath").onkeydown = (e) => { if (e.key === "Enter") $("openbtn").click(); };
  $("newbtn").onclick = () => switchProject("/api/new", { name: $("newname").value });
  $("newname").onkeydown = (e) => { if (e.key === "Enter") $("newbtn").click(); };
  $("saveasbtn").onclick = () => switchProject("/api/saveas", { name: $("saveasname").value, project: P }, true);
  $("closeprojects").onclick = closeProjectBox;
}

function closeProjectBox() { $("projectbox").hidden = true; }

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
