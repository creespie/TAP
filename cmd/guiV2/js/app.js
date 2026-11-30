// app.js — the TAP graphical client.
//
// Flow: the user picks a server, a name and a (cosmetic) hero on the title
// screen; we open the connection, send CONNECT and then keep the screen in
// sync with LOOK / INVENTORY / STATUS / QUESTS replies and with EVT lines.
// Every value shown comes from the server: the client never guesses game state.
//
// Server text (chat, names, descriptions) is always inserted with textContent,
// never innerHTML, so another player cannot inject HTML into our page.

import { TapConnection, splitFirst } from "./protocol.js";
import { CLASSES, SKINS, heroLook, itemKind, itemLook, npcLook, playerLook, spriteElement, drawSprite, prettyName, nameColor } from "./sprites.js";
import { RoomScene, MiniMap } from "./scene.js";

// ====================================================================
// small helpers
// ====================================================================

const $ = (sel) => document.querySelector(sel);

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid instanceof Node ? kid : String(kid));
  return e;
}

// localStorage can be missing or blocked: preferences are a nice-to-have
const store = {
  get(key, def) { try { const v = localStorage.getItem("tap." + key); return v === null ? def : JSON.parse(v); } catch (_) { return def; } },
  set(key, val) { try { localStorage.setItem("tap." + key, JSON.stringify(val)); } catch (_) { /* ignore */ } },
};

const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const idOf = (x) => (typeof x === "string" ? x : x && (x.id ?? x.name) != null ? String(x.id ?? x.name) : null);

// ====================================================================
// state
// ====================================================================

const state = {
  inGame: false,
  quitting: false,
  me: null,
  server: null,
  cls: store.get("class", "knight"),
  skin: store.get("skin", 0),
  myLook: null,
  room: null,          // { room:{id,name,description,exits}, players:[], items:[{id,count}], npcs:[] }
  lastMoveDir: null,   // direction of the last successful MOVE, used to place us at the right door
  inventory: [],       // [{ id, count }]
  status: { hp: null, max: null, status: "", extra: {} },
  quests: [],          // QUESTS reply
  questInfo: new Map(),// quest_id -> { description, reward, giver }
  group: null,         // { id, members:Set }
  invites: [],         // [{ token, label }]
  online: null,
  combat: null,        // { npc, hp, max, feed:[] }
  npcMax: new Map(),   // npc id -> highest hp seen (the RFC does not give max hp)
  unsupported: new Set(),
  selected: null,      // { kind, id }
  chat: { GLOBAL: [], ROOM: [], GROUP: [] },
  chatTab: "GLOBAL",
  unread: { GLOBAL: 0, ROOM: 0, GROUP: 0 },
  sound: store.get("sound", false),
  lastCmdAt: 0,
};

// ====================================================================
// sound: tiny 8-bit blips made with WebAudio (off by default)
// ====================================================================

const SOUNDS = {
  step: [[190, 0.04, "triangle", 0.06]],
  pickup: [[660, 0.06], [990, 0.09]],
  drop: [[440, 0.06], [300, 0.09]],
  hit: [[150, 0.08, "sawtooth", 0.06]],
  hurt: [[95, 0.14, "sawtooth", 0.07]],
  talk: [[520, 0.04], [640, 0.05]],
  chat: [[880, 0.05, "sine", 0.06]],
  error: [[150, 0.14]],
  victory: [[523, 0.09], [659, 0.09], [784, 0.09], [1046, 0.28]],
  defeat: [[392, 0.16], [330, 0.16], [262, 0.34]],
  quest: [[587, 0.08], [784, 0.08], [880, 0.18]],
  invite: [[700, 0.06], [900, 0.06], [700, 0.08]],
};
let audio = null;
function play(name) {
  if (!state.sound || !SOUNDS[name]) return;
  try { audio = audio || new AudioContext(); } catch (_) { return; }
  let t = audio.currentTime;
  for (const [freq, dur, type = "square", vol = 0.04] of SOUNDS[name]) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + dur);
    t += dur;
  }
}

// ====================================================================
// connection
// ====================================================================

const conn = new TapConnection({
  onLine: (kind, line) => appendLog(kind, line),
  onSent: (text) => { state.lastCmdAt = Date.now(); appendLog("out", text); },
  onEvent: (ev) => handleEvent(ev),
  onNotice: (line) => handleNotice(line),
  onClose: (reason) => {
    if (state.inGame) endGame(reason);
    else loginError(reason);
  },
});

// cmd sends a command and processes its reply.
// auto=true marks refreshes the user did not ask for: they stay quiet.
async function cmd(text, auto = false) {
  const reply = await conn.send(text);
  handleReply(reply, auto);
  return reply;
}

// refresh sends a query unless the same one is already on its way.
function refresh(...names) {
  for (const name of names) if (!conn.isWaiting(name)) cmd(name, true);
}

let lookTimer = null;
function scheduleLook(ms = 350) {
  clearTimeout(lookTimer);
  lookTimer = setTimeout(() => refresh("LOOK"), ms);
}

const ERR_TEXT = {
  NAME_IN_USE: "That name is already taken.",
  NO_EXIT: "You can't go that way.",
  NOT_IN_GROUP: "You are not in a group.",
  ALREADY_IN_GROUP: "You are already in a group.",
  ITEM_NOT_FOUND: "There is no such item here.",
  ITEM_NOT_IN_INVENTORY: "You don't carry that item.",
  NPC_NOT_FOUND: "Nobody by that name is here.",
  NPC_NOT_HOSTILE: "They don't want to fight.",
  NO_QUEST_AVAILABLE: "No quest for you here.",
  CONNECTION_FAILED: "Not connected to the server.",
  SEND_FAILED: "The command could not be sent.",
  IN_COMBAT: "Not now — you are fighting!",
  NOT_IN_COMBAT: "You are not fighting anyone.",
  TOO_MANY_REQUESTS: "Slow down a little!",
  ITEM_NOT_CONSUMABLE: "You can't eat or drink that.",
  HEALTH_ALREADY_AT_MAX: "You are already at full health.",
  QUEST_LOCKED: "Not yet: finish the earlier quests first.",
  QUEST_ALREADY_COMPLETED: "You already completed that quest.",
};
// errKey takes the code word of an error message ("QUEST_LOCKED, ..." -> "QUEST_LOCKED")
const errKey = (r) => (r.message || "").split(/[\s,]/)[0];
function errText(r) {
  if (ERR_TEXT[errKey(r)]) return ERR_TEXT[errKey(r)];
  const m = (r.message || "error").replace(/_/g, " ").toLowerCase();
  return m.charAt(0).toUpperCase() + m.slice(1) + ` (${r.code})`;
}
const isUnknownCommand = (r) => !r.ok && r.code === "400" && /UNKNOWN/i.test(r.message);

// ====================================================================
// replies
// ====================================================================

function handleReply(r, auto = false) {
  const c = r.cmd;
  if (!c) return;
  if (!r.ok && isUnknownCommand(r)) {
    state.unsupported.add(c.name);
    toast(`This server does not support ${c.name}.`, "err");
    renderCombat();
    return;
  }
  switch (c.name) {
    case "LOOK": return onLook(r);
    case "MOVE": return onMove(r, c.arg);
    case "TAKE": return onTake(r, c.arg);
    case "DROP": return onDrop(r, c.arg);
    case "INVENTORY": return onInventory(r);
    case "TALK": return onTalk(r, c.arg);
    case "ATTACK": return onCombat(r, c.arg || state.combat?.npc);
    case "DEFEND": case "FLEE": return onCombat(r, state.combat?.npc);
    case "STATUS": return onStatus(r);
    case "QUEST": return onQuest(r, c.arg);
    case "QUESTS": return onQuests(r);
    case "WHO": return onWho(r, auto);
    case "GROUP": return onGroup(r, c.sub, c.arg);
    case "CHAT": if (!r.ok) { failure(r); if (r.message.includes("NOT_IN")) { state.group = null; renderGroup(); } } return;
    case "QUIT": if (r.ok) state.quitting = true; return;
    case "USE": return onUse(r, c.arg);
    case "EQUIP": case "UNEQUIP":
      if (r.ok) { play("pickup"); refresh("INVENTORY", "STATUS"); } else failure(r);
      return;
    case "CONNECT": return; // handled by the login form
    default:
      if (!r.ok) failure(r);
      else if (r.body) toast(r.body);
  }
}

function failure(r) { play("error"); toast(errText(r), "err"); }

function normalizeExits(ex) {
  if (Array.isArray(ex)) return Object.fromEntries(ex.map((d) => [String(d), "?" + d]));
  const out = {};
  for (const [dir, target] of Object.entries(ex || {})) out[dir] = idOf(target) || "?" + dir;
  return out;
}

function countIds(list) {
  const counts = new Map();
  for (const x of list || []) {
    const id = idOf(x);
    if (id) counts.set(id, (counts.get(id) || 0) + 1);
  }
  return counts;
}

function onLook(r) {
  if (!r.ok) return failure(r);
  const j = r.json;
  if (!j || !j.room) { appendLog("notice", "LOOK reply is not the RFC JSON"); return; }
  const room = {
    id: String(j.room.id ?? j.room.name ?? "room"),
    name: j.room.name ?? prettyName(j.room.id ?? "room"),
    description: j.room.description ?? "",
    exits: normalizeExits(j.room.exits ?? j.exits),
  };
  const players = (j.players || []).map(idOf).filter(Boolean);
  if (state.me && !players.includes(state.me)) players.push(state.me);
  const counts = j.item_counts && typeof j.item_counts === "object" ? new Map(Object.entries(j.item_counts)) : countIds(j.items);
  for (const it of j.items || []) if (!counts.has(idOf(it))) counts.set(idOf(it), 1);
  const data = {
    room,
    players,
    items: [...counts].map(([id, count]) => ({ id, count: Number(count) || 1 })),
    npcs: (j.npcs || []).map(idOf).filter(Boolean),
  };
  const prev = state.room;
  const moved = !prev || prev.room.id !== room.id;
  state.room = data;
  if (moved) {
    minimap.visit(room, prev && state.lastMoveDir ? prev.room.id : null, state.lastMoveDir);
    scene.setRoom(data, state.lastMoveDir);
    closeDialogue();
    if ($("#modal .modal-card").classList.contains("parchment")) closeModal(); // a quest card belongs to the old room
    if (prev) { banner(room.name, "soft"); play("step"); }
    state.lastMoveDir = null;
  } else {
    minimap.visit(room, null, null);
    scene.setRoom(data, null);
  }
  // forget a selection or a fight that is no longer here
  if (state.selected && !entityExists(state.selected)) select(null);
  if (state.combat && !data.npcs.includes(state.combat.npc)) endCombat();
  renderRoomHead();
  renderCounters();
  renderQuests();
}

function entityExists(t) {
  if (!state.room) return false;
  if (t.kind === "npc") return state.room.npcs.includes(t.id);
  if (t.kind === "item") return state.room.items.some((i) => i.id === t.id);
  if (t.kind === "player") return state.room.players.includes(t.id);
  return false;
}

function onMove(r, dir) {
  if (!r.ok) return failure(r);
  state.lastMoveDir = dir.toLowerCase();
  select(null);
  refresh("LOOK");
}

function onTake(r, arg) {
  if (!r.ok) return failure(r);
  const id = r.kv.taken || arg;
  scene.floatText("item", id, "+" + prettyName(id), "#ffe9a8");
  play("pickup");
  select(null);
  refresh("LOOK", "INVENTORY");
}

function onDrop(r, arg) {
  if (!r.ok) return failure(r);
  const id = r.kv.dropped || arg;
  scene.floatText("player", state.me, "−" + prettyName(id), "#c9c2ff");
  play("drop");
  refresh("LOOK", "INVENTORY");
}

// USE <item> (extension of this server): eats or drinks a consumable, "OK hp=<n>"
function onUse(r, arg) {
  if (!r.ok) return failure(r);
  const before = state.status.hp;
  const hp = Number(r.kv.hp);
  if (Number.isFinite(hp)) {
    setHp(hp, state.status.max);
    if (before != null && hp > before) scene.floatText("player", state.me, "+" + (hp - before) + " HP", "#7ee69a");
  }
  narrate(`You use ${prettyName(findInventoryId(arg))}.`, "good");
  play("pickup");
  refresh("INVENTORY", "STATUS");
  renderCombat();
}

// findInventoryId maps what was typed ("loaf of bread") to an id in the bag when possible.
function findInventoryId(arg) {
  const t = (arg || "").toLowerCase();
  const it = state.inventory.find((i) => i.id.toLowerCase() === t || i.id.toLowerCase().endsWith("." + t.replace(/\s+/g, "_")) || prettyName(i.id).toLowerCase() === t);
  return it ? it.id : arg;
}

const FOOD_KINDS = new Set(["bread", "apple", "fish", "herbs", "mushroom", "potion", "mug"]);
const looksEdible = (id) => FOOD_KINDS.has(itemKind(id)) && !/wheat|grain/i.test(id);

function onInventory(r) {
  if (!r.ok) return failure(r);
  const list = Array.isArray(r.json) ? r.json : Array.isArray(r.json?.items) ? r.json.items : [];
  state.inventory = [...countIds(list)].map(([id, count]) => ({ id, count })).sort((a, b) => prettyName(a.id).localeCompare(prettyName(b.id)));
  renderInventory();
  renderQuests();
  if (state.combat) renderCombat();
}

function onTalk(r, npc) {
  if (!r.ok) return failure(r);
  // RFC: "OK <dialogue>"; the subject example uses {"npc":..., "dialogue":...}: accept both
  const text = (r.json && (r.json.dialogue ?? r.json.text ?? r.json.message)) || r.body || "…";
  const id = (r.json && idOf(r.json.npc)) && state.room?.npcs.includes(idOf(r.json.npc)) ? idOf(r.json.npc) : findNpcId(npc);
  scene.say("npc", id, text);
  openDialogue(id, text);
  play("talk");
}

// findNpcId maps what the user typed ("baker") to an id in the room ("npc.baker").
function findNpcId(arg) {
  const t = (arg || "").toLowerCase().replace(/\s+/g, "_");
  const npcs = state.room?.npcs || [];
  return npcs.find((n) => n.toLowerCase() === t) ||
    npcs.find((n) => n.toLowerCase().endsWith("." + t)) ||
    npcs.find((n) => prettyName(n).toLowerCase() === (arg || "").toLowerCase()) ||
    arg;
}

function onCombat(r, rawTarget) {
  const npc = findNpcId(rawTarget);
  if (!r.ok) {
    if (r.message === "NPC_NOT_HOSTILE") scene.markHostile(npc, false);
    return failure(r);
  }
  const j = r.json;
  if (!j || typeof j !== "object") { toast(r.body || "OK"); return; }
  const prevHp = state.status.hp;
  const hp = Number(j.attacker_hp ?? j.hp ?? prevHp);
  const targetHp = Number(j.target_hp ?? 0);
  const dmg = Number(j.damage ?? 0);
  const result = String(j.status || "combat").toLowerCase();

  scene.markHostile(npc, true);
  const max = Math.max(state.npcMax.get(npc) || 0, targetHp + dmg, targetHp);
  state.npcMax.set(npc, max);
  if (dmg > 0) { scene.hit("npc", npc); scene.floatText("npc", npc, "−" + dmg, "#ff8a8e"); play("hit"); }
  if (prevHp != null && hp < prevHp) {
    scene.hit("player", state.me);
    scene.floatText("player", state.me, "−" + (prevHp - hp), "#ff5a5f");
    scene.flash("rgba(229,72,77,1)");
    setTimeout(() => play("hurt"), 120);
  }
  setHp(hp, state.status.max);

  if (result === "victory" || result === "won" || result === "dead") {
    scene.setNpcHp(npc, 0, max);
    scene.removeEntity("npc", npc);
    endCombat();
    banner("VICTORY!");
    play("victory");
    narrate(`You defeated ${prettyName(npc)}!`, "good");
    refresh("LOOK", "QUESTS", "STATUS");
  } else if (result === "defeated" || result === "dead_player" || hp <= 0) {
    endCombat();
    banner("DEFEATED", "bad");
    play("defeat");
    narrate("You collapse… and wake up somewhere safe.", "combat");
    refresh("LOOK", "STATUS", "INVENTORY");
  } else if (result === "fled") {
    endCombat();
    narrate(`You escaped from ${prettyName(npc)}.`, "good");
  } else {
    state.combat = { npc, hp: targetHp, max, feed: state.combat?.npc === npc ? state.combat.feed : [] };
    scene.setNpcHp(npc, targetHp, max);
    renderCombat();
  }
  renderTop();
}

function endCombat() {
  if (state.combat) scene.clearNpcHp(state.combat.npc);
  state.combat = null;
  renderCombat();
}

function setHp(hp, max) {
  if (Number.isFinite(hp)) state.status.hp = hp;
  if (Number.isFinite(max)) state.status.max = max;
  renderTop();
  renderCharacter();
}

function onStatus(r) {
  if (!r.ok) return failure(r);
  const j = r.json;
  if (!j) { toast(r.body); return; }
  const { hp, max_hp: maxHp, status, ...extra } = j;
  state.status.status = String(status ?? "");
  state.status.extra = extra;
  setHp(Number(hp), Number(maxHp ?? state.status.max ?? hp));
  const fighting = /combat|fight/i.test(state.status.status);
  if (fighting && !state.combat && extra.target) {
    const npc = idOf(extra.target);
    state.combat = { npc, hp: null, max: state.npcMax.get(npc) || null, feed: [] };
    renderCombat();
  } else if (!fighting && state.combat) {
    endCombat();
  }
}

function onQuest(r, npcArg) {
  const npc = findNpcId(npcArg);
  if (!r.ok && errKey(r) === "QUEST_LOCKED") {
    play("error");
    toast(`${prettyName(npc)} has a task for you, but you must finish other quests first.`, "err");
    scene.say("npc", npc, "Come back when you are more experienced.");
    return;
  }
  if (!r.ok) return failure(r);
  const q = r.json;
  if (!q || typeof q !== "object") { toast(r.body); return; }
  const id = String(q.quest_id ?? q.id ?? "quest");
  const info = state.questInfo.get(id) || {};
  state.questInfo.set(id, { ...info, description: q.description ?? info.description, reward: q.reward ?? info.reward, giver: npc });
  showQuestCard(q, npc);
  play(String(q.status).toLowerCase() === "completed" ? "victory" : "quest");
  refresh("QUESTS", "INVENTORY");
}

function onQuests(r) {
  if (!r.ok) return failure(r);
  state.quests = Array.isArray(r.json) ? r.json : Array.isArray(r.json?.quests) ? r.json.quests : [];
  renderQuests();
}

function onWho(r, auto) {
  if (!r.ok) return failure(r);
  // RFC: "OK players=<count>"; the subject example uses {"room":[...],"server":N}
  const n = r.kv.players ?? r.json?.server ?? r.json?.players;
  if (n != null && !Number.isNaN(Number(n))) state.online = Number(n);
  renderCounters();
  if (!auto) toast(`${state.online ?? "?"} player(s) online.`);
}

function onGroup(r, sub, arg) {
  if (!r.ok) {
    if (/NOT_IN/.test(r.message)) state.group = null;
    renderGroup();
    return failure(r);
  }
  if (sub === "CREATE" || sub === "JOIN") {
    state.group = { id: r.kv.group ?? r.body ?? "?", members: new Set([state.me]) };
    if (sub === "JOIN") {
      const inv = state.invites.find((i) => i.token === arg);
      if (inv && inv.leader) state.group.members.add(inv.leader);
      state.invites = state.invites.filter((i) => i.token !== arg);
      addChat("GROUP", null, `You joined group ${state.group.id}.`);
    } else {
      addChat("GROUP", null, `You created group ${state.group.id}.`);
    }
    play("quest");
  } else if (sub === "LEAVE") {
    addChat("GROUP", null, "You left the group.");
    state.group = null;
  } else if (sub === "INVITE") {
    toast(`Invitation sent to ${arg}.`, "good");
  }
  renderGroup();
}

// ====================================================================
// events and other lines
// ====================================================================

function handleEvent(ev) {
  const { category, type, data } = ev;
  if (type === "CHAT") {
    const [from, text] = splitFirst(data);
    if (["GLOBAL", "ROOM", "GROUP"].includes(category)) {
      addChat(category, from, text);
      if (state.room?.players.includes(from)) scene.say("player", from, text);
    }
    return;
  }
  if (category === "ROOM" && type === "PRESENCE") {
    const [what, name] = splitFirst(data);
    if (!state.room || !name || name === state.me) return;
    if (what.toUpperCase() === "ENTER") {
      if (!state.room.players.includes(name)) state.room.players.push(name);
      scene.addEntity("player", name);
      narrate(`${name} arrives.`);
      addChat("ROOM", null, `${name} entered the room.`);
    } else {
      state.room.players = state.room.players.filter((p) => p !== name);
      scene.removeEntity("player", name);
      narrate(`${name} leaves.`);
      addChat("ROOM", null, `${name} left the room.`);
    }
    renderCounters();
    return;
  }
  if (category === "STATS") {
    const kv = Object.fromEntries(`${type} ${data}`.split(/\s+/).filter((p) => p.includes("=")).map((p) => p.split("=")));
    if (kv.players != null) { state.online = Number(kv.players); renderCounters(); }
    return;
  }
  if (category === "GROUP") {
    const who = splitFirst(data)[0];
    if (type === "INVITE") { addInvite(who, who, who); return; }
    if (type === "JOIN") {
      if (state.group && who) state.group.members.add(who);
      addChat("GROUP", null, `${who} joined the group.`);
      renderGroup();
      return;
    }
    if (type === "LEAVE") {
      if (state.group && who) state.group.members.delete(who);
      addChat("GROUP", null, `${who} left the group.`);
      renderGroup();
      return;
    }
  }
  // extensions some servers send; any other event is only shown in the log
  if (category === "ROOM" && type === "COMBAT") {
    narrate(data, "combat");
    if (state.combat) { state.combat.feed.push(data); state.combat.feed = state.combat.feed.slice(-3); renderCombat(); }
    return;
  }
  if (category === "ROOM" && type === "NPC") {
    const [what, id] = splitFirst(data);
    if (what.toUpperCase() === "DEATH") { scene.removeEntity("npc", id); narrate(`${prettyName(id)} falls.`, "good"); }
    else narrate(`${prettyName(id)} appears.`);
    scheduleLook();
    return;
  }
  if (category === "ROOM" && type === "ITEM") {
    const parts = data.split(/\s+/);
    const id = parts[parts.length - 1];
    narrate(parts[0].toUpperCase() === "DROP" ? `${parts[1]} dropped ${prettyName(id)}.` : `${prettyName(id)} appears.`);
    scheduleLook();
    return;
  }
  if (category === "QUEST" && type === "PROGRESS") {
    const [qid, prog] = splitFirst(data);
    toast(`Quest “${prettyName(qid)}”: ${prog}`, "gold");
    play("quest");
    refresh("QUESTS");
  }
}

// handleNotice: lines outside OK/ERR/EVT. One known case is a server that
// announces invitations as plain text ("You are now invited to group 7").
function handleNotice(line) {
  const m = /invited to group\s+(\S+)/i.exec(line);
  if (m) { addInvite(m[1], `group ${m[1]}`, null); return; }
  if (state.inGame) toast(line);
}

function addInvite(token, label, leader) {
  state.invites = state.invites.filter((i) => i.token !== token);
  state.invites.push({ token, label, leader });
  renderGroup();
  play("invite");
  toast(`Group invitation from ${label}.`, "gold", [{ label: "Join", action: () => cmd(`GROUP JOIN ${token}`) }]);
}

// ====================================================================
// scene, minimap
// ====================================================================

const scene = new RoomScene($("#scene"), {
  onClick: (target, pos) => {
    if (!target) { closePopover(); select(null); return; }
    if (target.kind === "exit") { move(target.id); return; }
    select(target);
    entityMenu(target, pos);
  },
  knownRoomName: (id) => minimap.nameOf(id),
});

const minimap = new MiniMap($("#minimap"), {
  onClickRoom: (dir) => move(dir),
  getLook: () => state.myLook,
});

function select(target) {
  state.selected = target;
  scene.select(target);
}

function move(dir) {
  closePopover();
  cmd(`MOVE ${dir}`);
}

// ====================================================================
// rendering
// ====================================================================

function renderTop() {
  const { hp, max, status } = state.status;
  const fill = $("#hp-fill");
  const pct = hp != null && max ? Math.max(0, Math.min(100, (hp / max) * 100)) : 100;
  fill.style.width = pct + "%";
  fill.className = "fill" + (pct < 30 ? " low" : pct < 60 ? " mid" : "");
  $("#hp-text").textContent = `${hp ?? "?"}/${max ?? "?"}`;
  const pill = $("#top-status");
  const label = state.combat ? "combat" : status || "healthy";
  pill.textContent = label;
  pill.className = "pill" + (/combat|fight/i.test(label) ? " combat" : "");
}

function renderCounters() {
  $("#count-room").textContent = state.room ? state.room.players.length : 0;
  $("#count-server").textContent = state.online ?? "?";
}

function renderRoomHead() {
  const { room } = state.room;
  $("#room-name").textContent = room.name;
  $("#room-desc").textContent = room.description;
  const box = $("#room-exits");
  box.replaceChildren();
  for (const [dir, target] of Object.entries(room.exits)) {
    const name = minimap.nameOf(target);
    box.append(el("button", { class: "chip", title: `MOVE ${dir}${name ? " → " + name : ""}`, onclick: () => move(dir) }, dir));
  }
  if (!Object.keys(room.exits).length) box.append(el("span", { class: "muted", text: "no exits" }));
}

function renderCharacter() {
  const box = $("#char-sheet");
  box.replaceChildren();
  if (!state.myLook) return;
  const { hp, max, status, extra } = state.status;
  const pct = hp != null && max ? Math.max(0, (hp / max) * 100) : 100;
  box.append(
    el("div", { class: "sheet-top" },
      spriteElement(state.myLook, 64),
      el("div", {},
        el("div", { class: "sheet-name", text: state.me }),
        el("div", { class: "sheet-class", text: `${CLASSES[state.cls]?.label || "Hero"} · ${state.combat ? "in combat" : status || "healthy"}` }),
        el("div", { class: "bar", style: "margin-top:6px;width:150px" }, el("div", { class: "fill" + (pct < 30 ? " low" : pct < 60 ? " mid" : ""), style: `width:${pct}%` })),
        el("div", { class: "hint", text: `HP ${hp ?? "?"} / ${max ?? "?"}` }),
      ),
    ),
  );
  // extra fields are an extension of some servers: show them when present
  const numbers = Object.entries(extra || {}).filter(([, v]) => typeof v === "number");
  if (numbers.length) {
    box.append(el("div", { class: "stats" }, numbers.map(([k, v]) => el("div", { class: "stat" }, el("span", { text: prettyName(k) }), el("b", { text: String(v) })))));
  }
  const eq = extra && typeof extra.equipment === "object" && extra.equipment ? Object.entries(extra.equipment) : [];
  if (eq.length) {
    box.append(el("div", { class: "equip" }, eq.map(([slot, item]) => {
      const id = idOf(item);
      return el("div", { class: "equip-row", title: id },
        el("span", { class: "slot", text: slot }),
        spriteElement(itemLook(id), 20),
        el("span", { text: prettyName(id) }),
        state.unsupported.has("UNEQUIP") ? null : el("button", { class: "mini", title: `UNEQUIP ${id}`, onclick: () => cmd(`UNEQUIP ${id}`) }, "remove"));
    })));
  }
  if (extra && extra.target) box.append(el("p", { class: "muted", style: "margin-top:8px", text: `Fighting: ${prettyName(idOf(extra.target))}` }));
}

function renderGroup() {
  const box = $("#group-body");
  box.replaceChildren();
  const roomPlayers = (state.room?.players || []).filter((p) => p !== state.me);
  if (state.group) {
    box.append(
      el("div", { class: "muted", text: `Group ${state.group.id}` }),
      el("div", { class: "members" }, [...state.group.members].map((m) => el("span", { class: "member", style: `color:${m === state.me ? "#f4c542" : nameColor(m)}`, text: m }))),
    );
    const input = el("input", { placeholder: "player name", list: "room-players" });
    const dl = el("datalist", { id: "room-players" }, roomPlayers.map((p) => el("option", { value: p })));
    box.append(
      el("form", { class: "group-line", onsubmit: (e) => { e.preventDefault(); const n = input.value.trim(); if (n) { cmd(`GROUP INVITE ${n}`); input.value = ""; } } },
        input, dl, el("button", { class: "btn small" }, "Invite")),
      el("div", { class: "group-line" }, el("button", { class: "btn small danger", onclick: () => cmd("GROUP LEAVE") }, "Leave group")),
    );
  } else {
    box.append(
      el("p", { class: "muted", text: "You travel alone." }),
      el("div", { class: "group-line" }, el("button", { class: "btn small", onclick: () => cmd("GROUP CREATE") }, "Create group")),
    );
  }
  for (const inv of state.invites) {
    box.append(el("div", { class: "invite" },
      el("span", { text: `Invite: ${inv.label}` }),
      el("button", { class: "btn small primary", onclick: () => cmd(`GROUP JOIN ${inv.token}`) }, "Join"),
      el("button", { class: "mini", title: "dismiss", onclick: () => { state.invites = state.invites.filter((i) => i !== inv); renderGroup(); } }, "✕")));
  }
  if (!state.group) {
    const input = el("input", { placeholder: "leader name or group id" });
    box.append(el("form", { class: "group-line", onsubmit: (e) => { e.preventDefault(); const t = input.value.trim(); if (t) cmd(`GROUP JOIN ${t}`); } },
      input, el("button", { class: "btn small" }, "Join")));
  }
}

function renderInventory() {
  const box = $("#inventory");
  box.replaceChildren();
  const slots = Math.max(15, Math.ceil(state.inventory.length / 5) * 5);
  for (let i = 0; i < slots; i++) {
    const it = state.inventory[i];
    if (!it) { box.append(el("div", { class: "slot-box empty" })); continue; }
    const slot = el("div", { class: "slot-box", title: `${prettyName(it.id)}\n${it.id}`, tabindex: "0" },
      spriteElement(itemLook(it.id), 32),
      it.count > 1 ? el("span", { class: "count", text: "×" + it.count }) : null);
    slot.addEventListener("click", (e) => inventoryMenu(it, { x: e.clientX, y: e.clientY }));
    slot.addEventListener("keydown", (e) => { if (e.key === "Enter") { const r = slot.getBoundingClientRect(); inventoryMenu(it, { x: r.left, y: r.bottom }); } });
    box.append(slot);
  }
}

function parseProgress(p) {
  const m = /^(\d+)\s*\/\s*(\d+)$/.exec(String(p ?? ""));
  return m ? [Number(m[1]), Number(m[2])] : null;
}

function renderQuests() {
  const box = $("#quests");
  box.replaceChildren();
  if (!state.quests.length) {
    box.append(el("p", { class: "muted", text: "No quests yet. Some people may need help: select an NPC and press QUEST." }));
    return;
  }
  for (const q of state.quests) {
    const id = String(q.quest_id ?? q.id ?? "?");
    const status = String(q.status ?? "active").toLowerCase();
    const info = state.questInfo.get(id) || {};
    const prog = parseProgress(q.progress);
    const giverHere = info.giver && state.room?.npcs.includes(info.giver);
    const ready = prog && prog[0] >= prog[1] && status !== "completed";
    box.append(el("div", { class: "quest" + (status === "completed" ? " done" : "") },
      el("div", { class: "q-top" }, el("span", { class: "q-name", text: prettyName(id) }), el("span", { class: "pill " + status, text: status })),
      info.description ? el("div", { class: "q-desc", text: info.description }) : null,
      prog ? el("div", { class: "bar" }, el("div", { class: "fill", style: `width:${Math.min(100, (prog[0] / Math.max(1, prog[1])) * 100)}%` })) : null,
      el("div", { class: "q-foot" },
        el("span", { text: [prog ? `${prog[0]}/${prog[1]}` : "", info.reward ? `reward: ${prettyName(info.reward)}` : ""].filter(Boolean).join(" · ") }),
        status !== "completed" && info.giver
          ? (giverHere
            ? el("button", { class: "btn small" + (ready ? " primary" : ""), onclick: () => cmd(`QUEST ${info.giver}`) }, ready ? "Turn in" : "Ask")
            : el("span", { text: `↩ ${prettyName(info.giver)}` }))
          : null)));
  }
}

function renderCombat() {
  const hud = $("#combat-hud");
  const c = state.combat;
  if (!c) { hud.classList.add("hidden"); renderTop(); return; }
  hud.classList.remove("hidden");
  hud.replaceChildren();
  const pct = c.hp != null && c.max ? Math.max(0, (c.hp / c.max) * 100) : 100;
  const { hp, max } = state.status;
  const myPct = hp != null && max ? Math.max(0, (hp / max) * 100) : 100;
  const parts = [
    spriteElement(npcLook(c.npc), 56),
    el("div", {},
      el("div", { class: "who" }, el("span", { text: "⚔ " + prettyName(c.npc) }), el("span", { text: c.hp != null ? `${c.hp}/${c.max}` : "?" })),
      el("div", { class: "bar" }, el("div", { class: "fill enemy", style: `width:${pct}%` })),
      el("div", { class: "who", style: "color:#8ff0a8;margin-top:4px" }, el("span", { text: state.me }), el("span", { text: `${hp ?? "?"}/${max ?? "?"}` })),
      el("div", { class: "bar" }, el("div", { class: "fill" + (myPct < 30 ? " low" : myPct < 60 ? " mid" : ""), style: `width:${myPct}%` }))),
    el("div", { class: "row" },
      el("button", { class: "btn danger", onclick: () => cmd(`ATTACK ${c.npc}`) }, "⚔ Attack [F]"),
      state.unsupported.has("DEFEND") ? null : el("button", { class: "btn", title: "extension: not in the RFC", onclick: () => cmd("DEFEND") }, "🛡 Defend"),
      state.unsupported.has("FLEE") ? null : el("button", { class: "btn", title: "extension: not in the RFC", onclick: () => cmd("FLEE") }, "↯ Flee"),
      state.unsupported.has("USE") || !state.inventory.some((i) => looksEdible(i.id)) ? null
        : el("button", { class: "btn", title: "USE: extension, not in the RFC", onclick: (e) => pickUse(anchorOf(e.currentTarget)) }, "🍖 Eat")),
    c.feed.length ? el("div", { class: "feed" }, c.feed.map((f) => el("div", { text: "· " + f }))) : null,
  ];
  hud.append(...parts.filter(Boolean)); // native append would print "null"
  renderTop();
}

// ---------- chat ----------

function addChat(scope, from, text) {
  const list = state.chat[scope];
  list.push({ time: clock(), from, text });
  if (list.length > 300) list.shift();
  if (scope === state.chatTab) appendChatLine(list[list.length - 1]);
  else { state.unread[scope]++; renderTabs(); }
  if (from && from !== state.me) play("chat");
}

function chatLine(m) {
  if (!m.from) return el("div", { class: "line sys" }, el("span", { class: "t", text: m.time }), m.text);
  return el("div", { class: "line" + (m.from === state.me ? " mine" : "") },
    el("span", { class: "t", text: m.time }),
    el("span", { class: "from", style: `color:${m.from === state.me ? "#f4c542" : nameColor(m.from)}`, text: m.from }),
    ": ", m.text);
}

function appendChatLine(m) {
  const box = $("#chat-lines");
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.append(chatLine(m));
  while (box.childElementCount > 300) box.firstChild.remove();
  if (atBottom) box.scrollTop = box.scrollHeight;
}

function renderChat() {
  const box = $("#chat-lines");
  box.replaceChildren(...state.chat[state.chatTab].map(chatLine));
  box.scrollTop = box.scrollHeight;
  const ph = { GLOBAL: "Say something to everyone…", ROOM: "Say something to this room…", GROUP: "Say something to your group…" };
  $("#chat-input").placeholder = ph[state.chatTab];
}

function renderTabs() {
  for (const b of document.querySelectorAll("#chat-tabs .tab")) {
    const s = b.dataset.scope;
    b.classList.toggle("active", s === state.chatTab);
    b.querySelector(".badge").textContent = state.unread[s] ? String(state.unread[s]) : "";
  }
}

// ---------- protocol log ----------

function appendLog(kind, line) {
  const box = $("#log-lines");
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  const prefix = kind === "out" ? "→ " : "← ";
  box.append(el("div", { class: "line l-" + kind }, el("span", { class: "t", text: clock() }), prefix + line));
  while (box.childElementCount > 800) box.firstChild.remove();
  if (atBottom) box.scrollTop = box.scrollHeight;
}

// ---------- narration, banner, toasts ----------

function narrate(text, cls = "") {
  const box = $("#narration");
  const n = el("div", { class: "narr " + cls, text });
  box.append(n);
  while (box.childElementCount > 4) box.firstChild.remove();
  setTimeout(() => n.remove(), 7000);
}

let bannerTimer = null;
function banner(text, cls = "") {
  const b = $("#banner");
  b.className = cls;
  b.textContent = text;
  void b.offsetWidth; // restart the CSS animation
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.add("hidden"), 1800);
}

function toast(text, kind = "", actions = []) {
  const t = el("div", { class: "toast " + kind }, el("span", { text }));
  for (const a of actions) t.append(el("button", { class: "btn small primary", onclick: () => { a.action(); t.remove(); } }, a.label));
  $("#toasts").append(t);
  while ($("#toasts").childElementCount > 5) $("#toasts").firstChild.remove();
  setTimeout(() => t.remove(), actions.length ? 12000 : 4500);
}

// ---------- dialogue box ----------

let typeTimer = null;
function openDialogue(npc, text) {
  const box = $("#dialogue");
  box.replaceChildren();
  const portrait = el("canvas", { class: "portrait", width: "80", height: "80" });
  drawSprite(portrait.getContext("2d"), npcLook(npc), 8, 8, 64);
  const textEl = el("div", { class: "text" });
  box.append(portrait, el("div", {},
    el("div", { class: "name", text: prettyName(npc) }),
    textEl,
    el("div", { class: "buttons" },
      el("button", { class: "btn small", onclick: () => cmd(`TALK ${npc}`) }, "💬 Talk again [T]"),
      el("button", { class: "btn small", onclick: () => cmd(`QUEST ${npc}`) }, "❗ Ask for a quest [Q]"),
      el("button", { class: "btn small", onclick: closeDialogue }, "Close [Esc]"))));
  box.classList.remove("hidden");
  // typewriter effect; a click shows the whole line at once
  clearInterval(typeTimer);
  let i = 0;
  typeTimer = setInterval(() => {
    i += 2;
    textEl.textContent = text.slice(0, i);
    if (i >= text.length) clearInterval(typeTimer);
  }, 18);
  box.onclick = (e) => { if (e.target === box || e.target === textEl) { clearInterval(typeTimer); textEl.textContent = text; } };
  select({ kind: "npc", id: npc });
}

function closeDialogue() {
  clearInterval(typeTimer);
  $("#dialogue").classList.add("hidden");
}

// ---------- quest card ----------

function showQuestCard(q, npc) {
  const status = String(q.status ?? "available").toLowerCase();
  const reward = q.reward ? idOf(q.reward) : null;
  const prog = parseProgress(q.progress);
  const card = el("div", {},
    el("h3", { text: (status === "completed" ? "✔ " : "❗ ") + prettyName(q.quest_id ?? q.id ?? "Quest") }),
    el("p", { class: "muted", text: `From ${prettyName(npc)} · ${status}` }),
    el("p", { text: q.description || "" }),
    prog ? el("div", {}, el("div", { class: "bar" }, el("div", { class: "fill", style: `width:${Math.min(100, (prog[0] / Math.max(1, prog[1])) * 100)}%` })), el("p", { class: "muted", text: `Progress ${prog[0]}/${prog[1]}` })) : null,
    reward ? el("div", { class: "quest-reward" }, spriteElement(itemLook(reward), 32), el("div", {}, el("b", { text: status === "completed" ? "Reward received: " : "Reward: " }), prettyName(reward))) : null,
  );
  openModal(card, [{ label: "OK", primary: true }], "parchment");
}

// ---------- modal and popover ----------

function openModal(content, buttons = [{ label: "Close" }], extraClass = "") {
  const modal = $("#modal");
  const card = modal.querySelector(".modal-card");
  card.className = "modal-card panel " + extraClass;
  card.replaceChildren(content, el("div", { class: "actions" }, buttons.map((b) =>
    el("button", { class: "btn" + (b.primary ? " primary" : "") + (b.danger ? " danger" : ""), onclick: () => { closeModal(); b.action?.(); } }, b.label))));
  modal.classList.remove("hidden");
  card.querySelector(".actions .btn:last-child")?.focus();
}
function closeModal() { $("#modal").classList.add("hidden"); }
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });

function openPopover(pos, title, items, form = null) {
  const pop = $("#popover");
  pop.replaceChildren(title);
  if (!items.length && !form) pop.append(el("div", { class: "pop-empty", text: "Nothing here." }));
  for (const it of items) {
    if (!it) continue;
    pop.append(el("button", { class: "pop-item" + (it.danger ? " danger" : ""), onclick: () => { closePopover(); it.action(); } },
      it.icon || null, el("span", { text: it.label }), it.key ? el("span", { class: "k", text: it.key }) : null));
  }
  if (form) pop.append(form);
  pop.classList.remove("hidden");
  const w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, pos.x)) + "px";
  pop.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, pos.y)) + "px";
  pop.querySelector("button, input")?.focus({ preventScroll: true });
}
function closePopover() { $("#popover").classList.add("hidden"); }
document.addEventListener("mousedown", (e) => {
  if (!$("#popover").contains(e.target) && e.target.id !== "scene" && !e.target.closest(".act, .slot-box")) closePopover();
});

function popTitle(look, title, sub) {
  return el("div", { class: "pop-title" }, look ? spriteElement(look, 24) : null, el("div", {}, el("div", { text: title }), sub ? el("div", { class: "pop-sub", text: sub }) : null));
}

// freeForm is the "type a name or an id" box of the pickers.
function freeForm(placeholder, onSubmit) {
  const input = el("input", { placeholder });
  return el("form", { class: "pop-form", onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (v) { closePopover(); onSubmit(v); } } },
    input, el("button", { class: "btn small" }, "Go"));
}

// ---------- menus for things in the room and in the bag ----------

function entityMenu(t, pos) {
  if (t.kind === "npc") {
    openPopover(pos, popTitle(npcLook(t.id), prettyName(t.id), t.id), [
      { label: "Talk", key: "T", action: () => cmd(`TALK ${t.id}`) },
      { label: "Ask for a quest", key: "Q", action: () => cmd(`QUEST ${t.id}`) },
      { label: "Attack", key: "F", danger: true, action: () => cmd(`ATTACK ${t.id}`) },
    ]);
  } else if (t.kind === "item") {
    const name = prettyName(t.id);
    openPopover(pos, popTitle(itemLook(t.id), name, t.id), [
      { label: "Take", key: "E", action: () => cmd(`TAKE ${t.id}`) },
      { label: `Take “${name}” (by display name)`, action: () => cmd(`TAKE ${name}`) },
    ]);
  } else if (t.kind === "player" && t.id === state.me) {
    openPopover(pos, popTitle(state.myLook, state.me, "that's you"), [
      { label: "Status", key: "C", action: () => cmd("STATUS") },
      { label: "Inventory", key: "I", action: () => cmd("INVENTORY") },
      { label: "Quests", key: "J", action: () => cmd("QUESTS") },
    ]);
  } else if (t.kind === "player") {
    openPopover(pos, popTitle(playerLook(t.id), t.id, "player"), [
      state.group ? { label: "Invite to my group", action: () => cmd(`GROUP INVITE ${t.id}`) } : { label: "Create a group and invite", action: async () => { const r = await cmd("GROUP CREATE"); if (r.ok) cmd(`GROUP INVITE ${t.id}`); } },
      { label: "Wave", action: () => cmd(`CHAT ROOM *waves at ${t.id}*`) },
    ]);
  }
}

function inventoryMenu(it, pos) {
  const name = prettyName(it.id);
  openPopover(pos, popTitle(itemLook(it.id), name, it.id), [
    { label: "Drop", key: "R", action: () => cmd(`DROP ${it.id}`) },
    { label: `Drop “${name}” (by display name)`, action: () => cmd(`DROP ${name}`) },
    state.unsupported.has("USE") ? null : { label: looksEdible(it.id) ? "Eat / use" : "Use (extension)", key: looksEdible(it.id) ? "U" : "", action: () => cmd(`USE ${it.id}`) },
    state.unsupported.has("EQUIP") || looksEdible(it.id) ? null : { label: "Equip (extension)", action: () => cmd(`EQUIP ${it.id}`) },
  ]);
}

// ====================================================================
// action bar: one button per RFC command
// ====================================================================

function anchorOf(btn) { const r = btn.getBoundingClientRect(); return { x: r.left, y: r.top - 10 - 40 }; }

function pickTarget(kind, verb, pos) {
  const ids = kind === "npc" ? state.room?.npcs || [] : (state.room?.items || []).map((i) => i.id);
  const look = kind === "npc" ? npcLook : itemLook;
  openPopover(pos, popTitle(null, `${verb}…`, kind === "npc" ? "who?" : "what?"),
    ids.map((id) => ({ label: prettyName(id), icon: spriteElement(look(id), 20), action: () => cmd(`${verb} ${id}`) })),
    freeForm(kind === "npc" ? "or type a name / id" : "or type a name / id", (v) => cmd(`${verb} ${v}`)));
}

function actOn(kind, verb, pos) {
  if (state.selected?.kind === kind) { cmd(`${verb} ${state.selected.id}`); return; }
  if (verb === "ATTACK" && state.combat) { cmd(`ATTACK ${state.combat.npc}`); return; }
  const ids = kind === "npc" ? state.room?.npcs || [] : (state.room?.items || []).map((i) => i.id);
  if (ids.length === 1 && verb !== "ATTACK") { cmd(`${verb} ${ids[0]}`); return; }
  pickTarget(kind, verb, pos);
}

function pickDrop(pos) {
  openPopover(pos, popTitle(null, "Drop…", "from your bag"),
    state.inventory.map((it) => ({ label: prettyName(it.id) + (it.count > 1 ? ` ×${it.count}` : ""), icon: spriteElement(itemLook(it.id), 20), action: () => cmd(`DROP ${it.id}`) })),
    freeForm("or type a name / id", (v) => cmd(`DROP ${v}`)));
}

function pickUse(pos) {
  const food = state.inventory.filter((i) => looksEdible(i.id));
  openPopover(pos, popTitle(null, "Eat / use…", `HP ${state.status.hp ?? "?"}/${state.status.max ?? "?"}`),
    food.map((it) => ({ label: prettyName(it.id) + (it.count > 1 ? ` ×${it.count}` : ""), icon: spriteElement(itemLook(it.id), 20), action: () => cmd(`USE ${it.id}`) })),
    freeForm("or type a name / id", (v) => cmd(`USE ${v}`)));
}

function pickExit(pos) {
  const exits = Object.entries(state.room?.room.exits || {});
  openPopover(pos, popTitle(null, "Move…", "where to?"),
    exits.map(([dir, target]) => ({ label: `${dir} → ${minimap.nameOf(target) || "unexplored"}`, action: () => move(dir) })),
    freeForm("or type a direction", (v) => move(v)));
}

function groupMenu(pos) {
  const items = state.group
    ? [
      ...(state.room?.players || []).filter((p) => p !== state.me && !state.group.members.has(p)).map((p) => ({ label: `Invite ${p}`, action: () => cmd(`GROUP INVITE ${p}`) })),
      { label: "Leave group", danger: true, action: () => cmd("GROUP LEAVE") },
    ]
    : [
      { label: "Create a group", action: () => cmd("GROUP CREATE") },
      ...state.invites.map((i) => ({ label: `Join ${i.label}`, action: () => cmd(`GROUP JOIN ${i.token}`) })),
    ];
  const form = state.group
    ? freeForm("invite player by name", (v) => cmd(`GROUP INVITE ${v}`))
    : freeForm("join: leader name or group id", (v) => cmd(`GROUP JOIN ${v}`));
  openPopover(pos, popTitle(null, "Group", state.group ? `group ${state.group.id}` : "not in a group"), items, form);
}

function confirmQuit() {
  openModal(el("div", {}, el("h3", { text: "Leave the world?" }), el("p", { class: "muted", text: "Sends QUIT and closes the connection." })),
    [{ label: "Stay" }, { label: "Quit", danger: true, action: () => cmd("QUIT") }]);
}

const ACTIONS = [
  { id: "LOOK", glyph: "◎", key: "L", run: () => cmd("LOOK") },
  { id: "MOVE", glyph: "✥", key: "M", run: (p) => pickExit(p) },
  { id: "TAKE", glyph: "✋", key: "E", run: (p) => actOn("item", "TAKE", p) },
  { id: "DROP", glyph: "⇩", key: "R", run: (p) => pickDrop(p) },
  { id: "TALK", glyph: "❝", key: "T", run: (p) => actOn("npc", "TALK", p) },
  { id: "ATTACK", glyph: "⚔", key: "F", danger: true, run: (p) => actOn("npc", "ATTACK", p) },
  { id: "STATUS", glyph: "♥", key: "C", run: () => cmd("STATUS") },
  { id: "QUEST", glyph: "!", key: "Q", run: (p) => actOn("npc", "QUEST", p) },
  { id: "QUESTS", glyph: "☰", key: "J", run: () => cmd("QUESTS") },
  { id: "WHO", glyph: "☺", key: "O", run: () => cmd("WHO") },
  { id: "GROUP", glyph: "⚑", key: "P", run: (p) => groupMenu(p) },
  { id: "QUIT", glyph: "⏻", key: "", danger: true, run: () => confirmQuit() },
];

function buildActionBar() {
  const bar = $("#actionbar");
  for (const a of ACTIONS) {
    const b = el("button", { class: "act" + (a.danger ? " danger" : ""), title: a.id + (a.key ? ` [${a.key}]` : ""), "data-id": a.id },
      a.key ? el("span", { class: "key", text: a.key }) : null,
      el("span", { class: "glyph", text: a.glyph }),
      el("span", { text: a.id }));
    b.addEventListener("click", () => a.run(anchorOf(b)));
    bar.append(b);
  }
}

// ====================================================================
// keyboard
// ====================================================================

const MOVE_KEYS = { ArrowUp: "north", w: "north", ArrowDown: "south", s: "south", ArrowLeft: "west", a: "west", ArrowRight: "east", d: "east" };

document.addEventListener("keydown", (e) => {
  if (!state.inGame) return;
  if (e.key === "Escape") { closePopover(); closeModal(); closeDialogue(); select(null); return; }
  const typing = e.target.closest("input, textarea");
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (!$("#modal").classList.contains("hidden")) return;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (MOVE_KEYS[key]) { e.preventDefault(); move(MOVE_KEYS[key]); return; }
  if (key === "Enter") { e.preventDefault(); $("#chat-input").focus(); return; }
  if (key === "?") { showHelp(); return; }
  if (key === "i") { cmd("INVENTORY"); return; }
  if (key === "u" && !state.unsupported.has("USE")) { pickUse(anchorOf(document.querySelector('.act[data-id="DROP"]'))); return; }
  const action = ACTIONS.find((a) => a.key && a.key.toLowerCase() === key);
  if (action) {
    e.preventDefault();
    const b = document.querySelector(`.act[data-id="${action.id}"]`);
    b.classList.add("hot");
    setTimeout(() => b.classList.remove("hot"), 150);
    action.run(anchorOf(b));
  }
});

function showHelp() {
  const rows = [
    ["↑ ↓ ← →  /  W A S D", "move north / south / west / east"],
    ["L", "LOOK"], ["M", "MOVE (choose an exit)"], ["E", "TAKE the selected item"], ["R", "DROP an item"],
    ["T", "TALK to the selected NPC"], ["F", "ATTACK (keeps fighting the current enemy)"], ["C", "STATUS"],
    ["Q", "QUEST from the selected NPC"], ["J", "QUESTS"], ["O", "WHO"], ["P", "GROUP menu"], ["I", "INVENTORY"], ["U", "eat / use food (USE, extension)"],
    ["Enter", "write in the chat"], ["Esc", "close menus and dialogues"],
  ];
  openModal(el("div", {},
    el("h3", { text: "How to play" }),
    el("p", { class: "muted", text: "Click people, items and doors in the room. Right panel: your bag and quests. The protocol log shows every line exchanged with the server; you can also type raw RFC commands there." }),
    el("div", { class: "help-grid" }, rows.flatMap(([k, v]) => [el("kbd", { text: k }), el("span", { text: v })]))));
}

// ====================================================================
// title screen
// ====================================================================

function loginError(text) { $("#login-error").textContent = text || ""; }

function renderClassPicker() {
  const box = $("#class-picker");
  box.replaceChildren();
  for (const [key, c] of Object.entries(CLASSES)) {
    box.append(el("button", { type: "button", class: "class-card" + (key === state.cls ? " sel" : ""), onclick: () => { state.cls = key; renderClassPicker(); } },
      spriteElement(heroLook(key, state.skin), 40), c.label));
  }
  const skins = $("#skin-picker");
  skins.replaceChildren();
  SKINS.forEach((color, i) => skins.append(el("button", { type: "button", class: "skin" + (i === state.skin ? " sel" : ""), style: `background:${color}`, title: "skin " + (i + 1), onclick: () => { state.skin = i; renderClassPicker(); } })));
  $("#hero-label").textContent = CLASSES[state.cls].label;
}

function animateTitle() {
  const bg = $("#login-bg");
  const ctx = bg.getContext("2d");
  const stars = Array.from({ length: 140 }, () => [Math.random(), Math.random() * 0.75, Math.random() * 2 + 1, Math.random() * 6]);
  const preview = $("#hero-preview").getContext("2d");
  const heroes = Object.keys(CLASSES);
  const frame = (ms) => {
    if (state.inGame) return;
    const t = ms / 1000;
    bg.width = innerWidth; bg.height = innerHeight;
    const g = ctx.createLinearGradient(0, 0, 0, bg.height);
    g.addColorStop(0, "#0a0816"); g.addColorStop(0.7, "#241a4a"); g.addColorStop(1, "#3b2a5e");
    ctx.fillStyle = g; ctx.fillRect(0, 0, bg.width, bg.height);
    for (const [x, y, s, p] of stars) {
      ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(t + p));
      ctx.fillStyle = "#fff";
      ctx.fillRect(Math.round(x * bg.width), Math.round(y * bg.height), s, s);
    }
    ctx.globalAlpha = 1;
    // pixel hills and a parade of heroes
    const ground = bg.height - 90;
    ctx.fillStyle = "#1d3a24"; ctx.fillRect(0, ground, bg.width, 90);
    ctx.fillStyle = "#2f5e2a";
    for (let x = 0; x < bg.width; x += 12) ctx.fillRect(x, ground - 6 + ((x / 12) % 3) * 2, 12, 8);
    ctx.imageSmoothingEnabled = false;
    const n = Math.ceil(bg.width / 90) + 1;
    for (let i = 0; i < n; i++) {
      const x = ((i * 90 + t * 30) % (n * 90)) - 90;
      drawSprite(ctx, heroLook(heroes[i % heroes.length], i % SKINS.length), x, ground - 52 + Math.round(Math.sin(t * 6 + i) * 2), 48);
    }
    preview.clearRect(0, 0, 128, 128);
    preview.fillStyle = "rgba(0,0,0,0.35)";
    preview.beginPath(); preview.ellipse(64, 116, 34, 8, 0, 0, Math.PI * 2); preview.fill();
    drawSprite(preview, heroLook(state.cls, state.skin), 8, 6 + Math.round(Math.sin(t * 3) * 3), 112);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

async function login(e) {
  e.preventDefault();
  const name = $("#login-name").value.trim();
  const server = $("#login-server").value.trim();
  if (!name || /\s/.test(name)) { loginError("The name must be one word, without spaces."); return; }
  store.set("name", name); store.set("server", server); store.set("class", state.cls); store.set("skin", state.skin);
  const btn = $("#login-btn");
  btn.disabled = true;
  btn.textContent = "Connecting…";
  loginError("");
  try {
    if (!conn.isOpen || state.server !== server) {
      await conn.open(server);
      state.server = server;
    }
    const r = await conn.send(`CONNECT ${name}`);
    if (r.ok) enterGame(name);
    else loginError(r.code === "201" ? `“${name}” is already taken — choose another name.` : errText(r));
  } catch (err) {
    loginError(err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "▶ Enter the world";
  }
}

function enterGame(name) {
  state.inGame = true;
  state.me = name;
  state.myLook = heroLook(state.cls, state.skin);
  scene.setMe(name, state.myLook);
  minimap.reset();
  $("#login").classList.add("hidden");
  $("#game").classList.remove("hidden");
  $("#top-name").textContent = name;
  const av = $("#top-avatar").getContext("2d");
  av.clearRect(0, 0, 32, 32);
  drawSprite(av, state.myLook, 0, 0, 32);
  renderTop(); renderCharacter(); renderGroup(); renderInventory(); renderQuests(); renderChat(); renderTabs();
  addChat("GLOBAL", null, `Welcome, ${name}! Press ? for help.`);
  banner("Welcome, " + name, "soft");
  refresh("LOOK", "INVENTORY", "STATUS", "QUESTS", "WHO");
}

function endGame(reason) {
  state.inGame = false;
  closePopover(); closeModal(); closeDialogue();
  $("#ended-title").textContent = state.quitting ? "Farewell" : "Disconnected";
  $("#ended-text").textContent = state.quitting ? `See you soon, ${state.me}.` : reason;
  $("#ended").classList.remove("hidden");
}

// ====================================================================
// wiring
// ====================================================================

function init() {
  renderClassPicker();
  animateTitle();
  $("#login-name").value = store.get("name", "");
  $("#login-server").value = store.get("server", "");
  fetch("/config").then((r) => r.json()).then((c) => {
    $("#login-server").placeholder = c.server;
    if (!$("#login-server").value) $("#login-server").value = c.server;
  }).catch(() => {});
  $("#login-form").addEventListener("submit", login);
  $("#ended-btn").addEventListener("click", () => location.reload());

  buildActionBar();
  for (const b of document.querySelectorAll("[data-cmd]")) b.addEventListener("click", () => cmd(b.dataset.cmd));

  for (const b of document.querySelectorAll("#chat-tabs .tab")) {
    b.addEventListener("click", () => {
      state.chatTab = b.dataset.scope;
      state.unread[state.chatTab] = 0;
      renderTabs();
      renderChat();
      $("#chat-input").focus();
    });
  }
  $("#chat-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#chat-input");
    const text = input.value.replace(/[\r\n]+/g, " ").trim();
    if (!text) return;
    cmd(`CHAT ${state.chatTab} ${text}`);
    input.value = "";
  });
  $("#chat-input").addEventListener("keydown", (e) => { if (e.key === "Escape") e.target.blur(); });

  $("#raw-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#raw-input");
    const text = input.value.trim();
    if (text) cmd(text);
    input.value = "";
  });
  for (const cb of document.querySelectorAll("#log-filters input[data-kind]")) {
    cb.addEventListener("change", () => $("#log-lines").classList.toggle("no-" + cb.dataset.kind, !cb.checked));
  }
  $("#log-clear").addEventListener("click", () => $("#log-lines").replaceChildren());
  $("#auto-refresh").checked = store.get("autoRefresh", true);
  $("#auto-refresh").addEventListener("change", (e) => store.set("autoRefresh", e.target.checked));

  const soundBtn = $("#btn-sound");
  const paintSound = () => { soundBtn.classList.toggle("on", state.sound); soundBtn.title = state.sound ? "Sound on" : "Sound off"; };
  paintSound();
  soundBtn.addEventListener("click", () => { state.sound = !state.sound; store.set("sound", state.sound); paintSound(); play("pickup"); });
  $("#btn-help").addEventListener("click", showHelp);

  // The RFC has no event for items taken or dropped by others, so when the
  // player is idle we look around again every few seconds.
  let ticks = 0;
  setInterval(() => {
    if (!state.inGame || !$("#auto-refresh").checked || document.hidden) return;
    if (Date.now() - state.lastCmdAt < 5000) return;
    refresh("LOOK");
    if (++ticks % 3 === 0) refresh("STATUS");
  }, 1000);
}

init();
