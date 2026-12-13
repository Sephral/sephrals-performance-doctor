/**
 * WebP copies of the images of a scene, one image or all at once, with or without making them smaller. The dialog
 * lists the images with their size and, a moment later, the size as WebP the browser worked out for each. Converting
 * uploads the copies, points the scene at them in one update and remembers the originals, so "Original" brings each
 * back. A copy that would only change the format is kept only when it is smaller.
 */

import {MODULE_ID, esc, formatBytes, setting, t} from "./config.mjs";
import {makeOptimized, scenesUsing, storeOptimized, targetSize, useCopies} from "./image-tools.mjs";
import {IMAGE_LIMITS, canOptimize, compactFormat, fileName, forgetProbes} from "./scene-check.mjs";

/** The sizes the dialog offers, 0 keeps the size. */
export const SIDES = [0, 8192, 6144, 4096];

/** Above this many pixels the size as WebP is not worked out in advance, decoding would stall the browser. */
export const ESTIMATE_PIXELS = 64e6;

/** The qualities the dialog offers. */
export const QUALITIES = [{value: 0.92, key: "high"}, {value: 0.85, key: "normal"}, {value: 0.75, key: "small"}];

/* -------------------------------------------- */
/*  Pure helpers                                */
/* -------------------------------------------- */

/**
 * Is the file a WebP?
 * @param {{src: string, type?: string|null}} asset
 * @returns {boolean}
 */
export function isWebp(asset) {
  if ( asset?.type ) return asset.type === "image/webp";
  return /\.webp(?:[?#]|$)/i.test(String(asset?.src ?? ""));
}

/**
 * Is the file already in a format that keeps pictures small (WebP or AVIF)?
 * @param {{src: string, type?: string|null}} asset
 * @returns {boolean}
 */
export const isCompact = compactFormat;

/**
 * What a WebP copy of a file at a size changes, or null when it would change nothing.
 * @param {object} asset
 * @param {number} maxSide   0 keeps the size
 * @returns {{convert: boolean, scaled: boolean, width: number|null, height: number|null}|null}
 */
export function webpPlan(asset, maxSide=0) {
  if ( !asset || !canOptimize(asset) ) return null;
  const {width, height} = asset;
  const size = (width && height) ? targetSize(width, height, maxSide) : {width: width ?? null, height: height ?? null, scaled: false};
  const convert = !isCompact(asset);
  if ( !convert && !size.scaled ) return null;
  return {convert, scaled: size.scaled, width: size.width, height: size.height};
}

/**
 * The files of a scene a WebP copy would change at a size, largest first.
 * @param {object[]} assets         The files of the scene check
 * @param {number} maxSide
 * @param {object} [options]
 * @param {string[]|null} [options.only]   Only these files
 * @param {Set<string>} [options.skip]     Files to leave out (copies the doctor made)
 * @returns {{asset: object, plan: object}[]}
 */
export function webpCandidates(assets, maxSide=0, {only=null, skip=new Set()}={}) {
  return (assets ?? [])
    .filter(a => (!only || only.includes(a.src)) && !skip.has(a.src))
    .map(asset => ({asset, plan: webpPlan(asset, maxSide)}))
    .filter(c => c.plan)
    .sort((a, b) => (b.asset.bytes ?? 0) - (a.asset.bytes ?? 0));
}

/**
 * The files of a scene that are not WebP or AVIF yet, with their bytes.
 * @param {object[]} assets
 * @param {Set<string>} [skip]
 * @returns {{count: number, bytes: number, srcs: string[]}}
 */
export function notWebp(assets, skip=new Set()) {
  const list = webpCandidates(assets, 0, {skip}).filter(c => c.plan.convert);
  return {count: list.length, bytes: list.reduce((s, c) => s + (c.asset.bytes ?? 0), 0), srcs: list.map(c => c.asset.src)};
}

/**
 * The size the dialog starts with for one file: small enough for the players' graphics chips, at most 8192 pixels,
 * one step smaller for a file that is WebP already, the size as it is otherwise.
 * @param {object} asset
 * @param {number} [limit=0]   The largest image the players' graphics chips can show, 0 when unknown
 * @returns {number}
 */
export function suggestedSide(asset, limit=0) {
  const side = Math.max(asset?.width ?? 0, asset?.height ?? 0);
  if ( !side ) return isCompact(asset) ? SIDES[1] : 0;
  if ( (limit > 0) && (side > limit) ) return limit;
  if ( side > IMAGE_LIMITS.sideWarn ) return IMAGE_LIMITS.sideWarn;
  if ( isCompact(asset) ) return SIDES.find(s => (s > 0) && (s < side)) ?? 0;
  return 0;
}

/**
 * The sizes to offer: the usual ones and the suggested one.
 * @param {number} [extra=0]
 * @returns {number[]}
 */
export function sideChoices(extra=0) {
  const sides = new Set(SIDES);
  if ( extra > 0 ) sides.add(extra);
  return [0, ...[...sides].filter(s => s > 0).sort((a, b) => b - a)];
}

/**
 * Can the size as WebP be worked out before converting?
 * @param {object} asset
 * @returns {boolean}
 */
export function canEstimate(asset) {
  const pixels = (asset?.width ?? 0) * (asset?.height ?? 0);
  return !pixels || (pixels <= ESTIMATE_PIXELS);
}

/**
 * Is a copy worth using? A pure format change only when it is smaller.
 * @param {{bytes: number, originalBytes: number}} made
 * @param {{scaled: boolean}} plan
 * @returns {boolean}
 */
export function worthIt(made, plan) {
  return !!plan?.scaled || (made.bytes < made.originalBytes);
}

/* -------------------------------------------- */
/*  Markup                                      */
/* -------------------------------------------- */

const ERRORS = ["animated", "too large", "no webp", "unknown size", "permission"];

/**
 * A reason for people.
 * @param {Error|string} err
 * @returns {string}
 */
function reasonOf(err) {
  const message = String(err?.message ?? err ?? "");
  return ERRORS.includes(message) ? t(`SPD.Optimize.error.${message.replace(" ", "")}`) : message;
}

/**
 * The small line of a row.
 * @param {{asset: object, plan: object}} c
 * @param {object} [state]
 * @param {object|null|undefined} [state.estimate]   undefined while working it out, null when not possible
 * @param {string} [state.status]                     working, done, kept or failed during the conversion
 * @param {number} [state.after]
 * @param {string} [state.reason]
 * @returns {string}
 */
export function rowLine(c, {estimate, status, after, reason}={}) {
  const original = c.asset.bytes === null || c.asset.bytes === undefined ? t("SPD.Webp.unknownBytes") : formatBytes(c.asset.bytes);
  switch ( status ) {
    case "working": return t("SPD.Webp.row.working");
    case "done": return t("SPD.Webp.row.done", {after: formatBytes(after)});
    case "kept": return t("SPD.Webp.row.kept");
    case "failed": return t("SPD.Webp.row.failed", {reason});
  }
  if ( estimate === undefined ) return t(canEstimate(c.asset) ? "SPD.Webp.row.calculating" : "SPD.Webp.row.later", {original});
  if ( estimate === null ) return t("SPD.Webp.row.later", {original});
  if ( estimate.error ) return t("SPD.Webp.row.cannot", {original, reason: estimate.error});
  if ( !worthIt(estimate, c.plan) ) return t("SPD.Webp.row.notSmaller", {original});
  if ( c.plan.scaled ) {
    return t("SPD.Webp.row.scaled", {original, webp: formatBytes(estimate.bytes), px: `${estimate.width} × ${estimate.height}`});
  }
  return t("SPD.Webp.row.sizes", {original, webp: formatBytes(estimate.bytes)});
}

/**
 * The rows of the dialog.
 * @param {{asset: object, plan: object}[]} candidates
 * @param {(c: object) => object} stateOf   Checked, estimate and status of a row
 * @returns {string}   HTML
 */
export function rowsHtml(candidates, stateOf=() => ({})) {
  if ( !candidates.length ) return `<p class="spd-muted spd-webp-empty">${esc(t("SPD.Webp.empty"))}</p>`;
  return candidates.map(c => {
    const state = stateOf(c);
    const roles = [...(c.asset.roles ?? [])].map(r => t(`SPD.Scene.role.${r}`)).join(", ");
    return `<label class="spd-webp-row" data-src="${esc(c.asset.src)}" data-tooltip="${esc(c.asset.src)}">
      <input type="checkbox" name="pick" value="${esc(c.asset.src)}" ${state.checked === false ? "" : "checked"}
        ${state.disabled ? "disabled" : ""}>
      <span class="spd-webp-text"><span class="spd-webp-name"><strong>${esc(fileName(c.asset.src))}</strong>
        <span class="spd-muted">${esc(roles)}</span></span>
        <small data-line>${esc(rowLine(c, state))}</small></span>
    </label>`;
  }).join("");
}

/**
 * The line under the rows: how many are picked and their size before and after.
 * @param {{asset: object, plan: object}[]} picked
 * @param {number} total
 * @param {(c: object) => object} stateOf
 * @returns {string}
 */
export function totalLine(picked, total, stateOf=() => ({})) {
  const before = picked.reduce((s, c) => s + (c.asset.bytes ?? 0), 0);
  const estimates = picked.map(c => stateOf(c).estimate);
  const known = estimates.every(e => e && !e.error && Number.isFinite(e.bytes));
  const data = {count: picked.length, total, before: formatBytes(before)};
  if ( !picked.length || !known ) return t("SPD.Webp.total", data);
  return t("SPD.Webp.totalWebp", {...data, webp: formatBytes(estimates.reduce((s, e) => s + e.bytes, 0))});
}

/**
 * The note that the originals stay.
 * @param {number} count   Images in the dialog
 * @returns {string}
 */
function keepsText(count) {
  return t(count === 1 ? "SPD.Webp.keepsOriginal" : "SPD.Webp.keepsOriginals");
}

/**
 * The content of the dialog.
 * @param {object} options
 * @param {string} options.scene               Name of the scene
 * @param {{asset: object, plan: object}[]} options.candidates
 * @param {number} options.maxSide
 * @param {number[]} options.sides
 * @param {number} [options.quality=0.85]
 * @param {number} [options.others=0]          Other scenes that use these images
 * @param {(c: object) => object} [options.stateOf]
 * @param {boolean} [options.busy=false]       While converting: nothing to change
 * @returns {string}   HTML
 */
export function webpContent({scene, candidates, maxSide, sides, quality=0.85, others=0, stateOf=() => ({}), busy=false}) {
  const sideOptions = sides.map(s => `<option value="${s}" ${s === maxSide ? "selected" : ""}>${esc(s
    ? t("SPD.Optimize.side", {side: s}) : t("SPD.Optimize.keep"))}</option>`).join("");
  const qualityOptions = QUALITIES.map(q => `<option value="${q.value}" ${q.value === quality ? "selected" : ""}>`
    + `${esc(t(`SPD.Optimize.q.${q.key}`))}</option>`).join("");
  const picked = candidates.filter(c => stateOf(c).checked !== false);
  const off = busy ? "disabled" : "";
  return `<div class="spd spd-dialog spd-webp" data-spd-theme="${esc(setting("theme"))}">
    <p>${esc(t("SPD.Webp.intro", {scene}))}</p>
    <div class="spd-webp-options">
      <label class="spd-webp-field"><span>${esc(t("SPD.Optimize.size"))}</span><select name="maxSide" ${off}>${sideOptions}</select></label>
      <label class="spd-webp-field"><span>${esc(t("SPD.Optimize.quality"))}</span><select name="quality" ${off}>${qualityOptions}</select></label>
    </div>
    <div class="spd-webp-list" data-rows>${rowsHtml(candidates, stateOf)}</div>
    <p class="spd-webp-total" data-total ${candidates.length > 1 ? "" : "hidden"}>${esc(totalLine(picked, candidates.length, stateOf))}</p>
    <label class="spd-check" data-others ${others ? "" : "hidden"}><input type="checkbox" name="others" checked ${off}>
      <span data-others-text>${esc(t("SPD.Optimize.others", {count: others}))}</span></label>
    <p class="spd-muted" data-keeps>${esc(keepsText(candidates.length))}</p></div>`;
}

/* -------------------------------------------- */
/*  The flow                                    */
/* -------------------------------------------- */

/**
 * The other scenes that use any of these files.
 * @param {string[]} srcs
 * @param {Scene} scene
 * @returns {Scene[]}
 */
function otherScenes(srcs, scene) {
  const found = new Map();
  for ( const src of srcs ) {
    for ( const s of scenesUsing(src) ) if ( s.id !== scene.id ) found.set(s.id, s);
  }
  return [...found.values()];
}

/**
 * Convert images of a scene to WebP: pick, see the sizes, convert.
 * @param {Scene} scene
 * @param {object[]} assets    The files of the scene check
 * @param {object} [options]
 * @param {string[]|null} [options.only]     Only these files (one row of the file list)
 * @param {number} [options.maxSide]         The size to start with
 * @param {Set<string>} [options.skip]       Copies the doctor made, left out
 * @returns {Promise<{copies: number, scenes: number}|null>}   null when nothing changed
 */
export async function webpFlow(scene, assets, {only=null, maxSide=0, skip=new Set()}={}) {
  const {DialogV2} = foundry.applications.api;
  const ctx = {
    maxSide, quality: 0.85, candidates: [], gen: 0, form: null, busy: false,
    cache: new Map(),
    picks: new Map(),        // src -> checked, kept across sizes
    auto: new Set(),         // src that were unticked because WebP would not be smaller
    status: new Map()        // src -> {status, after, reason} during the conversion
  };
  const sides = sideChoices(maxSide);
  const keyOf = src => `${src}|${ctx.maxSide}|${ctx.quality}`;
  const stateOf = c => {
    const cached = ctx.cache.get(keyOf(c.asset.src));
    const estimate = cached ?? (canEstimate(c.asset) ? undefined : null);
    return {checked: ctx.picks.get(c.asset.src) !== false, disabled: !!cached?.error || ctx.busy,
      estimate, ...(ctx.status.get(c.asset.src) ?? {})};
  };
  const pickedOf = () => ctx.candidates.filter(c => ctx.picks.get(c.asset.src) !== false && !ctx.cache.get(keyOf(c.asset.src))?.error);
  const plan = () => {
    ctx.candidates = webpCandidates(assets, ctx.maxSide, {only, skip});
  };
  plan();
  if ( !ctx.candidates.length && !only ) {
    ui.notifications.info(t("SPD.Webp.nothing"));
    return null;
  }

  const element = () => ctx.form;
  const refreshTotal = () => {
    const form = element();
    if ( !form ) return;
    const total = form.querySelector("[data-total]");
    if ( total ) {
      total.textContent = totalLine(pickedOf(), ctx.candidates.length, stateOf);
      total.hidden = ctx.candidates.length <= 1;
    }
    const keeps = form.querySelector("[data-keeps]");
    if ( keeps ) keeps.textContent = keepsText(ctx.candidates.length);
    const others = otherScenes(ctx.candidates.map(c => c.asset.src), scene).length;
    const box = form.querySelector("[data-others]");
    if ( box ) {
      box.hidden = !others;
      box.querySelector("[data-others-text]").textContent = t("SPD.Optimize.others", {count: others});
    }
    const button = form.closest(".application")?.querySelector('button[data-action="convert"]');
    if ( button && !ctx.busy ) button.disabled = !pickedOf().length;
  };
  const refreshRow = c => {
    const row = element()?.querySelector(`.spd-webp-row[data-src="${CSS.escape(c.asset.src)}"]`);
    if ( !row ) return;
    const state = stateOf(c);
    row.querySelector("[data-line]").textContent = rowLine(c, state);
    const box = row.querySelector('input[name="pick"]');
    box.checked = state.checked && !state.estimate?.error;
    box.disabled = state.disabled;
  };
  const refreshRows = () => {
    const list = element()?.querySelector("[data-rows]");
    if ( list ) list.innerHTML = rowsHtml(ctx.candidates, stateOf);
    refreshTotal();
  };
  const estimateAll = async () => {
    const gen = ++ctx.gen;
    for ( const c of ctx.candidates ) {
      if ( (gen !== ctx.gen) || !element()?.isConnected || ctx.busy ) return;
      const key = keyOf(c.asset.src);
      if ( !ctx.cache.has(key) && canEstimate(c.asset) ) {
        try {
          ctx.cache.set(key, await makeOptimized(c.asset.src, {maxSide: ctx.maxSide, quality: ctx.quality}));
        } catch(err) {
          ctx.cache.set(key, {error: reasonOf(err)});
        }
      }
      if ( gen !== ctx.gen ) return;
      const made = ctx.cache.get(key);
      // A copy that would not be smaller starts unticked, once per file
      if ( made && !made.error && !worthIt(made, c.plan) && !ctx.auto.has(c.asset.src) ) {
        ctx.auto.add(c.asset.src);
        ctx.picks.set(c.asset.src, false);
      }
      refreshRow(c);
      refreshTotal();
    }
  };

  let work = null;
  const convert = async () => {
    ctx.busy = true;
    ++ctx.gen;
    const picked = pickedOf();
    const others = ctx.form?.elements?.others;
    const useOthers = others ? (others.checked && !others.closest("[data-others]")?.hidden) : false;
    ctx.form?.querySelectorAll?.("select, input").forEach(el => el.disabled = true);
    const copies = [];
    const kept = [];
    const failed = [];
    for ( const c of picked ) {
      const src = c.asset.src;
      ctx.status.set(src, {status: "working"});
      refreshRow(c);
      try {
        const cached = ctx.cache.get(keyOf(src));
        const made = (cached && !cached.error) ? cached : await makeOptimized(src, {maxSide: ctx.maxSide, quality: ctx.quality});
        if ( !worthIt(made, c.plan) ) {
          kept.push(fileName(src));
          ctx.status.set(src, {status: "kept"});
        }
        else {
          const path = await storeOptimized(made.file);
          copies.push({from: src, to: path, before: made.originalBytes, after: made.bytes});
          ctx.status.set(src, {status: "done", after: made.bytes});
        }
      } catch(err) {
        console.error(`${MODULE_ID} | WebP copy of ${src} failed`, err);
        failed.push(`${fileName(src)}: ${reasonOf(err)}`);
        ctx.status.set(src, {status: "failed", reason: reasonOf(err)});
      }
      refreshRow(c);
    }
    let result = null;
    if ( copies.length ) {
      const scenes = [scene, ...(useOthers ? otherScenes(copies.map(c => c.from), scene) : [])];
      const used = await useCopies(scenes, copies);
      forgetProbes([...copies.map(c => c.from), ...copies.map(c => c.to)]);
      const saved = Math.max(0, copies.reduce((s, c) => s + (c.before - c.after), 0));
      ui.notifications.info(copies.length === 1
        ? t("SPD.Webp.done.one", {file: fileName(copies[0].from), saved: formatBytes(saved), scenes: used.scenes})
        : t("SPD.Webp.done.many", {count: copies.length, saved: formatBytes(saved), scenes: used.scenes}));
      result = {copies: copies.length, scenes: used.scenes};
    }
    if ( kept.length ) ui.notifications.info(t("SPD.Webp.kept", {files: kept.join(", ")}));
    if ( failed.length ) ui.notifications.error(t("SPD.Optimize.failed", {reason: failed.join(", ")}));
    if ( !copies.length && !failed.length && kept.length ) ui.notifications.info(t("SPD.Webp.unchanged"));
    return result;
  };

  const choice = await DialogV2.wait({
    window: {title: t("SPD.Webp.title"), icon: "fa-solid fa-file-image"},
    position: {width: 500},
    content: webpContent({scene: scene.navName || scene.name, candidates: ctx.candidates, maxSide: ctx.maxSide, sides,
      quality: ctx.quality, others: otherScenes(ctx.candidates.map(c => c.asset.src), scene).length, stateOf}),
    buttons: [
      {action: "convert", label: t("SPD.Webp.convert"), icon: "fa-solid fa-file-image", default: true,
        callback: async () => {
          work = convert();
          return work;
        }},
      {action: "cancel", label: t("SPD.Optimize.cancel"), callback: () => null}
    ],
    render: (event, dialog) => {
      const root = dialog?.element ?? event?.target?.element;
      ctx.form = root?.querySelector("form") ?? root;
      const form = ctx.form;
      if ( !form ) return;
      form.addEventListener("change", ev => {
        const target = ev.target;
        if ( target.name === "pick" ) {
          ctx.picks.set(target.value, target.checked);
          refreshTotal();
        }
        else if ( (target.name === "maxSide") || (target.name === "quality") ) {
          ctx.maxSide = Number(form.elements.maxSide.value);
          ctx.quality = Number(form.elements.quality.value);
          plan();
          refreshRows();
          estimateAll();
        }
      });
      refreshTotal();
      // After the first paint, so the dialog shows at once
      setTimeout(estimateAll, 50);
    },
    rejectClose: false
  }).catch(() => null);
  ++ctx.gen;
  // Closing the window while converting does not stop the conversion, its result still counts
  if ( work ) return await work;
  return choice && typeof choice === "object" ? choice : null;
}
