/**
 * Small dialogs: the step-by-step guides and the question before a reload. The WebP copies have their own file
 * (webp-flow.mjs).
 */

import {esc, setting, t} from "./config.mjs";

const {DialogV2} = foundry.applications.api;

/**
 * Turn a guide text into HTML: one step per line, `code` becomes a field to copy.
 * @param {string} text
 * @returns {string}
 */
export function guideHtml(text) {
  const line = s => esc(s).replace(/`([^`]+)`/g, (m, code) =>
    `<code class="spd-copy" data-copy="${code}" data-tooltip="${esc(t("SPD.Guide.copy"))}">${code}</code>`);
  const steps = String(text ?? "").split("\n").map(s => s.trim()).filter(Boolean);
  return `<ol class="spd-steps">${steps.map(s => `<li>${line(s)}</li>`).join("")}</ol>`;
}

/**
 * Show a guide.
 * @param {string} id
 * @returns {Promise<void>}
 */
export async function showGuide(id) {
  await DialogV2.prompt({
    window: {title: t(`SPD.Guide.${id}.title`), icon: "fa-solid fa-list-check"},
    position: {width: 460},
    content: guideContent(id),
    ok: {label: t("SPD.Guide.close"), icon: "fa-solid fa-check"},
    render: (event, dialog) => bindCopy(dialog.element ?? event?.target?.element)
  }).catch(() => null);
}

/**
 * The content of a guide.
 * @param {string} id
 * @returns {string}   HTML
 */
export function guideContent(id) {
  const intro = game.i18n.has(`SPD.Guide.${id}.intro`) ? `<p>${esc(t(`SPD.Guide.${id}.intro`))}</p>` : "";
  const outro = game.i18n.has(`SPD.Guide.${id}.outro`) ? `<p class="spd-muted">${esc(t(`SPD.Guide.${id}.outro`))}</p>` : "";
  return `<div class="spd spd-guide" data-spd-theme="${esc(setting("theme"))}">${intro}`
    + `${guideHtml(t(`SPD.Guide.${id}.steps`))}${outro}</div>`;
}

/**
 * Make the code fields of an element copy their text on click.
 * @param {HTMLElement} element
 */
export function bindCopy(element) {
  element?.querySelectorAll?.("[data-copy]").forEach(el => el.addEventListener("click", () => {
    game.clipboard?.copyPlainText?.(el.dataset.copy);
    ui.notifications.info(t("SPD.Guide.copied", {text: el.dataset.copy}));
  }));
}

/**
 * Ask whether to reload now.
 * @returns {Promise<boolean>}
 */
export async function confirmReload() {
  const yes = await DialogV2.confirm({
    window: {title: t("SPD.Reload.title"), icon: "fa-solid fa-rotate-right"},
    content: reloadContent(),
    yes: {label: t("SPD.Reload.now")},
    no: {label: t("SPD.Reload.later")}
  }).catch(() => false);
  if ( yes ) foundry.utils.debouncedReload?.() ?? window.location.reload();
  return !!yes;
}

/**
 * The text of the question before a reload.
 * @returns {string}   HTML
 */
export function reloadContent() {
  return `<p>${esc(t("SPD.Reload.text"))}</p>`;
}
