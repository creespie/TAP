// scene.js — draws the current room as a tile map, plus the explored-world minimap.
//
// Everything shown comes from LOOK (room, exits, players, items, npcs) and
// from events. Positions inside the room are not part of the protocol, so they
// are picked from a hash of each id: the same thing always stands in the same spot.

import { drawSprite, hashString, itemLook, npcLook, playerLook, prettyName, shade } from "./sprites.js";

export const COLS = 15;
export const ROWS = 10;
export const TILE = 48;
const W = COLS * TILE;
const H = ROWS * TILE;
const P = 3; // one art pixel = 3 canvas pixels (16 px sprites -> 48 px tiles)

// ---------- themes ----------

const THEMES = {
  town: { floor: ["#8d8a86", "#85827e", "#96928e"], map: "#9a968f" },
  road: { floor: ["#a88760", "#9c7b52", "#b0906a"], map: "#b08d5f" },
  meadow: { floor: ["#5c9e45", "#64a84b", "#57963f"], map: "#5fa64a" },
  forest: { floor: ["#3c6e32", "#36662d", "#417737"], map: "#2f6a2c" },
  cave: { floor: ["#3e3846", "#37323e", "#443e4d"], map: "#5a5266" },
  interior: { floor: ["#8a5a35", "#7f5230", "#94623a"], map: "#a0693c" },
  sand: { floor: ["#d8c48a", "#cfba7e", "#e0cc94"], map: "#d8c48a" },
  castle: { floor: ["#6d6a75", "#66636e", "#74717c"], map: "#7d7a88" },
  graveyard: { floor: ["#3f5a3a", "#3a5436", "#45603f"], map: "#4a6a44" },
  swamp: { floor: ["#4a5a3a", "#435235", "#50603f"], map: "#4a6a4a" },
  lake: { floor: ["#5c9e45", "#64a84b", "#57963f"], map: "#3a7bd5" },
  mountain: { floor: ["#8a7f72", "#82776a", "#92877a"], map: "#9a8f80" },
};

export function roomTheme(room) {
  const name = `${room.name || ""} ${String(room.id || "").replace(/[._]/g, " ")}`.toLowerCase();
  const desc = (room.description || "").toLowerCase();
  // order matters: the first theme with a matching word wins
  const rules = [
    ["castle", ["castle", "courtyard", "throne", "ruin", "palace", "keep"]],
    ["graveyard", ["graveyard", "cemetery", "grave", "tomb"]],
    ["cave", ["cave", "cavern", "mine", "dungeon", "crypt", "tunnel", "lair", "catacomb", "grotto", "sewer", "den", "shaft"]],
    ["interior", ["bakery", "tavern", "inn", "shop", "store", "forge", "smith", "house", "hall", "library", "temple", "church", "cellar", "kitchen", "office", "tower", "watchtower", "barracks", "chapel", "hut", "cabin", "windmill", "mill"]],
    ["swamp", ["swamp", "bog", "marsh", "mire", "fen"]],
    ["lake", ["lake", "pond", "river", "pier", "bridge", "harbor", "dock"]],
    ["forest", ["forest", "wood", "woods", "grove", "jungle", "thicket"]],
    ["meadow", ["meadow", "field", "garden", "grass", "plain", "farm", "orchard", "glade", "park", "clearing"]],
    ["mountain", ["mountain", "foothill", "pass", "cliff", "peak", "hill", "rock", "summit"]],
    ["sand", ["beach", "shore", "desert", "dune", "coast"]],
    ["road", ["road", "path", "trail", "crossroad"]],
    ["town", ["square", "plaza", "market", "street", "gate", "village", "town", "city", "alley"]],
  ];
  // a keyword must start a word: "den" matches "Wolf Den" but not "garden"
  const hit = (text, w) => new RegExp("(^|[^a-z])" + w).test(text);
  for (const text of [name, desc]) {
    for (const [theme, words] of rules) if (words.some((w) => hit(text, w))) return theme;
  }
  return "town";
}

export function themeColor(theme) { return (THEMES[theme] || THEMES.town).map; }

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- exits ----------

const OPPOSITE = { north: "south", south: "north", east: "west", west: "east", up: "down", down: "up", northeast: "southwest", southwest: "northeast", northwest: "southeast", southeast: "northwest", in: "out", out: "in" };
export const opposite = (dir) => OPPOSITE[dir.toLowerCase()] || "";

const SLOTS = {
  north: { x: 7, y: 0, ix: 7, iy: 1 },
  south: { x: 7, y: 9, ix: 7, iy: 8 },
  west: { x: 0, y: 4, ix: 1, iy: 4 },
  east: { x: 14, y: 4, ix: 13, iy: 4 },
  northwest: { x: 2, y: 0, ix: 2, iy: 1 },
  northeast: { x: 12, y: 0, ix: 12, iy: 1 },
  southwest: { x: 2, y: 9, ix: 2, iy: 8 },
  southeast: { x: 12, y: 9, ix: 12, iy: 8 },
  up: { x: 10, y: 0, ix: 10, iy: 1, stairs: true },
  down: { x: 4, y: 9, ix: 4, iy: 8, stairs: true },
};
const SPARE_SLOTS = [[4, 0], [10, 9], [0, 7], [14, 7], [0, 2], [14, 2], [5, 0], [9, 9]];

function layoutExits(exits) {
  const out = [];
  let spare = 0;
  for (const [dir, target] of Object.entries(exits || {})) {
    const key = dir.toLowerCase();
    let s = SLOTS[key];
    if (!s) {
      const [x, y] = SPARE_SLOTS[spare++ % SPARE_SLOTS.length];
      s = { x, y, ix: Math.min(13, Math.max(1, x)), iy: Math.min(8, Math.max(1, y)), stairs: true };
    }
    out.push({ dir, target, ...s });
  }
  return out;
}

// ---------- the room scene ----------

export class RoomScene {
  constructor(canvas, cb) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.cb = cb; // { onClick(target), onHover(target), knownRoomName(id) }
    this.room = null;
    this.theme = "town";
    this.bg = null;
    this.exits = [];
    this.entities = new Map(); // key -> entity
    this.floaters = [];
    this.fade = 0;
    this.flashColor = null;
    this.flashUntil = 0;
    this.selected = null;
    this.hover = null;
    this.me = null;
    this.myLook = null;
    this.npcHp = new Map();
    this.hostile = new Set();
    this.resize();
    window.addEventListener("resize", () => this.resize());
    canvas.addEventListener("mousemove", (e) => this.onMove(e));
    canvas.addEventListener("mouseleave", () => { this.hover = null; this.cb.onHover?.(null); });
    canvas.addEventListener("click", (e) => this.onClick(e));
    canvas.addEventListener("contextmenu", (e) => { e.preventDefault(); this.onClick(e, true); });
    const loop = (t) => { this.draw(t / 1000); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  resize() {
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    this.canvas.width = W * dpr;
    this.canvas.height = H * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setMe(name, look) {
    this.me = name;
    this.myLook = look;
    const e = this.entities.get("player:" + name);
    if (e) e.look = look;
  }

  // setRoom shows a LOOK result. data = { room, players, items:[{id,count}], npcs }.
  setRoom(data, enteredFrom) {
    const changed = !this.room || this.room.id !== data.room.id;
    this.room = data.room;
    if (changed) {
      this.theme = roomTheme(data.room);
      this.bg = this.renderBackground();
      this.entities.clear();
      this.npcHp.clear();
      this.floaters = [];
      this.selected = null;
      this.fade = 1;
    }
    this.exits = layoutExits(data.room.exits);
    const wanted = new Map();
    for (const name of data.players) wanted.set("player:" + name, { kind: "player", id: name });
    for (const npc of data.npcs) wanted.set("npc:" + npc, { kind: "npc", id: npc });
    for (const it of data.items) wanted.set("item:" + it.id, { kind: "item", id: it.id, count: it.count });

    for (const [key, e] of this.entities) {
      if (!wanted.has(key) && !e.leaving) { e.leaving = performance.now(); }
    }
    for (const [key, w] of wanted) {
      const e = this.entities.get(key);
      if (e) { e.leaving = 0; e.count = w.count; continue; }
      this.addEntity(w.kind, w.id, w.count, changed && w.kind === "player" && w.id === this.me ? enteredFrom : null);
    }
  }

  addEntity(kind, id, count = 1, enteredFrom = null) {
    const key = kind + ":" + id;
    if (this.entities.has(key)) { const e = this.entities.get(key); e.leaving = 0; return e; }
    let spot = null;
    if (kind === "player" && id === this.me && enteredFrom) {
      const s = SLOTS[opposite(enteredFrom)];
      if (s && this.isFree(s.ix, s.iy)) spot = [s.ix, s.iy];
    }
    if (!spot) spot = this.freeSpot(kind, id);
    let look;
    if (kind === "player") look = id === this.me && this.myLook ? this.myLook : playerLook(id);
    else if (kind === "npc") look = npcLook(id);
    else look = itemLook(id);
    const e = {
      kind, id, key, count, look, x: spot[0], y: spot[1],
      born: performance.now(), leaving: 0, phase: (hashString(id) % 628) / 100,
      bubble: null, hitUntil: 0, flip: hashString(id) % 2 === 0,
    };
    this.entities.set(key, e);
    return e;
  }

  removeEntity(kind, id) {
    const e = this.entities.get(kind + ":" + id);
    if (e && !e.leaving) e.leaving = performance.now();
  }

  isFree(x, y) {
    for (const ex of this.exits) if (ex.x === x && ex.y === y) return false;
    for (const e of this.entities.values()) if (!e.leaving && e.x === x && e.y === y) return false;
    return true;
  }

  // freeSpot picks a stable tile for an entity: npcs up, players middle, items down.
  freeSpot(kind, id) {
    const rows = kind === "npc" ? [2, 4] : kind === "player" ? [4, 6] : [6, 8];
    const h = hashString(this.room.id + "|" + id);
    const cells = [];
    for (let y = 1; y <= 8; y++) for (let x = 1; x <= 13; x++) cells.push([x, y]);
    const inBand = cells.filter(([, y]) => y >= rows[0] && y <= rows[1]);
    const order = [...inBand, ...cells];
    const start = h % inBand.length;
    for (let i = 0; i < order.length; i++) {
      const [x, y] = i < inBand.length ? inBand[(start + i) % inBand.length] : order[i];
      if (this.isFree(x, y) && !this.blocksDoor(x, y)) return [x, y];
    }
    return [7, 5];
  }

  blocksDoor(x, y) { return this.exits.some((ex) => ex.ix === x && ex.iy === y); }

  // ---------- effects ----------

  say(kind, id, text) {
    const e = this.entities.get(kind + ":" + id);
    if (e) e.bubble = { text, until: performance.now() + Math.min(9000, 3500 + text.length * 60) };
  }

  floatText(kind, id, text, color = "#fff") {
    const e = this.entities.get(kind + ":" + id);
    const x = e ? e.x * TILE + TILE / 2 : W / 2;
    const y = e ? e.y * TILE : H / 2;
    this.floaters.push({ x, y, text, color, born: performance.now() });
  }

  hit(kind, id) {
    const e = this.entities.get(kind + ":" + id);
    if (e) e.hitUntil = performance.now() + 350;
  }

  flash(color, ms = 400) { this.flashColor = color; this.flashUntil = performance.now() + ms; }

  setNpcHp(id, hp, max) { this.npcHp.set(id, { hp, max }); }
  clearNpcHp(id) { this.npcHp.delete(id); }
  markHostile(id, yes) { if (yes) this.hostile.add(id); else this.hostile.delete(id); }
  select(target) { this.selected = target ? target.kind + ":" + target.id : null; }

  // ---------- input ----------

  toInternal(ev) {
    const r = this.canvas.getBoundingClientRect();
    return [(ev.clientX - r.left) * (W / r.width), (ev.clientY - r.top) * (H / r.height)];
  }

  pick(px, py) {
    const tx = Math.floor(px / TILE), ty = Math.floor(py / TILE);
    const list = [...this.entities.values()].filter((e) => !e.leaving).sort((a, b) => b.y - a.y);
    for (const e of list) if (e.x === tx && e.y === ty) return { kind: e.kind, id: e.id };
    for (const ex of this.exits) if (ex.x === tx && ex.y === ty) return { kind: "exit", id: ex.dir, target: ex.target };
    return null;
  }

  onMove(ev) {
    const [x, y] = this.toInternal(ev);
    const t = this.pick(x, y);
    const key = t ? t.kind + ":" + t.id : null;
    if (key !== (this.hover && this.hover.kind + ":" + this.hover.id)) {
      this.hover = t;
      this.cb.onHover?.(t);
    }
    this.canvas.style.cursor = t ? "pointer" : "default";
  }

  onClick(ev, alt = false) {
    const [x, y] = this.toInternal(ev);
    this.cb.onClick?.(this.pick(x, y), { x: ev.clientX, y: ev.clientY, alt });
  }

  // ---------- background ----------

  renderBackground() {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    const th = THEMES[this.theme];
    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = 0; tx < COLS; tx++) {
        const r = rng(hashString(`${this.room.id}:${tx}:${ty}`));
        drawFloor(ctx, this.theme, th, tx * TILE, ty * TILE, r);
      }
    }
    return c;
  }

  // ---------- drawing ----------

  draw(t) {
    const ctx = this.ctx;
    const now = performance.now();
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    if (!this.room) {
      ctx.fillStyle = "#120f1f";
      ctx.fillRect(0, 0, W, H);
      return;
    }
    ctx.drawImage(this.bg, 0, 0, W, H);
    this.drawWalls(ctx, t);

    // hover highlight
    if (this.hover) {
      const hx = this.hover.kind === "exit" ? this.exits.find((e) => e.dir === this.hover.id) : this.entities.get(this.hover.kind + ":" + this.hover.id);
      if (hx) {
        ctx.fillStyle = "rgba(255,255,255,0.10)";
        ctx.fillRect(hx.x * TILE, hx.y * TILE, TILE, TILE);
      }
    }

    // entities, back to front
    const list = [...this.entities.values()].sort((a, b) => a.y - b.y || (a.kind === "item" ? -1 : 1));
    for (const e of list) this.drawEntity(ctx, e, t, now);
    for (const e of list) this.drawLabel(ctx, e, now);
    for (const e of list) this.drawBubble(ctx, e, now);
    this.drawExitLabels(ctx);
    this.drawFloaters(ctx, now);

    if (this.flashColor && now < this.flashUntil) {
      ctx.fillStyle = this.flashColor;
      ctx.globalAlpha = (this.flashUntil - now) / 400 * 0.35;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    if (this.fade > 0) {
      ctx.fillStyle = `rgba(10,8,20,${this.fade})`;
      ctx.fillRect(0, 0, W, H);
      this.fade = Math.max(0, this.fade - 0.06);
    }
    // drop entities that finished fading out
    for (const [key, e] of this.entities) if (e.leaving && now - e.leaving > 500) this.entities.delete(key);
  }

  drawWalls(ctx, t) {
    const th = this.theme;
    const doorAt = new Map(this.exits.map((e) => [e.x + "," + e.y, e]));
    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = 0; tx < COLS; tx++) {
        const edge = tx === 0 || ty === 0 || tx === COLS - 1 || ty === ROWS - 1;
        if (!edge) continue;
        const x = tx * TILE, y = ty * TILE;
        const door = doorAt.get(tx + "," + ty);
        if (door) { drawDoor(ctx, th, door, x, y, t); continue; }
        drawWall(ctx, th, x, y, tx, ty, rng(hashString(`w${this.room.id}:${tx}:${ty}`)));
      }
    }
  }

  drawEntity(ctx, e, t, now) {
    const born = Math.min(1, (now - e.born) / 300);
    const gone = e.leaving ? Math.max(0, 1 - (now - e.leaving) / 450) : 1;
    const alpha = born * gone;
    if (alpha <= 0) return;
    const x = e.x * TILE, y = e.y * TILE;
    const being = e.kind !== "item";
    const bob = being ? Math.round(Math.sin(t * 3 + e.phase) * 1.5) : Math.round(Math.sin(t * 2 + e.phase) * 2);
    const shake = now < e.hitUntil ? Math.round(Math.sin(now / 20) * 3) : 0;
    ctx.globalAlpha = alpha;
    // shadow
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath();
    ctx.ellipse(x + TILE / 2, y + TILE - 5, being ? 15 : 11, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // selection ring
    const key = e.key;
    if (this.selected === key) {
      ctx.strokeStyle = "#f4c542";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.lineDashOffset = -t * 20;
      ctx.beginPath();
      ctx.ellipse(x + TILE / 2, y + TILE - 5, 20, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (being) {
      // when hit, the sprite blinks like in old console games
      const blink = now < e.hitUntil && Math.floor(now / 70) % 2 === 0;
      if (!blink) drawSprite(ctx, e.look, x + shake, y - 4 + bob, TILE, e.flip);
    } else {
      drawSprite(ctx, e.look, x + 8, y + 8 + bob, 32);
      // twinkle
      const tw = (t * 0.7 + e.phase) % 3;
      if (tw < 0.25) {
        ctx.fillStyle = "rgba(255,255,220,0.9)";
        ctx.fillRect(x + 34, y + 8 + bob, 3, 3);
      }
      if (e.count > 1) {
        ctx.font = "bold 11px ui-monospace, monospace";
        ctx.fillStyle = "#1b1424";
        ctx.fillRect(x + 30, y + 30, 18, 14);
        ctx.fillStyle = "#f4c542";
        ctx.fillText("×" + e.count, x + 32, y + 41);
      }
    }
    // npc health bar
    const hp = e.kind === "npc" && this.npcHp.get(e.id);
    if (hp && hp.max > 0) {
      const w = 36;
      ctx.fillStyle = "#1b1424";
      ctx.fillRect(x + 6, y - 8, w + 2, 6);
      ctx.fillStyle = "#e5484d";
      ctx.fillRect(x + 7, y - 7, Math.round(w * Math.max(0, hp.hp) / hp.max), 4);
    }
    ctx.globalAlpha = 1;
  }

  drawLabel(ctx, e, now) {
    if (e.leaving) return;
    const isHover = this.hover && this.hover.kind === e.kind && this.hover.id === e.id;
    if (e.kind === "item" && !isHover && this.selected !== e.key) return;
    let text = e.kind === "player" ? e.id : prettyName(e.id);
    let color = "#ffffff";
    if (e.kind === "player" && e.id === this.me) color = "#f4c542";
    if (e.kind === "npc") color = this.hostile.has(e.id) ? "#ff7b7b" : "#9be7ff";
    if (e.kind === "item") { color = "#ffe9a8"; if (e.count > 1) text += " ×" + e.count; }
    ctx.font = "bold 11px ui-monospace, monospace";
    const w = ctx.measureText(text).width + 8;
    const cx = e.x * TILE + TILE / 2;
    const y = e.kind === "item" ? e.y * TILE + TILE + 2 : e.y * TILE - (this.npcHp.has(e.id) ? 24 : 16);
    ctx.fillStyle = "rgba(15,12,26,0.78)";
    ctx.fillRect(Math.round(cx - w / 2), y, Math.round(w), 14);
    ctx.fillStyle = color;
    ctx.fillText(text, Math.round(cx - w / 2 + 4), y + 11);
  }

  drawBubble(ctx, e, now) {
    if (!e.bubble || now > e.bubble.until || e.leaving) return;
    ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
    const lines = wrap(ctx, e.bubble.text, 210).slice(0, 4);
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
    const h = lines.length * 15 + 10;
    let bx = e.x * TILE + TILE / 2 - w / 2;
    bx = Math.max(4, Math.min(W - w - 4, bx));
    let by = e.y * TILE - h - 22;
    if (by < 4) by = e.y * TILE + TILE + 6;
    const left = (e.bubble.until - now) / 400;
    ctx.globalAlpha = Math.min(1, left);
    ctx.fillStyle = "#fffaf0";
    ctx.strokeStyle = "#1b1424";
    ctx.lineWidth = 2;
    roundRect(ctx, bx, by, w, h, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#1b1424";
    lines.forEach((l, i) => ctx.fillText(l, bx + 8, by + 18 + i * 15));
    ctx.globalAlpha = 1;
  }

  drawExitLabels(ctx) {
    ctx.font = "bold 10px ui-monospace, monospace";
    for (const ex of this.exits) {
      const hover = this.hover && this.hover.kind === "exit" && this.hover.id === ex.dir;
      const name = this.cb.knownRoomName?.(ex.target);
      const text = hover ? `${ex.dir.toUpperCase()} → ${name || "?"}` : ex.dir.toUpperCase();
      const w = ctx.measureText(text).width + 8;
      // labels sit on the wall, so they never cover someone standing at the door
      let lx = ex.x * TILE + TILE / 2 - w / 2;
      let ly = ex.y === 0 ? 2 : ex.y === ROWS - 1 ? H - 16 : ex.y * TILE - 16;
      if (ex.x === 0) lx = 2;
      if (ex.x === COLS - 1) lx = W - w - 2;
      ctx.fillStyle = hover ? "rgba(244,197,66,0.95)" : "rgba(15,12,26,0.7)";
      ctx.fillRect(Math.round(lx), Math.round(ly), Math.round(w), 14);
      ctx.fillStyle = hover ? "#1b1424" : "#f4c542";
      ctx.fillText(text, Math.round(lx + 4), Math.round(ly + 10));
    }
  }

  drawFloaters(ctx, now) {
    ctx.font = "bold 16px ui-monospace, monospace";
    ctx.textAlign = "center";
    this.floaters = this.floaters.filter((f) => now - f.born < 1300);
    for (const f of this.floaters) {
      const k = (now - f.born) / 1300;
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = "#1b1424";
      ctx.fillText(f.text, f.x + 1, f.y - k * 40 + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y - k * 40);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = "left";
  }
}

// ---------- tile painting ----------

function blk(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }

function drawFloor(ctx, theme, th, x, y, r) {
  blk(ctx, x, y, TILE, TILE, th.floor[Math.floor(r() * th.floor.length)]);
  if (theme === "castle") {
    const line = "#55525c";
    blk(ctx, x, y, TILE, P, line);
    blk(ctx, x, y, P, TILE, line);
    blk(ctx, x + 24, y + 24, 24, P, line);
    blk(ctx, x + 24, y, P, 24, line);
    if (r() < 0.3) blk(ctx, x + Math.floor(2 + r() * 12) * P, y + Math.floor(2 + r() * 12) * P, P * 2, P, "#4f6a3a");
    return;
  }
  if (theme === "swamp") {
    if (r() < 0.35) {
      const px = x + Math.floor(r() * 6) * P, py = y + Math.floor(r() * 8) * P;
      blk(ctx, px, py, 8 * P, 4 * P, "#25443f");
      blk(ctx, px + P, py + P, 3 * P, P, "#3d6b62");
    }
    for (let i = 0; i < 3; i++) blk(ctx, x + Math.floor(r() * 15) * P, y + Math.floor(r() * 14) * P, P, P * 2, "#2f3a24");
    return;
  }
  if (theme === "mountain") {
    for (let i = 0; i < 3; i++) {
      const px = x + Math.floor(r() * 13) * P, py = y + Math.floor(r() * 13) * P;
      blk(ctx, px, py, P * 2, P * 2, "#6e6458");
      blk(ctx, px, py, P * 2, P, "#a89c8c");
    }
    return;
  }
  if (theme === "meadow" || theme === "forest" || theme === "graveyard" || theme === "lake") {
    const dark = shade(th.floor[0], -0.25);
    for (let i = 0; i < 4; i++) {
      const px = x + Math.floor(r() * 14) * P, py = y + Math.floor(r() * 14) * P;
      blk(ctx, px, py, P, P * 2, dark);
      blk(ctx, px + P, py + P, P, P, dark);
    }
    if ((theme === "meadow" || theme === "lake") && r() < 0.3) {
      const c = ["#fff6d5", "#ffd84a", "#ff8fb1", "#b8a4ff"][Math.floor(r() * 4)];
      const px = x + Math.floor(2 + r() * 12) * P, py = y + Math.floor(2 + r() * 12) * P;
      blk(ctx, px, py, P, P, c);
      blk(ctx, px - P, py, P, P, c);
      blk(ctx, px + P, py, P, P, c);
      blk(ctx, px, py - P, P, P, c);
      blk(ctx, px, py + P, P, P, "#ffd84a");
    }
    if (theme === "forest" && r() < 0.4) blk(ctx, x + Math.floor(r() * 14) * P, y + Math.floor(r() * 14) * P, P * 2, P, "#6b4a2b");
  } else if (theme === "town") {
    const line = "#6e6b67";
    const off = (Math.floor(y / TILE) % 2) * 8 * P;
    for (let row = 0; row < 2; row++) {
      blk(ctx, x, y + row * 8 * P, TILE, P, line);
      const sx = (row === 0 ? off : (off + 8 * P) % TILE);
      blk(ctx, x + sx, y + row * 8 * P, P, 8 * P, line);
    }
    if (r() < 0.5) blk(ctx, x + Math.floor(2 + r() * 10) * P, y + Math.floor(2 + r() * 10) * P, P * 2, P, "#a8a49f");
  } else if (theme === "road" || theme === "sand") {
    for (let i = 0; i < 3; i++) blk(ctx, x + Math.floor(r() * 15) * P, y + Math.floor(r() * 15) * P, P, P, shade(th.floor[0], r() < 0.5 ? -0.2 : 0.2));
  } else if (theme === "interior") {
    const line = "#5e3a1f";
    for (let k = 0; k < 3; k++) blk(ctx, x, y + k * 16, TILE, P, line);
    const seam = Math.floor(r() * 14) * P;
    blk(ctx, x + seam, y + P, P, 13, line);
    blk(ctx, x + ((seam + 24) % 45), y + 16 + P, P, 13, line);
  } else if (theme === "cave") {
    for (let i = 0; i < 3; i++) {
      const px = x + Math.floor(r() * 14) * P, py = y + Math.floor(r() * 14) * P;
      blk(ctx, px, py, P * 2, P, "#55505e");
      blk(ctx, px, py + P, P * 2, P, "#2a2630");
    }
  }
}

function drawWall(ctx, theme, x, y, tx, ty, r) {
  if (theme === "lake") { // water with little waves
    blk(ctx, x, y, TILE, TILE, "#2f6fb5");
    for (let i = 0; i < 3; i++) {
      const px = x + Math.floor(r() * 11) * P, py = y + Math.floor(r() * 14) * P;
      blk(ctx, px, py, 4 * P, P, "#6aa8ff");
    }
    return;
  }
  if (theme === "swamp") { // black water and reeds
    blk(ctx, x, y, TILE, TILE, "#1d2e2a");
    for (let i = 0; i < 4; i++) {
      const px = x + Math.floor(1 + r() * 13) * P;
      const hgt = (4 + Math.floor(r() * 6)) * P;
      blk(ctx, px, y + TILE - hgt, P, hgt, "#5e7a3a");
      blk(ctx, px, y + TILE - hgt, P, 2 * P, "#8a6a3a");
    }
    return;
  }
  if (theme === "mountain") { // boulders
    blk(ctx, x, y, TILE, TILE, "#5e554b");
    blk(ctx, x + 3, y + 9, 42, 36, "#4a433b");
    blk(ctx, x + 6, y + 6, 36, 33, "#7d7266");
    blk(ctx, x + 9, y + 9, 15, 6, "#a89c8c");
    return;
  }
  if (theme === "graveyard") { // tombstones behind an iron fence
    blk(ctx, x, y, TILE, TILE, "#2f4a2c");
    if ((tx + ty) % 2 === 0) {
      blk(ctx, x + 12, y + 9, 24, 33, "#3a3640");
      blk(ctx, x + 15, y + 6, 18, 33, "#8a8794");
      blk(ctx, x + 21, y + 15, 6, P, "#55525c");
      blk(ctx, x + 23, y + 12, P, 12, "#55525c");
    }
    for (let k = 0; k < 4; k++) blk(ctx, x + 3 + k * 12, y + 24, P, 24, "#1b1424");
    blk(ctx, x, y + 30, TILE, P, "#1b1424");
    return;
  }
  if (theme === "castle") { // dark stone with banners
    blk(ctx, x, y, TILE, TILE, "#3e3a46");
    for (let row = 0; row < 4; row++) {
      const off = row % 2 ? 0 : 12;
      blk(ctx, x, y + row * 12, TILE, P, "#2c2933");
      for (let cx = off; cx < TILE; cx += 24) blk(ctx, x + cx, y + row * 12, P, 12, "#2c2933");
    }
    if (ty === 0 && tx % 4 === 1) {
      blk(ctx, x + 15, y + 3, 18, 36, "#8a1f2a");
      blk(ctx, x + 21, y + 12, 6, 6, "#f4c542");
      blk(ctx, x + 15, y + 36, 6, 6, "#8a1f2a");
      blk(ctx, x + 27, y + 36, 6, 6, "#8a1f2a");
    }
    return;
  }
  if (theme === "forest" || theme === "meadow" || theme === "road" || theme === "sand") {
    if (theme === "meadow" || theme === "road") {
      // hedge bush
      const g = theme === "road" ? "#4f7f36" : "#3f8a3a";
      blk(ctx, x + 3, y + 9, 42, 36, shade(g, -0.35));
      blk(ctx, x + 6, y + 6, 36, 36, g);
      blk(ctx, x + 9, y + 9, 9, 6, shade(g, 0.25));
      blk(ctx, x + 27, y + 21, 6, 6, shade(g, 0.2));
      if (r() < 0.3) blk(ctx, x + 18 + Math.floor(r() * 4) * P, y + 15 + Math.floor(r() * 4) * P, P * 2, P * 2, "#e5484d");
      return;
    }
    if (theme === "sand") {
      blk(ctx, x, y, TILE, TILE, "#c2a96b");
      blk(ctx, x + 6, y + 12, 18, 9, "#a88f55");
      blk(ctx, x + 27, y + 27, 15, 9, "#a88f55");
      return;
    }
    // forest: a tree
    blk(ctx, x + 18, y + 30, 12, 18, "#5e3a1f");
    blk(ctx, x + 21, y + 30, 3, 18, "#7a4a22");
    blk(ctx, x + 3, y + 6, 42, 27, "#1f4a1c");
    blk(ctx, x + 9, y, 30, 36, "#1f4a1c");
    blk(ctx, x + 6, y + 6, 36, 24, "#2f6a2c");
    blk(ctx, x + 12, y + 3, 24, 30, "#2f6a2c");
    blk(ctx, x + 12, y + 6, 9, 6, "#4f9a45");
    blk(ctx, x + 27, y + 15, 6, 6, "#4f9a45");
    return;
  }
  if (theme === "cave") {
    blk(ctx, x, y, TILE, TILE, "#211d27");
    for (let i = 0; i < 4; i++) {
      const w = (3 + Math.floor(r() * 5)) * P, h = (2 + Math.floor(r() * 4)) * P;
      const px = x + Math.floor(r() * (TILE - w)), py = y + Math.floor(r() * (TILE - h));
      blk(ctx, px, py, w, h, "#3a3442");
      blk(ctx, px, py, w, P, "#4d4657");
    }
    return;
  }
  if (theme === "interior") {
    blk(ctx, x, y, TILE, TILE, "#4a3426");
    for (let k = 0; k < 4; k++) blk(ctx, x + k * 12, y, P, TILE, "#3a281c");
    blk(ctx, x, y, TILE, P * 2, "#6b4a33");
    if (ty === 0 && tx % 4 === 2) { // a window
      blk(ctx, x + 12, y + 9, 24, 24, "#2a1d14");
      blk(ctx, x + 15, y + 12, 18, 18, "#8fd3ff");
      blk(ctx, x + 23, y + 12, P, 18, "#2a1d14");
      blk(ctx, x + 15, y + 20, 18, P, "#2a1d14");
    }
    return;
  }
  // town: stone wall
  blk(ctx, x, y, TILE, TILE, "#5d5a63");
  for (let row = 0; row < 4; row++) {
    const off = row % 2 ? 0 : 12;
    blk(ctx, x, y + row * 12, TILE, P, "#46434c");
    for (let cx = off; cx < TILE; cx += 24) blk(ctx, x + cx, y + row * 12, P, 12, "#46434c");
  }
  blk(ctx, x, y, TILE, P, "#7d7a84");
}

function drawDoor(ctx, theme, door, x, y, t) {
  const outdoor = ["forest", "meadow", "road", "sand", "lake", "swamp", "mountain", "graveyard"].includes(theme);
  if (door.stairs) {
    blk(ctx, x, y, TILE, TILE, "#2a2433");
    for (let k = 0; k < 4; k++) blk(ctx, x + 6, y + 6 + k * 10, 36 - k * 6, 6, ["#9a948a", "#857f76", "#6e6962", "#57534d"][k]);
  } else if (outdoor) {
    blk(ctx, x, y, TILE, TILE, "#b0906a");
    blk(ctx, x + 9, y + 12, P, P, "#9c7b52");
    blk(ctx, x + 30, y + 33, P, P, "#9c7b52");
  } else {
    blk(ctx, x, y, TILE, TILE, theme === "cave" ? "#211d27" : "#4a3426");
    blk(ctx, x + 6, y + 3, 36, 42, "#3a2a1c");
    blk(ctx, x + 9, y + 6, 30, 39, "#0e0b14");
  }
  // pulsing arrow pointing out of the room
  const a = 0.55 + 0.45 * Math.sin(t * 4);
  ctx.fillStyle = `rgba(244,197,66,${a})`;
  const cx = x + TILE / 2, cy = y + TILE / 2;
  const d = door.dir.toLowerCase();
  let dx = 0, dy = 0;
  if (d.includes("north") || d === "up") dy = -1;
  if (d.includes("south") || d === "down") dy = 1;
  if (d.includes("east")) dx = 1;
  if (d.includes("west")) dx = -1;
  if (!dx && !dy) dy = -1;
  ctx.beginPath();
  const s = 9;
  ctx.moveTo(cx + dx * s, cy + dy * s);
  ctx.lineTo(cx - dy * s - dx * s * 0.2, cy + dx * s - dy * s * 0.2);
  ctx.lineTo(cx + dy * s - dx * s * 0.2, cy - dx * s - dy * s * 0.2);
  ctx.closePath();
  ctx.fill();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrap(ctx, text, max) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? cur + " " + w : w;
    if (ctx.measureText(next).width > max && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---------- minimap ----------

const VEC = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0], northeast: [1, -1], northwest: [-1, -1], southeast: [1, 1], southwest: [-1, 1], up: [1, -1], down: [-1, 1], in: [1, 1], out: [-1, -1] };

// MiniMap remembers every room seen (or seen through an exit) and lays
// them out on a grid using the exit directions.
export class MiniMap {
  constructor(canvas, cb) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.cb = cb; // { onClickRoom(dir), getLook() }
    this.rooms = new Map(); // id -> { id, name, x, y, visited, theme, exits }
    this.taken = new Map(); // "x,y" -> id
    this.current = null;
    this.cam = [0, 0];
    this.hover = null;
    this.size = [canvas.width, canvas.height];
    canvas.addEventListener("mousemove", (e) => { this.hover = this.pick(e); canvas.style.cursor = this.hover ? "pointer" : "default"; });
    canvas.addEventListener("mouseleave", () => { this.hover = null; });
    canvas.addEventListener("click", (e) => {
      const id = this.pick(e);
      const cur = this.rooms.get(this.current);
      if (!id || !cur) return;
      const dir = Object.keys(cur.exits).find((d) => cur.exits[d] === id);
      if (dir) this.cb.onClickRoom?.(dir);
    });
    const loop = (t) => { this.draw(t / 1000); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  reset() { this.rooms.clear(); this.taken.clear(); this.current = null; }

  nameOf(id) { const r = this.rooms.get(id); return r && r.visited ? r.name : null; }

  place(id, x, y) {
    let k = 0;
    const tries = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1], [2, 0], [0, 2], [-2, 0], [0, -2]];
    while (this.taken.has(`${x + tries[k][0]},${y + tries[k][1]}`) && k < tries.length - 1) k++;
    const p = [x + tries[k][0], y + tries[k][1]];
    this.taken.set(`${p[0]},${p[1]}`, id);
    return p;
  }

  // visit records a LOOK: room data plus the room we came from and the direction.
  visit(room, fromId, dir) {
    let r = this.rooms.get(room.id);
    if (!r) {
      const from = fromId && this.rooms.get(fromId);
      const v = VEC[(dir || "").toLowerCase()] || [1, 0];
      let pos;
      if (from) pos = this.place(room.id, from.x + v[0], from.y + v[1]);
      else if (!this.rooms.size) pos = this.place(room.id, 0, 0);
      else {
        const maxX = Math.max(...[...this.rooms.values()].map((q) => q.x));
        pos = this.place(room.id, maxX + 2, 0);
      }
      r = { id: room.id, name: room.id, x: pos[0], y: pos[1], visited: false, theme: "town", exits: {} };
      this.rooms.set(room.id, r);
    }
    r.name = room.name || room.id;
    r.visited = true;
    r.theme = roomTheme(room);
    r.exits = { ...(room.exits || {}) };
    for (const [d, target] of Object.entries(r.exits)) {
      if (this.rooms.has(target)) continue;
      const v = VEC[d.toLowerCase()] || [1, 0];
      const pos = this.place(target, r.x + v[0], r.y + v[1]);
      this.rooms.set(target, { id: target, name: target, x: pos[0], y: pos[1], visited: false, theme: "town", exits: {} });
    }
    this.current = room.id;
  }

  pick(ev) {
    const rect = this.canvas.getBoundingClientRect();
    const mx = (ev.clientX - rect.left) * (this.canvas.width / rect.width);
    const my = (ev.clientY - rect.top) * (this.canvas.height / rect.height);
    for (const r of this.rooms.values()) {
      const [x, y] = this.toScreen(r);
      if (Math.abs(mx - x) < 12 && Math.abs(my - y) < 12) return r.id;
    }
    return null;
  }

  toScreen(r) {
    const S = 34;
    return [this.canvas.width / 2 + (r.x - this.cam[0]) * S, this.canvas.height / 2 + (r.y - this.cam[1]) * S];
  }

  draw(t) {
    const ctx = this.ctx;
    const Wm = this.canvas.width, Hm = this.canvas.height;
    ctx.clearRect(0, 0, Wm, Hm);
    ctx.fillStyle = "#120f1f";
    ctx.fillRect(0, 0, Wm, Hm);
    // faint grid
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    for (let gx = 0; gx < Wm; gx += 17) ctx.fillRect(gx, 0, 1, Hm);
    for (let gy = 0; gy < Hm; gy += 17) ctx.fillRect(0, gy, Wm, 1);
    const cur = this.rooms.get(this.current);
    if (!cur) return;
    this.cam[0] += (cur.x - this.cam[0]) * 0.15;
    this.cam[1] += (cur.y - this.cam[1]) * 0.15;

    ctx.lineWidth = 3;
    for (const r of this.rooms.values()) {
      if (!r.visited) continue;
      const [x1, y1] = this.toScreen(r);
      for (const target of Object.values(r.exits)) {
        const q = this.rooms.get(target);
        if (!q) continue;
        const [x2, y2] = this.toScreen(q);
        ctx.strokeStyle = q.visited ? "#6b6386" : "#3a3450";
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
    ctx.font = "bold 10px ui-monospace, monospace";
    ctx.textAlign = "center";
    for (const r of this.rooms.values()) {
      const [x, y] = this.toScreen(r);
      const isCur = r.id === this.current;
      const isNear = Object.values(cur.exits).includes(r.id);
      ctx.fillStyle = "#1b1424";
      ctx.fillRect(x - 12, y - 12, 24, 24);
      ctx.fillStyle = r.visited ? themeColor(r.theme) : "#2a2540";
      ctx.fillRect(x - 10, y - 10, 20, 20);
      if (!r.visited) {
        ctx.fillStyle = isNear ? "#f4c542" : "#6b6386";
        ctx.fillText("?", x, y + 4);
      }
      if (isCur) {
        const a = 0.6 + 0.4 * Math.sin(t * 4);
        ctx.strokeStyle = `rgba(244,197,66,${a})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 13, y - 13, 26, 26);
        const look = this.cb.getLook?.();
        if (look) drawSprite(ctx, look, x - 8, y - 9, 16);
      } else if (this.hover === r.id && isNear) {
        ctx.strokeStyle = "#f4c542";
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 13, y - 13, 26, 26);
      }
    }
    const label = this.rooms.get(this.hover) || cur;
    const text = label.visited ? label.name : "unexplored";
    ctx.fillStyle = "rgba(15,12,26,0.85)";
    const w = ctx.measureText(text).width + 10;
    ctx.fillRect(Wm / 2 - w / 2, Hm - 18, w, 15);
    ctx.fillStyle = "#f4c542";
    ctx.fillText(text, Wm / 2, Hm - 7);
    ctx.textAlign = "left";
  }
}
