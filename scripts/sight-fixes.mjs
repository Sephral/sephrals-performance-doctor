/**
 * Repairs for a scene on which players see nothing, each with a way back: place the missing characters, switch the
 * sight of a token on, reveal a hidden token, light the scene, show the whole map. The steps are remembered until
 * the GM reloads, "Undo" takes back exactly what the doctor changed and leaves alone what somebody changed since.
 */

import {MODULE_ID, t} from "./config.mjs";
import {TokenPreview} from "./sight-preview.mjs";
import {arrangeAround, planLight} from "./sight-rules.mjs";
import {countFeature} from "./usage.mjs";

/** What was done, by scene id: the newest step last. */
const steps = new Map();

/* -------------------------------------------- */
/*  Steps                                       */
/* -------------------------------------------- */

/**
 * Run changes as one step that can be undone.
 * @param {Scene} scene
 * @param {string} kind     "place", "sight", "reveal", "light" or "show"
 * @param {object} changes
 * @param {Record<string, *>} [changes.scene]    Flat update keys of the scene
 * @param {object[]} [changes.tokens]            Token updates with _id and flat keys
 * @param {object[]} [changes.create]            Token data to create
 * @returns {Promise<object>}   The step
 */
async function run(scene, kind, {scene: sceneData={}, tokens=[], create=[]}) {
  const step = {kind, scene: [], tokens: [], created: []};
  if ( Object.keys(sceneData).length ) {
    step.scene = Object.entries(sceneData).map(([key, value]) => ({key, value, previous: foundry.utils.getProperty(scene._source, key)}));
    await scene.update(sceneData);
  }
  const updates = tokens.filter(({_id}) => scene.tokens.has(_id));
  if ( updates.length ) {
    step.tokens = updates.flatMap(({_id, ...data}) => {
      const before = scene.tokens.get(_id)._source;
      return Object.entries(data).map(([key, value]) => ({id: _id, key, value, previous: foundry.utils.getProperty(before, key)}));
    });
    await scene.updateEmbeddedDocuments("Token", updates);
  }
  if ( create.length ) {
    const made = await scene.createEmbeddedDocuments("Token", create);
    step.created = made.map(token => token.id);
  }
  steps.set(scene.id, [...(steps.get(scene.id) ?? []), step]);
  countFeature(MODULE_ID, "sightFix");
  return step;
}

/**
 * What of a step is still there: tokens nobody deleted, values nobody changed.
 * @param {Scene} scene
 * @param {object} step
 * @returns {{created: string[], tokens: object[], scene: object[]}}
 */
function remains(scene, step) {
  const same = (document, {key, value}) => !!document && (foundry.utils.getProperty(document._source, key) === value);
  return {
    created: step.created.filter(id => scene.tokens.has(id)),
    tokens: step.tokens.filter(change => same(scene.tokens.get(change.id), change)),
    scene: step.scene.filter(change => same(scene, change))
  };
}

/**
 * The steps of a scene that can still be undone, the newest last. A step somebody took back by hand is forgotten.
 * @param {Scene} scene
 * @returns {object[]}
 */
function openSteps(scene) {
  const list = (steps.get(scene.id) ?? []).filter(step => Object.values(remains(scene, step)).some(part => part.length));
  steps.set(scene.id, list);
  return list;
}

/**
 * The steps of a scene that can still be undone, as words for the GM.
 * @param {Scene} scene
 * @returns {string[]}
 */
export function doneSteps(scene) {
  return openSteps(scene).map(step => t(`SPD.Sight.done.${step.kind}`));
}

/**
 * Take the last step back. Values somebody changed in the meantime and tokens that are gone stay as they are.
 * @param {Scene} scene
 * @returns {Promise<string|null>}   The kind of the step, null when there was none
 */
export async function undoStep(scene) {
  const list = openSteps(scene);
  const step = list.at(-1);
  if ( !step ) return null;
  const left = remains(scene, step);
  steps.set(scene.id, list.slice(0, -1));
  if ( left.created.length ) await scene.deleteEmbeddedDocuments("Token", left.created);
  const updates = new Map();
  for ( const {id, key, previous} of left.tokens ) updates.set(id, {...(updates.get(id) ?? {_id: id}), [key]: previous});
  if ( updates.size ) await scene.updateEmbeddedDocuments("Token", [...updates.values()]);
  const back = Object.fromEntries(left.scene.map(c => [c.key, c.previous]));
  if ( Object.keys(back).length ) await scene.update(back);
  return step.kind;
}

/* -------------------------------------------- */
/*  Repairs                                     */
/* -------------------------------------------- */

/**
 * Show the whole map: token vision off.
 * @param {Scene} scene
 */
export async function showWholeMap(scene) {
  await run(scene, "show", {scene: {tokenVision: false}});
}

/**
 * Light the scene.
 * @param {Scene} scene
 * @param {object} facts   sight-watch.sceneFacts()
 * @returns {Promise<boolean>}   Was there something to change?
 */
export async function lightScene(scene, facts) {
  const changes = planLight(facts);
  if ( !Object.keys(changes).length ) return false;
  await run(scene, "light", {scene: changes});
  return true;
}

/**
 * Switch the sight of tokens on.
 * @param {Scene} scene
 * @param {string[]} ids
 */
export async function switchSightOn(scene, ids) {
  await run(scene, "sight", {tokens: ids.map(_id => ({_id, "sight.enabled": true}))});
}

/**
 * Reveal hidden tokens. A revealed token without sight would not help, so that is switched on with it.
 * @param {Scene} scene
 * @param {string[]} ids
 */
export async function revealTokens(scene, ids) {
  await run(scene, "reveal", {tokens: ids.map(_id => {
    const sees = scene.tokens.get(_id)?.sight?.enabled;
    return sees ? {_id, hidden: false} : {_id, hidden: false, "sight.enabled": true};
  })});
}

/**
 * Bring players to the level of a token. Their view follows a token that walks to another level, but not one that is
 * new there. Foundry 14 only, and nothing to undo.
 * @param {Scene} scene
 * @param {string[]} userIds
 * @param {string|null|undefined} level
 */
export function bringToLevel(scene, userIds, level) {
  if ( !level || !scene.pullUsers || !((scene.levels?.size ?? 0) > 1) ) return;
  const away = userIds.filter(id => {
    const user = game.users.get(id);
    return user?.active && (user.viewedScene === scene.id) && (user.viewedLevel !== level);
  });
  if ( away.length ) scene.pullUsers(away, {level});
}

/* -------------------------------------------- */
/*  Placing characters                          */
/* -------------------------------------------- */

/**
 * Show a scene to the GM and wait until it is drawn.
 * @param {Scene} scene
 * @returns {Promise<boolean>}
 */
async function viewScene(scene) {
  if ( canvas.scene?.id !== scene.id ) await scene.view();
  for ( let i = 0; (i < 100) && !(canvas.ready && (canvas.scene?.id === scene.id)); i++ ) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return canvas.ready && (canvas.scene?.id === scene.id);
}

/**
 * Is a wall between two points?
 * @param {{x: number, y: number}} from
 * @param {{x: number, y: number}} to
 * @returns {boolean}
 */
function wallBetween(from, to) {
  try {
    const elevation = canvas.level?.elevation?.bottom;
    const lift = Number.isFinite(elevation) ? {elevation} : {};
    return !!CONFIG.Canvas.polygonBackends.move.testCollision({...from, ...lift}, {...to, ...lift}, {type: "move", mode: "any"});
  } catch {
    return false;
  }
}

/**
 * The size of a token in pixels.
 * @param {TokenDocument} token
 * @returns {{width: number, height: number}}
 */
function sizeOf(token) {
  const size = token.getSize?.();
  if ( size?.width > 0 ) return {width: size.width, height: size.height};
  const grid = token.parent.grid;
  return {width: (token.width || 1) * (grid.sizeX ?? grid.size), height: (token.height || 1) * (grid.sizeY ?? grid.size)};
}

/**
 * Let the GM choose a spot on the map and place characters around it.
 * @param {Scene} scene
 * @param {string[]} actorIds
 * @param {object} [options]
 * @param {string[]} [options.userIds]    Their players, who are brought to the level of the tokens
 * @param {object|null} [options.light]   Light the scene with it (sceneFacts), null to leave the light alone
 * @returns {Promise<number>}   How many tokens were placed, 0 when the GM cancelled
 */
export async function placeCharacters(scene, actorIds, {userIds=[], light=null}={}) {
  if ( !(await viewScene(scene)) ) return 0;
  // Somebody may have placed one of them while the window was open
  const present = new Set(scene.tokens.map(token => token.actorId));
  const actors = actorIds.filter(id => !present.has(id)).map(id => game.actors.get(id)).filter(Boolean);
  if ( !actors.length ) return 0;
  const drafts = [];
  for ( const actor of actors ) drafts.push(await actor.getTokenDocument({hidden: false}, {parent: scene}));
  const sizes = drafts.map(sizeOf);
  const level = canvas.level ?? null;
  const occupied = scene.tokens.filter(token => !level || (token.level === level.id))
    .map(token => ({x: token.x, y: token.y, ...sizeOf(token)}));
  const grid = scene.grid;
  const dims = scene.dimensions;
  // Some systems split the squares into smaller ones, a token then covers several of them
  const stride = (cell, side) => cell * Math.max(1, Math.round(Math.min(...sizes.map(size => size[side])) / cell));
  const step = {x: stride(grid.sizeX ?? grid.size, "width"), y: stride(grid.sizeY ?? grid.size, "height")};
  const layout = (center, snap) => arrangeAround(center, sizes, {
    step,
    rect: {x: dims.sceneX, y: dims.sceneY, width: dims.sceneWidth, height: dims.sceneHeight},
    occupied,
    snap: (snap && !grid.isGridless) ? ((box, i) => drafts[i].getSnappedPosition({x: box.x, y: box.y})) : undefined,
    blocked: wallBetween
  });
  const preview = new TokenPreview({
    layout: (center, snap) => layout(center, snap).map((box, i) => ({...box, src: drafts[i].texture.src})),
    label: actors.length === 1 ? t("SPD.Sight.place.one", {name: actors[0].name}) : t("SPD.Sight.place.many", {count: actors.length})
  });
  const choice = await preview.choose();
  if ( !choice || (canvas.scene?.id !== scene.id) ) return 0;
  const boxes = layout(choice.center, choice.snap);
  const create = drafts.map((draft, i) => {
    const data = draft.toObject();
    data.x = Math.round(boxes[i].x);
    data.y = Math.round(boxes[i].y);
    foundry.utils.setProperty(data, "sight.enabled", true);
    if ( level ) {
      data.level = level.id;
      if ( Number.isFinite(level.elevation?.bottom) ) data.elevation = level.elevation.bottom;
    }
    return data;
  });
  await run(scene, "place", {create, scene: light ? planLight(light) : {}});
  bringToLevel(scene, userIds, level?.id);
  return create.length;
}
