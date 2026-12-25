/**
 * The window "Players see nothing": who, why, and the repair that helps against this cause. It opens by itself when a
 * problem lasts (sight-watch.mjs), stays while the GM repairs, shows that the players see again, and closes then.
 */

const {ApplicationV2, HandlebarsApplicationMixin} = foundry.applications.api;

import {MODULE_ID, TEMPLATES, isShown, setting, t} from "./config.mjs";
import {sampleBlocked} from "./samples.mjs";
import {bringToLevel, doneSteps, lightScene, placeCharacters, revealTokens, showWholeMap, switchSightOn, undoStep} from "./sight-fixes.mjs";
import {cancelPreview} from "./sight-preview.mjs";
import {BLACK, planPlaces} from "./sight-rules.mjs";
import {dismissScene, isMuted, listNames, muteScene, onSightChange, sceneFacts, sightState} from "./sight-watch.mjs";

/** Milliseconds until a repaired map counts as seen without a report of the player's client. */
const REPORT_WAIT = 6000;

/** Milliseconds the window stays after everyone sees the map. */
const CLOSE_AFTER = 6000;

/** The button of a row by cause. "noToken" and "dark" have none, they are repaired for everyone at once. */
const ROW_BUTTONS = {
  noRight: {step: "rights", icon: "fa-solid fa-user-lock", best: true},
  sightOff: {step: "sight", icon: "fa-solid fa-eye", best: true},
  hidden: {step: "reveal", icon: "fa-solid fa-eye", best: true},
  otherLevel: {step: "level", icon: "fa-solid fa-layer-group", best: true},
  noCharacter: {step: "assign", icon: "fa-solid fa-user-tag"}
};

export class SightWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: "spd-sight",
    classes: ["spd", "spd-sight"],
    window: {title: "SPD.Sight.title", icon: "fa-solid fa-eye-slash", minimizable: false, resizable: false},
    position: {width: 420, height: "auto"},
    actions: {
      place: SightWindow.#onPlace,
      show: SightWindow.#onShow,
      light: SightWindow.#onLight,
      row: SightWindow.#onRow,
      undo: SightWindow.#onUndo,
      intended: SightWindow.#onIntended,
      openSettings: SightWindow.#onOpenSettings
    }
  };

  /** @override */
  static PARTS = {body: {template: `${TEMPLATES}/sight.hbs`}};

  /** The scene the window is about. */
  scene = null;

  /** Made-up data of a sample window: {state, steps, fresh}. */
  sample = null;

  /** Players who had a problem since the window opened, and since when they do not have it any more. */
  #known = new Map();

  /** The GM's choices: character by player, and whether to light the scene. */
  #picks = new Map();
  #light = null;

  /** Closed because the players see again, not by hand. */
  #solved = false;

  #busy = false;
  #off = null;
  #timer = null;

  /** @override */
  get title() {
    return t("SPD.Sight.title");
  }

  /** The state of the scene right now. */
  #state() {
    return this.sample ? this.sample.state : sightState(this.scene);
  }

  /** @override */
  async _renderFrame(options) {
    const frame = await super._renderFrame(options);
    const close = frame.querySelector(".window-header [data-action=close]");
    if ( close ) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "header-control icon fa-solid fa-gear";
      button.dataset.action = "openSettings";
      button.dataset.tooltip = t("SPD.Action.settings");
      button.setAttribute("aria-label", t("SPD.Action.settings"));
      close.before(button);
    }
    return frame;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const state = this.#state();
    const now = Date.now();
    const isProblem = row => (row.cause === "dark") || (BLACK.has(row.cause)
      && ((row.cause !== "noCharacter") || state.alarmed.some(r => r.id === row.id)));
    let waiting = 0;
    const rows = [];
    const seeing = [];
    for ( const row of state.rows ) {
      const problem = isProblem(row);
      if ( problem ) this.#known.set(row.id, null);
      const watched = (row.cause === "noCharacter") && !problem;
      if ( !problem && !watched && !this.#known.has(row.id) && !this.sample?.fresh ) {
        if ( row.cause === "fine" ) seeing.push(row.name);
        continue;
      }
      if ( !problem && !watched && !this.#known.get(row.id) ) this.#known.set(row.id, now);
      const age = this.sample ? (row.age ?? 0) : now - (this.#known.get(row.id) ?? now);
      const checking = !problem && !watched && (row.cause === "fine") && !row.confirmed && (age < REPORT_WAIT);
      if ( checking ) waiting++;
      rows.push(this.#viewRow(row, {problem, checking}));
    }
    const problems = rows.filter(r => r.css === "bad").length;
    const black = state.rows.some(r => isProblem(r) && (r.cause !== "dark"));
    const count = state.missing.length;
    // One button stands out: the repair that fits best. A picture needs no tokens, everything else does.
    const best = state.picture ? "show" : (count ? "place" : (rows.some(r => r.button?.best) ? "row" : "show"));
    for ( const row of rows ) if ( row.button ) row.button.primary = row.button.best && (best === "row");
    this.#light ??= this.sample?.light ?? null;
    const steps = this.sample ? this.sample.steps : doneSteps(this.scene);
    const solved = !problems && !waiting && (this.#known.size > 0);
    Object.assign(context, {
      intro: this.#intro(state, {problems, black, waiting}),
      done: !problems && !waiting,
      rows,
      seeing: seeing.length ? t("SPD.Sight.seeing", {names: listNames(seeing)}) : "",
      place: count ? {label: t(count === 1 ? "SPD.Sight.placeOne" : "SPD.Sight.placeMany"), primary: best === "place"} : null,
      lightNow: (!black && state.canLight && rows.some(r => r.cause === "dark")),
      show: black ? {primary: best === "show", hint: this.#showHint(state)} : null,
      light: (count && !state.lit) ? {checked: this.#light ?? state.suggestLight} : null,
      undo: steps.length ? t("SPD.Sight.undo", {what: steps.at(-1)}) : "",
      intended: problems > 0,
      footer: (steps.length > 0) || (problems > 0)
    });
    clearTimeout(this.#timer);
    if ( !this.sample && waiting ) this.#timer = setTimeout(() => this.#refresh(), REPORT_WAIT / 3);
    else if ( !this.sample && solved ) this.#timer = setTimeout(() => this.#closeSolved(), CLOSE_AFTER);
    this.#solved = !problems;
    return context;
  }

  #intro(state, {problems, black, waiting}) {
    const scene = this.sample ? this.sample.name : (this.scene.navName || this.scene.name);
    if ( black ) return t("SPD.Sight.intro.black", {scene});
    if ( problems ) return t("SPD.Sight.intro.dark", {scene});
    if ( waiting ) return t("SPD.Sight.intro.checking", {scene});
    return t(state.rows.length ? "SPD.Sight.intro.fine" : "SPD.Sight.intro.nobody", {scene});
  }

  /** What "Show the whole map" shows apart from the map. */
  #showHint(state) {
    return state.strangers ? t("SPD.Sight.showHintNpcs", {count: state.strangers}) : t("SPD.Sight.showHint");
  }

  /**
   * One player for the template.
   * @param {object} row
   * @param {{problem: boolean, checking: boolean}} status
   * @returns {object}
   */
  #viewRow(row, {problem, checking}) {
    let key = row.cause;
    if ( checking ) key = "checking";
    else if ( (key === "fine") && !row.confirmed ) key = "fineLikely";
    else if ( (key === "noToken") && row.explored ) key = "noTokenExplored";
    const button = problem ? ROW_BUTTONS[row.cause] : null;
    const pick = this.#picks.get(row.id) ?? row.characters[0]?.id;
    return {
      id: row.id,
      cause: row.cause,
      name: row.name,
      color: row.color,
      css: problem ? "bad" : checking ? "wait" : (row.cause === "fine") ? "good" : "none",
      icon: problem ? "fa-solid fa-eye-slash" : checking ? "fa-solid fa-spinner fa-spin"
        : (row.cause === "fine") ? "fa-solid fa-eye" : "fa-solid fa-circle-info",
      text: t(`SPD.Sight.cause.${key}`),
      button: button ? {...button, label: t(`SPD.Sight.step.${button.step}`)} : null,
      choices: (problem && (row.cause === "noToken") && (row.characters.length > 1))
        ? row.characters.map(c => ({id: c.id, name: c.name, selected: c.id === pick})) : null
    };
  }

  /** @override */
  _onRender(context, options) {
    super._onRender(context, options);
    this.element.dataset.spdTheme = setting("theme");
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("change", event => {
      const el = event.target;
      if ( el.name === "spd-character" ) this.#picks.set(el.dataset.user, el.value);
      if ( el.name === "spd-light" ) this.#light = el.checked;
    });
    if ( !this.sample ) this.#off = onSightChange(() => this.#refresh());
  }

  /** @override */
  _onClose(options) {
    super._onClose(options);
    this.#off?.();
    this.#off = null;
    clearTimeout(this.#timer);
    // The GM may still choose a place on the map
    if ( this.#busy ) cancelPreview();
    // Closed by hand while somebody still sees nothing: quiet until the scene is activated again
    if ( !this.sample && !this.#solved ) dismissScene(this.scene.id);
  }

  /** Draw the state again. Not while the GM works in the window or chooses a place on the map. */
  #refresh() {
    if ( !this.rendered || this.#busy ) return;
    if ( !game.scenes.has(this.scene.id) || isMuted(this.scene) ) {
      this.#solved = true;
      this.close();
      return;
    }
    const active = document.activeElement;
    if ( this.element.contains(active) && active.matches("select") ) return;
    this.render();
  }

  /** Close after everyone sees the map, but not under the pointer: the GM may want to undo. */
  #closeSolved() {
    if ( !this.rendered || this.#busy ) return;
    if ( this.element.matches(":hover") ) {
      this.#timer = setTimeout(() => this.#closeSolved(), 2000);
      return;
    }
    this.close();
  }

  /**
   * Run a repair, once at a time.
   * @param {() => Promise<*>} fn
   */
  async #work(fn) {
    if ( this.sample ) return sampleBlocked();
    if ( this.#busy ) return;
    this.#busy = true;
    for ( const button of this.element.querySelectorAll(".window-content button") ) button.disabled = true;
    try {
      await fn();
    } catch(err) {
      console.error(err);
      ui.notifications.error(t("SPD.Sight.failed", {error: err.message ?? String(err)}));
    } finally {
      this.#busy = false;
      if ( this.rendered ) this.render();
    }
  }

  static async #onPlace() {
    await this.#work(async () => {
      const state = sightState(this.scene);
      const plan = planPlaces(state.missing, this.#picks);
      const light = this.element.querySelector("[name=spd-light]")?.checked ? state.facts : null;
      // The window would lie over the map
      this.element.classList.add("spd-away");
      try {
        await placeCharacters(this.scene, plan.map(p => p.actorId), {light, userIds: plan.map(p => p.userId)});
      } finally {
        this.element?.classList.remove("spd-away");
      }
    });
  }

  static async #onShow() {
    await this.#work(() => showWholeMap(this.scene));
  }

  static async #onLight() {
    await this.#work(() => lightScene(this.scene, sceneFacts(this.scene)));
  }

  static async #onRow(event, target) {
    const userId = target.closest("[data-user]").dataset.user;
    await this.#work(async () => {
      const state = sightState(this.scene);
      const row = state.rows.find(r => r.id === userId);
      if ( !row ) return;
      const level = this.scene.tokens.get(row.tokenIds[0])?._source.level;
      switch ( target.dataset.step ) {
        case "level": return bringToLevel(this.scene, [userId], level);
        case "sight":
          await switchSightOn(this.scene, row.tokenIds);
          return bringToLevel(this.scene, [userId], level);
        case "reveal":
          await revealTokens(this.scene, row.tokenIds);
          return bringToLevel(this.scene, [userId], level);
        case "assign": return void game.users.get(userId)?.sheet.render({force: true});
        case "rights": {
          const actor = game.actors.get(this.scene.tokens.get(row.tokenIds[0])?.actorId);
          if ( actor ) new foundry.applications.apps.DocumentOwnershipConfig({document: actor}).render({force: true});
        }
      }
    });
  }

  static async #onUndo() {
    await this.#work(() => undoStep(this.scene));
  }

  static async #onIntended() {
    await this.#work(async () => {
      await muteScene(this.scene, true);
      ui.notifications.info(t("SPD.Sight.muted"));
      this.#solved = true;
      await this.close();
    });
  }

  static async #onOpenSettings() {
    const sheet = game.settings.sheet;
    await sheet.render({force: true, tab: {categories: MODULE_ID}});
    try {
      sheet.changeTab(MODULE_ID, "categories");
    } catch(err) {
      console.warn(`${MODULE_ID} | The settings have no tab for this module`, err);
    }
    sheet.bringToFront?.();
  }
}

/** The one window, and the opening that is on its way. */
let current = null;
let opening = null;

/**
 * Is the window open, opening or closing? One window at a time: a second one with the same id would push the first
 * out of the page.
 * @returns {boolean}
 */
export function isSightShown() {
  return !!opening || isShown(current);
}

/**
 * Is the window open for this scene?
 * @param {Scene} scene
 * @returns {boolean}
 */
export function isSightShownFor(scene) {
  return isShown(current) && (current.scene.id === scene.id);
}

/**
 * Open the window for a scene.
 * @param {Scene} scene
 * @returns {Promise<SightWindow|null>}
 */
export function openSightWindow(scene) {
  if ( !game.user.isGM || !scene ) return Promise.resolve(null);
  const mine = (opening ?? Promise.resolve()).catch(() => {}).then(() => open(scene)).finally(() => {
    if ( opening === mine ) opening = null;
  });
  opening = mine;
  return mine;
}

async function open(scene) {
  if ( isSightShownFor(scene) ) await current.render({force: true});
  else {
    // Waits for a window that is just closing
    if ( current ) await current.close();
    current = new SightWindow();
    current.scene = scene;
    await current.render({force: true, position: {left: 120, top: 120}});
  }
  current.bringToFront?.();
  return current;
}
