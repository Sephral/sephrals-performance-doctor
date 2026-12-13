import test from "node:test";
import assert from "node:assert/strict";
import {
  canEstimate, isCompact, notWebp, sideChoices, suggestedSide, webpCandidates, webpPlan, worthIt
} from "../scripts/webp-flow.mjs";

const MB = 1024 * 1024;
const asset = (src, bytes, width, height, roles, extra={}) => ({src, bytes, width, height, roles: new Set(roles), uses: 1,
  docs: [], type: extra.type ?? null, video: false, audio: false, animated: false, ...extra});

test("WebP and AVIF count as compact, by type or by name", () => {
  assert.equal(isCompact({src: "a.webp"}), true);
  assert.equal(isCompact({src: "a.AVIF?v=2"}), true);
  assert.equal(isCompact({src: "a.png"}), false);
  assert.equal(isCompact({src: "a.webp", type: "image/png"}), false);
  assert.equal(isCompact({src: "a", type: "image/webp"}), true);
});

test("a plan converts other formats at any size and scales only when asked", () => {
  const png = asset("map.png", 8 * MB, 6000, 4000, ["background"], {type: "image/png"});
  assert.deepEqual(webpPlan(png, 0), {convert: true, scaled: false, width: 6000, height: 4000});
  assert.deepEqual(webpPlan(png, 4096), {convert: true, scaled: true, width: 4096, height: 2731});
  const webp = asset("map.webp", 8 * MB, 6000, 4000, ["background"], {type: "image/webp"});
  assert.equal(webpPlan(webp, 0), null);
  assert.equal(webpPlan(webp, 8192), null);
  assert.deepEqual(webpPlan(webp, 4096), {convert: false, scaled: true, width: 4096, height: 2731});
  assert.equal(webpPlan(asset("t.png", 1, 1, 1, ["token"], {type: "image/png"}), 0), null);
  const unknown = asset("x.png", null, null, null, ["tile"]);
  assert.deepEqual(webpPlan(unknown, 4096), {convert: true, scaled: false, width: null, height: null});
});

test("a size above WebP's limit is scaled even when keeping the size", () => {
  const plan = webpPlan(asset("huge.png", 90 * MB, 20000, 10000, ["background"], {type: "image/png"}), 0);
  assert.equal(plan.scaled, true);
  assert.equal(plan.width, 16383);
});

test("candidates are the files a copy changes, largest first, without the doctor's copies", () => {
  const list = [
    asset("small.jpg", 1 * MB, 800, 600, ["tile"], {type: "image/jpeg"}),
    asset("map.png", 9 * MB, 6000, 4000, ["background"], {type: "image/png"}),
    asset("roof.webp", 5 * MB, 6144, 4096, ["foreground"], {type: "image/webp"}),
    asset("copy.webp", 2 * MB, 4000, 3000, ["tile"], {type: "image/webp"}),
    asset("hero.png", 3 * MB, 400, 400, ["token"], {type: "image/png"})
  ];
  assert.deepEqual(webpCandidates(list, 0).map(c => c.asset.src), ["map.png", "small.jpg"]);
  assert.deepEqual(webpCandidates(list, 4096, {skip: new Set(["copy.webp"])}).map(c => c.asset.src),
    ["map.png", "roof.webp", "small.jpg"]);
  assert.deepEqual(webpCandidates(list, 0, {only: ["roof.webp"]}), []);
  assert.deepEqual(notWebp(list), {count: 2, bytes: 10 * MB, srcs: ["map.png", "small.jpg"]});
});

test("the suggested size keeps the size of other formats unless the image is too large", () => {
  const png = (w, h) => asset("a.png", 1, w, h, ["background"], {type: "image/png"});
  const webp = (w, h) => asset("a.webp", 1, w, h, ["background"], {type: "image/webp"});
  assert.equal(suggestedSide(png(6000, 4000)), 0);
  assert.equal(suggestedSide(png(12000, 8000)), 8192);
  assert.equal(suggestedSide(png(12000, 8000), 4096), 4096);
  assert.equal(suggestedSide(png(6000, 4000), 16384), 0);
  assert.equal(suggestedSide(webp(6000, 4000)), 4096);
  assert.equal(suggestedSide(webp(8000, 4000)), 6144);
  assert.equal(suggestedSide(webp(3000, 2000)), 0);
  assert.equal(suggestedSide(asset("a.webp", 1, null, null, ["tile"])), 8192);
});

test("size choices add the suggested size once, largest first after keeping", () => {
  assert.deepEqual(sideChoices(0), [0, 8192, 6144, 4096]);
  assert.deepEqual(sideChoices(4096), [0, 8192, 6144, 4096]);
  assert.deepEqual(sideChoices(2048), [0, 8192, 6144, 4096, 2048]);
});

test("the size as WebP is worked out in advance only for images a browser decodes quickly", () => {
  assert.equal(canEstimate({width: 8000, height: 8000}), true);
  assert.equal(canEstimate({width: 12000, height: 8000}), false);
  assert.equal(canEstimate({width: null, height: null}), true);
});

test("a pure format change counts only when it is smaller", () => {
  assert.equal(worthIt({bytes: 5, originalBytes: 10}, {scaled: false}), true);
  assert.equal(worthIt({bytes: 10, originalBytes: 10}, {scaled: false}), false);
  assert.equal(worthIt({bytes: 12, originalBytes: 10}, {scaled: true}), true);
});
