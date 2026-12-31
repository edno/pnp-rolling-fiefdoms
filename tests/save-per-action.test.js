/* @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from "vitest";

const numberedQueue = [];
const xQueue = [];

vi.mock("../app/dice.js", () => ({
  rollNumberedDie: vi.fn((label) => {
    const entry = numberedQueue.length ? numberedQueue.shift() : 1;
    const face = typeof entry === "object" ? entry.face : entry;
    return { label, face, resolved: typeof face === "number" ? face : null, choices: [] };
  }),
  rollXDie: vi.fn((label) => {
    const face = xQueue.length ? xQueue.shift() : "X";
    return { label, face, resolved: typeof face === "number" ? face : null, choices: [] };
  }),
}));

const baseHtml = `
  <div id="loadingOverlay"></div>
  <div class="action-bar" id="actionBar">
    <div id="actionBanner"></div>
    <div class="action-bar-controls">
      <button id="rollBtn"></button>
      <span class="swap-btn-wrap"><button id="swapPairBtn"></button></span>
      <span class="undo-btn-wrap" style="display: none"><button id="undoBtn"></button></span>
      <button id="finishActivation"></button>
    </div>
    <div class="action-bar-aux" id="actionBarAux">
      <button id="confirmPlotBtn" style="display: none"></button>
      <button id="cancelPlotBtn" style="display: none"></button>
      <div id="buildingPicker" hidden></div>
    </div>
  </div>
  <div id="turnHint"></div>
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
  <div id="turnTrackOverlay"></div>
  <button id="newGameBtn"></button>
  <input id="fiefdomInput" />
  <div id="buildingsOverlay"></div>
  <div id="guildsOverlay"></div>
  <div id="challengeOutcomeOverlay" hidden><p id="challengeOutcomeText"></p></div>
`;

const SAVE_KEY = "rf-game-v1";

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 5));
}

async function setupApp({ numbered = [], x = [], save = null, touch = false } = {}) {
  vi.resetModules();
  window.localStorage.clear();
  if (save !== null) window.localStorage.setItem(SAVE_KEY, save);
  numberedQueue.length = 0;
  xQueue.length = 0;
  numberedQueue.push(...numbered);
  xQueue.push(...x);
  document.body.innerHTML = baseHtml;
  window.matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
  Object.defineProperty(window.HTMLMediaElement.prototype, "play", {
    configurable: true,
    writable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  // eslint-disable-next-line no-global-assign
  Image = class {
    set src(val) {
      this._src = val;
      if (typeof this.onload === "function") this.onload();
    }
  };
  window.__RF_ENABLE_TEST_HOOKS__ = true;
  (await import("../app/confirm-step.js")).setConfirmStepOverride(touch);
  await import("../app/app.js");
  await flush();
  return window.__rfTestHooks;
}

const stored = () => window.localStorage.getItem(SAVE_KEY);

function comparable(value) {
  const copy = JSON.parse(JSON.stringify(value));
  delete copy.diceRolling;
  delete copy.bannerOverride;
  return copy;
}

function expectSaved() {
  const raw = stored();
  expect(raw).not.toBeNull();
  expect(comparable(JSON.parse(raw).state)).toEqual(comparable(window.__rfTestHooks.state));
}

const q = (selector) => {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`${selector} not found`);
  return el;
};
const click = (selector) => q(selector).click();
const die = (idx) => click(`#diceView .die-badge[data-idx="${idx}"]`);
const cell = (r, c) => click(`.cell[data-row="${r}"][data-col="${c}"]`);
const node = (r, c) => click(`.population-node[data-node-row="${r}"][data-node-col="${c}"]`);

const DICE = { numbered: [1, 2], x: [3, 4] };
const PESTILENCE = { numbered: [3, 3], x: ["X", "X"] };

async function start(options) {
  const hooks = await setupApp(options);
  hooks.newGame();
  return hooks;
}

async function rolled(options = DICE) {
  const hooks = await start(options);
  click("#rollBtn");
  await flush();
  return hooks;
}

async function split(options) {
  const hooks = await rolled(options);
  die(0);
  die(1);
  return hooks;
}

async function chosen(options) {
  const hooks = await split(options);
  click("#buildingsOverlay .building-hit.available");
  return hooks;
}

// A building has just been placed and its population is waiting to be placed.
function placeFarm(hooks) {
  hooks.state.buildDice = [
    { label: "X1", face: 2, resolved: 2 },
    { label: "X2", face: 3, resolved: 3 },
  ];
  hooks.state.buildChoice = { code: "F", source: "die1", popGain: 3 };
  hooks.placeBuilding(0, 0, "F");
}

function fillBoard(state, except) {
  state.board.forEach((row, r) =>
    row.forEach((c, i) => {
      if (r === except[0] && i === except[1]) return;
      c.building = "F";
      c.buildingLabel = "F";
    }),
  );
}

async function activation() {
  const hooks = await start();
  const { state } = hooks;
  state.board[0][0] = { building: "F", buildingLabel: "F", forfeited: false, springBoost: 0 };
  state.populationNodes[0][0] = 3;
  state.activationMode = true;
  state.populationAvailable = state.populationNodes.map((row) => row.slice());
  state.workerAllocations = state.board.map((row) => row.map(() => 0));
  hooks.renderBoard();
  return hooks;
}

describe("one save per completed player action (jsdom)", () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it("new game", async () => {
    await start();
    expectSaved();
  });

  it("new challenge game", async () => {
    const hooks = await setupApp();
    hooks.newGame("socialContract");
    expectSaved();
  });

  it("roll, before the animation ends", async () => {
    await start(DICE);
    click("#rollBtn");
    expect(window.__rfTestHooks.state.diceRolling).toBe(true);
    expectSaved();
    await flush();
    expectSaved();
  });

  it("pestilence roll", async () => {
    const hooks = await start(PESTILENCE);
    click("#rollBtn");
    expect(hooks.state.pestilence).toBe(true);
    expectSaved();
  });

  it("double windrose roll", async () => {
    await start({ numbered: ["windrose", "windrose"], x: [1, 2] });
    click("#rollBtn");
    expectSaved();
  });

  it("selecting and deselecting a die", async () => {
    await rolled();
    die(0);
    expectSaved();
    die(0);
    expectSaved();
  });

  it("influence adjust, target choice and reset", async () => {
    const hooks = await rolled();
    hooks.state.influence = { earned: 2, spent: 0, pending: 0 };
    hooks.state.influenceBonus = 2;
    die(0);
    die(1);
    click("#diceView .influence-target-btn");
    expectSaved();
    click("#influenceStepperPlus");
    expectSaved();
    click("#influenceStepperReset");
    expectSaved();
  });

  it("building choice", async () => {
    await chosen();
    expect(window.__rfTestHooks.state.buildChoice).toBeTruthy();
    expectSaved();
  });

  it("guild choice", async () => {
    const hooks = await split();
    const guild = q('#buildingsOverlay .building-hit[data-code="G"]');
    guild.classList.add("selected");
    hooks.handleBuildingChoice();
    hooks.persistGame();
    click("#guildsOverlay .guild-hit.available");
    expect(hooks.state.selectedGuildType).toBeTruthy();
    expectSaved();
  });

  it("swap", async () => {
    const hooks = await rolled();
    hooks.state.activeTurn = false;
    hooks.updateDiceAssignments();
    const before = hooks.state.nonActiveSwap;
    click("#swapPairBtn");
    expect(hooks.state.nonActiveSwap).toBe(!before);
    expectSaved();
  });

  it("pending plot set, moved, cancelled and confirmed", async () => {
    const hooks = await chosen({ ...DICE, touch: true });
    click(".cell.highlight");
    expect(hooks.state.pendingPlot).toBeTruthy();
    expectSaved();
    const [, second] = document.querySelectorAll(".cell.highlight");
    second.click();
    expectSaved();
    click("#cancelPlotBtn");
    expect(hooks.state.pendingPlot).toBeNull();
    expectSaved();
    click(".cell.highlight");
    click("#confirmPlotBtn");
    expect(hooks.state.board.flat().some((c) => c.building)).toBe(true);
    expectSaved();
  });

  it("building placement and population placement", async () => {
    const hooks = await chosen();
    click(".cell.highlight");
    expectSaved();
    expect(hooks.state.pendingPopulation?.remaining).toBeGreaterThan(0);
    click(".population-node.highlight");
    expectSaved();
  });

  it("pending population set and confirmed", async () => {
    const hooks = await start({ touch: true });
    placeFarm(hooks);
    click(".population-node.highlight");
    expectSaved();
    click("#confirmPlotBtn");
    expectSaved();
  });

  it("writes the save exactly once for each action of a turn", async () => {
    await start(DICE);
    const spy = vi.spyOn(Object.getPrototypeOf(window.localStorage), "setItem");
    const writes = async (action) => {
      spy.mockClear();
      action();
      await flush();
      return spy.mock.calls.filter(([key]) => key === SAVE_KEY).length;
    };
    expect(await writes(() => click("#rollBtn"))).toBe(1);
    expect(await writes(() => die(0))).toBe(1);
    expect(await writes(() => die(1))).toBe(1);
    expect(await writes(() => click("#buildingsOverlay .building-hit.available"))).toBe(1);
    expect(await writes(() => click(".cell.highlight"))).toBe(1);
    expect(await writes(() => click(".population-node.highlight"))).toBe(1);
    spy.mockRestore();
  });

  it("a rejected board click that is logged", async () => {
    await rolled();
    cell(0, 0);
    expectSaved();
  });

  it("Springhouse target", async () => {
    const hooks = await start();
    hooks.state.board[0][1] = { building: "B", buildingLabel: "B", forfeited: false, springBoost: 0 };
    hooks.state.buildChoice = { code: "S", source: "die1", popGain: 0 };
    hooks.state.diceLocked = true;
    hooks.state.lockedLocationDice = [
      { label: "N1", face: 1, resolved: 1 },
      { label: "N2", face: 2, resolved: 2 },
    ];
    hooks.placeBuilding(0, 0, "S");
    expect(hooks.state.pendingSpringhouseTarget).toBeTruthy();
    expectSaved();
    cell(0, 1);
    expect(hooks.state.pendingSpringhouseTarget).toBeNull();
    expectSaved();
  });

  it("forfeit during pestilence", async () => {
    const hooks = await rolled(PESTILENCE);
    cell(0, 0);
    expect(hooks.state.board[0][0].forfeited).toBe(true);
    expectSaved();
  });

  it("forced forfeit", async () => {
    const hooks = await rolled();
    hooks.state.forceForfeit = true;
    cell(0, 0);
    expect(hooks.state.board[0][0].forfeited).toBe(true);
    expectSaved();
  });

  it("barricade", async () => {
    const hooks = await start();
    hooks.state.pendingBarricade = { active: true };
    node(0, 0);
    expect(hooks.state.barricadedNodes[0][0]).toBe(true);
    expectSaved();
  });

  it("centre building, and its guild type", async () => {
    const hooks = await setupApp();
    hooks.newGame("socialContract");
    click('#buildingsOverlay .building-hit[data-code="G"]');
    expect(hooks.state.pendingCenterBuilding?.awaitingGuildType).toBe(true);
    expectSaved();
    click("#guildsOverlay .guild-hit.available");
    expect(hooks.state.board[2][2].building).toBe("G");
    expectSaved();
  });

  it("undo", async () => {
    const hooks = await chosen();
    click(".cell.highlight");
    click("#undoBtn");
    expect(hooks.state.board.flat().some((c) => c.building)).toBe(false);
    expectSaved();
  });

  it("typing the fiefdom name", async () => {
    await start();
    const input = q("#fiefdomInput");
    input.value = "Valdore";
    input.dispatchEvent(new window.Event("input"));
    expectSaved();
  });

  it("entering activation", async () => {
    const hooks = await rolled(PESTILENCE);
    fillBoard(hooks.state, [0, 0]);
    cell(0, 0);
    expect(hooks.state.activationMode).toBe(true);
    expectSaved();
  });

  it("activation population selection and worker allocation", async () => {
    const hooks = await activation();
    node(0, 0);
    expect(hooks.state.activationSelection.pop).toEqual([0, 0]);
    expectSaved();
    cell(0, 0);
    expect(hooks.state.workerAllocations[0][0]).toBe(1);
    expectSaved();
  });

  it("resume", async () => {
    const first = await start();
    placeFarm(first);
    first.persistGame();
    const hooks = await setupApp({ save: stored() });
    expect(hooks.state.board[0][0].building).toBe("F");
    expectSaved();
  });

  it("finishing activation removes the save", async () => {
    await activation();
    click("#finishActivation");
    expect(stored()).toBeNull();
  });
});

describe("saving around a roll and a hidden page (jsdom)", () => {
  async function reloadMidRoll(options) {
    await start(options);
    click("#rollBtn");
    const raw = stored();
    expect(raw).not.toBeNull();
    await flush();
    return setupApp({ save: raw });
  }

  it("resumes a mid-roll save with the rolled dice and no animation", async () => {
    const hooks = await reloadMidRoll(DICE);
    expect(hooks.state.dice.map((d) => d.face)).toEqual([1, 2, 3, 4]);
    expect(hooks.state.diceRolling).toBe(false);
    expect(hooks.state.rollAvailable).toBe(false);
    expect(q("#diceView").classList.contains("dice-rolling")).toBe(false);
    expect(q("#actionBanner").textContent).not.toContain("Rolling the dice");
    expect(hooks.undoLastPlacement()).toBe(false);
    die(0);
    die(1);
    click("#buildingsOverlay .building-hit.available");
    click(".cell.highlight");
    expect(hooks.state.board.flat().some((c) => c.building)).toBe(true);
  });

  it("still requires the forfeit after resuming a mid-roll pestilence save", async () => {
    const hooks = await reloadMidRoll(PESTILENCE);
    expect(hooks.state.forceForfeit).toBe(true);
    cell(0, 0);
    expect(hooks.state.board[0][0].forfeited).toBe(true);
    expectSaved();
  });

  function leave(type) {
    if (type === "visibilitychange") {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new window.Event(type));
      delete document.visibilityState;
    } else {
      window.dispatchEvent(new window.Event(type));
    }
  }

  it.each(["visibilitychange", "pagehide"])("saves on %s", async (type) => {
    const hooks = await start();
    hooks.state.fiefdomName = "Unsaved";
    leave(type);
    expectSaved();
  });

  it.each(["visibilitychange", "pagehide"])("keeps another tab's newer save on %s", async (type) => {
    await rolled();
    die(0);
    window.localStorage.setItem(SAVE_KEY, "newer save from another tab");
    leave(type);
    expect(stored()).toBe("newer save from another tab");
  });
});
