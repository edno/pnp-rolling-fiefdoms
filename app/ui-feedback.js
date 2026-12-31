/**
 * UI Feedback - Action banners, hints, and user feedback messages
 * 
 * This module contains functions for displaying user feedback including:
 * - Action banner messages (primary user guidance)
 * - Turn hints and helper text
 */

import { actionBannerEl } from "./dom-manager.js";
import { requiredWorkers } from "./rules.js";
import { t, escapeHtml } from "./i18n.js";
import { isCompactLayout } from "./layout-mode.js";

/**
 * Wrap a button's label so it renders inline styled like the real button
 * (see .btn-label-inline in styles.css), for use inside t()-interpolated hints.
 * When targetId is provided, the inline label is itself a real button that
 * triggers the control with that id (see delegated click handler in app.js).
 */
export function formatButtonLabelHtml(label, targetId) {
  if (targetId) {
    return `<button type="button" class="btn-label-inline btn-inline-action" data-target="${escapeHtml(targetId)}">${escapeHtml(label)}</button>`;
  }
  return `<span class="btn-label-inline">${escapeHtml(label)}</span>`;
}

/** Target ids of the inline action buttons (see formatButtonLabelHtml) in a banner message. */
export function inlineActionTargets(html) {
  return Array.from(String(html ?? "").matchAll(/btn-inline-action" data-target="([^"]*)"/g), (match) => match[1]);
}

// The message the banner is showing right now, including a flashed hint.
let shownMessage = "";

export function currentInlineActions() {
  return inlineActionTargets(shownMessage);
}

// Ids of inline-action targets the app has hidden (their inline twin is then disabled).
const hiddenTargets = new Set();

export function setTargetShown(id, shown) {
  if (shown) hiddenTargets.delete(id);
  else hiddenTargets.add(id);
}

/**
 * app.js owns syncActionBarState() (it reads/toggles classes on #actionBar,
 * which this module doesn't have references to) but flashHint() needs to
 * re-run it whenever it replaces/restores the banner HTML, since that HTML
 * determines `.has-inline-roll` / `.has-inline-finish`. Registered once from
 * app.js to avoid a circular import.
 */
let actionBarSyncHook = null;
export function registerActionBarSync(fn) {
  actionBarSyncHook = fn;
}

/**
 * Keep inline-action buttons inside the action banner disabled/enabled in
 * sync with the real controls they target (#rollBtn, #finishActivation).
 */
export function syncInlineActionButtons() {
  if (!actionBannerEl) return;
  const inlineButtons = actionBannerEl.querySelectorAll(".btn-inline-action");
  inlineButtons.forEach((btn) => {
    const target = document.getElementById(btn.dataset.target);
    const targetUnavailable = !target || target.disabled || hiddenTargets.has(btn.dataset.target);
    btn.disabled = targetUnavailable;
  });
}

const SCORE_RANKS = [
  { min: 90, titleKey: "score.rankLegendaryTitle", descriptionKey: "score.rankLegendaryDesc" },
  { min: 80, titleKey: "score.rankIllustriousTitle", descriptionKey: "score.rankIllustriousDesc" },
  { min: 70, titleKey: "score.rankDistinguishedTitle", descriptionKey: "score.rankDistinguishedDesc" },
  { min: 60, titleKey: "score.rankProsperousTitle", descriptionKey: "score.rankProsperousDesc" },
  { min: 50, titleKey: "score.rankModestTitle", descriptionKey: "score.rankModestDesc" },
  { min: 0, titleKey: "score.rankForgottenTitle", descriptionKey: "score.rankForgottenDesc" },
];

function describeScoreRank(score) {
  const numeric = Number(score) || 0;
  const entry = SCORE_RANKS.find((rank) => numeric >= rank.min) || SCORE_RANKS[SCORE_RANKS.length - 1];
  return { title: t(entry.titleKey), description: t(entry.descriptionKey) };
}

/**
 * Turn phases for determining current game state
 */
export const TURN_PHASE = {
  AWAIT_ROLL: "awaiting-roll",
  SPLITTING: "splitting",
  BUILDING: "building",
  POPULATION: "population",
  BARRICADE: "barricade",
  CENTER_BUILDING: "center-building",
  FORFEIT: "forfeit",
  PESTILENCE: "pestilence",
  ACTIVATION: "activation",
  ACTIVATION_DONE: "activation-complete",
};

/**
 * Generate text for non-active turn auto-hint
 */
export function nonActiveAutoHintText(soloSwapAvailable = false) {
  const base = t("turn.nonActive");
  return soloSwapAvailable ? t("turn.nonActiveWithSwap", { base }) : base;
}

function pendingPlotBannerText(pending) {
  const row = pending.r + 1;
  const col = pending.c + 1;
  if (pending.kind === "build") {
    return t("confirm.pendingBuild", { building: t(`buildings.${pending.code}`), row, col });
  }
  if (pending.kind === "forfeit") {
    return t("confirm.pendingForfeit", { row, col });
  }
  return t("confirm.pendingPopulation", { row, col });
}

/**
 * Generate the primary action message for the user
 * currentPhase must be passed in from app.js since it has complex logic
 */
export function actionMessage(state, currentPhase, options = {}) {
  const { currentScore } = options;

  // A placement awaiting Confirm takes priority over any override.
  if (state.pendingPlot) return pendingPlotBannerText(state.pendingPlot);
  if (state.bannerOverride) return state.bannerOverride;
  const phase = currentPhase;

  if (phase === TURN_PHASE.ACTIVATION_DONE) {
    const score = typeof state.finalScore === "number"
      ? state.finalScore
      : currentScore?.({ allowPopulationActivation: true }).total || 0;
    const rank = describeScoreRank(score);
    return t("score.label", { score, title: rank.title, description: rank.description });
  }

  if (phase === TURN_PHASE.ACTIVATION) {
    const anyRemaining = state.board.some((row, r) =>
      row.some((cell, c) => {
        if (!cell.building || cell.forfeited || cell.activationForfeit) return false;
        const req = requiredWorkers(cell);
        const filled = Math.max(0, state.workerAllocations?.[r]?.[c] || 0);
        return req > filled;
      }),
    );
    if (state.activationSelection.pop) {
      const [pr, pc] = state.activationSelection.pop;
      const remaining = Math.max(0, state.populationAvailable?.[pr]?.[pc] || 0);
      return t("activation.populationSelected", { remaining });
    }
    if (anyRemaining) return t("activation.selectPopulationNode");
    return t("activation.finishWhenReady", { finishBtn: formatButtonLabelHtml(t("html.finishActivation"), "finishActivation") });
  }

  if (state.pendingSpringhouseTarget) {
    return t("springhouse.selectAdjacentForBanner");
  }

  if (state.activeTurn && state.invalidSelection && state.invalidSelectionMessage) {
    return state.invalidSelectionMessage;
  }

  if (state.forceForfeitAdvisory) {
    return t("location.noValidPairsSpendInfluence");
  }

  if (phase === TURN_PHASE.PESTILENCE) {
    return t("pestilence.forfeitBanner");
  }

  if (phase === TURN_PHASE.FORFEIT) {
    return t("forfeit.emptyPlotBanner");
  }

  if (phase === TURN_PHASE.BARRICADE) {
    return t("challenges.barricadeChoose");
  }

  if (phase === TURN_PHASE.CENTER_BUILDING) {
    return state.pendingCenterBuilding?.awaitingGuildType
      ? t("challenges.socialContract.chooseGuildType")
      : t("challenges.socialContract.chooseCenterBuilding");
  }

  if (phase === TURN_PHASE.POPULATION) {
    return t("population.placeOnAdjacentIntersection", { count: state.pendingPopulation.remaining });
  }

  if (phase === TURN_PHASE.AWAIT_ROLL) {
    const rollBtn = formatButtonLabelHtml(t("html.rollDice"), "rollBtn");
    // Between a turn's last placement and the next roll, offer Undo in the same prompt.
    if (options.canUndo) {
      return t("hints.pressRollOrUndo", { rollBtn, undoBtn: formatButtonLabelHtml(t("html.undo"), "undoBtn") });
    }
    return t("hints.pressRollToStart", { rollBtn });
  }

  // While the dice still move, hold back the split/choose-building prompt. Prompts for
  // something the player must or already can do (all above, or a chosen building) stay.
  const awaitingChoice = phase === TURN_PHASE.SPLITTING || (phase === TURN_PHASE.BUILDING && !state.buildChoice);
  if (state.diceRolling && state.dice?.length && awaitingChoice) {
    return t("turn.rollingDice");
  }

  if (phase === TURN_PHASE.SPLITTING) {
    if (state.locationSelection.length < 2 && !(state.diceLocked && state.lockedLocationDice?.length === 2)) {
      if ((state.forcedLocationDice || []).length) {
        return t("location.windroseSelectSecond");
      }
      return t("location.selectTwoInTurnPanel");
    }
    return t("hints.lockSplitToContinue");
  }

  if (phase === TURN_PHASE.BUILDING) {
    if (!state.buildChoice) {
      return isCompactLayout() ? t("turn.selectBuildingPicker") : t("hints.selectBuildingFromOverlay");
    }
    return t("hints.clickHighlightedPlot");
  }

  if (!state.activeTurn) return t("hints.waitingForActivePlayer");
  return t("hints.rollDiceToBegin", { rollBtn: formatButtonLabelHtml(t("html.rollDice"), "rollBtn") });
}

/**
 * Switch the banner to its dense (smaller font) style when its content
 * overflows the fixed-height slot. The 4px threshold ignores the harmless
 * half-leading overflow of 2-line prompts. Skipped for the single-line
 * (nowrap + ellipsis) banner of short landscape. `.is-measuring` hides the
 * inline button's enlarged ::after touch area, which would otherwise count
 * as overflow. No-op where layout is unavailable.
 */
export function fitActionBanner() {
  if (!actionBannerEl) return;
  actionBannerEl.classList.remove("is-dense");
  if (typeof getComputedStyle === "function" && getComputedStyle(actionBannerEl).whiteSpace === "nowrap") return;
  actionBannerEl.classList.add("is-measuring");
  const overflow = (actionBannerEl.scrollHeight || 0) - (actionBannerEl.clientHeight || 0);
  actionBannerEl.classList.remove("is-measuring");
  if (overflow > 4) {
    actionBannerEl.classList.add("is-dense");
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("resize", fitActionBanner);
  if (typeof document !== "undefined" && document.fonts?.ready?.then) {
    document.fonts.ready.then(fitActionBanner);
  }
}

/**
 * Render a banner message inside a single `.action-banner-text` span. The
 * banner is a flex container (to centre its content vertically); without the
 * wrapper every text run between tags would become its own flex item, so lines
 * would break around inline markup (icons, <strong>, the inline button) and
 * the flex gap would add stray spaces before punctuation.
 */
function renderBannerContent(text) {
  shownMessage = text || "";
  const inner = document.createElement("span");
  inner.className = "action-banner-text";
  if (text && text.includes("<")) {
    inner.innerHTML = text;
  } else {
    inner.textContent = text || "";
  }
  actionBannerEl.replaceChildren(inner);
}

/**
 * Update the action banner with animation
 * currentPhase must be passed in from app.js
 */
export function updateActionBanner(state, currentPhase, options = {}) {
  if (!actionBannerEl) return;
  if (flashHintTimer) {
    clearTimeout(flashHintTimer);
    flashHintTimer = null;
    flashHintText = null;
  }
  const newText = actionMessage(state, currentPhase, options);
  const changed = bannerMessage !== newText;
  bannerMessage = newText;
  actionBannerEl.dataset.msg = newText;
  renderBannerContent(newText);
  if (changed) {
    actionBannerEl.classList.remove("bump");
    void actionBannerEl.offsetWidth; // restart animation
    actionBannerEl.classList.add("bump");
  }
  actionBannerEl.classList.toggle("is-final", currentPhase === TURN_PHASE.ACTIVATION_DONE);
  syncInlineActionButtons();
  fitActionBanner();
}

// The last phase prompt rendered; a flashed hint restores it.
let bannerMessage = "";
let flashHintTimer = null;
let flashHintText = null;

/**
 * Briefly show a transient hint message in the action banner, without
 * permanently replacing the phase banner. The previous banner text is
 * restored after ~3s (or overwritten sooner by the next updateActionBanner()).
 */
export function flashHint(text) {
  if (!actionBannerEl || !text) return;
  if (flashHintTimer) clearTimeout(flashHintTimer);
  flashHintText = text;
  const restoreText = bannerMessage;
  renderBannerContent(text);
  actionBannerEl.classList.remove("bump");
  void actionBannerEl.offsetWidth; // restart animation
  actionBannerEl.classList.add("bump");
  syncInlineActionButtons();
  fitActionBanner();
  actionBarSyncHook?.();
  flashHintTimer = setTimeout(() => {
    flashHintTimer = null;
    if (!actionBannerEl) return;
    // Only restore if the banner is still showing this flash's text - if
    // updateActionBanner() rendered a newer prompt in the meantime, leave it alone.
    if (flashHintText !== text) return;
    flashHintText = null;
    actionBannerEl.dataset.msg = restoreText;
    renderBannerContent(restoreText);
    syncInlineActionButtons();
    fitActionBanner();
    actionBarSyncHook?.();
  }, 3000);
}
