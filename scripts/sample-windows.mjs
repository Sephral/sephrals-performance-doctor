/**
 * Sample windows (api.samples, contract in samples.mjs): the window of the Performance Doctor, the guides and the
 * questions of the module with made-up numbers, so translators and testers see every result state without a slow
 * computer, a heavy map or a table full of players. Nothing here measures, changes a graphics setting, converts a file
 * or writes: the window reads the data of sample-data.mjs, every button that would act only says that it does nothing,
 * no usage counter counts.
 */

import {MODULE_ID, num, sampleOwners, t} from "./config.mjs";
import {PerformanceDoctor} from "./doctor-app.mjs";
import {guideContent, reloadContent} from "./dialogs.mjs";
import {loadoutsHint} from "./loadouts.mjs";
import {SlowGamePrompt} from "./prompt.mjs";
import {KINDS, SAMPLE_OWNERS, SIGHT_KINDS, buildSample, buildSight} from "./sample-data.mjs";
import {SightWindow} from "./sight-app.mjs";
import {hintHtml} from "./sight-preview.mjs";
import {tipListHtml} from "./tips.mjs";
import {closeSample, markSample, openSampleHtml, sampleActions, sampleId, sampleText} from "./samples.mjs";
import {sideChoices, webpCandidates, webpContent} from "./webp-flow.mjs";

/** Actions of the window that only look: switch a tab, open a guide or a row, close the hint, open the settings. */
const LOOKING = ["pickTab", "guide", "toggleRow", "dismissBanner", "openSettings"];

/** The guides of the module. */
const GUIDES = ["accelChrome", "accelEdge", "accelOpera", "accelBrave", "accelFirefox", "accelSafari", "accelApp", "drivers",
  "browserUpdate", "gpuChoice", "power", "network"];

/** The window over made-up data. */
class SampleDoctor extends PerformanceDoctor {
  constructor(key, data) {
    super({id: sampleId(MODULE_ID, key), actions: sampleActions(PerformanceDoctor, LOOKING)});
    this.sample = data.sample;
    this.tab = data.tab;
    if ( data.sceneId ) this.sceneId = data.sceneId;
    if ( data.wizard ) this.wizard = data.wizard;
    markSample(this);
  }

  /** A sample has no measurement behind the assistant: nothing here starts one. */
  async startWizard() {
    return null;
  }
}

/** The texts of the data that follow the language. */
function dataText(key) {
  if ( key === "place" ) return sampleText("place");
  if ( key === "sightLight" ) return t("SPD.Sight.done.light");
  return t(`SPD.Sample.${key}`);
}

/** What the sample needs that only the window knows: texts and the shapes of the template. */
function prepare(kind) {
  const data = buildSample(kind, {text: dataText});
  const sample = data.sample;
  if ( data.busy?.experiments ) {
    data.busy = {...data.busy, experiments: t("SPD.Experiment.step", {step: 2, total: 5, name: t("SPD.Experiment.videos", {count: 2})})};
  }
  if ( sample.loadouts?.hint ) sample.loadouts = {hint: loadoutsHint("missing")};
  if ( sample.loadoutTest ) {
    const {names, before} = sample.loadoutTest;
    sample.loadoutTest = {loadoutId: "sample", text: t("SPD.Loadouts.running", {modules: names.join(", ")}),
      before: t("SPD.Loadouts.before", {total: num(before)})};
  }
  return data;
}

async function openDoctor(kind) {
  const key = kind;
  await closeSample(sampleId(MODULE_ID, key));
  for ( const [owner, title] of Object.entries(SAMPLE_OWNERS) ) sampleOwners.set(owner, title);
  const data = prepare(kind);
  const app = new SampleDoctor(key, data);
  if ( data.busy ) app.busy = data.busy;
  if ( data.banner ) app.banner = t("SPD.Banner.gmAsked", {name: data.banner.name});
  await app.render({force: true});
  return app;
}

/** The slow game hint over a made-up frame rate. */
class SampleHint extends SlowGamePrompt {
  constructor() {
    super({id: sampleId(MODULE_ID, "prompt"), actions: sampleActions(SlowGamePrompt, [])});
    this.fps = 14.2;
    markSample(this);
  }
}

async function openHint() {
  await closeSample(sampleId(MODULE_ID, "prompt"));
  const app = new SampleHint();
  await app.render({force: true});
  return app;
}

/** The window "Players see nothing" over a made-up scene. */
class SampleSight extends SightWindow {
  constructor(kind) {
    super({id: sampleId(MODULE_ID, kind), actions: sampleActions(SightWindow, ["openSettings"])});
    const data = buildSight(kind, {text: dataText});
    this.sample = {...data, get steps() { return data.steps.map(step => t(`SPD.Sight.done.${step}`)); }};
    markSample(this);
  }
}

async function openSight(kind) {
  await closeSample(sampleId(MODULE_ID, kind));
  const app = new SampleSight(kind);
  await app.render({force: true});
  return app;
}

const MB = 1024 * 1024;

/** Made-up images of a scene for the WebP dialog. */
function sampleImages() {
  const image = (src, bytes, width, height, type, roles) => ({src, bytes, width, height, type, roles: new Set(roles), uses: 1,
    video: false, audio: false, animated: false, error: null});
  return [
    image("worlds/demo/maps/old-mill-day.png", 44 * MB, 7600, 5200, "image/png", ["background"]),
    image("worlds/demo/maps/mill-cellar.jpg", 9 * MB, 9000, 6000, "image/jpeg", ["foreground"]),
    image("worlds/demo/maps/fog-drift.png", 7 * MB, 4096, 4096, "image/png", ["fog"]),
    image("worlds/demo/maps/mill-roof.webp", 5 * MB, 6144, 4096, "image/webp", ["tile"]),
    image("worlds/demo/tiles/barrels.png", 0.4 * MB, 1024, 1024, "image/png", ["tile"]),
    image("worlds/demo/tiles/cart.jpg", 0.3 * MB, 800, 600, "image/jpeg", ["tile"])
  ];
}

/**
 * The WebP dialog over made-up images.
 * @param {"scene"|"one"|"working"} kind
 * @returns {string}   HTML
 */
function webpSample(kind) {
  const one = kind === "one";
  const maxSide = one ? 4096 : 0;
  const candidates = webpCandidates(sampleImages(), maxSide, {only: one ? ["worlds/demo/maps/mill-roof.webp"] : null});
  const states = one ? {"mill-roof.webp": {estimate: {bytes: 1.9 * MB, originalBytes: 5 * MB, width: 4096, height: 2731}}} : {
    "old-mill-day.png": kind === "working" ? {status: "done", after: 6.2 * MB} : {estimate: {bytes: 6.2 * MB, originalBytes: 44 * MB}},
    "mill-cellar.jpg": kind === "working" ? {status: "working"} : {estimate: {bytes: 3.1 * MB, originalBytes: 9 * MB}},
    "fog-drift.png": {estimate: {bytes: 0.9 * MB, originalBytes: 7 * MB}},
    "barrels.png": kind === "working" ? {estimate: {bytes: 0.1 * MB, originalBytes: 0.4 * MB}} : {},
    "cart.jpg": {checked: false, estimate: {bytes: 0.35 * MB, originalBytes: 0.3 * MB}}
  };
  const stateOf = c => ({...(states[c.asset.src.split("/").pop()] ?? {}), ...(kind === "working" ? {disabled: true} : {})});
  const off = kind === "working" ? "disabled" : "";
  const buttons = `<div class="spd-webp-buttons"><button type="button" ${off}><i class="fa-solid fa-file-image"></i> `
    + `${t("SPD.Webp.convert")}</button><button type="button" ${off}>${t("SPD.Optimize.cancel")}</button></div>`;
  return webpContent({scene: sampleText("place"), candidates, maxSide, sides: sideChoices(maxSide),
    others: one ? 0 : 2, stateOf, busy: kind === "working"}) + buttons;
}

/**
 * The sample windows of the module (api.samples).
 * @returns {{id: string, label: string, group: string, open: () => Promise<object>}[]}
 */
export function sampleWindows() {
  const label = key => t(`SPD.Sample.entry.${key}`);
  const entries = KINDS.map(kind => {
    const group = kind.startsWith("assistant") ? "assistant" : kind.startsWith("player") ? "player" : "window";
    return {id: kind, group: t(`SPD.Sample.group.${group}`), label: label(kind), open: () => openDoctor(kind)};
  });
  const dialog = (id, title, body, width = 440) => entries.push({id, group: t("SPD.Sample.group.dialogs"), label: label(id),
    open: () => openSampleHtml({moduleId: MODULE_ID, id, title: typeof title === "function" ? title() : title, body, width})});
  dialog("reload", () => t("SPD.Reload.title"), () => `${reloadContent()}<p><button type="button">${t("SPD.Reload.now")}</button> `
    + `<button type="button">${t("SPD.Reload.later")}</button></p>`);
  dialog("webp", () => t("SPD.Webp.title"), () => webpSample("scene"), 500);
  dialog("webp-one", () => t("SPD.Webp.title"), () => webpSample("one"), 500);
  dialog("webp-working", () => t("SPD.Webp.title"), () => webpSample("working"), 500);
  dialog("tips", () => t("SPD.Sample.entry.tips"), () => tipListHtml(MODULE_ID), 520);
  entries.push({id: "prompt", group: t("SPD.Sample.group.dialogs"), label: label("prompt"), open: openHint});
  for ( const id of SIGHT_KINDS ) entries.push({id, group: t("SPD.Sample.group.sight"), label: label(id), open: () => openSight(id)});
  entries.push({id: "sight-place", group: t("SPD.Sample.group.sight"), label: label("sight-place"),
    open: () => openSampleHtml({moduleId: MODULE_ID, id: "sight-place", title: t("SPD.Sight.title"), width: 480,
      body: () => ["one", "many"].map(key => `<div class="spd-place-hint spd-place-sample">`
        + `${hintHtml(t(`SPD.Sight.place.${key}`, {name: "Ari", count: 3}))}</div>`).join("")})});
  for ( const id of GUIDES ) {
    entries.push({id: `guide-${id}`, group: t("SPD.Sample.group.guides"), label: t(`SPD.Guide.${id}.title`),
      open: () => openSampleHtml({moduleId: MODULE_ID, id: `guide-${id}`, title: t(`SPD.Guide.${id}.title`),
        body: () => `${guideContent(id)}<p><button type="button">${t("SPD.Guide.close")}</button></p>`, width: 460})});
  }
  return entries;
}
