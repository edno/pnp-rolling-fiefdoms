/* @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";

// Shared queues used by the dice mock to produce deterministic rolls.
const numberedQueue = [];
const xQueue = [];

// Records every guideTo() target element so tests can assert which control a
// guided scroll was aimed at, while still exercising the real scroll logic.
const guideToCalls = [];
vi.mock("../app/scroll-guide.js", async () => {
  const actual = await vi.importActual("../app/scroll-guide.js");
  return {
    ...actual,
    guideTo: (el, options) => {
      guideToCalls.push(el);
      return actual.guideTo(el, options);
    },
  };
});

vi.mock("../app/dice.js", () => {
  return {
    rollNumberedDie: vi.fn((label) => {
      const entry = numberedQueue.length ? numberedQueue.shift() : 1;
      const face = typeof entry === "object" ? entry.face ?? entry.resolved ?? 1 : entry;
      const resolved = typeof entry === "object" ? entry.resolved ?? face : face;
      const choices = Array.isArray(entry?.choices) ? entry.choices : [];
      return { label, face, resolved, choices };
    }),
    rollXDie: vi.fn((label) => {
      const entry = xQueue.length ? xQueue.shift() : "X";
      const face = typeof entry === "object" ? entry.face ?? entry.resolved ?? "X" : entry;
      const resolved = typeof face === "number" ? face : null;
      return { label, face, resolved, choices: [] };
    }),
    __queues: { numberedQueue, xQueue },
  };
});

const baseHtml = `
  <div id="loadingOverlay"></div>
  <div id="sheet"></div>
  <div class="action-bar" id="actionBar">
    <div id="actionBanner"></div>
    <div class="action-bar-controls">
      <button id="rollBtn"></button>
      <span class="undo-btn-wrap" style="display: none"><button id="undoBtn"></button></span>
      <button id="finishActivation"></button>
    </div>
    <div class="action-bar-aux" id="actionBarAux">
      <button id="confirmPlotBtn" style="display: none"></button>
      <button id="cancelPlotBtn" style="display: none"></button>
      <div id="buildingPicker" hidden></div>
    </div>
  </div>
  <div class="panel" id="turnHintPanel">
    <div id="turnHint"></div>
  </div>
  <div id="board"></div>
  <div id="diceView"></div>
  <div id="locDicePreview"></div>
  <div id="buildDicePreview"></div>
  <div id="influenceStepper" hidden>
    <span id="influenceStepperFace"></span>
    <span id="influenceStepperDieLabel"></span>
    <span id="influenceStepperValue"></span>
    <button id="influenceStepperMinus" type="button">-</button>
    <button id="influenceStepperPlus" type="button">+</button>
    <button id="influenceStepperReset" type="button" hidden>reset</button>
  </div>
  <ul id="log"></ul>
  <details id="logDrawer"><span id="logUnreadBadge" class="hidden"></span></details>
  <div id="scoreOverlayBuildings"></div>
  <div id="scoreOverlayGuilds"></div>
  <div id="scoreOverlayReputation"></div>
  <div id="turnTrackOverlay"></div>
  <div id="popHousingOverlay"></div>
  <button id="newGameBtn"></button>
  <button id="newGameMenuBtn"></button>
  <button id="fullscreenToggle"></button>
  <span id="turnStatusChip"></span>
  <input id="fiefdomInput" />
  <div id="buildingsOverlay"></div>
  <div id="guildsOverlay"></div>
  <div id="challengeOutcomeOverlay" hidden><p id="challengeOutcomeText"></p></div>
`;

const challengePickerHtml = `
  <div id="challengePicker" class="modal-overlay" hidden>
    <div class="modal-dialog">
      <select id="challengePickerLocaleSelect"></select>
      <button id="challengeCancelBtn"></button>
      <div id="challengeCards" class="challenge-carousel"></div>
      <button id="challengeConfirmBtn"></button>
    </div>
  </div>
`;

async function flushMicrotasks() {
  await Promise.resolve();
  if (vi.isFakeTimers()) {
    await vi.runOnlyPendingTimersAsync();
  } else {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function stubEnvironment({ withChallengePicker = false } = {}) {
  document.body.innerHTML = baseHtml + (withChallengePicker ? challengePickerHtml : "");
  document.body.classList.add("loading");
  if (!window.matchMedia) {
    window.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
  }
  if (window.HTMLMediaElement) {
    Object.defineProperty(window.HTMLMediaElement.prototype, "play", {
      configurable: true,
      writable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
  }
  class InstantImage {
    set src(val) {
      this._src = val;
      if (typeof this.onload === "function") this.onload();
    }
  }
  // eslint-disable-next-line no-global-assign
  Image = InstantImage;
}

async function setupApp({ numbered = [], x = [], debug = false, enableHooks = false, withChallengePicker = false, save = null, path = "/" } = {}) {
  vi.resetModules();
  // Saved games persist in jsdom's localStorage; start every boot clean unless a save is given.
  window.localStorage.clear();
  if (save !== null) window.localStorage.setItem("rf-game-v1", save);
  numberedQueue.length = 0;
  xQueue.length = 0;
  stubEnvironment({ withChallengePicker });
  const url = new URL(path, "http://localhost/");
  if (debug) url.searchParams.set("debug", "");
  location = url;
  if (enableHooks) {
    window.__RF_ENABLE_TEST_HOOKS__ = true;
  }
  const dice = await import("../app/dice.js");
  dice.__queues.numberedQueue.push(...numbered);
  dice.__queues.xQueue.push(...x);
  await import("../app/app.js");
  await flushMicrotasks();
}

function createEmptyBoard() {
  return Array.from({ length: 5 }, () =>
    Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
  );
}

function clickDie(idx) {
  const badge = document.querySelector(`.die-badge[data-idx="${idx}"]`);
  if (!badge) throw new Error(`Die badge ${idx} not found`);
  badge.click();
}

function clickRoll() {
  const btn = document.getElementById("rollBtn");
  if (!btn) throw new Error("Roll button not found");
  btn.click();
}

function latestLogs() {
  return Array.from(document.querySelectorAll("#log li")).map((li) => li.textContent);
}

describe("influence population handling (jsdom)", () => {
  it("applies influence adjustments when determining split population gain", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { state, placeBuilding } = hooks;
    state.buildDice = [
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    state.buildChoice = { code: "F", source: "die1", popGain: 3 };
    state.influenceAdjustments = { X2: { delta: 2 } };
    state.influenceTarget = "X2";
    state.influence = { earned: 2, spent: 0, pending: 0 };
    placeBuilding(0, 0, "F");
    expect(state.pendingPopulation?.remaining).toBe(5);
  });

  it("shows adjusted die face in #diceView after applying influence", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { state, adjustDieWithInfluence, updateDiceAssignments } = hooks;
    state.dice = [
      { label: "N1", face: 2, resolved: 2 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    state.locationSelection = [];
    state.influence = { earned: 1, spent: 0, pending: 0 };
    state.rollAvailable = false;

    // Render the dice view
    updateDiceAssignments();
    await flushMicrotasks();

    // Check that die at index 0 shows 2 pips before adjustment
    let badge = document.querySelector('#diceView .die-badge[data-idx="0"]');
    let pipCount = badge.querySelectorAll(".pip-svg").length;
    expect(pipCount).toBe(2);

    // Apply +1 influence to die at index 0
    adjustDieWithInfluence(0, 1);
    await flushMicrotasks();

    // Re-render dice view
    updateDiceAssignments();
    await flushMicrotasks();

    // Check that die at index 0 now shows 3 pips
    badge = document.querySelector('#diceView .die-badge[data-idx="0"]');
    pipCount = badge.querySelectorAll(".pip-svg").length;
    expect(pipCount).toBe(3);
  });
});

describe("Social Contract center-building choices (jsdom)", () => {
  it("only offers the guild subtypes listed in pendingCenterBuilding.choices", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { state, handleCenterBuildingChoice } = hooks;
    state.pendingCenterBuilding = { active: true, awaitingGuildType: false, choices: ["T", "GF"] };

    handleCenterBuildingChoice("G");

    const availableCodes = Array.from(document.querySelectorAll("#guildsOverlay .guild-hit.available")).map(
      (el) => el.dataset.code,
    );
    expect(availableCodes).toEqual(["GF"]);
  });

  it("mirrors guild-type options in the narrow-screen building picker while awaiting a guild type", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { state, handleCenterBuildingChoice } = hooks;
    state.pendingCenterBuilding = { active: true, awaitingGuildType: false, choices: ["T", "GF", "GQ"] };

    handleCenterBuildingChoice("G");
    await flushMicrotasks();

    const picker = document.getElementById("buildingPicker");
    expect(picker.hidden).toBe(false);
    const pickerCodes = Array.from(picker.querySelectorAll(".building-pick")).map((el) => el.dataset.code);
    const overlayCodes = Array.from(document.querySelectorAll("#guildsOverlay .guild-hit.available")).map(
      (el) => el.dataset.code,
    );
    expect(pickerCodes.sort()).toEqual(overlayCodes.sort());
    // Guild types are labelled with their localized guild name, never a raw i18n key.
    const pickerLabels = Array.from(picker.querySelectorAll(".building-pick")).map((el) => el.textContent.trim());
    expect(pickerLabels.length).toBeGreaterThan(0);
    pickerLabels.forEach((label) => {
      expect(label).not.toBe("");
      expect(label.startsWith("buildings.")).toBe(false);
    });

    const pickBtn = picker.querySelector('.building-pick[data-code="GF"]');
    expect(pickBtn).toBeTruthy();
    pickBtn.click();
    await flushMicrotasks();

    expect(document.querySelector('#guildsOverlay .guild-hit[data-code="GF"]').classList.contains("selected")).toBe(
      false,
    );
    expect(state.pendingCenterBuilding).toBeNull();
    expect(state.board[2][2]?.building).toBe("G");
  });
});

describe("Unrest tally on turn completion (jsdom)", () => {
  it("tallies Unrest for Influence spent when a build (not a Roll Dice click) completes the turn", async () => {
    // Regression test: a build completing the turn goes through
    // autoAdvance()+maybeRollAfterLock(), not autoAdvance() alone - the Unrest tally must run
    // from maybeRollAfterLock() too, or Influence/Advanced-building/Vagrant Unrest gained on
    // an ordinary build turn is silently dropped.
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { state, placeBuilding } = hooks;
    state.unrestTracking = true;
    state.turnIndex = 1;
    state.unrestCheckedTurnIndex = null;
    state.unrest = { progress: 0 };
    state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    state.locationSelection = [0, 1];
    state.buildDice = [state.dice[2], state.dice[3]];
    state.buildChoice = { code: "F" };
    state.influenceAdjustments = { X2: { delta: 1 } };
    state.influenceTarget = "X2";
    state.influence = { earned: 1, spent: 0, pending: 0 };
    state.rollAvailable = false;

    placeBuilding(0, 0, "F");

    expect(state.unrestCheckedTurnIndex).toBe(1);
    expect(state.unrest.progress).toBe(1);
    expect(latestLogs().some((m) => m.includes("Unrest +1"))).toBe(true);
  });

  it("tallies Unrest for Influence spent via the real adjustDieWithInfluence() flow", async () => {
    // Uses adjustDieWithInfluence() (what the +/- buttons actually call) instead of writing
    // state.influenceAdjustments directly, so it also exercises influenceSelectionKey - if
    // updateDiceAssignments() spuriously decided the selection "changed" it would clear the
    // adjustment before the tally ever saw it.
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { state, placeBuilding, adjustDieWithInfluence } = hooks;
    state.unrestTracking = true;
    state.turnIndex = 1;
    state.unrestCheckedTurnIndex = null;
    state.unrest = { progress: 0 };
    state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    state.locationSelection = [0, 1];
    state.buildDice = [state.dice[2], state.dice[3]];
    state.buildChoice = { code: "F" };
    state.influence = { earned: 1, spent: 0, pending: 0 };
    state.rollAvailable = false;

    adjustDieWithInfluence(3, 1);
    expect(state.influenceAdjustments?.X2?.delta).toBe(1);

    placeBuilding(0, 0, "F");

    expect(state.unrestCheckedTurnIndex).toBe(1);
    expect(state.unrest.progress).toBe(1);
    expect(latestLogs().some((m) => m.includes("Unrest +1"))).toBe(true);
  });

  it("tallies Unrest for Influence spent when the build also grants population", async () => {
    // Same as above, but through beginPopulationPlacement()'s deferred completion path
    // (source: "die1" grants population, so the turn only finishes once population is
    // placed via onPopulationNodeClick, not immediately in placeBuilding()).
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { state, placeBuilding, onPopulationNodeClick } = hooks;
    state.unrestTracking = true;
    state.turnIndex = 1;
    state.unrestCheckedTurnIndex = null;
    state.unrest = { progress: 0 };
    state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    state.locationSelection = [0, 1];
    state.buildDice = [state.dice[2], state.dice[3]];
    state.buildChoice = { code: "F", source: "die1" };
    state.influenceAdjustments = { X2: { delta: 1 } };
    state.influenceTarget = "X2";
    state.influence = { earned: 1, spent: 0, pending: 0 };
    state.rollAvailable = false;

    placeBuilding(0, 0, "F");

    expect(state.pendingPopulation?.remaining).toBeGreaterThan(0);
    expect(state.unrestCheckedTurnIndex).toBe(null);

    onPopulationNodeClick(0, 0);
    if (state.pendingPopulation?.remaining > 0) {
      // Spot capacity may split the placement across more than one node.
      onPopulationNodeClick(0, 1);
    }
    expect(state.pendingPopulation).toBeNull();

    expect(state.unrestCheckedTurnIndex).toBe(1);
    expect(state.unrest.progress).toBe(1);
    expect(latestLogs().some((m) => m.includes("Unrest +1"))).toBe(true);
  });

  it("lets the player resolve a Barricade triggered by a build and completes the turn afterward", async () => {
    // Regression test for the fix above: since the tally (and any Barricade it raises) now
    // runs from maybeRollAfterLock() before diceLocked/pendingNextRoll get cleared, resolving
    // the Barricade must still actually finish the turn transition afterward.
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { state, placeBuilding, onPopulationNodeClick } = hooks;
    state.unrestTracking = true;
    state.turnIndex = 1;
    state.unrestCheckedTurnIndex = null;
    state.unrest = { progress: 3 };
    state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    state.locationSelection = [0, 1];
    state.buildDice = [state.dice[2], state.dice[3]];
    state.buildChoice = { code: "F" };
    state.influenceAdjustments = { X2: { delta: 1 } };
    state.influenceTarget = "X2";
    state.influence = { earned: 1, spent: 0, pending: 0 };
    state.rollAvailable = false;

    placeBuilding(0, 0, "F");

    expect(state.unrest.progress).toBe(0);
    expect(state.pendingBarricade?.active).toBe(true);
    expect(state.diceLocked).toBe(true);

    onPopulationNodeClick(0, 0);

    expect(state.pendingBarricade).toBeNull();
    expect(state.barricadedNodes[0][0]).toBe(true);
    expect(state.diceLocked).toBe(false);
    expect(state.pendingNextRoll).toBe(false);
  });
});

describe("Unrest tally across a real multi-turn sequence (jsdom)", () => {
  it("tallies Unrest for Influence spent on a later turn after an earlier plain turn", async () => {
    await setupApp({
      enableHooks: true,
      numbered: [1, 2, 1, 4],
      x: [2, 3, 2, 3],
    });
    const hooks = window.__rfTestHooks;
    const { state, placeBuilding, adjustDieWithInfluence } = hooks;
    state.unrestTracking = true;
    state.unrest = { progress: 0 };
    state.board = createEmptyBoard();
    state.populationNodes = Array.from({ length: 4 }, () => Array(4).fill(0));
    state.barricadedNodes = Array.from({ length: 4 }, () => Array(4).fill(false));

    clickRoll();
    await flushMicrotasks();
    clickDie(0);
    clickDie(1);
    await flushMicrotasks();
    placeBuilding(0, 0, "F");
    await flushMicrotasks();
    expect(state.unrest.progress).toBe(0);

    clickRoll();
    await flushMicrotasks();
    clickDie(0);
    clickDie(1);
    await flushMicrotasks();
    state.influence = { earned: 1, spent: 0, pending: 0 };
    const buildDieIdx = [2, 3].find((idx) => typeof state.dice[idx]?.resolved === "number");
    adjustDieWithInfluence(buildDieIdx, 1);
    await flushMicrotasks();
    expect(Object.keys(state.influenceAdjustments || {}).length).toBeGreaterThan(0);
    placeBuilding(1, 0, "F");
    await flushMicrotasks();

    expect(state.unrest.progress).toBe(1);
    expect(latestLogs().some((m) => m.includes("Unrest +1"))).toBe(true);
  });
});

describe("activation prompts (jsdom)", () => {
  it("shows population-selection prompt then remaining pips when a node is selected", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.state.activationMode = true;
    hooks.state.board = Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );
    hooks.state.board[0][0].building = "W";
    hooks.state.populationAvailable = Array.from({ length: 4 }, () => Array(4).fill(0));
    hooks.state.populationAvailable[0][0] = 3;
    hooks.state.workerAllocations = Array.from({ length: 5 }, () => Array(5).fill(0));
    hooks.state.rollAvailable = false;
    hooks.state.bannerOverride = null;
    hooks.state.activationSelection = { pop: null, building: null };
    const initialMsg = hooks.actionMessage(hooks.state, null, hooks.TURN_PHASE.ACTIVATION);
    expect(initialMsg.toLowerCase()).toContain("select a population square");
    hooks.state.activationSelection.pop = [0, 0];
    const selectedMsg = hooks.actionMessage(hooks.state, null, hooks.TURN_PHASE.ACTIVATION);
    expect(selectedMsg.toLowerCase()).toContain("3");
    expect(selectedMsg.toLowerCase()).toContain("1 worker");
  });
});

describe("inline action button in banner (jsdom)", () => {
  it("renders the pre-roll banner with a real inline button targeting #rollBtn", async () => {
    await setupApp({ enableHooks: true });
    const inlineBtn = document.querySelector('#actionBanner .btn-inline-action[data-target="rollBtn"]');
    expect(inlineBtn).toBeTruthy();
    expect(inlineBtn.tagName).toBe("BUTTON");
  });

  it("clicking the inline roll button rolls the dice like #rollBtn", async () => {
    await setupApp({ enableHooks: true, numbered: [1, 2, 3, 4], x: ["X", "X"] });
    const hooks = window.__rfTestHooks;
    expect(Array.isArray(hooks.state.dice) ? hooks.state.dice.length : 0).toBe(0);
    const inlineBtn = document.querySelector('#actionBanner .btn-inline-action[data-target="rollBtn"]');
    expect(inlineBtn).toBeTruthy();
    inlineBtn.click();
    await flushMicrotasks();
    expect(Array.isArray(hooks.state.dice) && hooks.state.dice.length > 0).toBe(true);
  });

  it("disables the inline button when its target real button is disabled", async () => {
    vi.resetModules();
    stubEnvironment();
    const { syncInlineActionButtons } = await import("../app/ui-feedback.js");
    const rollBtn = document.getElementById("rollBtn");
    rollBtn.disabled = true;
    document.getElementById("actionBanner").innerHTML =
      '<button type="button" class="btn-label-inline btn-inline-action" data-target="rollBtn">Roll Dice</button>';
    syncInlineActionButtons();
    const inlineBtn = document.querySelector('#actionBanner .btn-inline-action');
    expect(inlineBtn.disabled).toBe(true);
  });

  it("delegates clicks on the finishActivation inline button to the real control", async () => {
    await setupApp({ enableHooks: true });
    const finishBtn = document.getElementById("finishActivation");
    const onClick = vi.fn();
    finishBtn.onclick = onClick;
    finishBtn.disabled = false;
    document.getElementById("actionBanner").innerHTML =
      '<button type="button" class="btn-label-inline btn-inline-action" data-target="finishActivation">Finish Activation</button>';
    document.querySelector('#actionBanner .btn-inline-action').click();
    expect(onClick).toHaveBeenCalled();
  });
});

describe("fitActionBanner (jsdom)", () => {
  const mockHeights = (banner, scrollHeight, clientHeight) => {
    Object.defineProperty(banner, "scrollHeight", { value: scrollHeight, configurable: true });
    Object.defineProperty(banner, "clientHeight", { value: clientHeight, configurable: true });
  };

  it("adds is-dense when content overflows the slot", async () => {
    vi.resetModules();
    stubEnvironment();
    const { fitActionBanner } = await import("../app/ui-feedback.js");
    const banner = document.getElementById("actionBanner");
    mockHeights(banner, 75, 48);
    fitActionBanner();
    expect(banner.classList.contains("is-dense")).toBe(true);
  });

  it("removes is-dense when overflow is within the threshold", async () => {
    vi.resetModules();
    stubEnvironment();
    const { fitActionBanner } = await import("../app/ui-feedback.js");
    const banner = document.getElementById("actionBanner");
    banner.classList.add("is-dense");
    mockHeights(banner, 51, 48);
    fitActionBanner();
    expect(banner.classList.contains("is-dense")).toBe(false);
  });

  it("never densifies the single-line (nowrap) short-landscape banner", async () => {
    vi.resetModules();
    stubEnvironment();
    const { fitActionBanner } = await import("../app/ui-feedback.js");
    const banner = document.getElementById("actionBanner");
    banner.classList.add("is-dense");
    banner.style.whiteSpace = "nowrap";
    mockHeights(banner, 75, 22);
    fitActionBanner();
    expect(banner.classList.contains("is-dense")).toBe(false);
    banner.style.whiteSpace = "";
  });

  it("renders flash hints inside a single .action-banner-text wrapper", async () => {
    vi.useFakeTimers();
    vi.resetModules();
    stubEnvironment();
    const { flashHint } = await import("../app/ui-feedback.js");
    const banner = document.getElementById("actionBanner");
    flashHint('Choisissez <strong>Guilde</strong> ici.');
    expect(banner.children.length).toBe(1);
    expect(banner.firstElementChild.classList.contains("action-banner-text")).toBe(true);
    expect(banner.querySelector(".action-banner-text strong").textContent).toBe("Guilde");
    expect(banner.textContent).toBe("Choisissez Guilde ici.");
    flashHint("plain text");
    expect(banner.children.length).toBe(1);
    expect(banner.firstElementChild.classList.contains("action-banner-text")).toBe(true);
    expect(banner.textContent).toBe("plain text");
    vi.useRealTimers();
  });

  it("measures with the touch-area ::after hidden (is-measuring) and cleans up", async () => {
    vi.resetModules();
    stubEnvironment();
    const { fitActionBanner } = await import("../app/ui-feedback.js");
    const banner = document.getElementById("actionBanner");
    let measuringDuringRead = false;
    Object.defineProperty(banner, "scrollHeight", {
      configurable: true,
      get: () => {
        measuringDuringRead = banner.classList.contains("is-measuring");
        return 48;
      },
    });
    Object.defineProperty(banner, "clientHeight", { value: 48, configurable: true });
    fitActionBanner();
    expect(measuringDuringRead).toBe(true);
    expect(banner.classList.contains("is-measuring")).toBe(false);
    expect(banner.classList.contains("is-dense")).toBe(false);
  });
});

describe("score rank banner (jsdom)", () => {
  it("summarizes the final score with a rank label", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.state.activationComplete = true;
    hooks.state.finalScore = 91;
    const msg = hooks.actionMessage(hooks.state, null, hooks.TURN_PHASE.ACTIVATION_DONE);
    expect(msg).toContain("Reputation 91");
    expect(msg).toContain("Legendary");
    expect(msg).toContain("echo through the ages");
  });

  it("marks the action banner as final once activation is complete, and not otherwise", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const banner = document.getElementById("actionBanner");

    hooks.updateActionBanner();
    expect(banner.classList.contains("is-final")).toBe(false);

    hooks.state.activationComplete = true;
    hooks.state.finalScore = 42;
    hooks.updateActionBanner();
    expect(banner.classList.contains("is-final")).toBe(true);
  });
});

describe("blocked build flow (jsdom)", () => {
  it("logs and advances when no valid buildings are available for the split", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 2, resolved: 2 },
      { label: "B1", face: 7, resolved: 7 },
      { label: "B2", face: 7, resolved: 7 },
    ];
    hooks.state.locationSelection = [0, 1];
    hooks.state.board = Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );
    hooks.state.board[0][0].building = "T";
    hooks.updateDiceAssignments();
    await flushMicrotasks();
    expect(hooks.state.forceForfeit).toBe(true);
    const msg = hooks.actionMessage();
    expect(msg.toLowerCase()).toContain("forfeit");
    expect(hooks.state.diceLocked).toBe(true);
  });
});

describe("dice selection UI (jsdom)", () => {
  it("clears build dice assignment when fewer than two location dice are selected", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 2, resolved: 2 },
      { label: "N3", face: 3, resolved: 3 },
      { label: "N4", face: 4, resolved: 4 },
    ];
    hooks.state.rollAvailable = false;
    hooks.state.activeTurn = true;
    hooks.state.board = createEmptyBoard();
    hooks.state.populationNodes = Array.from({ length: 4 }, () => Array(4).fill(0));
    hooks.state.locationSelection = [];
    hooks.state.forceForfeit = false;

    hooks.updateDiceAssignments();
    await flushMicrotasks();

    const buildPreviewDice = () => document.querySelectorAll("#buildDicePreview .die-badge:not(.die-placeholder)");

    clickDie(0);
    clickDie(1);
    await flushMicrotasks();
    expect(document.querySelectorAll(".die-badge.build-assigned").length).toBe(2);
    expect(buildPreviewDice().length).toBe(2);

    clickDie(0);
    await flushMicrotasks();
    expect(hooks.state.locationSelection.length).toBe(1);
    expect(document.querySelectorAll(".die-badge.build-assigned").length).toBe(0);
    expect(buildPreviewDice().length).toBe(0);
    expect(document.querySelectorAll("#buildDicePreview .die-placeholder").length).toBe(2);
    expect(document.querySelectorAll("#locDicePreview .die-badge:not(.die-placeholder)").length).toBe(1);
    expect(document.querySelectorAll("#locDicePreview .die-placeholder").length).toBe(1);
  });
});

describe("pestilence UI flow (jsdom)", () => {
  it("advances after forfeiting during pestilence", async () => {
    await setupApp({
      numbered: [3, 4, 1, 2, 1, 1],
      x: ["X", "X", 2, 5, 1, 1],
    });
    clickRoll();
    const turnHint = document.getElementById("turnHint");
    expect(turnHint.textContent).toContain("Double X");
    const targetCell = document.querySelector('.cell[data-row="0"][data-col="0"]');
    expect(targetCell).toBeTruthy();
    targetCell.click();
    await flushMicrotasks();

    clickRoll();
    await flushMicrotasks();

    const logs = latestLogs();
    expect(logs.some((m) => m.includes("Forfeited row 1, col 1"))).toBe(true);
    expect(logs.some((m) => /Rolled W1:1, W2:2/i.test(m))).toBe(true);
    expect(document.getElementById("turnHint").textContent).not.toContain("Double X");
  });

  it("clears dice lock and enables next roll after pestilence forfeit", async () => {
    await setupApp({ enableHooks: true, numbered: [3, 3, 1, 1], x: ["X", "X", 2, 2] });
    const hooks = window.__rfTestHooks;
    clickRoll();
    const targetCell = document.querySelector('.cell[data-row="0"][data-col="0"]');
    expect(targetCell).toBeTruthy();
    targetCell.click();
    await flushMicrotasks();
    expect(hooks.state.pestilence).toBe(false);
    expect(hooks.state.forceForfeit).toBe(false);
    expect(hooks.state.diceLocked).toBe(false);
    expect(hooks.state.rollAvailable).toBe(true);
  });
});

describe("windrose handling (jsdom)", () => {
  it("locks windrose into the location pair and keeps it out of build dice", async () => {
    await setupApp({
      numbered: [{ face: "windrose", resolved: 1, choices: [1, 2, 3, 4, 5] }, 4, 2, 2],
      x: [3, 3, 1, 1],
    });
    clickRoll();
    await flushMicrotasks();

    const windroseBadge = document.querySelector('.die-badge[data-idx="0"]');
    expect(windroseBadge.classList.contains("dice-locked")).toBe(true);
    clickDie(0);
    await flushMicrotasks();
    const logsAfterClick = latestLogs();
    expect(logsAfterClick.some((m) => m.includes("Windrose dice must stay in the location pair"))).toBe(true);

    clickDie(1);
    await flushMicrotasks();
    const locBadges = document.querySelectorAll("#locDicePreview .die-badge");
    expect(locBadges.length).toBe(2);
    const buildForced = document.querySelector("#buildDicePreview .dice-locked");
    expect(buildForced).toBeFalsy();
  });
});

describe("pestilence windrose reroll (jsdom)", () => {
  it("rerolls when pestilence shows two windroses and uses the next roll", async () => {
    await setupApp({
      numbered: [
        { face: "windrose", resolved: 0, choices: [1, 2, 3, 4, 5] },
        { face: "windrose", resolved: 0, choices: [1, 2, 3, 4, 5] },
        2,
        3,
      ],
      x: ["X", "X", "X", "X"],
    });
    clickRoll();
    let logs = latestLogs();
    expect(logs.some((m) => m.toLowerCase().includes("double windrose rolled"))).toBe(true);
    expect(document.querySelectorAll("#locDicePreview .die-badge:not(.die-placeholder)").length).toBe(0);
    expect(document.querySelectorAll("#buildDicePreview .die-badge:not(.die-placeholder)").length).toBe(0);
    clickRoll();
    logs = latestLogs();
    expect(logs.some((m) => m.toLowerCase().includes("windrose") && m.toLowerCase().includes("reroll"))).toBe(true);
    expect(document.getElementById("turnHint").textContent).toContain("Double X");
    expect(logs.some((m) => m.includes("Rolled W1:2") && m.includes("W2:3"))).toBe(true);
  });

  it("rerolls double windrose even without pestilence", async () => {
    await setupApp({
      numbered: [
        { face: "windrose", resolved: 0, choices: [1, 2, 3, 4, 5] },
        { face: "windrose", resolved: 0, choices: [1, 2, 3, 4, 5] },
        2,
        3,
      ],
      x: [1, 2, 3, 4],
    });
    clickRoll();
    clickRoll();
    const logs = latestLogs();
    expect(logs.some((m) => m.toLowerCase().includes("double windrose rolled"))).toBe(true);
  });
});

describe("plot confirm step (jsdom)", () => {
  async function setupBuildReady(hooks) {
    hooks.state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 2, resolved: 2 },
      { label: "B1", face: 7, resolved: 7 },
      { label: "B2", face: 7, resolved: 7 },
    ];
    hooks.state.locationSelection = [0, 1];
    hooks.state.rollAvailable = false;
    hooks.state.board = createEmptyBoard();
    hooks.updateDiceAssignments();
    await flushMicrotasks();
    hooks.state.buildChoice = { code: "F" };
  }

  it("does not place a building until Confirm is tapped (coarse pointer)", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      await setupBuildReady(hooks);
      const targetCell = document.querySelector('.cell[data-row="0"][data-col="1"]');
      targetCell.click();
      await flushMicrotasks();

      expect(hooks.state.board[0][1].building).toBeFalsy();
      expect(hooks.state.pendingPlot).toMatchObject({ r: 0, c: 1, kind: "build", code: "F" });
      const refreshedCell = document.querySelector('.cell[data-row="0"][data-col="1"]');
      expect(refreshedCell.classList.contains("cell-pending")).toBe(true);
      expect(document.getElementById("confirmPlotBtn").style.display).not.toBe("none");

      hooks.confirmPendingPlot();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toBeNull();
      expect(hooks.state.board[0][1].building).toBe("F");
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("restores a pre-existing banner override after the confirm prompt is cancelled", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      await setupBuildReady(hooks);
      hooks.state.bannerOverride = "CUSTOM OVERRIDE";

      document.querySelector('.cell[data-row="0"][data-col="1"]').click();
      await flushMicrotasks();
      expect(hooks.state.pendingPlot).toBeTruthy();
      // The confirm prompt took over the banner...
      expect(document.getElementById("actionBanner").textContent).not.toBe("CUSTOM OVERRIDE");

      hooks.cancelPendingPlot();
      await flushMicrotasks();

      // ...but cancelling restores the override that was showing before it.
      expect(hooks.state.bannerOverride).toBe("CUSTOM OVERRIDE");
      expect(document.getElementById("actionBanner").textContent).toBe("CUSTOM OVERRIDE");
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("hides stale Confirm/Change buttons when a reset path (new roll/new game) clears pendingPlot directly", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      await setupBuildReady(hooks);
      document.querySelector('.cell[data-row="0"][data-col="1"]').click();
      await flushMicrotasks();
      expect(hooks.state.pendingPlot).toBeTruthy();
      expect(document.getElementById("confirmPlotBtn").style.display).not.toBe("none");
      expect(document.getElementById("cancelPlotBtn").style.display).not.toBe("none");

      // newGame() -> resetState() -> resetTurnState() clears state.pendingPlot
      // directly, without going through hidePlotConfirmControls().
      hooks.newGame();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toBeNull();
      expect(document.getElementById("confirmPlotBtn").style.display).toBe("none");
      expect(document.getElementById("cancelPlotBtn").style.display).toBe("none");
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("Change plot clears the pending preview without building", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      await setupBuildReady(hooks);
      document.querySelector('.cell[data-row="0"][data-col="1"]').click();
      await flushMicrotasks();
      expect(hooks.state.pendingPlot).toBeTruthy();

      hooks.cancelPendingPlot();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toBeNull();
      expect(hooks.state.board[0][1].building).toBeFalsy();
      expect(document.getElementById("confirmPlotBtn").style.display).toBe("none");
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("tapping another valid plot moves the pending plot", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      await setupBuildReady(hooks);
      document.querySelector('.cell[data-row="0"][data-col="1"]').click();
      await flushMicrotasks();
      expect(hooks.state.pendingPlot).toMatchObject({ r: 0, c: 1 });

      document.querySelector('.cell[data-row="1"][data-col="0"]').click();
      await flushMicrotasks();
      expect(hooks.state.pendingPlot).toMatchObject({ r: 1, c: 0 });

      hooks.confirmPendingPlot();
      await flushMicrotasks();
      expect(hooks.state.board[0][1].building).toBeFalsy();
      expect(hooks.state.board[1][0].building).toBe("F");
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("confirming the pending plot results in the same board state as a direct click", async () => {
    await setupApp({ enableHooks: true });
    const hooksCoarse = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    await setupBuildReady(hooksCoarse);
    document.querySelector('.cell[data-row="0"][data-col="1"]').click();
    await flushMicrotasks();
    hooksCoarse.confirmPendingPlot();
    await flushMicrotasks();
    const coarseBuilding = hooksCoarse.state.board[0][1].building;
    setConfirmStepOverride(null);

    await setupApp({ enableHooks: true });
    const hooksMouse = window.__rfTestHooks;
    setConfirmStepOverride(false);
    try {
      await setupBuildReady(hooksMouse);
      document.querySelector('.cell[data-row="0"][data-col="1"]').click();
      await flushMicrotasks();
      expect(hooksMouse.state.board[0][1].building).toBe(coarseBuilding);
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("forfeit requires Confirm on coarse pointers", async () => {
    await setupApp({ enableHooks: true, numbered: [3, 3, 1, 1], x: ["X", "X", 2, 2] });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      clickRoll();
      await flushMicrotasks();
      const targetCell = document.querySelector('.cell[data-row="0"][data-col="0"]');

      targetCell.click();
      await flushMicrotasks();
      expect(hooks.state.board[0][0].forfeited).toBeFalsy();
      expect(hooks.state.pendingPlot).toMatchObject({ r: 0, c: 0, kind: "forfeit" });

      hooks.confirmPendingPlot();
      await flushMicrotasks();
      expect(hooks.state.board[0][0].forfeited).toBe(true);
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("population placement requires Confirm on coarse pointers", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { placeBuilding, onPopulationNodeClick } = hooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    hooks.state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    hooks.state.locationSelection = [0, 1];
    hooks.state.buildDice = [hooks.state.dice[2], hooks.state.dice[3]];
    hooks.state.buildChoice = { code: "F", source: "die1" };
    hooks.state.rollAvailable = false;
    placeBuilding(0, 0, "F");
    expect(hooks.state.pendingPopulation?.remaining).toBeGreaterThan(0);

    setConfirmStepOverride(true);
    try {
      onPopulationNodeClick(0, 0);
      await flushMicrotasks();
      expect(hooks.state.pendingPopulation?.remaining).toBeGreaterThan(0);
      expect(hooks.state.pendingPlot).toMatchObject({ r: 0, c: 0, kind: "population" });

      hooks.confirmPendingPlot();
      await flushMicrotasks();
      expect(hooks.state.pendingPlot).toBeNull();
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("influence stepper is hidden without influence available", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.state.dice = [
      { label: "N1", face: 3, resolved: 3 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    hooks.state.locationSelection = [];
    hooks.state.rollAvailable = false;
    hooks.state.influence = { earned: 0, spent: 0, pending: 0 };
    hooks.updateDiceAssignments();
    await flushMicrotasks();

    const stepper = document.getElementById("influenceStepper");
    expect(stepper.hidden).toBe(true);
    expect(document.querySelectorAll("#diceView .influence-target-btn").length).toBe(0);
  });

  it("stepper adjusts the die chosen with its ± badge", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.state.dice = [
      { label: "N1", face: 3, resolved: 3 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 5, resolved: 5 },
    ];
    hooks.state.locationSelection = [0, 1];
    hooks.state.rollAvailable = false;
    hooks.state.influence = { earned: 2, spent: 0, pending: 0 };
    hooks.updateDiceAssignments(true);
    await flushMicrotasks();

    document.querySelector('#diceView .die-badge[data-idx="0"] .influence-target-btn').click();
    await flushMicrotasks();
    const stepper = document.getElementById("influenceStepper");
    expect(stepper.hidden).toBe(false);
    expect(document.getElementById("influenceStepperValue").textContent).toContain("3");

    document.getElementById("influenceStepperPlus").click();
    await flushMicrotasks();
    expect(hooks.state.influenceAdjustments?.N1?.delta).toBe(1);

    document.getElementById("influenceStepperMinus").click();
    await flushMicrotasks();
    expect(hooks.state.influenceAdjustments?.N1?.delta ?? 0).toBe(0);
  });

  it("moves the influence target ring when another die's ± badge is tapped", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.state.dice = [
      { label: "N1", face: 2, resolved: 2 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    hooks.state.locationSelection = [0, 1];
    hooks.state.rollAvailable = false;
    hooks.state.influence = { earned: 2, spent: 0, pending: 0 };
    hooks.updateDiceAssignments(true);
    await flushMicrotasks();

    document.querySelector('#diceView .die-badge[data-idx="2"] .influence-target-btn').click();
    await flushMicrotasks();
    expect(document.querySelector('#diceView .die-badge[data-idx="2"]').classList.contains("influence-target")).toBe(true);

    document.querySelector('#diceView .die-badge[data-idx="3"] .influence-target-btn').click();
    await flushMicrotasks();
    expect(document.querySelector('#diceView .die-badge[data-idx="3"]').classList.contains("influence-target")).toBe(true);
    expect(document.querySelector('#diceView .die-badge[data-idx="2"]').classList.contains("influence-target")).toBe(false);
    expect(document.getElementById("influenceStepperFace").classList.contains("die-special")).toBe(true);
  });

  it("offers influence only once both location dice are chosen", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.state.dice = [
      { label: "N1", face: 2, resolved: 2 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    hooks.state.locationSelection = [0];
    hooks.state.rollAvailable = false;
    hooks.state.influence = { earned: 2, spent: 0, pending: 0 };
    hooks.updateDiceAssignments(true);
    await flushMicrotasks();
    expect(document.getElementById("influenceStepper").hidden).toBe(true);
    expect(document.querySelectorAll("#diceView .influence-target-btn").length).toBe(0);

    hooks.state.locationSelection = [0, 1];
    hooks.updateDiceAssignments(true);
    await flushMicrotasks();
    expect(document.querySelectorAll("#diceView .influence-target-btn").length).toBeGreaterThan(0);
  });

  it("± badges target the stepper without changing location selection; only one control set exists", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.state.dice = [
      { label: "N1", face: 2, resolved: 2 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    hooks.state.locationSelection = [0, 1];
    hooks.state.rollAvailable = false;
    hooks.state.influence = { earned: 2, spent: 0, pending: 0 };
    hooks.updateDiceAssignments();
    await flushMicrotasks();

    // No die chosen yet (multiple eligible dice): stepper stays hidden until a badge is tapped.
    const stepper = document.getElementById("influenceStepper");
    expect(stepper.hidden).toBe(true);

    expect(document.querySelectorAll("#diceView .die-influence-controls").length).toBe(0);
    expect(document.querySelectorAll(".influence-btn").length).toBe(0);
    expect(document.querySelectorAll("#locDicePreview .influence-target-btn").length).toBe(0);
    expect(document.querySelectorAll("#buildDicePreview .influence-target-btn").length).toBe(0);

    // Every eligible die (including X dice with a resolved value, per the
    // "influence can apply to any numeric die" rule) shows a titled ± badge.
    document.querySelectorAll("#diceView .influence-target-btn").forEach((btn) => {
      expect(btn.title.length).toBeGreaterThan(0);
    });

    const badgeN2 = document.querySelector('#diceView .die-badge[data-idx="1"] .influence-target-btn');
    expect(badgeN2).toBeTruthy();
    const selectionBefore = hooks.state.locationSelection.slice();
    badgeN2.click();
    await flushMicrotasks();
    expect(hooks.state.locationSelection).toEqual(selectionBefore);
    expect(stepper.hidden).toBe(false);
    expect(document.getElementById("influenceStepperValue").textContent).toContain("4");
    expect(document.getElementById("influenceStepperDieLabel").textContent).toBe("N2");

    // Re-rendering the dice (as any subsequent influence/selection change does)
    // gives the targeted die a distinct ring and its badge an active state.
    hooks.updateDiceAssignments();
    await flushMicrotasks();
    expect(document.querySelector('#diceView .die-badge[data-idx="1"]').classList.contains("influence-target")).toBe(
      true,
    );
    expect(
      document
        .querySelector('#diceView .die-badge[data-idx="1"] .influence-target-btn')
        .classList.contains("active"),
    ).toBe(true);

    // Tapping another die's badge moves the stepper target without touching selection.
    const badgeN1 = document.querySelector('#diceView .die-badge[data-idx="0"] .influence-target-btn');
    badgeN1.click();
    await flushMicrotasks();
    expect(hooks.state.locationSelection).toEqual(selectionBefore);
    expect(document.getElementById("influenceStepperValue").textContent).toContain("2");
    hooks.updateDiceAssignments();
    await flushMicrotasks();
    expect(document.querySelector('#diceView .die-badge[data-idx="0"]').classList.contains("influence-target")).toBe(
      true,
    );
    expect(document.querySelector('#diceView .die-badge[data-idx="1"]').classList.contains("influence-target")).toBe(
      false,
    );

    document.getElementById("influenceStepperPlus").click();
    await flushMicrotasks();
    expect(hooks.state.influenceAdjustments?.N1?.delta).toBeGreaterThan(0);

    const resetBtn = document.getElementById("influenceStepperReset");
    expect(resetBtn.hidden).toBe(false);
    resetBtn.click();
    await flushMicrotasks();
    expect(hooks.state.influenceAdjustments?.N1?.delta ?? 0).toBe(0);
  });

  it("keeps the influence stepper/badges available during a forced forfeit when an adjustment already exists", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.state.dice = [
      { label: "N1", face: 2, resolved: 2 },
      { label: "N2", face: 4, resolved: 4 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    hooks.state.locationSelection = [];
    hooks.state.rollAvailable = false;
    hooks.state.influence = { earned: 2, spent: 0, pending: 0 };
    hooks.state.forceForfeit = true;
    hooks.state.forceForfeitAdvisory = false;
    hooks.state.influenceAdjustments = { N1: { delta: 1 } };
    hooks.state.influenceTarget = "N1";
    hooks.updateDiceAssignments();
    await flushMicrotasks();

    const stepper = document.getElementById("influenceStepper");
    expect(stepper.hidden).toBe(false);
    expect(document.querySelectorAll("#diceView .influence-target-btn").length).toBeGreaterThan(0);

    const resetBtn = document.getElementById("influenceStepperReset");
    expect(resetBtn.hidden).toBe(false);
    resetBtn.click();
    await flushMicrotasks();
    expect(hooks.state.influenceAdjustments?.N1?.delta ?? 0).toBe(0);
  });

  it("rolling again clears a stale pending-plot confirm prompt", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      await setupBuildReady(hooks);
      const targetCell = document.querySelector('.cell[data-row="0"][data-col="1"]');
      targetCell.click();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toBeTruthy();
      expect(document.getElementById("confirmPlotBtn").style.display).not.toBe("none");

      hooks.state.rollAvailable = true;
      hooks.rollDice();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toBeNull();
      expect(document.getElementById("confirmPlotBtn").style.display).toBe("none");
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("rolling again removes the stale pending-plot preview from the board", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      await setupBuildReady(hooks);
      const targetCell = document.querySelector('.cell[data-row="0"][data-col="1"]');
      targetCell.click();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toBeTruthy();
      expect(document.querySelector(".cell.cell-pending")).toBeTruthy();
      expect(document.querySelector(".building-preview")).toBeTruthy();

      hooks.state.rollAvailable = true;
      hooks.rollDice();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toBeNull();
      expect(document.querySelector(".cell.cell-pending")).toBeNull();
      expect(document.querySelector(".building-preview")).toBeNull();
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("a dice-selection change removes the stale pending-plot preview from the board", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      await setupBuildReady(hooks);
      const targetCell = document.querySelector('.cell[data-row="0"][data-col="1"]');
      targetCell.click();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toBeTruthy();
      expect(document.querySelector(".cell.cell-pending")).toBeTruthy();
      expect(document.querySelector(".building-preview")).toBeTruthy();

      // Re-running updateDiceAssignments (as onDieClick does on a dice/pair change)
      // should clear the pending plot and its stale DOM preview.
      hooks.updateDiceAssignments();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toBeNull();
      expect(document.querySelector(".cell.cell-pending")).toBeNull();
      expect(document.querySelector(".building-preview")).toBeNull();
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("guided scroll targets population node, not buildings, after Confirm on a build that grants population (narrow viewport)", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      // Stub matchMedia to simulate a narrow phone viewport (390x844)
      const narrowMatchMedia = (query) => {
        const isNarrow = query.includes("max-width: 1100px");
        return {
          matches: isNarrow,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        };
      };
      window.matchMedia = narrowMatchMedia;

      // Track scrollTo calls
      const scrollToCalls = [];
      const originalScrollTo = window.scrollTo;
      window.scrollTo = vi.fn((...args) => {
        scrollToCalls.push(args);
      });

      try {
        // Set up state for a building with population grant. Doubled location
        // dice (1,1) make (row 0, col 0) a valid plot for onCellClick's pair match.
        hooks.state.dice = [
          { label: "N1", face: 1, resolved: 1 },
          { label: "N2", face: 1, resolved: 1 },
          { label: "X1", face: 2, resolved: 2 },
          { label: "X2", face: 3, resolved: 3 },
        ];
        hooks.state.locationSelection = [0, 1];
        hooks.state.buildDice = [hooks.state.dice[2], hooks.state.dice[3]];
        hooks.state.buildChoice = { code: "F", source: "die1" };
        hooks.state.rollAvailable = false;
        hooks.state.board = createEmptyBoard();
        hooks.state.populationNodes = Array.from({ length: 4 }, () => Array(4).fill(0));
        hooks.updateDiceAssignments();
        await flushMicrotasks();

        // Go through the real touch confirm path: tap the plot (sets a pending
        // build, does NOT place it yet), then Confirm.
        const targetCell = document.querySelector('.cell[data-row="0"][data-col="0"]');
        targetCell.click();
        await flushMicrotasks();

        expect(hooks.state.board[0][0].building).toBeFalsy();
        expect(hooks.state.pendingPlot).toMatchObject({ r: 0, c: 0, kind: "build", code: "F" });

        guideToCalls.length = 0;
        scrollToCalls.length = 0;

        hooks.confirmPendingPlot();
        await flushMicrotasks();

        // The building is now placed and should have granted pending population.
        expect(hooks.state.board[0][0].building).toBe("F");
        expect(hooks.state.pendingPopulation?.remaining).toBeGreaterThan(0);

        // The population guide is deferred via requestAnimationFrame; flush it.
        if (vi.isFakeTimers()) {
          await vi.runOnlyPendingTimersAsync();
        } else {
          await new Promise((resolve) => requestAnimationFrame(resolve));
        }
        await flushMicrotasks();

        const populationNode = document.querySelector(".population-node.highlight");
        expect(populationNode).toBeTruthy();

        // The last guided-scroll target must be the population node, not the
        // buildings picker/sheet, and it must have actually triggered a scroll.
        expect(guideToCalls.length).toBeGreaterThan(0);
        const lastTarget = guideToCalls[guideToCalls.length - 1];
        expect(lastTarget).toBeTruthy();
        expect(lastTarget.classList.contains("population-node")).toBe(true);
        expect(lastTarget.closest(".building-picker, #buildingsOverlay, #guildsOverlay")).toBeNull();
        expect(scrollToCalls.length).toBeGreaterThan(0);
      } finally {
        window.scrollTo = originalScrollTo;
        window.matchMedia = undefined;
      }
    } finally {
      setConfirmStepOverride(null);
    }
  });
});

describe("narrow-screen building picker (jsdom)", () => {
  function stubNarrowMatchMedia() {
    const narrowMatchMedia = (query) => ({
      matches: query.includes("max-width: 1100px"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    window.matchMedia = narrowMatchMedia;
  }

  async function setupPairedForBuild(hooks) {
    hooks.state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 2, resolved: 2 },
      { label: "B1", face: 1, resolved: 1 },
      { label: "B2", face: 2, resolved: 2 },
    ];
    hooks.state.locationSelection = [0, 1];
    hooks.state.rollAvailable = false;
    hooks.state.board = createEmptyBoard();
    hooks.state.populationNodes = Array.from({ length: 4 }, () => Array(4).fill(0));
    hooks.updateDiceAssignments();
    await flushMicrotasks();
  }

  it("shows exactly the available options after pairing, mirroring the sheet overlay", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    stubNarrowMatchMedia();
    await setupPairedForBuild(hooks);

    const overlayCodes = Array.from(document.querySelectorAll("#buildingsOverlay .building-hit.available")).map(
      (el) => el.dataset.code,
    );
    const pickerCodes = Array.from(document.querySelectorAll("#buildingPicker .building-pick")).map(
      (el) => el.dataset.code,
    );
    expect(overlayCodes.length).toBeGreaterThan(0);
    expect(pickerCodes.sort()).toEqual(overlayCodes.sort());
    expect(document.getElementById("buildingPicker").hidden).toBe(false);
  });

  it("clicking a picker button selects the same building as the overlay", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    stubNarrowMatchMedia();
    await setupPairedForBuild(hooks);

    const pickBtn = document.querySelector('#buildingPicker .building-pick[data-code="F"]');
    expect(pickBtn).toBeTruthy();
    pickBtn.click();
    await flushMicrotasks();

    expect(hooks.state.buildChoice?.code).toBe("F");
    const overlayHit = document.querySelector('#buildingsOverlay .building-hit[data-code="F"]');
    expect(overlayHit.classList.contains("selected")).toBe(true);
    const refreshedPickBtn = document.querySelector('#buildingPicker .building-pick[data-code="F"]');
    expect(refreshedPickBtn.classList.contains("selected")).toBe(true);
  });

  it("shows guild type picker buttons when the Guild building is chosen", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    stubNarrowMatchMedia();
    hooks.state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 2, resolved: 2 },
      { label: "B1", face: 5, resolved: 5 },
      { label: "B2", face: 5, resolved: 5 },
    ];
    hooks.state.locationSelection = [0, 1];
    hooks.state.rollAvailable = false;
    hooks.state.board = createEmptyBoard();
    hooks.state.populationNodes = Array.from({ length: 4 }, () => Array(4).fill(0));
    hooks.updateDiceAssignments();
    await flushMicrotasks();

    const guildPick = document.querySelector('#buildingPicker .building-pick[data-code="G"]');
    expect(guildPick).toBeTruthy();
    guildPick.click();
    await flushMicrotasks();

    const guildTypeBtn = document.querySelector('#buildingPicker .building-pick[data-code="GF"]');
    expect(guildTypeBtn).toBeTruthy();
    guildTypeBtn.click();
    await flushMicrotasks();

    expect(hooks.state.selectedGuildType).toBe("GF");
    const guildHit = document.querySelector('#guildsOverlay .guild-hit[data-code="GF"]');
    expect(guildHit.classList.contains("selected")).toBe(true);
  });

  it("selecting a guild type updates the picker button and advances the banner to the plot prompt", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    stubNarrowMatchMedia();
    hooks.state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 2, resolved: 2 },
      { label: "B1", face: 5, resolved: 5 },
      { label: "B2", face: 5, resolved: 5 },
    ];
    hooks.state.locationSelection = [0, 1];
    hooks.state.rollAvailable = false;
    hooks.state.board = createEmptyBoard();
    hooks.state.populationNodes = Array.from({ length: 4 }, () => Array(4).fill(0));
    hooks.updateDiceAssignments();
    await flushMicrotasks();

    const guildPick = document.querySelector('#buildingPicker .building-pick[data-code="G"]');
    guildPick.click();
    await flushMicrotasks();

    const bannerBefore = document.getElementById("actionBanner").textContent;

    // Click the guild-type hitbox directly (not the picker delegate) to exercise
    // the overlay's own click handler.
    const guildHit = document.querySelector('#guildsOverlay .guild-hit[data-code="GF"]');
    guildHit.click();
    await flushMicrotasks();

    expect(hooks.state.selectedGuildType).toBe("GF");
    expect(guildHit.classList.contains("selected")).toBe(true);

    const pickerBtn = document.querySelector('#buildingPicker .building-pick[data-code="GF"]');
    expect(pickerBtn).toBeTruthy();
    expect(pickerBtn.classList.contains("selected")).toBe(true);
    expect(pickerBtn.getAttribute("aria-pressed")).toBe("true");

    const bannerAfter = document.getElementById("actionBanner").textContent;
    expect(bannerAfter).not.toBe(bannerBefore);
  });

  it("hides the picker once the building has been placed", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    stubNarrowMatchMedia();
    await setupPairedForBuild(hooks);
    hooks.state.buildChoice = { code: "F", source: "die2" };

    hooks.placeBuilding(0, 1, "F");
    await flushMicrotasks();

    expect(hooks.state.board[0][1].building).toBe("F");
    expect(document.getElementById("buildingPicker").hidden).toBe(true);
    expect(document.querySelectorAll("#buildingPicker .building-pick").length).toBe(0);
  });

  it("changing guild type clears pending plot", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      // Pair dice so the Guild building is a real, available option, then
      // select it through the real `.building-hit` overlay click handler.
      hooks.state.dice = [
        { label: "N1", face: 1, resolved: 1 },
        { label: "N2", face: 2, resolved: 2 },
        { label: "B1", face: 5, resolved: 5 },
        { label: "B2", face: 5, resolved: 5 },
      ];
      hooks.state.locationSelection = [0, 1];
      hooks.state.rollAvailable = false;
      hooks.state.board = createEmptyBoard();
      hooks.state.populationNodes = Array.from({ length: 4 }, () => Array(4).fill(0));
      hooks.updateDiceAssignments();
      await flushMicrotasks();

      const buildingHit = document.querySelector('#buildingsOverlay .building-hit[data-code="G"]');
      expect(buildingHit).toBeTruthy();
      buildingHit.click();
      await flushMicrotasks();

      // Choose a guild type through the real rendered `.guild-hit` picker.
      const guildHitGF = document.querySelector('#guildsOverlay .guild-hit[data-code="GF"]');
      expect(guildHitGF).toBeTruthy();
      guildHitGF.click();
      await flushMicrotasks();
      expect(hooks.state.selectedGuildType).toBe("GF");

      // Create a pending plot via the real touch-confirm path.
      const targetCell = document.querySelector('.cell[data-row="0"][data-col="1"]');
      expect(targetCell).toBeTruthy();
      targetCell.click();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toBeTruthy();
      expect(document.getElementById("confirmPlotBtn").style.display).not.toBe("none");

      // Click a different real rendered `.guild-hit` to change the guild type.
      const guildHitGQ = document.querySelector('#guildsOverlay .guild-hit[data-code="GQ"]');
      expect(guildHitGQ).toBeTruthy();
      guildHitGQ.click();
      await flushMicrotasks();

      expect(hooks.state.selectedGuildType).toBe("GQ");
      expect(hooks.state.pendingPlot).toBeNull();
      expect(document.getElementById("confirmPlotBtn").style.display).toBe("none");
    } finally {
      setConfirmStepOverride(null);
    }
  });
});

describe("challenge picker scroll cue (jsdom)", () => {
  it("marks challenge cards as scrollable once the picker is revealed", async () => {
    await setupApp({ enableHooks: true, withChallengePicker: true });

    // The picker is already open from init(); re-open it (as clicking "New
    // game" would) now that the cards can be stubbed as scrollable, since
    // openChallengePicker() re-renders the cards into fresh DOM nodes.
    document.getElementById("newGameBtn")?.click();

    // Stub overflow metrics as if the card content is taller than its box,
    // the way it would be once the modal is actually visible (jsdom always
    // reports 0 for both, which the fix's requestAnimationFrame re-measure
    // after reveal is meant to pick up). Must happen before the fix's own
    // rAF callback fires.
    const cards = Array.from(document.querySelectorAll("#challengeCards .challenge-card"));
    expect(cards.length).toBeGreaterThan(0);
    cards.forEach((card) => {
      Object.defineProperty(card, "scrollHeight", { value: 400, configurable: true });
      Object.defineProperty(card, "clientHeight", { value: 200, configurable: true });
    });

    await new Promise((resolve) => requestAnimationFrame(resolve));
    await flushMicrotasks();

    expect(document.getElementById("challengePicker").hidden).toBe(false);
    cards.forEach((card) => {
      expect(card.classList.contains("is-scrollable")).toBe(true);
      expect(card.classList.contains("is-at-end")).toBe(false);
    });
  });
});

describe("challenge picker carousel selection on small screens (jsdom)", () => {
  it("selects the card nearest the carousel center once scroll settles, only on small screens", async () => {
    await setupApp({ enableHooks: true, withChallengePicker: true });
    document.getElementById("newGameBtn")?.click();

    const carousel = document.getElementById("challengeCards");
    const cards = Array.from(carousel.querySelectorAll(".challenge-card"));
    expect(cards.length).toBeGreaterThan(1);

    // The "normal game" card (idx 0) is selected by default; stub geometry so
    // the *second* card (idx 1) is the one centered in the carousel, to prove
    // the scroll-settle logic actually moves the selection off the default.
    Object.defineProperty(carousel, "getBoundingClientRect", {
      value: () => ({ left: 0, width: 300, top: 0, height: 100, right: 300, bottom: 100 }),
      configurable: true,
    });
    cards.forEach((card, idx) => {
      Object.defineProperty(card, "getBoundingClientRect", {
        value: () => ({
          left: idx === 1 ? 100 : 400,
          width: 100,
          top: 0,
          height: 100,
          right: idx === 1 ? 200 : 500,
          bottom: 100,
        }),
        configurable: true,
      });
    });

    // Simulate a small (<=600px) screen where carousel arrows are hidden.
    window.matchMedia = (query) => ({
      matches: query.includes("max-width: 600px"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    carousel.dispatchEvent(new Event("scroll"));
    await new Promise((resolve) => setTimeout(resolve, 150));
    await flushMicrotasks();

    expect(cards[1].classList.contains("selected")).toBe(true);
    expect(cards[0].classList.contains("selected")).toBe(false);
  });

  it("does not auto-select on larger screens", async () => {
    await setupApp({ enableHooks: true, withChallengePicker: true });
    document.getElementById("newGameBtn")?.click();

    const carousel = document.getElementById("challengeCards");
    const cards = Array.from(carousel.querySelectorAll(".challenge-card"));
    expect(cards.length).toBeGreaterThan(1);

    window.matchMedia = (query) => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    // The "normal game" card (id === null, the default pickedChallengeId) is
    // selected by default on render; capture that baseline before scrolling.
    const selectedBefore = cards.map((card) => card.classList.contains("selected"));

    carousel.dispatchEvent(new Event("scroll"));
    await new Promise((resolve) => setTimeout(resolve, 150));
    await flushMicrotasks();

    const selectedAfter = cards.map((card) => card.classList.contains("selected"));
    expect(selectedAfter).toEqual(selectedBefore);
  });

  it("on small screens tapping a peeking card selects it, and tapping the selected card starts the game", async () => {
    await setupApp({ enableHooks: true, withChallengePicker: true });
    document.getElementById("newGameBtn")?.click();
    window.matchMedia = (query) => ({
      matches: query.includes("max-width: 600px"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const picker = document.getElementById("challengePicker");
    const cards = Array.from(document.querySelectorAll("#challengeCards .challenge-card:not(.challenge-card-disabled)"));
    expect(picker.hidden).toBe(false);

    cards[1].click();
    expect(cards[1].classList.contains("selected")).toBe(true);
    expect(picker.hidden).toBe(false);

    cards[1].click();
    expect(picker.hidden).toBe(true);
  });

  it("on larger screens tapping the selected card does not start the game", async () => {
    await setupApp({ enableHooks: true, withChallengePicker: true });
    document.getElementById("newGameBtn")?.click();
    window.matchMedia = () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });

    const picker = document.getElementById("challengePicker");
    const cards = Array.from(document.querySelectorAll("#challengeCards .challenge-card:not(.challenge-card-disabled)"));
    cards[1].click();
    cards[1].click();
    expect(cards[1].classList.contains("selected")).toBe(true);
    expect(picker.hidden).toBe(false);
  });
});

describe("unread log badge (jsdom)", () => {
  it("resets the unread log counter and badge when starting a new game", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;

    hooks.log("First test log entry");
    hooks.log("Second test log entry");
    await flushMicrotasks();

    const badge = document.getElementById("logUnreadBadge");
    expect(badge.classList.contains("hidden")).toBe(false);
    expect(Number(badge.textContent)).toBeGreaterThan(0);

    const countBeforeNewGame = Number(badge.textContent);
    hooks.newGame();
    await flushMicrotasks();

    // newGame() resets the counter (rather than leaving the stale count from the
    // previous game) and then logs its own "game started" message, so the badge
    // should reflect only that fresh entry, not the old unread count.
    const countAfterNewGame = Number(badge.textContent);
    expect(countAfterNewGame).toBeLessThan(countBeforeNewGame);
    expect(countAfterNewGame).toBeGreaterThan(0);
  });
});

describe("locale-only re-render preserves pending plot (jsdom)", () => {
  it("updateDiceAssignments(true) (locale switch) does not cancel a pending touch confirmation", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      hooks.state.dice = [
        { label: "N1", face: 1, resolved: 1 },
        { label: "N2", face: 2, resolved: 2 },
        { label: "B1", face: 7, resolved: 7 },
        { label: "B2", face: 7, resolved: 7 },
      ];
      hooks.state.locationSelection = [0, 1];
      hooks.state.rollAvailable = false;
      hooks.state.board = createEmptyBoard();
      hooks.updateDiceAssignments();
      await flushMicrotasks();
      hooks.state.buildChoice = { code: "F" };

      const targetCell = document.querySelector('.cell[data-row="0"][data-col="1"]');
      targetCell.click();
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toMatchObject({ r: 0, c: 1, kind: "build", code: "F" });
      expect(document.getElementById("confirmPlotBtn").style.display).not.toBe("none");

      // Simulate a locale switch, which re-renders via updateDiceAssignments(true)
      // without mutating game state.
      hooks.updateDiceAssignments(true);
      await flushMicrotasks();

      expect(hooks.state.pendingPlot).toMatchObject({ r: 0, c: 1, kind: "build", code: "F" });
      expect(document.getElementById("confirmPlotBtn").style.display).not.toBe("none");
    } finally {
      setConfirmStepOverride(null);
    }
  });
});

describe("flashHint / updateActionBanner interplay (jsdom)", () => {
  it("a stale flashHint restore timer does not overwrite a newer banner rendered in the meantime", async () => {
    vi.useFakeTimers();
    try {
      vi.resetModules();
      document.body.innerHTML = '<div id="actionBanner"></div>';
      const uiFeedback = await import("../app/ui-feedback.js");
      const banner = document.getElementById("actionBanner");

      banner.dataset.msg = "Original prompt";
      banner.textContent = "Original prompt";

      uiFeedback.flashHint("Transient hint");
      expect(banner.textContent).toBe("Transient hint");

      // Before the 3s restore timer fires, a real banner update happens (e.g.
      // the player advances to a new step). Simulate updateActionBanner()
      // update (e.g. the player advanced a step) - this should clear the
      // stale flash-restore timer so it can't fire later and clobber this.
      const state = { activeTurn: true };
      uiFeedback.updateActionBanner(state, undefined, {});
      const rendered = banner.textContent;
      expect(rendered).not.toBe("Transient hint");
      expect(rendered).not.toBe("Original prompt");

      await vi.runOnlyPendingTimersAsync();

      // The now-stale flash timer must not have fired and restored the old
      // "Original prompt" text over the freshly rendered banner.
      expect(banner.textContent).toBe(rendered);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("syncActionBarState (jsdom) - JS-managed action-bar/aux classes", () => {
  it("keeps the aux drawer closed before the roll, with the pre-roll class set", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { syncActionBarState } = hooks;
    const actionBar = document.getElementById("actionBar");
    const actionBarAux = document.getElementById("actionBarAux");
    const actionBanner = document.getElementById("actionBanner");

    actionBanner.innerHTML = '<button class="btn-inline-action" data-target="rollBtn">Roll Dice</button>';
    document.getElementById("diceView").innerHTML = "";

    syncActionBarState();

    expect(actionBar.classList.contains("is-pre-roll")).toBe(true);
    expect(actionBar.classList.contains("has-inline-roll")).toBe(true);
    expect(actionBarAux.classList.contains("is-open")).toBe(false);
    expect(actionBarAux.classList.contains("has-confirm")).toBe(false);
  });

  it("opens the drawer (without has-confirm) when only the building picker is visible on a compact layout", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { syncActionBarState } = hooks;
    window.matchMedia = () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    hooks.state.dice = [1, 2, 1, 2].map((face, i) => ({ label: ["N1", "N2", "B1", "B2"][i], face, resolved: face }));
    hooks.state.locationSelection = [0, 1];
    hooks.state.rollAvailable = false;
    hooks.updateDiceAssignments();

    syncActionBarState();

    const actionBarAux = document.getElementById("actionBarAux");
    expect(actionBarAux.classList.contains("is-open")).toBe(true);
    expect(actionBarAux.classList.contains("has-confirm")).toBe(false);
  });

  it("does not open the drawer for the building picker on a non-compact (desktop) layout", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { syncActionBarState } = hooks;
    window.matchMedia = () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    const picker = document.getElementById("buildingPicker");
    picker.hidden = false;

    syncActionBarState();

    const actionBarAux = document.getElementById("actionBarAux");
    expect(actionBarAux.classList.contains("is-open")).toBe(false);
  });

  it("sets has-confirm (and opens the drawer) once a plot is pending confirm", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { state } = hooks;
    state.pendingPlot = { r: 0, c: 0, kind: "build", code: "C" };
    // showPlotConfirmControls isn't exposed on the hooks object; drive the
    // same effect directly via the confirm button + syncActionBarState.
    const confirmBtn = document.getElementById("confirmPlotBtn");
    confirmBtn.style.display = "inline-block";
    hooks.syncActionBarState();

    const actionBarAux = document.getElementById("actionBarAux");
    expect(actionBarAux.classList.contains("is-open")).toBe(true);
    expect(actionBarAux.classList.contains("has-confirm")).toBe(true);
  });

  it("closes the drawer again once Confirm is hidden and no other aux content is visible", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const confirmBtn = document.getElementById("confirmPlotBtn");
    confirmBtn.style.display = "none";
    document.getElementById("buildingPicker").hidden = true;
    document.getElementById("influenceStepper").hidden = true;

    hooks.syncActionBarState();

    const actionBarAux = document.getElementById("actionBarAux");
    expect(actionBarAux.classList.contains("is-open")).toBe(false);
    expect(actionBarAux.classList.contains("has-confirm")).toBe(false);
  });

  it("sets has-inline-roll / has-inline-finish from the banner's inline action buttons", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const actionBar = document.getElementById("actionBar");
    hooks.state.activationMode = true;
    hooks.updateActionBanner();
    expect(actionBar.classList.contains("has-inline-finish")).toBe(true);
    expect(actionBar.classList.contains("has-inline-roll")).toBe(false);

    hooks.state.activationMode = false;
    hooks.updateActionBanner();
    expect(actionBar.classList.contains("has-inline-roll")).toBe(true);
    expect(actionBar.classList.contains("has-inline-finish")).toBe(false);
  });

  it("marks #board as has-pending only while a build/forfeit plot awaits confirm", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { state, renderBoard } = hooks;
    state.board = createEmptyBoard();
    state.pendingPlot = { r: 0, c: 0, kind: "build", code: "C" };

    renderBoard();
    expect(document.getElementById("board").classList.contains("has-pending")).toBe(true);

    state.pendingPlot = null;
    renderBoard();
    expect(document.getElementById("board").classList.contains("has-pending")).toBe(false);

    // Pending population placements use a different pending marker
    // (.population-node.cell-pending) and must not dim board highlights.
    state.pendingPlot = { r: 0, c: 0, kind: "population" };
    renderBoard();
    expect(document.getElementById("board").classList.contains("has-pending")).toBe(false);
  });
});

describe("save and resume (jsdom)", () => {
  async function playToPendingPopulation() {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.newGame();
    const { state, placeBuilding } = hooks;
    state.buildDice = [
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    state.buildChoice = { code: "F", source: "die1", popGain: 3 };
    placeBuilding(0, 0, "F");
    return hooks;
  }

  it("saves the game after a building is placed", async () => {
    await playToPendingPopulation();
    const saved = JSON.parse(window.localStorage.getItem("rf-game-v1"));
    expect(saved.schema).toBe(1);
    expect(saved.state.board[0][0].building).toBe("F");
  });

  it("resumes a saved game on boot instead of opening the challenge picker", async () => {
    await playToPendingPopulation();
    const raw = window.localStorage.getItem("rf-game-v1");
    await setupApp({ enableHooks: true, withChallengePicker: true, save: raw });
    const hooks = window.__rfTestHooks;
    expect(document.getElementById("challengePicker").hidden).toBe(true);
    expect(hooks.state.board[0][0].building).toBe("F");
    expect(hooks.state.pendingPopulation?.remaining).toBeGreaterThan(0);
    expect(document.querySelector("#board .cell .building")?.textContent).toBeTruthy();
    expect(latestLogs()[0]).toBe("Game resumed.");
  });

  it("lets the player start a new game from the header while a saved game is in progress", async () => {
    await playToPendingPopulation();
    const raw = window.localStorage.getItem("rf-game-v1");
    await setupApp({ enableHooks: true, withChallengePicker: true, save: raw });
    const picker = document.getElementById("challengePicker");
    expect(picker.hidden).toBe(true);

    // Cancel keeps the resumed game.
    document.getElementById("newGameMenuBtn").click();
    expect(picker.hidden).toBe(false);
    expect(document.getElementById("challengeCancelBtn").style.display).not.toBe("none");
    document.getElementById("challengeCancelBtn").click();
    expect(picker.hidden).toBe(true);
    expect(window.__rfTestHooks.state.board[0][0].building).toBe("F");

    // Start replaces it, and the save with it.
    document.getElementById("newGameMenuBtn").click();
    document.getElementById("challengeConfirmBtn").click();
    await flushMicrotasks();
    expect(picker.hidden).toBe(true);
    expect(window.__rfTestHooks.state.board[0][0].building).toBeFalsy();
    const saved = JSON.parse(window.localStorage.getItem("rf-game-v1"));
    expect(saved.state.board.flat().some((cell) => cell.building)).toBe(false);
  });

  it("falls back to the challenge picker and removes a corrupt save", async () => {
    await setupApp({ enableHooks: true, withChallengePicker: true, save: "{not json" });
    expect(document.getElementById("challengePicker").hidden).toBe(false);
    expect(window.localStorage.getItem("rf-game-v1")).toBeNull();
  });

  it("restores the fiefdom name into its input on resume", async () => {
    const hooks = await playToPendingPopulation();
    hooks.state.fiefdomName = "Valdoré";
    hooks.persistGame();
    const raw = window.localStorage.getItem("rf-game-v1");
    await setupApp({ enableHooks: true, withChallengePicker: true, save: raw });
    expect(window.__rfTestHooks.state.fiefdomName).toBe("Valdoré");
    expect(document.getElementById("fiefdomInput").value).toBe("Valdoré");
  });

  it("re-offers the unbuilt guild types when resuming with a Guild chosen but no type yet", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.newGame();
    const { state } = hooks;
    state.activeTurn = true;
    state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 2, resolved: 2 },
      { label: "X1", face: 5, resolved: 5 },
      { label: "X2", face: 5, resolved: 5 },
    ];
    state.locationSelection = [0, 1];
    state.locationPairs = [[1, 2]];
    state.buildDice = [state.dice[2], state.dice[3]];
    state.board[4][4].building = "G";
    state.board[4][4].buildingLabel = "GF";
    state.buildChoice = { code: "G", source: "sum", popGain: 0 };
    state.selectedGuildType = null;
    hooks.persistGame();
    const raw = window.localStorage.getItem("rf-game-v1");
    expect(JSON.parse(raw).state.buildChoice.code).toBe("G");

    await setupApp({ enableHooks: true, withChallengePicker: true, save: raw });
    expect(window.__rfTestHooks.state.buildChoice?.code).toBe("G");
    const available = Array.from(document.querySelectorAll("#guildsOverlay .guild-hit.available")).map(
      (el) => el.dataset.code,
    );
    expect(available.length).toBeGreaterThan(0);
    expect(available).not.toContain("GF");
  });

  it("falls back to the challenge picker when a parseable save cannot be restored", async () => {
    const hooks = await playToPendingPopulation();
    const data = JSON.parse(window.localStorage.getItem("rf-game-v1"));
    data.state.log = null;
    await setupApp({ enableHooks: true, withChallengePicker: true, save: JSON.stringify(data) });
    expect(hooks).toBeTruthy();
    expect(document.getElementById("challengePicker").hidden).toBe(false);
    expect(window.localStorage.getItem("rf-game-v1")).toBeNull();
  });

  it("leaves no save once the game has ended", async () => {
    const hooks = await playToPendingPopulation();
    expect(window.localStorage.getItem("rf-game-v1")).not.toBeNull();
    hooks.state.finalScore = 10;
    hooks.persistGame();
    expect(window.localStorage.getItem("rf-game-v1")).toBeNull();
  });
});

describe("keyboard and screen-reader support (jsdom)", () => {
  function pressEnter(el) {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  }

  async function setupBuildReady(hooks) {
    hooks.state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 2, resolved: 2 },
      { label: "B1", face: 7, resolved: 7 },
      { label: "B2", face: 7, resolved: 7 },
    ];
    hooks.state.locationSelection = [0, 1];
    hooks.state.rollAvailable = false;
    hooks.state.board = createEmptyBoard();
    hooks.updateDiceAssignments();
    await flushMicrotasks();
  }

  it("gives board cells a role, label and a single roving tabstop", async () => {
    await setupApp({ enableHooks: true });
    const cells = Array.from(document.querySelectorAll("#board .cell"));
    expect(cells.length).toBeGreaterThan(0);
    cells.forEach((cell) => {
      expect(cell.getAttribute("role")).toBe("button");
      expect(cell.getAttribute("aria-label")).toBeTruthy();
    });
    expect(cells.filter((cell) => cell.getAttribute("tabindex") === "0")).toHaveLength(1);
  });

  it("places a building with keyboard Enter on the building hit and the cell", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(false);
    try {
      await setupBuildReady(hooks);
      const hit = document.querySelector(".building-hit.available");
      expect(hit).toBeTruthy();
      expect(hit.getAttribute("aria-label")).not.toBe(hit.dataset.code);
      expect(hit.getAttribute("aria-disabled")).toBeNull();
      expect(hit.getAttribute("tabindex")).toBe("0");
      pressEnter(hit);
      await flushMicrotasks();
      const code = hit.dataset.code;
      expect(hooks.state.buildChoice?.code).toBe(code);
      expect(document.querySelector(".building-hit.selected")?.getAttribute("aria-pressed")).toBe("true");
      expect(document.querySelectorAll('.building-hit[aria-pressed="true"]').length).toBe(1);
      const cell = document.querySelector('.cell[data-row="0"][data-col="1"]');
      expect(cell.getAttribute("aria-label")).toMatch(/available/);
      pressEnter(cell);
      await flushMicrotasks();
      expect(hooks.state.board[0][1].building).toBe(code);
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("keeps focus on the same cell across renderBoard()", async () => {
    await setupApp({ enableHooks: true });
    const cell = document.querySelector('#board .cell[data-row="1"][data-col="2"]');
    cell.focus();
    expect(document.activeElement).toBe(cell);
    window.__rfTestHooks.renderBoard();
    const after = document.activeElement;
    expect(after.dataset.row).toBe("1");
    expect(after.dataset.col).toBe("2");
    // The restored plot must be the board's only tab stop, so Tab-ing away and back returns to it.
    const tabStops = Array.from(document.querySelectorAll('#board .cell[tabindex="0"]'));
    expect(tabStops).toEqual([after]);
  });

  it("names population squares by position and announces what is left during activation", async () => {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.newGame();
    const { state } = hooks;
    state.populationNodes[0][0] = 3;
    state.populationNodes[1][2] = 3;
    hooks.renderBoard();
    const labelOf = (r, c) =>
      document.querySelector(`.population-node[data-node-row="${r}"][data-node-col="${c}"]`).getAttribute("aria-label");
    expect(labelOf(0, 0)).toBe("Population square between rows 1–2 and columns 1–2, 3 population");
    expect(labelOf(1, 2)).toBe("Population square between rows 2–3 and columns 3–4, 3 population");
    expect(labelOf(0, 0)).not.toBe(labelOf(1, 2));

    state.activationMode = true;
    state.populationAvailable = state.populationNodes.map((row) => row.slice());
    state.populationAvailable[0][0] = 1;
    hooks.renderBoard();
    expect(labelOf(0, 0)).toMatch(/^Population square between rows 1–2 and columns 1–2, 1 of 3 population left/);
  });

  it("labels guild hitboxes with a localized name, not the raw code", async () => {
    await setupApp({ enableHooks: true });
    const hit = document.querySelector("#guildsOverlay .guild-hit");
    expect(hit).toBeTruthy();
    const label = hit.getAttribute("aria-label");
    expect(label).toBeTruthy();
    expect(label).not.toBe(hit.dataset.code);
  });
});

describe("challenge picker modal focus (jsdom)", () => {
  it("moves focus inside the challenge picker when it opens", async () => {
    await setupApp({ enableHooks: true, withChallengePicker: true });
    const picker = document.getElementById("challengePicker");
    expect(picker.hidden).toBe(false);
    expect(picker.contains(document.activeElement)).toBe(true);
  });

  it("does not close the first-run picker on Escape", async () => {
    await setupApp({ enableHooks: true, withChallengePicker: true });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.getElementById("challengePicker").hidden).toBe(false);
  });

  it("closes the picker on Escape after a game has started and returns focus to the opener", async () => {
    await setupApp({ enableHooks: true, withChallengePicker: true });
    document.getElementById("challengeConfirmBtn").click();
    await flushMicrotasks();
    const picker = document.getElementById("challengePicker");
    expect(picker.hidden).toBe(true);

    const opener = document.getElementById("newGameBtn");
    opener.style.display = "";
    opener.focus();
    opener.click();
    expect(picker.hidden).toBe(false);
    expect(picker.contains(document.activeElement)).toBe(true);

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(picker.hidden).toBe(true);
    expect(document.activeElement).toBe(opener);
    expect(document.body.querySelector("[inert]")).toBeNull();
  });
});

describe("undo last placement (jsdom)", () => {
  const undoWrap = () => document.querySelector(".undo-btn-wrap");

  async function setupPlaceable() {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.newGame();
    const { state } = hooks;
    state.dice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 2, resolved: 2 },
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    state.buildDice = [
      { label: "X1", face: 2, resolved: 2 },
      { label: "X2", face: 3, resolved: 3 },
    ];
    state.rollAvailable = false;
    state.locationSelection = [0, 1];
    hooks.updateDiceAssignments();
    await flushMicrotasks();
    state.buildChoice = { code: "F", source: "die1", popGain: 3 };
    return hooks;
  }

  it("undoes a building: empty plot, same dice and choice, log line swapped", async () => {
    const hooks = await setupPlaceable();
    const { state } = hooks;
    const diceBefore = JSON.stringify(state.dice);
    const choiceBefore = JSON.stringify(state.buildChoice);
    const selBefore = JSON.stringify(state.locationSelection);
    hooks.placeBuilding(0, 0, "F");
    expect(state.board[0][0].building).toBe("F");
    expect(hooks.undoStackLength()).toBe(1);
    expect(hooks.undoLastPlacement()).toBe(true);
    expect(state.board[0][0].building).toBeFalsy();
    expect(JSON.stringify(state.dice)).toBe(diceBefore);
    expect(JSON.stringify(state.buildChoice)).toBe(choiceBefore);
    expect(JSON.stringify(state.locationSelection)).toBe(selBefore);
    expect(latestLogs()[0]).toBe("Last placement undone.");
    expect(latestLogs().some((m) => m.includes("Farm") || /placed/i.test(m))).toBe(false);
  });

  const inlineUndo = () => document.querySelector('#actionBanner .btn-inline-action[data-target="undoBtn"]');
  const undoOffered = () => Boolean(inlineUndo()) || undoWrap().style.display === "inline-flex";
  const popTotal = (state) => state.populationNodes.flat().reduce((a, b) => a + b, 0);

  it("takes back a building together with its population in one undo", async () => {
    const hooks = await setupPlaceable();
    const { state } = hooks;
    hooks.placeBuilding(0, 0, "F");
    expect(hooks.undoStackLength()).toBe(1);
    hooks.onPopulationNodeClick(0, 0);
    // The population placement belongs to the build: no undo step of its own.
    expect(hooks.undoStackLength()).toBe(1);
    expect(popTotal(state)).toBe(3);
    expect(hooks.undoLastPlacement()).toBe(true);
    expect(state.board[0][0].building).toBeFalsy();
    expect(popTotal(state)).toBe(0);
    expect(state.pendingPopulation).toBeFalsy();
    expect(hooks.undoStackLength()).toBe(0);
  });

  it("undoes the building while its population is still to be placed", async () => {
    const hooks = await setupPlaceable();
    hooks.placeBuilding(0, 0, "F");
    expect(hooks.state.pendingPopulation?.remaining).toBe(3);
    expect(hooks.undoLastPlacement()).toBe(true);
    expect(hooks.state.board[0][0].building).toBeFalsy();
    expect(hooks.state.pendingPopulation).toBeFalsy();
  });

  it("offers Undo inside the roll prompt once the turn is complete", async () => {
    const hooks = await setupPlaceable();
    hooks.placeBuilding(0, 0, "F");
    // Mid-turn the standalone button is shown next to the dice.
    expect(inlineUndo()).toBeNull();
    expect(undoWrap().style.display).toBe("inline-flex");
    hooks.onPopulationNodeClick(0, 0);
    await flushMicrotasks();
    const banner = document.getElementById("actionBanner");
    expect(banner.querySelector('.btn-inline-action[data-target="rollBtn"]')).toBeTruthy();
    expect(inlineUndo()).toBeTruthy();
    expect(inlineUndo().disabled).toBe(false);
    // The standalone twin is hidden, so the button is never alone in the dice row.
    expect(undoWrap().style.display).toBe("none");
    inlineUndo().click();
    expect(hooks.state.board[0][0].building).toBeFalsy();
    expect(inlineUndo()).toBeNull();
  });

  it("keeps the standalone twin hidden when the bar is refreshed under the inline Undo", async () => {
    const hooks = await setupPlaceable();
    hooks.placeBuilding(0, 0, "F");
    hooks.onPopulationNodeClick(0, 0);
    await flushMicrotasks();
    expect(inlineUndo()).toBeTruthy();
    // A render-only refresh (e.g. a locale switch) ends with updateSwapButton().
    hooks.updateDiceAssignments(true);
    expect(inlineUndo()).toBeTruthy();
    expect(undoWrap().style.display).toBe("none");
  });

  it("keeps earlier unread log lines unread after an undo", async () => {
    const hooks = await setupPlaceable();
    const badge = document.getElementById("logUnreadBadge");
    const unreadBefore = Number(badge.textContent) || 0;
    hooks.placeBuilding(0, 0, "F");
    expect(Number(badge.textContent)).toBeGreaterThan(unreadBefore);
    hooks.undoLastPlacement();
    // The placement lines are gone; what was unread before stays unread, plus the undo line.
    expect(Number(badge.textContent)).toBe(unreadBefore + 1);
  });

  it("is unavailable before a placement and a roll clears the stack", async () => {
    const hooks = await setupPlaceable();
    expect(hooks.undoLastPlacement()).toBe(false);
    expect(undoWrap().style.display).toBe("none");
    hooks.placeBuilding(0, 0, "F");
    expect(undoWrap().style.display).not.toBe("none");
    hooks.state.rollAvailable = true;
    hooks.state.pendingPopulation = null;
    hooks.rollDice();
    await flushMicrotasks();
    expect(hooks.undoStackLength()).toBe(0);
    expect(hooks.undoLastPlacement()).toBe(false);
    expect(undoWrap().style.display).toBe("none");
  });

  it("clears the stack on newGame and resumeGame", async () => {
    const hooks = await setupPlaceable();
    hooks.placeBuilding(0, 0, "F");
    const saved = JSON.parse(window.localStorage.getItem("rf-game-v1")).state;
    hooks.resumeGame(saved);
    expect(hooks.undoStackLength()).toBe(0);
    hooks.state.buildChoice = { code: "F", source: "die1", popGain: 3 };
    hooks.placeBuilding(1, 1, "F");
    expect(hooks.undoStackLength()).toBe(1);
    hooks.newGame();
    expect(hooks.undoStackLength()).toBe(0);
  });

  it("undoes a forfeit", async () => {
    const hooks = await setupPlaceable();
    hooks.forfeitCell(2, 2);
    expect(hooks.state.board[2][2].forfeited).toBe(true);
    expect(hooks.undoStackLength()).toBe(1);
    hooks.undoLastPlacement();
    expect(hooks.state.board[2][2].forfeited).toBeFalsy();
  });

  it("offers Undo when the first undoable action of the turn is a forfeit", async () => {
    const hooks = await setupPlaceable();
    hooks.forfeitCell(2, 2);
    expect(hooks.undoStackLength()).toBe(1);
    expect(undoOffered()).toBe(true);
    hooks.undoLastPlacement();
    expect(undoOffered()).toBe(false);
  });

  it("keeps a fiefdom name typed after the placement", async () => {
    const hooks = await setupPlaceable();
    hooks.state.fiefdomName = "Before";
    hooks.placeBuilding(0, 0, "F");
    hooks.state.fiefdomName = "Valdoré";
    expect(hooks.undoLastPlacement()).toBe(true);
    expect(hooks.state.board[0][0].building).toBeFalsy();
    expect(hooks.state.fiefdomName).toBe("Valdoré");
    expect(document.getElementById("fiefdomInput").value).toBe("Valdoré");
  });

  it("offers Undo once a dice animation that blocked it has finished", async () => {
    const hooks = await setupPlaceable();
    hooks.state.diceRolling = true;
    hooks.forfeitCell(2, 2);
    expect(hooks.undoStackLength()).toBe(1);
    hooks.updateActionBanner();
    expect(undoOffered()).toBe(false);
    hooks.state.diceRolling = false;
    hooks.updateActionBanner();
    expect(undoOffered()).toBe(true);
  });

  it("is a no-op once the game is over", async () => {
    const hooks = await setupPlaceable();
    hooks.placeBuilding(0, 0, "F");
    hooks.state.finalScore = 10;
    expect(hooks.undoLastPlacement()).toBe(false);
    expect(hooks.state.board[0][0].building).toBe("F");
  });

  it("handles Ctrl+Z but ignores it inside the fiefdom input", async () => {
    const hooks = await setupPlaceable();
    hooks.placeBuilding(0, 0, "F");
    const input = document.getElementById("fiefdomInput");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true }));
    expect(hooks.state.board[0][0].building).toBe("F");
    const ev = new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(hooks.state.board[0][0].building).toBeFalsy();
  });

  it("persists the restored state after an undo", async () => {
    const hooks = await setupPlaceable();
    hooks.placeBuilding(0, 0, "F");
    hooks.undoLastPlacement();
    const saved = JSON.parse(window.localStorage.getItem("rf-game-v1"));
    expect(saved.state.board[0][0].building).toBeFalsy();
  });
});

describe("challenge name in the log (jsdom)", () => {
  async function startFoundations() {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    hooks.newGame("foundations");
    return hooks;
  }

  it("logs the plain challenge name when a challenge starts", async () => {
    const hooks = await startFoundations();
    expect(latestLogs()).toContain("I. Foundations");
    expect(hooks.state.log.some((line) => line.includes("<"))).toBe(false);
  });

  it("logs the outcome without markup while the overlay keeps the styled numeral", async () => {
    const hooks = await startFoundations();
    hooks.state.activationMode = true;
    document.getElementById("finishActivation").click();
    expect(latestLogs().some((line) => line.includes("I. Foundations") && line !== "I. Foundations")).toBe(true);
    expect(hooks.state.log.some((line) => line.includes("<"))).toBe(false);
    expect(document.querySelector("#challengeOutcomeText .challenge-roman-numeral")?.textContent).toBe("I");
  });
});

describe("service worker update deferral (jsdom)", () => {
  // Boots the app as the dist build with an update already waiting. `load` runs the app's
  // "load" handler, which registers the worker and makes the first request to take over.
  async function setupWithWaitingWorker(options) {
    const worker = { state: "installed", postMessage: vi.fn(), addEventListener: vi.fn() };
    const registration = { waiting: worker, installing: null, addEventListener: vi.fn(), update: vi.fn() };
    const container = {
      controller: {},
      register: vi.fn().mockResolvedValue(registration),
      addEventListener: vi.fn(),
    };
    Object.defineProperty(window.navigator, "serviceWorker", { configurable: true, value: container });
    const originalLocation = globalThis.location;
    const addListener = vi.spyOn(window, "addEventListener");
    let listeners;
    try {
      await setupApp({ ...options, path: "/dist/" });
      listeners = addListener.mock.calls.filter(([type]) => type === "load").map(([, listener]) => listener);
    } finally {
      addListener.mockRestore();
    }
    const appLocation = globalThis.location;
    globalThis.location = originalLocation;
    // Called directly: dispatching "load" would also reach earlier tests' app instances.
    const load = async () => {
      globalThis.location = appLocation;
      try {
        listeners.forEach((listener) => listener());
        await flushMicrotasks();
      } finally {
        globalThis.location = originalLocation;
      }
      expect(registration.update).toHaveBeenCalled();
    };
    return { worker, load };
  }

  afterEach(() => {
    delete window.navigator.serviceWorker;
  });

  it("waits while a challenge is picked in the open picker, then updates after Start", async () => {
    const { worker, load } = await setupWithWaitingWorker({ withChallengePicker: true });
    document.querySelectorAll(".challenge-card")[1].click(); // The first card is the normal game (no challenge id).

    await load();
    expect(document.getElementById("challengePicker").hidden).toBe(false);
    expect(worker.postMessage).not.toHaveBeenCalled();

    document.getElementById("challengeConfirmBtn").click();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
  });

  it("waits while dice are in play, then updates on New Game", async () => {
    const { worker, load } = await setupWithWaitingWorker();
    clickRoll();
    await flushMicrotasks();

    await load();
    expect(worker.postMessage).not.toHaveBeenCalled();

    document.getElementById("newGameBtn").click();
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
  });
});

describe("dice roll animation timers (jsdom)", () => {
  // Default timings without audio metadata: 500ms start delay, then 1400ms of animation.
  const START_DELAY = 500;
  const ANIMATION = 1400;

  // Boots with hooks, then clears the flag so that rolls use the real delays.
  async function setupTimedRoll(options = {}) {
    await setupApp({ enableHooks: true, ...options });
    window.__RF_ENABLE_TEST_HOOKS__ = false;
    vi.useFakeTimers();
    return window.__rfTestHooks;
  }

  afterEach(() => {
    vi.useRealTimers();
    window.__RF_ENABLE_TEST_HOOKS__ = true;
  });

  const rolling = () => document.getElementById("diceView").classList.contains("dice-rolling");
  const banner = () => document.getElementById("actionBanner").textContent;
  const cell = (r, c) => document.querySelector(`.cell[data-row="${r}"][data-col="${c}"]`);
  const saved = () => JSON.parse(window.localStorage.getItem("rf-game-v1"))?.state;
  const pestilence = { numbered: [3, 3, 1, 1], x: ["X", "X", 2, 2] };

  it("blocks plot clicks from the click on, and starts the visuals after the delay", async () => {
    const { state } = await setupTimedRoll({ numbered: [1, 2], x: [3, 4] });
    clickRoll();
    expect(state.diceRolling).toBe(true);
    const logs = latestLogs();
    cell(0, 0).click();
    expect(latestLogs()).toEqual(logs);
    vi.advanceTimersByTime(START_DELAY - 1);
    expect(rolling()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(rolling()).toBe(true);
  });

  it("allows the mandatory forfeit during the delay, but not undoing it", async () => {
    const hooks = await setupTimedRoll(pestilence);
    clickRoll();
    cell(0, 0).click();
    expect(hooks.state.board[0][0].forfeited).toBe(true);
    expect(hooks.undoLastPlacement()).toBe(false);
    expect(hooks.state.board[0][0].forfeited).toBe(true);
    expect(saved().board[0][0].forfeited).toBe(true);
    vi.runAllTimers();
    expect(saved().board[0][0].forfeited).toBe(true);
  });

  it("saves the roll at once, then ends the animation and clears diceRolling", async () => {
    const { state } = await setupTimedRoll({ numbered: [1, 2], x: [3, 4] });
    clickRoll();
    expect(saved().dice).toHaveLength(4);
    vi.advanceTimersByTime(START_DELAY + ANIMATION);
    expect(state.diceRolling).toBe(false);
    expect(rolling()).toBe(false);
    expect(banner()).not.toContain("Rolling dice");
    expect(saved().dice).toHaveLength(4);
  });

  it.each([
    ["during the delay", 100],
    ["during the animation", START_DELAY + 100],
  ])("leaves a new game alone when started %s", async (_, elapsed) => {
    const { state } = await setupTimedRoll({ numbered: [1, 2], x: [3, 4] });
    clickRoll();
    vi.advanceTimersByTime(elapsed);
    document.getElementById("newGameBtn").click();
    expect(state.diceRolling).toBe(false);
    expect(rolling()).toBe(false);
    const text = banner();
    expect(text).not.toContain("Rolling dice");
    // The old roll's delayed start must not fire.
    vi.advanceTimersByTime(START_DELAY);
    expect(state.diceRolling).toBe(false);
    expect(rolling()).toBe(false);
    vi.runAllTimers();
    expect(state.diceRolling).toBe(false);
    expect(rolling()).toBe(false);
    expect(banner()).toBe(text);
  });

  it("shows the rolling message until the animation ends, then the prompt", async () => {
    await setupTimedRoll({ numbered: [1, 2], x: [3, 4] });
    clickRoll();
    expect(banner()).toBe("Rolling dice...");
    vi.advanceTimersByTime(START_DELAY + ANIMATION - 1);
    expect(banner()).toBe("Rolling dice...");
    vi.advanceTimersByTime(1);
    expect(banner()).not.toBe("");
    expect(banner()).not.toContain("Rolling dice");
  });

  it("switches the rolling message with the language", async () => {
    const hooks = await setupTimedRoll({ numbered: [1, 2], x: [3, 4] });
    const { setLocale } = await import("../app/i18n.js");
    clickRoll();
    setLocale("fr");
    hooks.updateDiceAssignments();
    expect(banner()).toBe("Lancer des dés...");
    vi.runAllTimers();
    expect(banner()).not.toContain("Lancer des dés");
    setLocale("en");
  });

  it("drops the rolling message when a save is restored mid-roll", async () => {
    const hooks = await setupTimedRoll({ numbered: [1, 2], x: [3, 4] });
    clickRoll();
    hooks.resumeGame(saved());
    const text = banner();
    expect(hooks.state.diceRolling).toBe(false);
    expect(text).not.toContain("Rolling dice");
    vi.runAllTimers();
    expect(banner()).toBe(text);
  });

  it("keeps the forfeit, Confirm and Roll/Undo prompts during a pestilence roll", async () => {
    const hooks = await setupTimedRoll(pestilence);
    const { setConfirmStepOverride } = await import("../app/confirm-step.js");
    setConfirmStepOverride(true);
    try {
      clickRoll();
      const forfeit = banner();
      expect(forfeit).not.toContain("Rolling dice");
      cell(0, 0).click();
      const confirm = banner();
      expect(confirm).not.toBe(forfeit);
      expect(confirm).not.toContain("Rolling dice");
      hooks.confirmPendingPlot();
      expect(hooks.state.diceRolling).toBe(true);
      expect(banner()).toContain("Roll Dice");
      expect(banner()).not.toContain("Rolling dice");
    } finally {
      setConfirmStepOverride(null);
    }
  });

  it("keeps the building prompt when one is chosen mid-roll", async () => {
    const hooks = await setupTimedRoll({ numbered: [1, 2], x: [3, 4] });
    clickRoll();
    const { state, TURN_PHASE } = hooks;
    const prompt = (changes, phase = TURN_PHASE.BUILDING) => hooks.actionMessage({ ...state, ...changes }, null, phase);
    expect(prompt({})).toBe("Rolling dice...");
    expect(prompt({ buildChoice: "C" })).not.toBe("Rolling dice...");
  });

  it("does not replace prompts the player must act on", async () => {
    const hooks = await setupTimedRoll({ numbered: [1, 2], x: [3, 4] });
    clickRoll();
    const { state, TURN_PHASE } = hooks;
    const prompt = (phase, changes = {}) => hooks.actionMessage({ ...state, ...changes }, null, phase);
    for (const phase of [TURN_PHASE.FORFEIT, TURN_PHASE.PESTILENCE, TURN_PHASE.BARRICADE, TURN_PHASE.CENTER_BUILDING, TURN_PHASE.ACTIVATION, TURN_PHASE.AWAIT_ROLL]) {
      expect(prompt(phase), phase).not.toBe("Rolling dice...");
    }
    expect(prompt(TURN_PHASE.POPULATION, { pendingPopulation: { remaining: 1 } })).not.toBe("Rolling dice...");
    expect(prompt(TURN_PHASE.BUILDING, { bannerOverride: "CUSTOM" })).toBe("CUSTOM");
    expect(prompt(TURN_PHASE.SPLITTING, { dice: [] })).not.toBe("Rolling dice...");
  });

  it("gives a second roll its full animation", async () => {
    const { state } = await setupTimedRoll(pestilence);
    clickRoll();
    vi.advanceTimersByTime(START_DELAY + 100);
    cell(0, 0).click();
    clickRoll();
    // Past the point where the first roll's animation would have ended.
    vi.advanceTimersByTime(ANIMATION);
    expect(state.diceRolling).toBe(true);
    expect(rolling()).toBe(true);
    vi.advanceTimersByTime(START_DELAY);
    expect(state.diceRolling).toBe(false);
    expect(rolling()).toBe(false);
  });
});

describe("sheet and picker share one choice path (jsdom)", () => {
  const sheet = (code) => document.querySelector(`.building-hit[data-code="${code}"], .guild-hit[data-code="${code}"]`);
  const pick = (code) => document.querySelector(`.building-pick[data-code="${code}"]`);

  async function paired() {
    await setupApp({ enableHooks: true });
    const hooks = window.__rfTestHooks;
    window.matchMedia = (query) => ({
      matches: query.includes("max-width: 1100px"),
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    hooks.state.dice = [1, 2, 5, 5].map((face, i) => ({ label: ["N1", "N2", "B1", "B2"][i], face, resolved: face }));
    hooks.state.locationSelection = [0, 1];
    hooks.state.rollAvailable = false;
    hooks.state.board = createEmptyBoard();
    hooks.state.populationNodes = Array.from({ length: 4 }, () => Array(4).fill(0));
    hooks.updateDiceAssignments();
    await flushMicrotasks();
    return hooks;
  }

  async function chooseVia(control) {
    const hooks = await paired();
    control("G").click();
    control("GF").click();
    await flushMicrotasks();
    const marks = (el) => [el.classList.contains("selected"), el.getAttribute("aria-pressed")];
    return {
      buildChoice: hooks.state.buildChoice,
      guild: hooks.state.selectedGuildType,
      marks: ["G", "GF"].flatMap((code) => [marks(sheet(code)), marks(pick(code))]),
      banner: document.getElementById("actionBanner").textContent,
    };
  }

  it("gives the same state for the same choice", async () => {
    const viaSheet = await chooseVia(sheet);
    const viaPicker = await chooseVia(pick);
    expect(viaPicker).toEqual(viaSheet);
    expect(viaSheet.guild).toBe("GF");
  });

  it("refuses an unavailable choice from the sheet, and the picker does not offer it", async () => {
    const hooks = await paired();
    const disabled = Array.from(document.querySelectorAll(".building-hit.disabled"));
    expect(disabled.length).toBeGreaterThan(0);
    disabled.forEach((el) => {
      el.click();
      expect(pick(el.dataset.code)).toBeNull();
    });
    expect(hooks.state.buildChoice).toBeNull();
  });

  it("refuses a choice from either control once the dice are locked", async () => {
    const hooks = await paired();
    hooks.state.diceLocked = true;
    sheet("G").click();
    pick("G").click();
    expect(hooks.state.buildChoice).toBeNull();
    expect(sheet("G").classList.contains("selected")).toBe(false);
  });

  it("saves once for a picker choice, as for a sheet choice", async () => {
    const writes = async (control) => {
      await paired();
      const spy = vi.spyOn(Storage.prototype, "setItem");
      control("G").click();
      const count = spy.mock.calls.filter(([key]) => key === "rf-game-v1").length;
      spy.mockRestore();
      return count;
    };
    expect(await writes(pick)).toBe(1);
    expect(await writes(sheet)).toBe(1);
  });
});

describe("pending plot prompt is derived from state (jsdom)", () => {
  const banner = () => document.getElementById("actionBanner").textContent;
  const confirmShown = () => document.getElementById("confirmPlotBtn").style.display !== "none";

  afterEach(async () => {
    (await import("../app/confirm-step.js")).setConfirmStepOverride(null);
  });

  // Pestilence roll on touch: the plot is tapped while the roll animation is running.
  async function pendDuringRoll() {
    await setupApp({ enableHooks: true, numbered: [3, 3], x: ["X", "X"] });
    const hooks = window.__rfTestHooks;
    (await import("../app/confirm-step.js")).setConfirmStepOverride(true);
    hooks.newGame();
    clickRoll();
    expect(hooks.state.diceRolling).toBe(true);
    const before = banner();
    document.querySelector('.cell[data-row="0"][data-col="0"]').click();
    expect(hooks.state.pendingPlot).toMatchObject({ kind: "forfeit" });
    const pending = banner();
    expect(pending).not.toBe(before);
    expect(confirmShown()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(banner()).toBe(pending);
    return { hooks, before, pending };
  }

  it("disappears on cancel without a stale banner", async () => {
    const { hooks, before, pending } = await pendDuringRoll();
    hooks.cancelPendingPlot();
    expect(banner()).not.toBe(pending);
    expect(banner()).toBe(before);
    expect(confirmShown()).toBe(false);
  });

  it("disappears on confirm and stays gone after undo", async () => {
    const { hooks, before, pending } = await pendDuringRoll();
    hooks.confirmPendingPlot();
    expect(hooks.state.board[0][0].forfeited).toBe(true);
    expect(banner()).not.toBe(pending);
    expect(confirmShown()).toBe(false);
    hooks.undoLastPlacement();
    expect(hooks.state.board[0][0].forfeited).toBeFalsy();
    expect(banner()).not.toBe(pending);
    expect(banner()).toBe(before);
    expect(confirmShown()).toBe(false);
  });
});
