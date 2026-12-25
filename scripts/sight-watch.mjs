/**
 * Players who see nothing. Foundry tells only the player ("There is no Token in this Scene…"), and nobody when a
 * token stands in the dark. Here the GM hears about it: the GM's client reads the documents of every scene players
 * look at, each player's client confirms with one small report what it really sees. When a problem lasts, a window
 * offers the repairs that help against this cause (sight-app.mjs).
 *
 * Only one GM gets the window: the one who activated the scene, otherwise Foundry's active GM. Nothing runs while
 * nothing changes: hooks mark the state as old, a slow timer reads it again.
 */

import {MODULE_ID, locale, setting, t} from "./config.mjs";
import {gmIds, onMessage, sendTo, sendToGMs} from "./net.mjs";
import {finding} from "./rules.mjs";
import {isSightShown, isSightShownFor, openSightWindow} from "./sight-app.mjs";
import {doneSteps} from "./sight-fixes.mjs";
import {diagnoseSight, pickCharacters, track} from "./sight-rules.mjs";

/** The scene flag of "It is meant to be like this". */
export const SIGHT_FLAG = "sightOk";

/** Milliseconds between two looks of the GM's client, and between two checks of a player's client. */
const LOOK_MS = 2000;
const REPORT_MS = 1000;

/** The last report of each player: what their client sees. */
const reports = new Map();

/** Since when a player has a problem on a scene, by "scene:user", for black maps and for the dark. */
const blackSince = new Map();
const darkSince = new Map();

/** Players who already saw something on a scene since it was activated: later darkness is part of the game. */
const sawSomething = new Set();

/** Scenes whose window the GM closed, and scenes whose darkness the GM knows about, until activated again. */
const dismissed = new Set();
const darkTold = new Set();

/** Since when nobody looks at a scene the GM closed the window for. After a while the next visit is a new one. */
const emptySince = new Map();
const EMPTY_MS = 30_000;

/** Who activated a scene, by scene id. */
const activators = new Map();

/** Who wants to hear about changes (the scene tab). */
const listeners = new Set();

let stale = true;
let lastViews = "";
let quick = null;

/* -------------------------------------------- */
/*  A player's client                           */
/* -------------------------------------------- */

/**
 * What this client sees of the viewed scene. Foundry's own visibility test answers for 24 points in rings around
 * each token that sees (one, two and three spaces away). No picture is read back, that would stall the graphics chip.
 * @returns {object|null}
 */
export function readSight() {
  const c = globalThis.canvas;
  if ( !c?.ready || !c.scene ) return null;
  const report = {sceneId: c.scene.id, vision: !!c.scene.tokenVision, sources: 0, blind: false, line: 0, seen: 0, explored: false};
  if ( !report.vision ) return report;
  const active = [...c.effects.visionSources].filter(s => s.active && !s.isPreview);
  report.sources = active.length;
  const own = active.filter(s => s.object?.document?.documentName === "Token");
  report.blind = own.length > 0 && own.every(s => s.isBlinded);
  const size = c.grid.size;
  for ( const source of own.slice(0, 4) ) {
    const token = source.object;
    const center = token.center;
    for ( const ring of [1, 2, 3] ) for ( let i = 0; i < 8; i++ ) {
      const angle = i * Math.PI / 4;
      const distance = (ring * size) + (Math.max(token.w, token.h) / 2) - (size / 2);
      const point = {x: center.x + (Math.cos(angle) * distance), y: center.y + (Math.sin(angle) * distance),
        elevation: token.document.elevation};
      if ( !source.los?.contains(point.x, point.y) || !c.dimensions.sceneRect.contains(point.x, point.y) ) continue;
      report.line++;
      if ( c.visibility.testVisibility(point, {tolerance: 0}) ) report.seen++;
    }
  }
  report.explored = !report.sources && !!c.fog?.exploration?.explored;
  return report;
}

let lastSent = "";
let shared = false;
let checkTimer = null;

/**
 * Tell the GMs what this client sees, when it changed.
 * @param {boolean} [force=false]   Also when nothing changed, for example for a GM who just joined
 */
function reportSight(force=false) {
  if ( game.user.isGM ) return;
  if ( !setting("shareWithGM") ) {
    // The GM must not keep an old report when the player stops sharing
    if ( shared && sendToGMs({type: "sight", none: true}) ) shared = false;
    lastSent = "";
    return;
  }
  let report = null;
  try {
    report = readSight();
  } catch(err) {
    console.warn(`${MODULE_ID} | Could not read the sight of this client`, err);
  }
  if ( !report ) return;
  const light = report.seen ? "seen" : (report.line >= 4 ? "dark" : "unknown");
  const key = [report.sceneId, report.vision, !!report.sources, report.blind, light, report.explored].join("|");
  if ( !force && (key === lastSent) ) return;
  if ( !sendToGMs({type: "sight", ...report}) ) return;
  lastSent = key;
  shared = true;
}

/** Check soon. The vision refreshes with every step of a token, once a second is enough. */
function checkSoon() {
  checkTimer ??= setTimeout(() => {
    checkTimer = null;
    reportSight();
  }, REPORT_MS);
}

/**
 * Report what this client sees, for players. Call once in "ready".
 */
export function startSightReports() {
  if ( game.user.isGM ) return;
  Hooks.on("canvasReady", () => {
    lastSent = "";
    checkSoon();
  });
  Hooks.on("sightRefresh", checkSoon);
  onMessage("sightRequest", (message, sender) => {
    if ( sender.isGM ) reportSight(true);
  });
  onMessage("sightKnown", (message, sender) => {
    // Only while it is still true: the map may have opened up in the meantime
    if ( !sender.isGM || (canvas.scene?.id !== message.sceneId) || !canvas.scene.tokenVision ) return;
    if ( [...canvas.effects.visionSources].some(s => s.active) ) return;
    ui.notifications.info(t("SPD.Sight.known", {name: sender.name}));
  });
  checkSoon();
}

/* -------------------------------------------- */
/*  The GM's client: reading                    */
/* -------------------------------------------- */

/**
 * The characters of a player that could be placed.
 * @param {User} user
 * @returns {Actor[]}
 */
function charactersOf(user) {
  const owned = user.character ? [] : game.actors.filter(a => a.ownership?.[user.id] === CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER);
  return pickCharacters(user.character, owned);
}

/** Would a new token of this actor stand in the dark without any light around? */
function blindInTheDark(actor) {
  const proto = actor.prototypeToken;
  return !((proto?.sight?.range > 0) || (proto?.light?.dim > 0) || (proto?.light?.bright > 0));
}

/**
 * The connected players who look at a scene.
 * @param {Scene} scene
 * @returns {User[]}
 */
function viewersOf(scene) {
  return game.users.filter(u => u.active && !u.isGM && (u.viewedScene === scene.id));
}

/**
 * Everything the rules need to know about a scene (see sight-rules.mjs).
 * @param {Scene} scene
 * @param {User[]} [users]   The players, by default those who look at the scene
 * @returns {object}
 */
export function sceneFacts(scene, users=viewersOf(scene)) {
  const darkness = scene.environment.darknessLevel;
  const {enabled, darkness: range} = scene.environment.globalLight;
  // Pathfinder 2e for example works out who sees what by itself and overrides the values of the scene
  const own = scene._source.environment.globalLight;
  const fixedLight = enabled && ((range?.max !== own.darkness?.max) || (range?.min !== own.darkness?.min));
  const shining = scene.lights.filter(l => !l.hidden && !l.config.negative && ((l.config.dim > 0) || (l.config.bright > 0))
    && (darkness >= (l.config.darkness?.min ?? 0)) && (darkness <= (l.config.darkness?.max ?? 1)));
  const blind = CONFIG.specialStatusEffects.BLIND;
  const tokens = scene.tokens.contents;
  const levels = (scene.levels?.size ?? 0) > 1;
  return {
    sceneId: scene.id,
    vision: scene.tokenVision,
    darkness,
    global: {enabled, min: range?.min ?? 0, max: range?.max ?? 1},
    fixedLight,
    locked: !!scene.environment.darknessLock,
    lights: shining.length,
    visionLights: shining.filter(l => l.vision).length,
    walls: scene.walls.size,
    revealed: !!game.modules.get("sephrals-map-knowledge")?.active,
    strangers: tokens.filter(x => !x.hidden && !x.actor?.hasPlayerOwner).length,
    tokens: tokens.map(x => ({
      id: x.id,
      name: x.name,
      actorId: x.actorId,
      sight: !!x.sight?.enabled,
      range: x.sight?.range ?? Infinity,
      hidden: x.hidden,
      glow: Math.max(x.light?.dim ?? 0, x.light?.bright ?? 0),
      blind: !!x.hasStatusEffect?.(blind),
      level: levels ? x._source.level : null
    })),
    players: users.map(user => {
      const report = reports.get(user.id);
      return {
        id: user.id,
        name: user.name,
        color: user.color?.css ?? String(user.color ?? "#888888"),
        observed: tokens.filter(x => x.actor?.testUserPermission(user, "OBSERVER")).map(x => x.id),
        level: levels ? (user.viewedLevel ?? null) : null,
        characters: charactersOf(user).map(a => ({id: a.id, name: a.name, dark: blindInTheDark(a)})),
        report: (report?.sceneId === scene.id) ? report : null
      };
    })
  };
}

/**
 * The state of a scene for the players who look at it.
 * @param {Scene} scene
 * @returns {object}   sight-rules.diagnoseSight(), with the facts
 */
export function sightState(scene) {
  const facts = sceneFacts(scene);
  return {facts, ...diagnoseSight(facts)};
}

/**
 * Names as the module's language lists them: "Mira and Jonas".
 * @param {string[]} names
 * @returns {string}
 */
export function listNames(names) {
  return new Intl.ListFormat(locale(), {type: "conjunction"}).format(names);
}

/**
 * Did the GM say that a scene is meant to be like this?
 * @param {Scene} scene
 * @returns {boolean}
 */
export function isMuted(scene) {
  return !!foundry.utils.getProperty(scene, `flags.${MODULE_ID}.${SIGHT_FLAG}`);
}

/**
 * Remember or forget that a scene is meant to be like this.
 * @param {Scene} scene
 * @param {boolean} muted
 */
export async function muteScene(scene, muted) {
  if ( muted ) await scene.setFlag(MODULE_ID, SIGHT_FLAG, true);
  else {
    await scene.unsetFlag(MODULE_ID, SIGHT_FLAG);
    forgetScene(scene.id);
  }
}

/**
 * The findings of a scene for the scene tab.
 * @param {Scene} scene
 * @returns {object[]}
 */
export function sightFindings(scene) {
  const out = [];
  if ( isMuted(scene) ) out.push(finding("sightMuted", "scene", 1, {}, [{kind: "sight", step: "unmute"}]));
  else {
    const state = sightState(scene);
    if ( state.alarm ) {
      out.push(finding("sightNone", "scene", 3, {names: listNames(state.alarmed.map(r => r.name))}, [{kind: "sight", step: "open"}]));
    }
    else if ( state.partly && state.black.some(r => r.cause !== "noCharacter") ) {
      out.push(finding("sightPartly", "scene", 1, {names: listNames(state.black.map(r => r.name))}, [{kind: "sight", step: "open"}]));
    }
    if ( state.dark.length ) {
      out.push(finding("sightDark", "scene", 2, {names: listNames(state.dark.map(r => r.name))},
        state.canLight ? [{kind: "sight", step: "light"}] : []));
    }
  }
  const done = doneSteps(scene);
  if ( done.length ) out.push(finding("sightUndo", "scene", 1, {what: done.at(-1)}, [{kind: "sight", step: "undo"}]));
  return out;
}

/* -------------------------------------------- */
/*  The GM's client: watching                   */
/* -------------------------------------------- */

/**
 * Hear about a changed state.
 * @param {Function} fn
 * @returns {() => void}
 */
export function onSightChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Does this client speak for a scene?
 * @param {Scene} scene
 * @returns {boolean}
 */
function responsible(scene) {
  const activator = game.users.get(activators.get(scene.id));
  return (activator?.active && activator.isGM) ? activator.isSelf : !!game.users.activeGM?.isSelf;
}

/** Start over with a scene: it was activated again, or the GM wants to hear about it again. */
function forgetScene(sceneId) {
  dismissed.delete(sceneId);
  darkTold.delete(sceneId);
  sceneReset(sceneId);
}

/** Forget what players saw on a scene and how long they have a problem. */
function sceneReset(sceneId) {
  for ( const store of [blackSince, darkSince, sawSomething] ) {
    for ( const key of [...store.keys()] ) if ( key.startsWith(`${sceneId}:`) ) store.delete(key);
  }
  stale = true;
}

/**
 * The GM closed the window: quiet until the scene is activated again.
 * @param {string} sceneId
 */
export function dismissScene(sceneId) {
  dismissed.add(sceneId);
  darkTold.add(sceneId);
}

/** Look again soon: the GM switched the warnings on, or this player changed what they share. */
export function lookAgain() {
  stale = true;
  if ( !game.user.isGM && canvas?.ready ) checkSoon();
}

/** Look at every scene players look at, and tell the GM about problems that last. */
function look() {
  const views = game.users.filter(u => u.active && !u.isGM && u.viewedScene)
    .map(u => `${u.id}:${u.viewedScene}:${u.viewedLevel ?? ""}`).join("|");
  if ( views !== lastViews ) stale = true;
  // Problems that run need the clock, everything else only a change
  if ( !stale && !blackSince.size && !darkSince.size ) return;
  const changed = stale;
  stale = false;
  lastViews = views;
  const scenes = [...new Set(views.split("|").filter(Boolean).map(v => v.split(":")[1]))].map(id => game.scenes.get(id)).filter(Boolean);
  for ( const store of [blackSince, darkSince] ) {
    for ( const key of [...store.keys()] ) if ( !scenes.some(s => key.startsWith(`${s.id}:`)) ) store.delete(key);
  }
  const now = Date.now();
  for ( const id of new Set([...dismissed, ...darkTold]) ) {
    if ( !scenes.some(s => s.id === id) ) emptySince.set(id, emptySince.get(id) ?? now);
    else if ( emptySince.has(id) ) {
      if ( (now - emptySince.get(id)) > EMPTY_MS ) forgetScene(id);
      emptySince.delete(id);
    }
  }
  if ( setting("sightWarnings") ) {
    // The active scene first: one window at a time
    for ( const scene of scenes.sort((a, b) => b.active - a.active) ) lookAt(scene);
  }
  if ( changed ) for ( const fn of listeners ) fn();
}

/**
 * Look at one scene.
 * @param {Scene} scene
 */
function lookAt(scene) {
  if ( isMuted(scene) ) return;
  const state = sightState(scene);
  const now = Date.now();
  const mine = key => key.startsWith(`${scene.id}:`);
  const keyOf = row => `${scene.id}:${row.id}`;
  for ( const row of state.rows ) if ( (row.cause === "fine") && row.confirmed ) sawSomething.add(keyOf(row));
  const black = track(blackSince, state.alarm ? state.alarmed.map(keyOf) : [], now, mine);
  const dark = track(darkSince, state.dark.map(keyOf).filter(key => !sawSomething.has(key)), now, mine);
  if ( !responsible(scene) || !scene.isOwner ) return;
  if ( black.length ) {
    if ( dismissed.has(scene.id) || isSightShown() ) return;
    // The window covers the dark as well
    darkTold.add(scene.id);
    openSightWindow(scene);
    sendTo({type: "sightKnown", sceneId: scene.id}, state.alarmed.map(r => r.id));
    return;
  }
  if ( !dark.length || darkTold.has(scene.id) || isSightShownFor(scene) || state.alarm ) return;
  darkTold.add(scene.id);
  const names = listNames(state.dark.filter(r => dark.includes(keyOf(r))).map(r => r.name));
  ui.notifications.info(t("SPD.Sight.darkNotice", {names, scene: scene.navName || scene.name}));
}

/**
 * Watch the players' sight, for GMs. Call once in "ready".
 */
export function startSightWatch() {
  if ( !game.user.isGM ) return;
  const mark = () => {
    stale = true;
    // An open window follows at once, otherwise the slow timer is fast enough
    if ( listeners.size ) quick ??= setTimeout(() => {
      quick = null;
      safeLook();
    }, 250);
  };
  onMessage("sight", (message, sender) => {
    if ( message.none ) reports.delete(sender.id);
    else reports.set(sender.id, {sceneId: String(message.sceneId ?? ""), vision: !!message.vision, sources: Number(message.sources) || 0,
      blind: !!message.blind, line: Number(message.line) || 0, seen: Number(message.seen) || 0, explored: !!message.explored,
      at: Date.now()});
    mark();
  });
  Hooks.on("updateScene", (scene, changes, options, userId) => {
    if ( changes.active === true ) activators.set(scene.id, userId);
    // Activated again, or token vision switched: what the GM closed before may be a problem again
    if ( (changes.active === true) || ("tokenVision" in changes) ) forgetScene(scene.id);
    mark();
  });
  Hooks.on("userConnected", (user, connected) => {
    if ( !connected ) {
      reports.delete(user.id);
      for ( const [sceneId, userId] of [...activators] ) if ( userId === user.id ) activators.delete(sceneId);
    }
    mark();
  });
  Hooks.on("updateToken", (token, changes) => {
    if ( ["hidden", "sight", "light", "level", "actorId", "delta", "detectionModes"].some(key => key in changes) ) mark();
  });
  for ( const hook of ["createToken", "deleteToken", "createAmbientLight", "updateAmbientLight", "deleteAmbientLight", "createWall",
    "deleteWall", "updateUser", "createActor", "deleteActor", "deleteScene"] ) Hooks.on(hook, mark);
  Hooks.on("updateActor", (actor, changes) => {
    if ( ("ownership" in changes) || ("prototypeToken" in changes) ) mark();
  });
  sendTo({type: "sightRequest"}, game.users.filter(u => u.active && !u.isGM).map(u => u.id));
  setInterval(safeLook, LOOK_MS);
}

/** An error in here must not end the timer or a hook. */
function safeLook() {
  try {
    look();
  } catch(err) {
    console.error(`${MODULE_ID} | Could not check what the players see`, err);
  }
}

/**
 * What the watch knows, for the debug file (ids, no names).
 * @returns {object}
 */
export function describeSight() {
  if ( !game.user?.isGM ) return {self: readSight(), gms: gmIds().length};
  const scenes = [...new Set(game.users.filter(u => u.active && !u.isGM && u.viewedScene).map(u => u.viewedScene))];
  return {
    reports: Object.fromEntries(reports),
    dismissed: [...dismissed],
    scenes: scenes.map(id => game.scenes.get(id)).filter(Boolean).map(scene => {
      const {facts, rows, alarm, partly, lit, picture} = sightState(scene);
      return {id: scene.id, muted: isMuted(scene), alarm, partly, lit, picture, vision: facts.vision, darkness: facts.darkness,
        global: facts.global, fixedLight: facts.fixedLight, lights: facts.lights, walls: facts.walls, tokens: facts.tokens.length,
        players: rows.map(({id, cause, explored, confirmed}) => ({id, cause, explored, confirmed}))};
    })
  };
}
