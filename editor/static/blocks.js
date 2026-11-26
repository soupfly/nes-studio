"use strict";
// Drag-and-drop script blocks for NES Studio.
//
// renderScript(container, cmds, env) draws an editable script. cmds is the
// project's own list and is changed in place. env supplies:
//   flags()            the project's flag names (a live array)
//   scenes()           the project's scenes
//   changed(rebuild)   called after every edit; rebuild = layout changed
//   songs()            the project's songs
//   pickSpot(cmd)      start choosing a "go to scene" arrival on the map
//   textNotes(text)    a hint line for text blocks

const BLOCK_TYPES = {
  text: { label: "Show text", make: () => ({ type: "text", text: "" }) },
  setFlag: { label: "Set flag", make: (env) => ({ type: "setFlag", flag: firstFlag(env) }) },
  clearFlag: { label: "Clear flag", make: (env) => ({ type: "clearFlag", flag: firstFlag(env) }) },
  if: { label: "If flag is set", make: (env) => ({ type: "if", flag: firstFlag(env), then: [], else: [] }) },
  scene: { label: "Go to scene", make: () => ({ type: "scene", scene: 0, x: 120, y: 112 }) },
  wait: { label: "Wait", make: () => ({ type: "wait", frames: 30 }) },
  playSong: { label: "Play song", make: () => ({ type: "playSong", song: 0 }) },
  stopMusic: { label: "Stop music", make: () => ({ type: "stopMusic" }) },
};
const MAX_FLAGS = 64;

// What is being dragged: {make: type} for a new block, or {list, index} to move one.
let blockDrag = null;

function firstFlag(env) {
  const flags = env.flags();
  if (!flags.length) flags.push("flag 1");
  return 0;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// A list that contains `node`'s own children can't be a drop target for it.
function containsList(cmd, list) {
  if (cmd.type !== "if") return false;
  return cmd.then === list || cmd.else === list ||
         cmd.then.some((c) => containsList(c, list)) || cmd.else.some((c) => containsList(c, list));
}

function dropInto(list, index, env) {
  const d = blockDrag;
  blockDrag = null;
  if (!d) return;
  if (d.make) {
    list.splice(index, 0, BLOCK_TYPES[d.make].make(env));
  } else {
    const cmd = d.list[d.index];
    if (cmd === undefined || containsList(cmd, list)) return;
    d.list.splice(d.index, 1);
    if (d.list === list && d.index < index) index--;   // removal shifted the target
    list.splice(index, 0, cmd);
  }
  env.changed(true);
}

function acceptDrops(node, getTarget, env) {
  node.addEventListener("dragover", (e) => {
    if (!blockDrag) return;
    e.preventDefault();
    e.stopPropagation();
    node.classList.add("over");
  });
  node.addEventListener("dragleave", () => node.classList.remove("over"));
  node.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    node.classList.remove("over");
    const [list, index] = getTarget();
    dropInto(list, index, env);
  });
}

function flagSelect(cmd, env) {
  const sel = el("select");
  env.flags().forEach((name, i) => {
    const o = el("option", "", name);
    o.value = i;
    sel.appendChild(o);
  });
  const add = el("option", "", "+ new flag...");
  add.value = "new";
  sel.appendChild(add);
  sel.value = cmd.flag;
  sel.onchange = () => {
    if (sel.value !== "new") { cmd.flag = +sel.value; env.changed(false); return; }
    const flags = env.flags();
    const name = flags.length < MAX_FLAGS && prompt("Name for the new flag:", `flag ${flags.length + 1}`);
    if (name && name.trim()) { flags.push(name.trim()); cmd.flag = flags.length - 1; }
    env.changed(true);
  };
  return sel;
}

function numInput(cmd, key, lo, hi, env) {
  const inp = el("input");
  inp.type = "number";
  inp.min = lo;
  inp.max = hi;
  inp.value = cmd[key];
  inp.onchange = () => {
    cmd[key] = Math.max(lo, Math.min(hi, Math.round(+inp.value || lo)));
    inp.value = cmd[key];
    env.changed(false);
  };
  return inp;
}

function renderBlock(cmd, list, index, env) {
  const b = el("div", "block block-" + cmd.type);
  const head = el("div", "block-head");
  const grip = el("span", "grip", "☰");
  grip.title = "Drag to move";
  head.appendChild(grip);
  head.appendChild(el("span", "block-name", BLOCK_TYPES[cmd.type].label));
  b.draggable = true;
  b.addEventListener("dragstart", (e) => {
    e.stopPropagation();
    blockDrag = { list, index };
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", cmd.type);
    b.classList.add("dragging");
  });
  b.addEventListener("dragend", () => { b.classList.remove("dragging"); blockDrag = null; });
  acceptDrops(b, () => [list, index], env);   // dropping on a block puts the new one before it

  switch (cmd.type) {
    case "text": {
      b.appendChild(head);
      const ta = el("textarea");
      ta.rows = 3;
      ta.maxLength = 1000;
      ta.value = cmd.text;
      const note = el("p", "hint", env.textNotes(cmd.text));
      ta.oninput = () => { cmd.text = ta.value; note.textContent = env.textNotes(cmd.text); env.changed(false); };
      // let people select text in the box without starting a block drag
      ta.addEventListener("mousedown", () => { b.draggable = false; });
      ta.addEventListener("mouseup", () => { b.draggable = true; });
      ta.addEventListener("blur", () => { b.draggable = true; });
      b.appendChild(ta);
      b.appendChild(note);
      break;
    }
    case "setFlag":
    case "clearFlag":
      head.appendChild(flagSelect(cmd, env));
      b.appendChild(head);
      break;
    case "if": {
      head.appendChild(flagSelect(cmd, env));
      b.appendChild(head);
      for (const branch of ["then", "else"]) {
        b.appendChild(el("div", "branch-label", branch === "then" ? "then" : "otherwise"));
        b.appendChild(renderList(cmd[branch], env, true));
      }
      break;
    }
    case "scene": {
      const sel = el("select");
      env.scenes().forEach((s, i) => {
        const o = el("option", "", s.name);
        o.value = i;
        sel.appendChild(o);
      });
      sel.value = cmd.scene;
      sel.onchange = () => { cmd.scene = +sel.value; env.changed(false); };
      head.appendChild(sel);
      head.appendChild(el("span", "", "x"));
      head.appendChild(numInput(cmd, "x", 0, 240, env));
      head.appendChild(el("span", "", "y"));
      head.appendChild(numInput(cmd, "y", 8, 223, env));
      const pick = el("button", "small", "Pick");
      pick.title = "Click the spot on that scene's map";
      pick.onclick = () => env.pickSpot(cmd);
      head.appendChild(pick);
      b.appendChild(head);
      if (index < list.length - 1)
        b.appendChild(el("p", "hint warn", "Going to a scene ends the script: the blocks below won't run."));
      break;
    }
    case "playSong": {
      const sel = el("select");
      env.songs().forEach((s, i) => {
        const o = el("option", "", s.name);
        o.value = i;
        sel.appendChild(o);
      });
      sel.value = cmd.song;
      sel.onchange = () => { cmd.song = +sel.value; env.changed(false); };
      head.appendChild(sel);
      b.appendChild(head);
      if (!env.songs().length) b.appendChild(el("p", "hint warn", "There are no songs yet: make one in the Music view."));
      break;
    }
    case "stopMusic":
      b.appendChild(head);
      break;
    case "wait":
      head.appendChild(numInput(cmd, "frames", 1, 255, env));
      head.appendChild(el("span", "", "frames (60 = 1 second)"));
      b.appendChild(head);
      break;
  }

  const del = el("button", "small danger del", "×");
  del.title = "Delete this block";
  del.onclick = () => { list.splice(index, 1); env.changed(true); };
  head.appendChild(del);
  return b;
}

function renderList(list, env, nested) {
  const box = el("div", "blocks" + (nested ? " nested" : ""));
  list.forEach((cmd, i) => box.appendChild(renderBlock(cmd, list, i, env)));
  const end = el("div", "dropzone", list.length ? "drop here to add at the end" : "drop blocks here");
  acceptDrops(end, () => [list, list.length], env);
  box.appendChild(end);
  return box;
}

function renderPalette(cmds, env) {
  const pal = el("div", "palette");
  for (const [type, info] of Object.entries(BLOCK_TYPES)) {
    const chip = el("span", "chip chip-" + type, info.label);
    chip.draggable = true;
    chip.title = "Drag into the script, or click to add at the end";
    chip.addEventListener("dragstart", (e) => {
      blockDrag = { make: type };
      e.dataTransfer.effectAllowed = "copy";
      e.dataTransfer.setData("text/plain", type);
    });
    chip.addEventListener("dragend", () => { blockDrag = null; });
    chip.onclick = () => { cmds.push(info.make(env)); env.changed(true); };
    pal.appendChild(chip);
  }
  return pal;
}

function renderScript(container, cmds, env) {
  container.innerHTML = "";
  container.appendChild(renderPalette(cmds, env));
  container.appendChild(renderList(cmds, env, false));
}
