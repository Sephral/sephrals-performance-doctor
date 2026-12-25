/**
 * The preview while the GM chooses where the characters go: their pictures follow the pointer over the map, a click
 * places them, a right click or Escape cancels, Shift leaves the grid. It lies as a layer over the map, so it works
 * the same on Foundry 13 and 14.
 */

import {esc, t} from "./config.mjs";

/** The preview that runs right now, if any. */
let running = null;

/** Cancel the running preview. */
export function cancelPreview() {
  running?.finish(null);
}

/**
 * The inside of the hint at the bottom of the screen.
 * @param {string} label
 * @returns {string}   HTML
 */
export function hintHtml(label) {
  return `<i class="fa-solid fa-user-plus" inert></i><span><strong>${esc(label)}</strong>`
    + `<small>${esc(t("SPD.Sight.place.keys"))}</small></span>`;
}

export class TokenPreview {
  /**
   * @param {object} options
   * @param {(center: {x: number, y: number}, snap: boolean) => {x: number, y: number, width: number, height: number,
   *   src: string}[]} options.layout   The tokens on the scene for a center point, in pixels
   * @param {string} options.label      What a click does
   */
  constructor({layout, label}) {
    this.layout = layout;
    this.label = label;
    this.point = null;
    this.shift = false;
    this.frame = null;
    this.resolve = null;
    this.handlers = {};
    this.hooks = [];
  }

  /**
   * Show the preview and wait for the click.
   * @returns {Promise<{center: {x: number, y: number}, snap: boolean}|null>}   null when cancelled
   */
  choose() {
    cancelPreview();
    running = this;
    return new Promise(resolve => {
      this.resolve = resolve;
      this.layer = document.createElement("div");
      this.layer.className = "spd-place-layer";
      this.hint = document.createElement("div");
      this.hint.className = "spd-place-hint";
      this.hint.innerHTML = hintHtml(this.label);
      // Above the hotbar, whatever its size in this version and scale
      const bar = document.getElementById("hotbar")?.getBoundingClientRect();
      if ( bar?.height ) this.hint.style.bottom = `${Math.round(window.innerHeight - bar.top + 12)}px`;
      document.body.append(this.layer, this.hint);
      this.#listen();
      const mouse = canvas.mousePosition;
      if ( mouse ) this.point = {x: mouse.x, y: mouse.y};
      this.#schedule();
    });
  }

  #listen() {
    const board = canvas.app?.view;
    const stop = event => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const at = event => canvas.canvasCoordinatesFromClient({x: event.clientX, y: event.clientY});
    this.handlers.pointermove = event => {
      this.shift = event.shiftKey;
      this.point = at(event);
      this.#schedule();
    };
    this.handlers.pointerdown = event => {
      // A right click cancels everywhere, also over a window. A left click only places on the map.
      const cancel = event.button !== 0;
      if ( !cancel && (event.target !== board) ) return;
      stop(event);
      if ( cancel ) {
        // The context menu that follows the right click must not open
        window.addEventListener("contextmenu", stop, {capture: true, once: true});
        setTimeout(() => window.removeEventListener("contextmenu", stop, {capture: true}), 1000);
        this.finish(null);
        return;
      }
      this.finish({center: at(event), snap: !event.shiftKey});
    };
    const block = event => {
      if ( event.target === board ) stop(event);
    };
    for ( const type of ["pointerup", "click", "dblclick", "contextmenu"] ) this.handlers[type] = block;
    this.handlers.keydown = event => {
      if ( event.key === "Escape" ) {
        stop(event);
        this.finish(null);
      }
      else if ( event.key === "Shift" ) {
        this.shift = true;
        this.#schedule();
      }
    };
    this.handlers.keyup = event => {
      if ( event.key !== "Shift" ) return;
      this.shift = false;
      this.#schedule();
    };
    for ( const [type, fn] of Object.entries(this.handlers) ) window.addEventListener(type, fn, true);
    this.hooks = [["canvasPan", Hooks.on("canvasPan", () => this.#schedule())],
      ["canvasTearDown", Hooks.on("canvasTearDown", () => this.finish(null))]];
  }

  /** Draw on the next frame. */
  #schedule() {
    this.frame ??= requestAnimationFrame(() => {
      this.frame = null;
      this.#draw();
    });
  }

  #draw() {
    if ( !this.layer || !this.point || !canvas.ready ) return;
    const scale = canvas.stage.scale.x;
    this.layer.innerHTML = this.layout(this.point, !this.shift).map(token => {
      const p = canvas.clientCoordinatesFromCanvas({x: token.x, y: token.y});
      const src = esc(token.src || "icons/svg/mystery-man.svg");
      const media = /\.(?:webm|mp4|m4v|ogv)(?:[?#]|$)/i.test(src) ? `<video src="${src}" muted autoplay loop playsinline></video>`
        : `<img src="${src}" alt="" draggable="false">`;
      return `<div class="spd-place-token" style="left:${p.x}px;top:${p.y}px;width:${token.width * scale}px;`
        + `height:${token.height * scale}px">${media}</div>`;
    }).join("");
  }

  /**
   * End the preview.
   * @param {{center: {x: number, y: number}, snap: boolean}|null} result
   */
  finish(result) {
    if ( running === this ) running = null;
    if ( this.frame ) cancelAnimationFrame(this.frame);
    this.frame = null;
    for ( const [type, fn] of Object.entries(this.handlers) ) window.removeEventListener(type, fn, true);
    for ( const [name, id] of this.hooks ) Hooks.off(name, id);
    this.hooks = [];
    this.layer?.remove();
    this.hint?.remove();
    this.layer = this.hint = null;
    const resolve = this.resolve;
    this.resolve = null;
    resolve?.(result);
  }
}
