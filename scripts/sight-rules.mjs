/**
 * Who sees nothing on a scene, and why: plain functions over plain data, so the rules are tested without Foundry.
 * sight-watch.mjs collects the data (documents on the GM's side, one small report per player).
 *
 * What Foundry does, measured on 13.351 and 14.371: with token vision on, a player without a token that sees gets a
 * black map. Global light and fog of war change nothing about that. A token that sees, but without any light, shows
 * only itself.
 */

/** Milliseconds a problem has to last before the GM hears about it: often the GM is just placing the tokens. */
export const GRACE_MS = 10_000;

/** From this darkness level on a scene counts as dark on purpose, light is offered but not suggested. */
export const NIGHT = 0.5;

/** Points of the ring that have to be in line of sight before "none of them visible" means darkness. */
export const MIN_LINE_OF_SIGHT = 4;

/** Causes the player cannot see anything for, in contrast to "dark" (only the own token) and "fine". */
export const BLACK = new Set(["noToken", "noRight", "sightOff", "hidden", "otherLevel", "noCharacter"]);

/** Actor types that are player characters in the usual systems. */
const CHARACTER_TYPES = /^(?:character|pc|player|hero|charakter|held)/i;

/**
 * @typedef {object} SightToken
 * @property {string} id
 * @property {string} name
 * @property {string|null} actorId
 * @property {boolean} sight       Is vision switched on?
 * @property {number} range        Sight range without light, in scene units (Infinity for unlimited)
 * @property {boolean} hidden
 * @property {number} glow         Radius of the token's own light
 * @property {boolean} blind       Has the condition "blind"
 * @property {string|null} [level] The level it stands on (Foundry 14, scenes with several levels)
 *
 * @typedef {object} SightPlayer
 * @property {string} id
 * @property {string} name
 * @property {string} color
 * @property {string[]} observed   Ids of the tokens the player may look through (observer rights)
 * @property {{id: string, name: string, dark: boolean}[]} characters   Characters that could be placed
 * @property {string|null} [level]  The level the player looks at (Foundry 14, scenes with several levels)
 * @property {object|null} report  The last report of the player's own client, null when there is none
 *
 * @typedef {object} SightFacts
 * @property {boolean} vision      Token vision of the scene
 * @property {number} darkness
 * @property {{enabled: boolean, min: number, max: number}} global   Global light with its darkness range
 * @property {boolean} [fixedLight]   The game system sets that range by itself, only the darkness level can change
 * @property {boolean} [locked]       The darkness level is locked
 * @property {number} lights       Lights that shine right now
 * @property {number} visionLights Lights that shine and give sight
 * @property {number} walls
 * @property {boolean} [revealed]  A module reveals maps on purpose, by writing into what players explored
 * @property {number} strangers    Visible tokens without a player as owner
 * @property {SightToken[]} tokens
 * @property {SightPlayer[]} players
 */

/**
 * The characters of a player that could be placed: the assigned one, otherwise the owned ones, player characters
 * first (nobody wants the pet or the shared cart placed instead of the hero).
 * @param {{id: string, type: string}|null} assigned
 * @param {{id: string, type: string}[]} owned
 * @returns {object[]}
 */
export function pickCharacters(assigned, owned) {
  if ( assigned ) return [assigned];
  const heroes = owned.filter(a => CHARACTER_TYPES.test(a.type ?? ""));
  return heroes.length ? heroes : owned;
}

/**
 * Does the global light reach the scene at its darkness level?
 * @param {SightFacts} facts
 * @returns {boolean}
 */
export function globalLightWorks(facts) {
  return facts.global.enabled && (facts.darkness >= facts.global.min) && (facts.darkness <= facts.global.max);
}

/**
 * Is there any light a token could see by?
 * @param {SightFacts} facts
 * @returns {boolean}
 */
export function isLit(facts) {
  return globalLightWorks(facts) || (facts.lights > 0);
}

/**
 * The changes that light a scene: switch the global light on, and widen its darkness range when the scene is
 * outside of it. Where the game system sets the range, the scene gets brighter instead.
 * @param {SightFacts} facts
 * @returns {Record<string, *>}   Flat update keys
 */
export function planLight(facts) {
  const changes = {};
  const {min, max} = facts.global;
  if ( facts.fixedLight ) {
    const level = Math.min(Math.max(facts.darkness, min), max);
    return (facts.locked || (level === facts.darkness)) ? changes : {"environment.darknessLevel": level};
  }
  if ( !facts.global.enabled ) changes["environment.globalLight.enabled"] = true;
  if ( facts.darkness > max ) changes["environment.globalLight.darkness.max"] = 1;
  if ( facts.darkness < min ) changes["environment.globalLight.darkness.min"] = 0;
  return changes;
}

/**
 * What a report of a player's client says about light: the client asked Foundry for points in rings around each of
 * its tokens that see. A token walled in closely has too few points in line of sight to tell.
 * @param {object|null} report
 * @returns {"seen"|"dark"|"unknown"}
 */
export function readLight(report) {
  if ( !report?.sources ) return "unknown";
  if ( report.seen > 0 ) return "seen";
  return (report.line >= MIN_LINE_OF_SIGHT) ? "dark" : "unknown";
}

/**
 * Why a player sees nothing.
 * @param {SightFacts} facts
 * @param {SightPlayer} player
 * @returns {{cause: string, tokenIds: string[], explored: boolean, confirmed: boolean}}
 *   cause: "fine", "blind" (a condition of the game), "dark", "noToken", "noRight", "sightOff", "hidden",
 *   "otherLevel" or "noCharacter". confirmed: the player's own client says so, not only the documents.
 */
export function diagnosePlayer(facts, player) {
  const report = player.report;
  const result = (cause, tokens=[], confirmed=false) => ({cause, tokenIds: tokens.map(x => x.id),
    explored: !!report?.explored, confirmed});
  if ( !facts.vision ) return result("fine", [], report?.vision === false);

  const observed = new Set(player.observed);
  const mine = facts.tokens.filter(x => observed.has(x.id));
  const eyes = mine.filter(x => x.sight && !x.hidden);
  // Foundry shows only what the tokens on the viewed level see, and the view does not follow a token that is new there
  const seeing = eyes.filter(x => !player.level || !x.level || (x.level === player.level));

  // The client knows best: a module may lend the player the eyes of other tokens
  if ( seeing.length || (report?.vision && report.sources) ) {
    if ( report?.blind || (seeing.length && seeing.every(x => x.blind)) ) return result("blind", seeing);
    const light = readLight(report);
    if ( light === "dark" ) return result("dark", seeing, true);
    if ( light === "seen" ) return result("fine", seeing, true);
    const own = seeing.some(x => (x.range > 0) || (x.glow > 0));
    // Without a report the documents have to do. With one, a walled in token is nothing to worry about.
    if ( !report && !isLit(facts) && !own ) return result("dark", seeing);
    return result("fine", seeing);
  }

  if ( eyes.length ) return result("otherLevel", eyes);

  const characters = new Set(player.characters.map(c => c.id));
  const heroes = facts.tokens.filter(x => characters.has(x.actorId));
  const visible = heroes.filter(x => observed.has(x.id));
  if ( heroes.length && !visible.length ) return result("noRight", heroes);
  // A hero on the map comes first, then the hero that is missing, then any other token the player may look through
  const candidates = visible.length ? visible : (player.characters.length ? [] : mine);
  const off = candidates.filter(x => !x.hidden);
  if ( off.length ) return result("sightOff", off);
  if ( candidates.length ) return result("hidden", candidates);
  if ( player.characters.length ) return result("noToken");
  return result("noCharacter");
}

/**
 * The state of a scene for everyone who looks at it.
 * @param {SightFacts} facts
 * @returns {object}
 */
export function diagnoseSight(facts) {
  const rows = facts.players.map(player => ({id: player.id, name: player.name, color: player.color,
    characters: player.characters, ...diagnosePlayer(facts, player)}));
  const black = rows.filter(r => BLACK.has(r.cause) && !(facts.revealed && r.explored));
  // Someone who only watches is no alarm while the others see the map
  const stuck = black.filter(r => r.cause !== "noCharacter");
  const nobody = black.length > 0 && (black.length === rows.length);
  const dark = rows.filter(r => r.cause === "dark");
  // Lights that give sight show their area without any token: not black, and often on purpose
  const partly = facts.visionLights > 0;
  const missing = rows.filter(r => (r.cause === "noToken") && r.characters.length);
  const lit = isLit(facts);
  return {
    rows,
    black,
    dark,
    partly,
    alarm: !partly && ((stuck.length > 0) || nobody),
    alarmed: (stuck.length || !nobody) ? stuck : black,
    missing,
    lit,
    canLight: Object.keys(planLight(facts)).length > 0,
    // A picture or an overland map: nothing on it that needs token vision
    picture: !facts.walls && !facts.lights,
    strangers: facts.strangers,
    // Suggest light where it was forgotten, only offer it where the night may be wanted
    suggestLight: !lit && (facts.darkness < NIGHT) && missing.some(r => r.characters.some(c => c.dark))
  };
}

/**
 * Follow how long each player has a problem.
 * @param {Map<string, number>} since    Start by key, changed in place
 * @param {string[]} keys                The keys with a problem right now
 * @param {number} now
 * @param {(key: string) => boolean} [mine]   Which of the known keys this check speaks for
 * @returns {string[]}                   Keys whose problem lasts longer than the grace time
 */
export function track(since, keys, now, mine=() => true) {
  const current = new Set(keys);
  for ( const key of [...since.keys()] ) if ( mine(key) && !current.has(key) ) since.delete(key);
  for ( const key of keys ) if ( !since.has(key) ) since.set(key, now);
  return keys.filter(key => (now - since.get(key)) >= GRACE_MS);
}

/**
 * Which character of which player to place, each character once.
 * @param {{id: string, characters: {id: string}[]}[]} rows
 * @param {Map<string, string>} [picks]   The GM's choice by player
 * @returns {{userId: string, actorId: string}[]}
 */
export function planPlaces(rows, picks=new Map()) {
  const taken = new Set();
  const out = [];
  for ( const row of rows ) {
    const wished = picks.get(row.id);
    const actorId = row.characters.some(c => c.id === wished) ? wished : row.characters[0]?.id;
    if ( !actorId || taken.has(actorId) ) continue;
    taken.add(actorId);
    out.push({userId: row.id, actorId});
  }
  return out;
}

/**
 * Do two boxes cover each other by more than a sliver? Hexagons next to each other overlap a little as boxes.
 * @param {{x: number, y: number, width: number, height: number}} a
 * @param {{x: number, y: number, width: number, height: number}} b
 * @param {number} slack   Pixels that do not count
 * @returns {boolean}
 */
function covers(a, b, slack) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return (w > slack) && (h > slack);
}

/**
 * Places for a group of tokens around a point: next to each other, inside the scene, on free spaces, and not behind
 * a wall. When there is no such place the rules give way one by one, so every token gets one.
 * @param {{x: number, y: number}} center
 * @param {{width: number, height: number}[]} sizes   In pixels
 * @param {object} options
 * @param {{x: number, y: number}} options.step       Size of a grid space
 * @param {{x: number, y: number, width: number, height: number}} options.rect   The scene without its padding
 * @param {object[]} [options.occupied]               Boxes of tokens that already stand there
 * @param {(box: object, index: number) => {x: number, y: number}} [options.snap]   index: position in sizes
 * @param {(from: object, to: object) => boolean} [options.blocked]   Is a wall between two points?
 * @returns {{x: number, y: number, width: number, height: number}[]}   Top left corners, in the order of sizes
 */
export function arrangeAround(center, sizes, {step, rect, occupied=[], snap=box => box, blocked=() => false}) {
  const reach = 6;
  const offsets = [];
  for ( let i = -reach; i <= reach; i++ ) for ( let j = -reach; j <= reach; j++ ) offsets.push({i, j, d: Math.hypot(i, j)});
  offsets.sort((a, b) => (a.d - b.d) || (a.j - b.j) || (a.i - b.i));
  const slack = Math.min(step.x, step.y) * 0.3;
  const placed = [];
  const inside = box => (box.x >= rect.x - slack) && (box.y >= rect.y - slack)
    && (box.x + box.width <= rect.x + rect.width + slack) && (box.y + box.height <= rect.y + rect.height + slack);
  const middle = box => ({x: box.x + (box.width / 2), y: box.y + (box.height / 2)});
  for ( const [index, size] of sizes.entries() ) {
    const boxes = offsets.map(({i, j}) => {
      const raw = {x: center.x + (i * step.x) - (size.width / 2), y: center.y + (j * step.y) - (size.height / 2), ...size};
      const at = snap(raw, index);
      return {x: at.x, y: at.y, width: size.width, height: size.height};
    });
    const apart = box => !placed.some(other => covers(box, other, slack));
    const free = box => !occupied.some(other => covers(box, other, slack));
    const box = boxes.find(b => inside(b) && apart(b) && free(b) && !blocked(center, middle(b)))
      ?? boxes.find(b => inside(b) && apart(b) && free(b))
      ?? boxes.find(b => inside(b) && apart(b))
      ?? boxes.find(apart) ?? boxes[0];
    placed.push(box);
  }
  return placed;
}
