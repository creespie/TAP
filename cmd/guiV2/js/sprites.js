// sprites.js — 16x16 pixel art drawn from text maps.
//
// Each map is 16 strings of 16 characters; every character is a palette key
// and "." is transparent. The protocol only gives ids (npc.goblin_red,
// item.herbs), so the look of NPCs and items is guessed from keywords in the
// id: an unknown world still gets sensible sprites.

const O = "#1b1424"; // outline colour shared by every sprite

// ---------- maps ----------

const HUMAN = [
  "................",
  ".....oooooo.....",
  "....ohhhhhho....",
  "...ohhhhhhhho...",
  "...ohssssssho...",
  "...ossessesso...",
  "...osssssssso...",
  "....oossssoo....",
  "...ottttttTTo...",
  "..osttttttTTso..",
  "..osaaaaaaaaso..",
  "...ottttttTTo...",
  "....oppppppo....",
  "....opp..ppo....",
  "....obb..bbo....",
  "....ooo..ooo....",
];

const GOBLIN = [
  "................",
  "................",
  "................",
  ".....oooooo.....",
  ".o..ogggggGo..o.",
  ".ogoggrggrgGogo.",
  "..oggggggggGgo..",
  "...ogwgwgwgGo...",
  "....oggggggo....",
  "...oggggggGGo...",
  "..oggggggggGgo..",
  "...ollllllLLo...",
  "....ogg..ggo....",
  "....ogg..ggo....",
  "...oGGo..oGGo...",
  "...ooo....ooo...",
];

const SLIME = [
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "......oooo......",
  "....oggggggo....",
  "...oghhgggggo...",
  "..oggeggggeggo..",
  "..ogggggggggGo..",
  "..oGGGGGGGGGGo..",
  "...oooooooooo...",
];

const BEAST = [
  "................",
  "................",
  "................",
  "................",
  "..o.o...........",
  ".ofofo..........",
  ".offfooooooooo..",
  "offeffffffffffo.",
  "offfffffffffffoo",
  "nofffFFFFFffffo.",
  ".offFFFFFFFfffo.",
  "..offo....offo..",
  "..ofo.....ofo...",
  "..oo......oo....",
  "................",
  "................",
];

const SPIDER = [
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "......oooo......",
  ".o..oSSSSSSo..o.",
  "o.ooSSeSSeSSoo.o",
  ".o.oSSSSSSSSo.o.",
  "o.o.oSSSSSSo.o.o",
  ".o..o.oooo.o..o.",
  "o..o......o..o..",
  "................",
  "................",
];

const BAT = [
  "................",
  "................",
  "................",
  "................",
  "................",
  "................",
  "o......oo......o",
  "oo....obbo....oo",
  "obo..obbbbo..obo",
  "obboobebbebooobo",
  "obbbbbbbbbbbbbbo",
  ".obbo.obbo.obbo.",
  "..oo...oo...oo..",
  "................",
  "................",
  "................",
];

// hat overlays: drawn on top of HUMAN, "." keeps the pixel below
const HATS = {
  wizard: [
    "........wo......",
    ".......wwwo.....",
    "......wwwwwo....",
    "..oWWWWWWWWWWo..",
  ],
  helm: [
    ".......xx.......",
    ".....oooooo.....",
    "....owwwwwwo....",
    "...owwwwwwwwo...",
    "...owWWWWWWwo...",
    "...owsesseswo...",
  ],
  chef: [
    "....owwwwwwo....",
    "...owwwwwwwwo...",
    "....owwwwwwo....",
    "....oWWWWWWo....",
  ],
  feather: [
    "...........x....",
    ".....oooooox....",
    "....owwwwwwox...",
    "...oWWWWWWWWo...",
  ],
  halo: [
    ".....xxxxxx.....",
  ],
  crown: [
    ".....x.xx.x.....",
    ".....oxxxxo.....",
  ],
  straw: [
    "................",
    ".....oooooo.....",
    "....owwwwwwo....",
    "..oWWWWWWWWWWo..",
  ],
};

const ICONS = {
  sword: [
    "............ooo.",
    "...........owWo.",
    "..........owWo..",
    ".........owWo...",
    "........owWo....",
    ".......owWo.....",
    "..oo..owWo......",
    "..oyoowWo.......",
    "...oyyWo........",
    "....oyyo........",
    "...obooyo.......",
    "..obbo.oyo......",
    ".obbo...oo......",
    ".ooo............",
    "................",
    "................",
  ],
  dagger: [
    "................",
    "................",
    "................",
    "................",
    "...........ooo..",
    "..........owWo..",
    ".........owWo...",
    "........owWo....",
    "...oo..owWo.....",
    "...oyoowWo......",
    "....oyyWo.......",
    "...obooyo.......",
    "..obo..oo.......",
    "..oo............",
    "................",
    "................",
  ],
  herbs: [
    "................",
    "................",
    "......o..o......",
    ".....ogoogo.....",
    "..o..oggGgo..o..",
    ".ogo.ogGgo..ogo.",
    ".ogGoogGgo.oGgo.",
    "..ogGogGgooGgo..",
    "...oggGgggGgo...",
    "....oogGggoo....",
    ".....orrrro.....",
    "......oGgo......",
    "......oGgo......",
    "......oGgo......",
    ".......oo.......",
    "................",
  ],
  bread: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "....oooooooo....",
    "..ooyyyyyyyyoo..",
    ".oyyYyyYyyYyyyo.",
    ".oyyyYyyYyyYyyo.",
    ".oyyyyyyyyyyyyo.",
    ".obbbbbbbbbbbbo.",
    "..oobbbbbbbboo..",
    "....oooooooo....",
    "................",
    "................",
  ],
  ring: [
    "................",
    "................",
    "................",
    "................",
    "......oxxo......",
    ".....oxXXxo.....",
    "......oxxo......",
    ".....oyooyo.....",
    "....oyo..oyo....",
    "...oyo....oyo...",
    "...oyo....oyo...",
    "...oyo....oyo...",
    "....oyo..oYo....",
    ".....oyyYYo.....",
    "......oooo......",
    "................",
  ],
  boots: [
    "................",
    "................",
    ".....ooooo......",
    ".....obbbo......",
    ".....oBBBo......",
    ".....obbbo......",
    ".....obbbo......",
    ".....obbbo......",
    ".....obbbo......",
    ".....obbbbooo...",
    ".....obbbbbbbo..",
    ".....obbbbbbbbo.",
    ".....oDDDDDDDDo.",
    ".....oooooooooo.",
    "................",
    "................",
  ],
  cap: [
    "................",
    "................",
    "................",
    "................",
    "................",
    ".....oooooo.....",
    "....obbbbbbo....",
    "...obbBbbbbbo...",
    "...obBbbbbbbo...",
    "..obbbbbbbbbbo..",
    "..oDDDDDDDDDDo..",
    ".oDDDDDDDDDDDDo.",
    ".oooooooooooooo.",
    "................",
    "................",
    "................",
  ],
  armor: [
    "................",
    "................",
    "...ooo....ooo...",
    "..obbbo..obbbo..",
    ".obbbbboobbbbbo.",
    ".obBbbbbbbbbBbo.",
    ".oooobbbbbboooo.",
    "....obbBBbbo....",
    "....obbBBbbo....",
    "....obbbbbbo....",
    "....oDDDDDDo....",
    "....obbbbbbo....",
    "....oooooooo....",
    "................",
    "................",
    "................",
  ],
  potion: [
    "................",
    "................",
    "......oooo......",
    "......oCCo......",
    "......oooo......",
    ".......oWo......",
    ".....ooWWoo.....",
    "....oWWWWWWo....",
    "...oWrrrrrrWo...",
    "...orRrrrrrro...",
    "...orRrrrrrro...",
    "...orrrrrrrro...",
    "....orrrrrro....",
    ".....oooooo.....",
    "................",
    "................",
  ],
  coin: [
    "................",
    "................",
    "................",
    "................",
    ".....oooooo.....",
    "....oyyyyyyo....",
    "...oyyYYYYyyo...",
    "...oyYyyyyYyo...",
    "...oyYyyyyyyo...",
    "...oyYyyyyYyo...",
    "...oyyYYYYyyo...",
    "....oyyyyyyo....",
    ".....oooooo.....",
    "................",
    "................",
    "................",
  ],
  key: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "..oooo..........",
    ".oyyyyo.........",
    ".oyooyoooooooo..",
    ".oyooyyyyyyyyyo.",
    ".oyyyyooooyoyo..",
    "..oooo....ooo...",
    "................",
    "................",
    "................",
    "................",
    "................",
  ],
  book: [
    "................",
    "................",
    "................",
    "...ooooooooo....",
    "...oRRRRRRRRo...",
    "...oRyyyyyyRo...",
    "...oRRRRRRRRo...",
    "...oRRRRRRRRo...",
    "...oRRRyyRRRo...",
    "...oRRRRRRRRo...",
    "...oRRRRRRRRo...",
    "...oRRRRRRRRo...",
    "...owwwwwwwwo...",
    "...oooooooooo...",
    "................",
    "................",
  ],
  mug: [
    "................",
    "................",
    "................",
    "................",
    "....oooooo......",
    "...owwwwwwo.....",
    "...owWwwWwo.....",
    "...oyyyyyyoooo..",
    "...oyYyyyyo..o..",
    "...oyYyyyyo..o..",
    "...oyYyyyyoooo..",
    "...oyyyyyyo.....",
    "...oooooooo.....",
    "................",
    "................",
    "................",
  ],
  gem: [
    "................",
    "................",
    "................",
    "................",
    ".....oooooo.....",
    "....oxxXXxxo....",
    "...oxxXxxXxxo...",
    "...oooooooooo...",
    "....oxXxxXxo....",
    ".....oxXXxo.....",
    "......oxxo......",
    ".......oo.......",
    "................",
    "................",
    "................",
    "................",
  ],
  apple: [
    "................",
    "................",
    "................",
    "........o.......",
    ".......oLLo.....",
    "....ooooooo.....",
    "...orrrrrrrro...",
    "..orRrrrrrrrro..",
    "..orRrrrrrrrro..",
    "..orrrrrrrrrro..",
    "..orrrrrrrrrro..",
    "...orrrrrrrro...",
    "....oooooooo....",
    "................",
    "................",
    "................",
  ],
  fish: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "....ooooo.......",
    "..oossssso...oo.",
    ".osesssssSo.oso.",
    "ossssssssSSosso.",
    ".osssssssSo.oso.",
    "..oossssso...oo.",
    "....ooooo.......",
    "................",
    "................",
    "................",
  ],
  mushroom: [
    "................",
    "................",
    "................",
    ".....oooooo.....",
    "...ooccwcccoo...",
    "..occcccwcccco..",
    ".occwccccccwcco.",
    ".oooooooooooooo.",
    "......oSSo......",
    "......oSSo......",
    ".....oSSSSo.....",
    ".....oooooo.....",
    "................",
    "................",
    "................",
    "................",
  ],
  bone: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "..oo........oo..",
    ".owwo......owwo.",
    ".owwwoooooowwwo.",
    "..owwwwwwwwwwo..",
    ".owwwoooooowwwo.",
    ".owwo......owwo.",
    "..oo........oo..",
    "................",
    "................",
    "................",
    "................",
  ],
  feather: [
    "................",
    "................",
    "...........oo...",
    "..........owwo..",
    ".........owWwo..",
    "........owWwwo..",
    ".......owWwwo...",
    "......owWwwo....",
    ".....owWwwo.....",
    "....owWwo.......",
    "...owWo.........",
    "..oWo...........",
    ".oo.............",
    "................",
    "................",
    "................",
  ],
  torch: [
    "................",
    ".......ff.......",
    "......fFFf......",
    "......fFYFf.....",
    ".....fFYYFf.....",
    "......fFFf......",
    "......oooo......",
    "......obbo......",
    "......obbo......",
    "......obbo......",
    "......obbo......",
    "......obbo......",
    "......obbo......",
    "......obbo......",
    "......oooo......",
    "................",
  ],
  bag: [
    "................",
    "................",
    "................",
    "......oooo......",
    ".....obbbbo.....",
    "......oDDo......",
    ".....obbbbo.....",
    "....obbbbbbo....",
    "...obbBbbbbbo...",
    "..obbBbbbbbbbo..",
    "..obbbbbbbbbbo..",
    "..obbbbbbbbbBo..",
    "...obbbbbbbBo...",
    "....oooooooo....",
    "................",
    "................",
  ],
};

const ICON_PALETTES = {
  sword: { w: "#e6ecf5", W: "#9aa6b8", y: "#f4c542", b: "#7a4a22" },
  dagger: { w: "#e6ecf5", W: "#9aa6b8", y: "#c9a227", b: "#6b3f1d" },
  herbs: { g: "#7ad35f", G: "#3f8f3a", r: "#d64545" },
  bread: { y: "#e8b56a", Y: "#b0742e", b: "#8a5524" },
  ring: { x: "#5fd7ff", X: "#2a8fbf", y: "#f4c542", Y: "#b8901e" },
  boots: { b: "#8a5a35", B: "#5e3a1f", D: "#3a2414" },
  cap: { b: "#a86d3d", B: "#7e4f2a", D: "#5e3a1f" },
  armor: { b: "#a86d3d", B: "#7e4f2a", D: "#5e3a1f" },
  potion: { C: "#a0703a", W: "#cfe8ff", r: "#e5484d", R: "#ff9a9a" },
  coin: { y: "#f4c542", Y: "#b8901e" },
  key: { y: "#f4c542" },
  book: { R: "#8e3b46", y: "#f4c542", w: "#f2ead8" },
  mug: { w: "#fffaf0", W: "#e9dfc8", y: "#d9a441", Y: "#a8792a" },
  gem: { x: "#c77dff", X: "#7b2cbf" },
  bag: { b: "#b98a55", B: "#8a6236", D: "#5e3a1f" },
  apple: { r: "#e5484d", R: "#ff9a9a", L: "#46c46b" },
  fish: { s: "#c9d6e3", S: "#7d93a8", e: "#1b1424" },
  mushroom: { c: "#c0392b", w: "#fff6d5", S: "#efe3c8" },
  bone: { w: "#f2ead8" },
  feather: { w: "#a0703a", W: "#f2ead8" },
  torch: { f: "#e5484d", F: "#f4c542", Y: "#fff6d5", b: "#7a4a22" },
};

// ---------- characters ----------

export const SKINS = ["#f6d1a9", "#e0ac69", "#b97a4b", "#7d4f2f"];

export const CLASSES = {
  knight: { label: "Knight", hat: "helm", pal: { h: "#8a8f98", t: "#2f6fd6", T: "#234f9c", a: "#c9a227", p: "#3b3b55", b: "#5a3a22", w: "#c3cad6", W: "#6b7280", x: "#e5484d" } },
  mage: { label: "Mage", hat: "wizard", pal: { h: "#e8e8e8", t: "#7b3fbf", T: "#57298a", a: "#f4c542", p: "#3b2a55", b: "#2a1d3d", w: "#5b2ea6", W: "#f4c542" } },
  rogue: { label: "Rogue", hat: null, pal: { h: "#2c3a2c", t: "#3a4a3a", T: "#2a352a", a: "#8b5a2b", p: "#232323", b: "#111111" } },
  ranger: { label: "Ranger", hat: null, pal: { h: "#3f7d3a", t: "#5e8c3a", T: "#446a2a", a: "#7a4a1f", p: "#5a4630", b: "#3a2414" } },
  bard: { label: "Bard", hat: "feather", pal: { h: "#7a4a1f", t: "#e67e22", T: "#b85f14", a: "#f4c542", p: "#5a2a2a", b: "#3a1d14", w: "#c0392b", W: "#f4c542", x: "#f5f5f5" } },
  cleric: { label: "Cleric", hat: "halo", pal: { h: "#f4d27a", t: "#f2f2f2", T: "#c9c9d6", a: "#f4c542", p: "#d6d0be", b: "#8a6f44", x: "#ffe066" } },
};

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// heroLook builds the look of a player from a class and a skin tone index.
export function heroLook(cls, skin) {
  const c = CLASSES[cls] || CLASSES.knight;
  return { base: HUMAN, hat: c.hat, pal: { ...c.pal, s: SKINS[skin % SKINS.length] || SKINS[0], e: O } };
}

// playerLook: other players' looks are not part of the protocol, so they are
// derived from their name (always the same for the same name).
export function playerLook(name) {
  const h = hashString(name);
  const keys = Object.keys(CLASSES);
  return heroLook(keys[h % keys.length], (h >>> 8) % SKINS.length);
}

const has = (text, words) => words.some((w) => text.includes(w));

// npcLook guesses an NPC sprite from its id.
export function npcLook(id) {
  const t = id.toLowerCase();
  const h = hashString(t);
  const tint = (colors) => colors[h % colors.length];
  const undead = { h: "#e8e6d9", s: "#e8e6d9", e: "#e5484d", t: "#cfcbb8", T: "#a8a390", a: "#8a8573", p: "#cfcbb8", b: "#a8a390" };
  // creatures
  if (has(t, ["slime", "ooze", "blob", "jelly", "lurker", "mud"])) {
    const g = has(t, ["bog", "lurker", "mud"]) ? "#5e6b3a" : tint(["#4fd16b", "#4fa3d1", "#c04fd1"]);
    return { base: SLIME, pal: { g, G: shade(g, -0.35), h: "#ffffff", e: "#ffdd33" } };
  }
  if (has(t, ["spider"])) return { base: SPIDER, pal: { S: "#3a2a4a", e: "#e5484d" } };
  if (has(t, ["bat", "harpy"])) {
    const b = has(t, ["harpy"]) ? "#8a4fa6" : "#4a3a5a";
    return { base: BAT, pal: { b, e: "#ffdd33" } };
  }
  if (has(t, ["wolf", "rat", "boar", "dog", "fox", "bear", "hound"])) {
    let f = "#8a8f98";
    if (has(t, ["rat"])) f = "#7a6a5a";
    else if (has(t, ["boar", "bear"])) f = "#6b4a2b";
    else if (has(t, ["fox"])) f = "#d0702a";
    return { base: BEAST, pal: { f, F: shade(f, -0.3), e: has(t, ["alpha", "dire"]) ? "#e5484d" : "#ffdd33", n: "#1b1424" } };
  }
  if (has(t, ["golem", "statue", "gargoyle"])) {
    return { base: HUMAN, pal: { h: "#6b6875", s: "#8a8794", e: "#5fd7ff", t: "#77737f", T: "#5a5762", a: "#4a4752", p: "#6b6875", b: "#4a4752" } };
  }
  if (has(t, ["goblin", "orc", "troll", "ogre", "imp", "kobold", "monster", "beast", "demon", "dragon"])) {
    let g = "#6abf4b";
    if (has(t, ["red", "fire", "demon", "dragon"])) g = "#d0543a";
    else if (has(t, ["chief", "king", "boss"])) g = "#3f8f3a";
    else if (has(t, ["blue", "ice", "frost"])) g = "#4a86d0";
    else if (has(t, ["troll", "ogre"])) g = "#6f8a7a";
    else if (has(t, ["orc"])) g = "#7d8f3a";
    else if (has(t, ["scout"])) g = "#9ac04b";
    else if (has(t, ["imp"])) g = "#6b4a8a";
    return { base: GOBLIN, pal: { g, G: shade(g, -0.3), r: "#ffdd33", w: "#fffbe6", l: has(t, ["chief"]) ? "#c9a227" : "#7a4a22", L: "#5a3418" } };
  }
  if (has(t, ["king", "queen", "lord"]) && has(t, ["fallen", "dead", "undead", "lich", "ghost"])) {
    return { base: HUMAN, hat: "crown", pal: { ...undead, t: "#5a2a6a", T: "#3d1d4a", a: "#c9a227", x: "#f4c542" } };
  }
  if (has(t, ["ghost", "herald", "spirit", "phantom", "wraith"])) {
    return { base: HUMAN, pal: { h: "#cfe8ff", s: "#dff0ff", e: "#2a8fbf", t: "#a8cfe8", T: "#7fb0d0", a: "#cfe8ff", p: "#a8cfe8", b: "#7fb0d0" } };
  }
  if (has(t, ["skeleton", "undead", "zombie", "lich", "ghoul", "mummy"])) {
    if (has(t, ["knight", "warrior", "guard"])) return { base: HUMAN, hat: "helm", pal: { ...undead, w: "#8a8f98", W: "#4f5663", x: "#5a2a6a" } };
    if (has(t, ["ghoul", "zombie"])) return { base: HUMAN, pal: { ...undead, s: "#8fae7a", h: "#5a6b4a", t: "#5a5a4a", T: "#44443a" } };
    return { base: HUMAN, pal: undead };
  }
  // people
  const base = { s: tint(SKINS), e: O };
  if (has(t, ["baker", "cook", "chef"])) return { base: HUMAN, hat: "chef", pal: { ...base, h: "#6b4a2b", t: "#f5f0e6", T: "#d8cfbd", a: "#d64545", p: "#5a5a6e", b: "#3a2a1a", w: "#ffffff", W: "#d8d8d8" } };
  if (has(t, ["dwarf"])) return { base: HUMAN, hat: "helm", pal: { ...base, h: "#9a3b1e", t: "#6b4a2b", T: "#4a3220", a: "#c9a227", p: "#3a3a3a", b: "#1f1f1f", w: "#b8c0cc", W: "#6b7280", x: "#c9a227" } };
  if (has(t, ["smith", "forge", "miner"])) return { base: HUMAN, pal: { ...base, h: "#1f1f1f", t: "#6b4a2b", T: "#4a3220", a: "#2b2b2b", p: "#3a3a3a", b: "#1f1f1f" } };
  if (has(t, ["guard", "soldier", "knight", "captain", "warden", "sentry"])) return { base: HUMAN, hat: "helm", pal: { ...base, h: "#555", t: "#b03030", T: "#802020", a: "#c9a227", p: "#3b3b55", b: "#3a2414", w: "#c3cad6", W: "#6b7280", x: "#f4c542" } };
  if (has(t, ["merchant", "trader", "shop", "vendor", "seller"])) return { base: HUMAN, hat: "feather", pal: { ...base, h: "#3a2a1a", t: "#7b3fbf", T: "#57298a", a: "#f4c542", p: "#3b2a55", b: "#2a1d3d", w: "#2a7d6b", W: "#f4c542", x: "#f4c542" } };
  if (has(t, ["crier", "herald", "bard", "minstrel"])) return { base: HUMAN, hat: "feather", pal: { ...base, h: "#6b4a2b", t: "#c0392b", T: "#8a2a1f", a: "#f4c542", p: "#3b2a55", b: "#2a1d14", w: "#1d3a7a", W: "#f4c542", x: "#ffffff" } };
  if (has(t, ["priest", "cleric", "monk", "healer", "nun", "elder", "sage"])) return { base: HUMAN, hat: "halo", pal: { ...base, h: "#dddddd", t: "#f2f2f2", T: "#c9c9d6", a: "#f4c542", p: "#d6d0be", b: "#8a6f44", x: "#ffe066" } };
  if (has(t, ["witch"])) return { base: HUMAN, hat: "wizard", pal: { ...base, s: "#b8d0a0", h: "#2a2a2a", t: "#3a2a4a", T: "#2a1d3a", a: "#7b3fbf", p: "#2a1d3a", b: "#1b1424", w: "#2a2a2a", W: "#7b3fbf" } };
  if (has(t, ["alchemist"])) return { base: HUMAN, hat: "wizard", pal: { ...base, h: "#dddddd", t: "#2a7d4a", T: "#1d5a35", a: "#f4c542", p: "#1d3a2a", b: "#14241d", w: "#2a7d4a", W: "#f4c542" } };
  if (has(t, ["wizard", "mage", "sorcer", "warlock"])) return { base: HUMAN, hat: "wizard", pal: { ...base, h: "#cccccc", t: "#2a4fa6", T: "#1d3a7a", a: "#f4c542", p: "#1d2a55", b: "#141d3d", w: "#2a4fa6", W: "#f4c542" } };
  if (has(t, ["farmer", "miller", "fisher", "peasant"])) {
    const tt = has(t, ["fisher"]) ? "#3a6aa6" : has(t, ["miller"]) ? "#d8cfbd" : "#6b8f3d";
    return { base: HUMAN, hat: "straw", pal: { ...base, h: "#6b4a2b", t: tt, T: shade(tt, -0.25), a: "#7a4a22", p: "#4a3a2a", b: "#2a1d14", w: "#e8c56a", W: "#b8902e" } };
  }
  if (has(t, ["hunter", "ranger", "archer", "scout"])) return { base: HUMAN, pal: { ...base, h: "#3f7d3a", t: "#5e8c3a", T: "#446a2a", a: "#7a4a22", p: "#5a4630", b: "#3a2414" } };
  if (has(t, ["innkeeper", "barkeep", "tavern", "drunk"])) {
    const tt = has(t, ["drunk"]) ? "#8a6a4a" : "#2a7d6b";
    return { base: HUMAN, pal: { ...base, h: has(t, ["drunk"]) ? "#9a9a9a" : "#3a2a1a", t: tt, T: shade(tt, -0.25), a: "#f2ead8", p: "#4a4a5e", b: "#2a1d14" } };
  }
  // anyone else: a villager in random colours
  const t1 = tint(["#3d8f6b", "#a65e2e", "#4a6fa6", "#8f3d5e", "#6b8f3d", "#8a7a3a"]);
  return { base: HUMAN, pal: { ...base, h: tint(["#3a2a1a", "#6b4a2b", "#c9a227", "#1f1f1f", "#9a3b1e"]), t: t1, T: shade(t1, -0.25), a: "#5e3a1f", p: "#4a4a5e", b: "#2a1d14" } };
}

// itemKind guesses which icon fits an item.
export function itemKind(id) {
  const t = id.toLowerCase();
  const rules = [
    ["potion", ["potion", "elixir", "flask", "vial", "tonic"]],
    ["mushroom", ["mushroom", "glowcap", "toadstool", "fungus"]],
    ["dagger", ["dagger", "knife", "dirk"]],
    ["sword", ["sword", "blade", "sabre", "saber", "katana", "axe", "mace", "spear", "club", "weapon", "bow", "staff", "hammer"]],
    ["herbs", ["herb", "flower", "plant", "leaf", "root", "weed", "wheat", "grain"]],
    ["apple", ["apple", "fruit", "berry"]],
    ["fish", ["fish", "trout", "salmon", "carp"]],
    ["bread", ["bread", "loaf", "cake", "food", "meat", "cheese", "pie", "ration"]],
    ["ring", ["ring", "amulet", "necklace", "pendant", "charm"]],
    ["boots", ["boot", "shoe", "sandal", "greave"]],
    ["cap", ["cap", "helmet", "helm", "hat", "hood", "crown"]],
    ["armor", ["armor", "armour", "chest", "plate", "mail", "tunic", "robe", "shield", "cloak", "vest"]],
    ["coin", ["coin", "gold", "money"]],
    ["key", ["key"]],
    ["book", ["book", "scroll", "map", "letter", "note", "tome", "page"]],
    ["mug", ["ale", "beer", "mug", "drink", "wine", "milk", "mead", "water"]],
    ["torch", ["torch", "candle", "lantern", "lamp"]],
    ["bone", ["bone", "fang", "tooth", "skull", "claw", "horn"]],
    ["feather", ["feather", "quill"]],
    ["gem", ["gem", "crystal", "ore", "diamond", "ruby", "emerald", "sapphire", "stone", "shard", "totem", "idol", "pearl"]],
  ];
  for (const [kind, words] of rules) if (has(t, words)) return kind;
  return "bag";
}

export function itemLook(id) {
  const kind = itemKind(id);
  const t = id.toLowerCase();
  const pal = { ...ICON_PALETTES[kind] };
  if ((kind === "sword" || kind === "dagger") && has(t, ["rust", "old", "broken"])) { pal.w = "#c98a5a"; pal.W = "#8a5a35"; }
  if ((kind === "sword" || kind === "dagger") && has(t, ["gold"])) { pal.w = "#ffe680"; pal.W = "#c9a227"; }
  if ((kind === "cap" || kind === "armor") && has(t, ["iron", "steel", "helm", "plate", "mail", "knight"])) { pal.b = "#b8c0cc"; pal.B = "#7d8696"; pal.D = "#4f5663"; }
  if (kind === "potion" && has(t, ["mana", "blue"])) { pal.r = "#3b82f6"; pal.R = "#9cc2ff"; }
  if (kind === "potion" && has(t, ["poison", "green"])) { pal.r = "#3fbf3f"; pal.R = "#a3f0a3"; }
  if (kind === "gem" && has(t, ["ruby", "red"])) { pal.x = "#ff5a6e"; pal.X = "#b0182e"; }
  if (kind === "gem" && has(t, ["emerald", "green"])) { pal.x = "#5aff9a"; pal.X = "#14904a"; }
  if (kind === "gem" && has(t, ["ore", "stone"]) && !has(t, ["gem"])) { pal.x = "#a0a0a8"; pal.X = "#5e5e66"; }
  if (kind === "gem" && has(t, ["totem", "idol"])) { pal.x = "#c98a5a"; pal.X = "#7a4a22"; }
  if ((kind === "sword" || kind === "dagger") && has(t, ["silver", "steel"])) { pal.w = "#ffffff"; pal.W = "#b8c0cc"; }
  if (kind === "sword" && has(t, ["rune", "magic", "king"])) { pal.w = "#9cf0ff"; pal.W = "#4fa3d1"; pal.y = "#c77dff"; }
  if (kind === "sword" && has(t, ["blessed", "holy"])) { pal.w = "#fff6d5"; pal.W = "#e8c56a"; }
  if (kind === "ring" && has(t, ["pearl"])) { pal.x = "#ffffff"; pal.X = "#c9c9d6"; }
  if (kind === "ring" && has(t, ["silver"])) { pal.y = "#dfe6f0"; pal.Y = "#9aa6b8"; pal.x = "#5fd7ff"; }
  if (kind === "ring" && has(t, ["king", "royal"])) { pal.x = "#e5484d"; pal.X = "#8a1a1f"; }
  if (kind === "herbs" && has(t, ["wheat", "grain"])) { pal.g = "#f4d27a"; pal.G = "#c9a227"; pal.r = "#8a6a2a"; }
  if (kind === "mushroom" && has(t, ["glow"])) { pal.c = "#4fd1c5"; pal.w = "#e8fffb"; }
  if (kind === "torch" && has(t, ["candle"])) { pal.b = "#f2ead8"; }
  if (kind === "bone" && has(t, ["fang", "tooth", "claw"])) { pal.w = "#fffbe6"; }
  if (kind === "boots" && has(t, ["shadow"])) { pal.b = "#3a2a4a"; pal.B = "#2a1d3a"; pal.D = "#1b1424"; }
  if (kind === "boots" && has(t, ["swift"])) { pal.b = "#4a86d0"; pal.B = "#2a5a9a"; pal.D = "#1d3a6a"; }
  if (kind === "armor" && has(t, ["dwarven", "plate"])) { pal.b = "#c9a227"; pal.B = "#8a6a10"; pal.D = "#5e4a0a"; }
  if (kind === "bread" && has(t, ["cheese"])) { pal.y = "#f4d27a"; pal.Y = "#c9a227"; pal.b = "#e8b54a"; }
  if (kind === "bread" && has(t, ["honey", "cake"])) { pal.y = "#f7c97a"; pal.Y = "#d9902e"; pal.b = "#f2ead8"; }
  return { base: ICONS[kind], pal };
}

// ---------- drawing ----------

const cache = new Map();

// spriteCanvas renders a look once into a 16x16 canvas and caches it.
export function spriteCanvas(look) {
  const key = JSON.stringify([look.base[5], look.base[12], look.hat || "", look.pal]);
  let c = cache.get(key);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext("2d");
  const pal = { o: O, ...look.pal };
  const paint = (rows, offset = 0) => {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch === "." || ch === " ") continue;
        ctx.fillStyle = pal[ch] || "#ff00ff";
        ctx.fillRect(x, y + offset, 1, 1);
      }
    });
  };
  paint(look.base);
  if (look.hat && HATS[look.hat]) paint(HATS[look.hat]);
  cache.set(key, c);
  return c;
}

// drawSprite draws a look at (x, y) with the given size, pixel-crisp.
export function drawSprite(ctx, look, x, y, size, flip = false) {
  const prev = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  if (flip) {
    ctx.save();
    ctx.translate(x + size, y);
    ctx.scale(-1, 1);
    ctx.drawImage(spriteCanvas(look), 0, 0, size, size);
    ctx.restore();
  } else {
    ctx.drawImage(spriteCanvas(look), x, y, size, size);
  }
  ctx.imageSmoothingEnabled = prev;
}

// spriteElement returns a new <canvas> showing a look, for the HTML panels.
export function spriteElement(look, size = 32) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  c.className = "sprite";
  drawSprite(c.getContext("2d"), look, 0, 0, size);
  return c;
}

// ---------- names and colours ----------

// prettyName turns "item.leather_cap" into "Leather Cap".
export function prettyName(id) {
  const s = String(id);
  const noPrefix = s.includes(".") ? s.slice(s.indexOf(".") + 1) : s;
  return noPrefix
    .split(/[_\-.\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ") || s;
}

export function nameColor(name) {
  const h = hashString(name) % 360;
  return `hsl(${h} 70% 68%)`;
}

export function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + (amount < 0 ? v * amount : (255 - v) * amount))));
  const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
  return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}
