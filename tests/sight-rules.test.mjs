import assert from "node:assert/strict";
import test from "node:test";
import {GRACE_MS, arrangeAround, diagnosePlayer, diagnoseSight, isLit, pickCharacters, planLight, planPlaces, readLight,
  track} from "../scripts/sight-rules.mjs";

const hero = (id, extra={}) => ({id: `t-${id}`, name: id, actorId: id, sight: true, range: 0, hidden: false, glow: 0, blind: false,
  ...extra});
const player = (id, extra={}) => ({id: `u-${id}`, name: id.toUpperCase(), color: "#fff", observed: [`t-${id}`],
  characters: [{id, name: id, dark: true}], report: null, ...extra});
const scene = (extra={}) => ({vision: true, darkness: 0, global: {enabled: false, min: 0, max: 0.75}, lights: 0, visionLights: 0,
  walls: 50, strangers: 0, tokens: [], players: [], ...extra});
const report = (extra={}) => ({vision: true, sources: 1, blind: false, line: 24, seen: 24, explored: false, ...extra});
const lit = {global: {enabled: true, min: 0, max: 0.75}};
const cause = (facts, p) => diagnosePlayer(scene(facts), p).cause;

test("a player without a token sees nothing, global light or not", () => {
  assert.equal(cause({}, player("a")), "noToken");
  assert.equal(cause(lit, player("a")), "noToken");
  assert.equal(cause({vision: false}, player("a")), "fine");
});

test("the token of a stranger does not help", () => {
  assert.equal(cause({...lit, tokens: [hero("x")]}, player("a")), "noToken");
});

test("token without sight, hidden token, missing rights, no character", () => {
  assert.equal(cause({...lit, tokens: [hero("a", {sight: false})]}, player("a")), "sightOff");
  assert.equal(cause({...lit, tokens: [hero("a", {hidden: true})]}, player("a")), "hidden");
  assert.equal(cause({...lit, tokens: [hero("a")]}, player("a", {observed: []})), "noRight");
  assert.equal(cause(lit, player("a", {characters: []})), "noCharacter");
  assert.equal(cause({...lit, tokens: [hero("a")]}, player("a")), "fine");
});

test("a visible token without sight comes before a hidden one", () => {
  const two = [hero("a", {hidden: true}), {...hero("a", {sight: false}), id: "t-a2"}];
  const found = diagnosePlayer(scene({tokens: two}), player("a", {observed: ["t-a", "t-a2"]}));
  assert.equal(found.cause, "sightOff");
  assert.deepEqual(found.tokenIds, ["t-a2"]);
});

test("a missing hero comes before the pet whose sight is off", () => {
  const facts = {tokens: [hero("pet", {sight: false})]};
  assert.equal(cause(facts, player("a", {observed: ["t-pet"]})), "noToken");
  assert.equal(cause(facts, player("a", {observed: ["t-pet"], characters: []})), "sightOff");
});

test("any token the player may look through is enough", () => {
  assert.equal(cause({...lit, tokens: [hero("pet")]}, player("a", {observed: ["t-pet"]})), "fine");
});

test("a token on another level does not help until the player looks there", () => {
  const tokens = [hero("a", {level: "attic"})];
  assert.equal(cause({...lit, tokens}, player("a", {level: "ground"})), "otherLevel");
  assert.equal(cause({...lit, tokens}, player("a", {level: "attic"})), "fine");
  assert.equal(cause({...lit, tokens}, player("a")), "fine");
  assert.ok(diagnoseSight(scene({...lit, tokens, players: [player("a", {level: "ground"})]})).alarm);
});

test("the dark: by the documents without a report, by the report otherwise", () => {
  const tokens = [hero("a")];
  assert.equal(cause({tokens}, player("a")), "dark");
  assert.equal(cause({tokens, lights: 1}, player("a")), "fine");
  assert.equal(cause({tokens: [hero("a", {range: 60})]}, player("a")), "fine");
  assert.equal(cause({tokens: [hero("a", {glow: 40})]}, player("a")), "fine");
  assert.equal(cause({tokens, darkness: 0.9, ...lit}, player("a")), "dark");
  // The client sees more than the documents tell, in both directions
  assert.equal(cause({tokens, lights: 1}, player("a", {report: report({seen: 0})})), "dark");
  assert.equal(cause({tokens}, player("a", {report: report()})), "fine");
  // Walled in: too few points to tell, and nothing to worry about
  assert.equal(cause({tokens}, player("a", {report: report({line: 2, seen: 0})})), "fine");
});

test("blind is a condition of the game, no problem of the map", () => {
  const facts = {...lit, tokens: [hero("a", {blind: true})], players: [player("a")]};
  assert.equal(diagnoseSight(scene(facts)).rows[0].cause, "blind");
  assert.equal(diagnoseSight(scene(facts)).alarm, false);
  assert.equal(cause({...lit, tokens: [hero("a")]}, player("a", {report: report({blind: true})})), "blind");
});

test("a report of another state does not confirm", () => {
  assert.equal(diagnosePlayer(scene({vision: false}), player("a", {report: report({sources: 0})})).confirmed, false);
  assert.equal(diagnosePlayer(scene({vision: false}), player("a", {report: {vision: false}})).confirmed, true);
});

test("the client may see through eyes the documents do not know", () => {
  assert.equal(cause({}, player("a", {report: report()})), "fine");
  assert.equal(cause({}, player("a", {report: report({sources: 0, line: 0, seen: 0, explored: true})})), "noToken");
});

test("someone who only watches is no alarm, unless nobody sees the map", () => {
  const watcher = player("w", {characters: [], observed: []});
  const some = diagnoseSight(scene({...lit, tokens: [hero("a")], players: [player("a"), watcher]}));
  assert.equal(some.alarm, false);
  const none = diagnoseSight(scene({...lit, players: [watcher]}));
  assert.equal(none.alarm, true);
  assert.deepEqual(none.alarmed.map(r => r.id), ["u-w"]);
  const both = diagnoseSight(scene({...lit, players: [player("a"), watcher]}));
  assert.deepEqual(both.alarmed.map(r => r.id), ["u-a"]);
});

test("no players, no alarm", () => {
  assert.equal(diagnoseSight(scene()).alarm, false);
});

test("lights that give sight are no alarm", () => {
  const state = diagnoseSight(scene({visionLights: 1, lights: 1, players: [player("a")]}));
  assert.equal(state.alarm, false);
  assert.equal(state.partly, true);
  assert.equal(state.black.length, 1);
});

test("a map that was revealed on purpose is no alarm, a map nobody revealed is", () => {
  const seen = report({sources: 0, line: 0, seen: 0, explored: true});
  const players = [player("a", {report: seen})];
  assert.equal(diagnoseSight(scene({revealed: true, players})).alarm, false);
  assert.equal(diagnoseSight(scene({players})).alarm, true);
  assert.equal(diagnoseSight(scene({revealed: true, players: [...players, player("b")]})).alarmed.length, 1);
});

test("light is suggested where it was forgotten, not at night and not for someone with darkvision", () => {
  assert.equal(diagnoseSight(scene({players: [player("a")]})).suggestLight, true);
  assert.equal(diagnoseSight(scene({darkness: 0.8, players: [player("a")]})).suggestLight, false);
  assert.equal(diagnoseSight(scene({players: [player("a", {characters: [{id: "a", name: "a", dark: false}]})]})).suggestLight, false);
  assert.equal(diagnoseSight(scene({...lit, players: [player("a")]})).suggestLight, false);
});

test("a map without walls and lights counts as a picture", () => {
  assert.equal(diagnoseSight(scene({walls: 0})).picture, true);
  assert.equal(diagnoseSight(scene({walls: 0, lights: 2})).picture, false);
});

test("lighting a scene changes only what is in the way", () => {
  assert.deepEqual(planLight(scene()), {"environment.globalLight.enabled": true});
  assert.deepEqual(planLight(scene({darkness: 0.9, ...lit})), {"environment.globalLight.darkness.max": 1});
  assert.deepEqual(planLight(scene({global: {enabled: true, min: 0.4, max: 1}})), {"environment.globalLight.darkness.min": 0});
  assert.deepEqual(planLight(scene(lit)), {});
  // The system sets the range: the scene gets brighter, when nothing locks it
  const fixed = {global: {enabled: true, min: 0, max: 0.749}, fixedLight: true};
  assert.deepEqual(planLight(scene({...fixed, darkness: 0.9})), {"environment.darknessLevel": 0.749});
  assert.deepEqual(planLight(scene({...fixed, darkness: 0.3})), {});
  assert.deepEqual(planLight(scene({...fixed, darkness: 0.9, locked: true})), {});
  assert.ok(isLit(scene({lights: 1})));
});

test("the ring needs enough points in line of sight", () => {
  assert.equal(readLight(null), "unknown");
  assert.equal(readLight(report({line: 3, seen: 0})), "unknown");
  assert.equal(readLight(report({line: 4, seen: 0})), "dark");
  assert.equal(readLight(report({line: 24, seen: 1})), "seen");
});

test("the assigned character first, then player characters, then anything owned", () => {
  const pc = {id: "1", type: "character"};
  const pet = {id: "2", type: "npc"};
  assert.deepEqual(pickCharacters(pet, [pc]), [pet]);
  assert.deepEqual(pickCharacters(null, [pet, pc]), [pc]);
  assert.deepEqual(pickCharacters(null, [pet]), [pet]);
  assert.deepEqual(pickCharacters(null, []), []);
});

test("a problem has to last, and starts over when it was gone", () => {
  const since = new Map();
  assert.deepEqual(track(since, ["s:a"], 0), []);
  assert.deepEqual(track(since, ["s:a", "s:b"], GRACE_MS - 1), []);
  assert.deepEqual(track(since, ["s:a", "s:b"], GRACE_MS), ["s:a"]);
  track(since, ["s:b"], GRACE_MS + 1);
  assert.deepEqual(track(since, ["s:a"], GRACE_MS + 2), []);
  // Another scene keeps its own times
  track(since, [], GRACE_MS + 3, key => key.startsWith("other:"));
  assert.ok(since.has("s:a"));
});

test("each character is placed once, by the GM's choice", () => {
  const rows = [{id: "u1", characters: [{id: "a"}, {id: "b"}]}, {id: "u2", characters: [{id: "a"}]}, {id: "u3", characters: []}];
  assert.deepEqual(planPlaces(rows), [{userId: "u1", actorId: "a"}]);
  assert.deepEqual(planPlaces(rows, new Map([["u1", "b"]])), [{userId: "u1", actorId: "b"}, {userId: "u2", actorId: "a"}]);
  assert.deepEqual(planPlaces(rows, new Map([["u1", "gone"]])), [{userId: "u1", actorId: "a"}]);
});

const size = {width: 100, height: 100};
const step = {x: 100, y: 100};
const rect = {x: 0, y: 0, width: 1000, height: 1000};
const snap = box => ({x: Math.round(box.x / 100) * 100, y: Math.round(box.y / 100) * 100});
const overlap = (a, b) => (a.x < b.x + b.width) && (b.x < a.x + a.width) && (a.y < b.y + b.height) && (b.y < a.y + a.height);

test("a group stands next to each other, inside the scene, on free spaces", () => {
  const occupied = [{x: 400, y: 400, ...size}];
  const boxes = arrangeAround({x: 450, y: 450}, [size, size, size, size, size], {step, rect, occupied, snap});
  for ( const [i, a] of boxes.entries() ) {
    assert.ok(!overlap(a, occupied[0]));
    assert.ok((a.x >= 0) && (a.y >= 0) && (a.x <= 900) && (a.y <= 900));
    assert.ok(Math.hypot(a.x - 400, a.y - 400) < 300);
    for ( const b of boxes.slice(i + 1) ) assert.ok(!overlap(a, b));
  }
});

test("a corner of the scene is no problem", () => {
  for ( const box of arrangeAround({x: 2, y: 998}, [size, size, size], {step, rect, snap}) ) {
    assert.ok((box.x >= 0) && (box.y <= 900) && (box.y >= 0));
  }
});

test("nobody lands behind a wall, unless there is no other place", () => {
  const blocked = (from, to) => (from.x < 500) !== (to.x < 500);
  for ( const box of arrangeAround({x: 450, y: 450}, [size, size, size, size], {step, rect, snap, blocked}) ) assert.ok(box.x < 500);
  assert.equal(arrangeAround({x: 450, y: 450}, [size, size], {step, rect, snap, blocked: () => true}).length, 2);
});

test("large tokens and a crowded map still get a place each", () => {
  const large = {width: 300, height: 300};
  const boxes = arrangeAround({x: 500, y: 500}, [large, size, large], {step, rect, snap});
  assert.ok(!overlap(boxes[0], boxes[1]) && !overlap(boxes[0], boxes[2]) && !overlap(boxes[1], boxes[2]));
  const full = Array.from({length: 100}, (_, i) => ({x: (i % 10) * 100, y: Math.floor(i / 10) * 100, ...size}));
  const two = arrangeAround({x: 500, y: 500}, [size, size], {step, rect, snap, occupied: full});
  assert.ok(!overlap(two[0], two[1]));
});
