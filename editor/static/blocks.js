"use strict";
// Drag-and-drop script blocks for NES Studio.
//
// renderScript(container, cmds, env) draws an editable script. cmds is the
// project's own list and is changed in place. env supplies:
//   flags()            the project's flag names (a live array)
//   variables()        the project's variable names (a live array)
//   scenes()           the project's scenes
//   changed(rebuild)   called after every edit; rebuild = layout changed
//   songs()            the project's songs
//   actors()           the actors in the script's scene
//   owner()            the number of the actor whose script it is, or null
//   pickHere(cmd)      start choosing a spot in this scene for a Move block
//   pickSpot(cmd)      start choosing a "go to scene" arrival on the map
//   textNotes(text)    a hint line for text blocks

const BLOCK_TYPES = {
  text: { label: "Show text", make: () => ({ type: "text", text: "" }) },
  setFlag: { label: "Set flag", make: (env) => ({ type: "setFlag", flag: firstFlag(env) }) },
  clearFlag: { label: "Clear flag", make: (env) => ({ type: "clearFlag", flag: firstFlag(env) }) },
  if: { label: "If flag is set", make: (env) => ({ type: "if", flag: firstFlag(env), then: [], else: [] }) },
  setVar: { label: "Set variable", make: (env) => ({ type: "setVar", var: firstVar(env), value: 0 }) },
  changeVar: { label: "Change variable", make: (env) => ({ type: "changeVar", var: firstVar(env), amount: 1 }) },
  ifVar: { label: "If variable", make: (env) => ({ type: "ifVar", var: firstVar(env), test: ">=", value: 1, then: [], else: [] }) },
  choice: {
    label: "Choice",
    make: () => ({ type: "choice", text: "", options: [{ label: "Yes", then: [] }, { label: "No", then: [] }] }),
  },
  scene: { label: "Go to scene", make: () => ({ type: "scene", scene: 0, x: 120, y: 112 }) },
  wait: { label: "Wait", make: () => ({ type: "wait", frames: 30 }) },
  move: { label: "Move", make: (env) => ({ type: "move", actor: defaultActor(env), x: 120, y: 112 }) },
  face: { label: "Turn", make: (env) => ({ type: "face", actor: defaultActor(env), dir: "down" }) },
  hideActor: { label: "Hide actor", make: (env) => ({ type: "hideActor", actor: defaultActor(env, false) }) },
  showActor: { label: "Show actor", make: (env) => ({ type: "showActor", actor: defaultActor(env, false) }) },
  playSong: { label: "Play song", make: () => ({ type: "playSong", song: 0 }) },
  stopMusic: { label: "Stop music", make: () => ({ type: "stopMusic" }) },
  playSound: { label: "Play sound", make: () => ({ type: "playSound", sound: 0 }) },
};
const MAX_FLAGS = 64, MAX_VARS = 32;
const VAR_TESTS = [["==", "="], ["!=", "\u2260"], ["<", "<"], [">=", "\u2265"], [">", ">"], ["<=", "\u2264"]];
const LINE_CHARS = 28, OPTION_CHARS = 24;

// What is being dragged: {make: type} for a new block, or {list, index} to move one.
let blockDrag = null;

function firstFlag(env) {
  const flags = env.flags();
  if (!flags.length) flags.push("flag 1");
  return 0;
}

function firstVar(env) {
  const vars = env.variables();
  if (!vars.length) vars.push("count");
  return 0;
}

// Who a new movement block starts with: this actor, else the first actor or the player.
function defaultActor(env, playerOk = true) {
  if (env.owner() !== null) return "self";
  if (!playerOk || env.actors().length) return env.actors().length ? 0 : "self";
  return "player";
}

// Pick the player, "this actor" or one of the scene's actors.
function actorSelect(cmd, env, playerOk = true) {
  const sel = el("select");
  const add = (value, label) => {
    const o = el("option", "", label);
    o.value = String(value);
    sel.appendChild(o);
  };
  if (playerOk) add("player", "Player");
  if (env.owner() !== null) add("self", "This actor");
  env.actors().forEach((a, i) => add(i, `${i + 1}. ${a.name || "Actor " + (i + 1)}`));
  sel.value = String(cmd.actor);
  if (sel.selectedIndex < 0) sel.appendChild(el("option", "", "(choose)"));
  sel.onchange = () => {
    const v = sel.value;
    cmd.actor = v === "player" || v === "self" ? v : +v;
    env.changed(false);
  };
  return sel;
}

// The block lists inside a block (same as branches() in tools/script.py).
function branchesOf(cmd) {
  if (cmd.type === "if" || cmd.type === "ifVar") return [cmd.then, cmd.else];
  if (cmd.type === "choice") return cmd.options.map((o) => o.then);
  return [];
}

// How many cells a line takes on screen: {variables} count as 3.
function lineWidth(text) { return text.replace(/\{[^{}]*\}/g, "###").length; }

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// A list that contains `node`'s own children can't be a drop target for it.
function containsList(cmd, list) {
  return branchesOf(cmd).some((b) => b === list || b.some((c) => containsList(c, list)));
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

function varSelect(cmd, env) {
  const sel = el("select");
  env.variables().forEach((name, i) => {
    const o = el("option", "", name);
    o.value = i;
    sel.appendChild(o);
  });
  const add = el("option", "", "+ new variable...");
  add.value = "new";
  sel.appendChild(add);
  sel.value = cmd.var;
  sel.onchange = () => {
    if (sel.value !== "new") { cmd.var = +sel.value; env.changed(false); return; }
    const vars = env.variables();
    let name = vars.length < MAX_VARS && prompt("Name for the new variable (use it in text as {name}):", "coins");
    name = name && name.trim().replace(/[{}]/g, "");
    if (name && vars.some((v) => v.toLowerCase() === name.toLowerCase())) {
      alert(`There's already a variable called ${name}.`);
    } else if (name) {
      vars.push(name);
      cmd.var = vars.length - 1;
    }
    env.changed(true);
  };
  return sel;
}

// A one-line text box with a live "too long" warning.
function lineInput(obj, key, width, placeholder, env) {
  const wrap = el("span", "lineinput");
  const inp = el("input");
  inp.value = obj[key];
  inp.placeholder = placeholder;
  inp.size = width + 4;
  const warn = el("span", "hint warn");
  const check = () => {
    const w = lineWidth(inp.value);
    warn.textContent = w > width ? ` ${w}/${width}: too long for one line` : "";
  };
  inp.oninput = () => { obj[key] = inp.value; check(); env.changed(false); };
  inp.addEventListener("mousedown", (e) => e.stopPropagation());
  check();
  wrap.appendChild(inp);
  wrap.appendChild(warn);
  return wrap;
}

function numInput(cmd, key, lo, hi, env) {
  const inp = el("input");
  inp.type = "number";
  inp.min = lo;
  inp.max = hi;
  inp.value = cmd[key];
  inp.onchange = () => {
    const v = Math.round(+inp.value);
    cmd[key] = Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : lo));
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
    case "move": {
      head.appendChild(actorSelect(cmd, env));
      head.appendChild(el("span", "", "to x"));
      head.appendChild(numInput(cmd, "x", 0, 240, env));
      head.appendChild(el("span", "", "y"));
      head.appendChild(numInput(cmd, "y", 8, 223, env));
      const pick = el("button", "small", "Pick");
      pick.title = "Click the spot on this scene's map";
      pick.onclick = () => env.pickHere(cmd);
      head.appendChild(pick);
      b.appendChild(head);
      b.appendChild(el("p", "hint", "Walks across, then up or down, and the script waits for it to arrive. Walls don't stop a scripted walk."));
      break;
    }
    case "face": {
      head.appendChild(actorSelect(cmd, env));
      const dir = el("select");
      for (const d of ["down", "up", "left", "right"]) {
        const o = el("option", "", d);
        o.value = d;
        dir.appendChild(o);
      }
      dir.value = cmd.dir;
      dir.onchange = () => { cmd.dir = dir.value; env.changed(false); };
      head.appendChild(el("span", "", "to face"));
      head.appendChild(dir);
      b.appendChild(head);
      break;
    }
    case "hideActor":
    case "showActor":
      head.appendChild(actorSelect(cmd, env, false));
      b.appendChild(head);
      break;
    case "setVar":
      head.appendChild(varSelect(cmd, env));
      head.appendChild(el("span", "", "to"));
      head.appendChild(numInput(cmd, "value", 0, 255, env));
      b.appendChild(head);
      break;
    case "changeVar":
      head.appendChild(varSelect(cmd, env));
      head.appendChild(el("span", "", "by"));
      head.appendChild(numInput(cmd, "amount", -255, 255, env));
      head.appendChild(el("span", "small-note", "(minus takes away; stops at 0 and 255)"));
      b.appendChild(head);
      break;
    case "ifVar": {
      head.appendChild(varSelect(cmd, env));
      const test = el("select");
      for (const [value, label] of VAR_TESTS) {
        const o = el("option", "", label);
        o.value = value;
        test.appendChild(o);
      }
      test.value = cmd.test;
      test.onchange = () => { cmd.test = test.value; env.changed(false); };
      head.appendChild(test);
      head.appendChild(numInput(cmd, "value", 0, 255, env));
      b.appendChild(head);
      for (const branch of ["then", "else"]) {
        b.appendChild(el("div", "branch-label", branch === "then" ? "then" : "otherwise"));
        b.appendChild(renderList(cmd[branch], env, true));
      }
      break;
    }
    case "choice": {
      b.appendChild(head);
      const q = el("div", "choice-q");
      q.appendChild(el("span", "", "Question "));
      q.appendChild(lineInput(cmd, "text", LINE_CHARS, "optional, one line", env));
      b.appendChild(q);
      cmd.options.forEach((opt, i) => {
        const row = el("div", "branch-label answer");
        row.appendChild(el("span", "", `answer ${i + 1} `));
        row.appendChild(lineInput(opt, "label", OPTION_CHARS, "what the player picks", env));
        if (cmd.options.length > 2) {
          const del = el("button", "small danger", "\u00d7");
          del.title = "Remove this answer and its blocks";
          del.onclick = () => { cmd.options.splice(i, 1); env.changed(true); };
          row.appendChild(del);
        }
        b.appendChild(row);
        b.appendChild(renderList(opt.then, env, true));
      });
      if (cmd.options.length < 4) {
        const add = el("button", "small", "+ answer");
        add.onclick = () => { cmd.options.push({ label: "", then: [] }); env.changed(true); };
        const r = el("div", "row");
        r.appendChild(add);
        b.appendChild(r);
      }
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
    case "playSound": {
      const sel = el("select");
      env.sounds().forEach((s, i) => {
        const o = el("option", "", s.name);
        o.value = i;
        sel.appendChild(o);
      });
      sel.value = cmd.sound;
      sel.onchange = () => { cmd.sound = +sel.value; env.changed(false); };
      head.appendChild(sel);
      b.appendChild(head);
      if (!env.sounds().length) b.appendChild(el("p", "hint warn", "There are no sounds yet: make one in Music, Sound effects."));
      break;
    }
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
