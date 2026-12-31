import { describe, it, expect } from "vitest";
import { actionBarView } from "../app/view-state.js";

const idle = { confirm: false, auxOpen: false, preRoll: false, inlineRoll: false, inlineFinish: false, undo: false };
const rolled = { dice: [{}, {}, {}, {}] };
const unrolled = { dice: [] };

describe("actionBarView", () => {
  it.each([
    ["nothing to show", {}, {}],
    ["pending plot", { state: { ...rolled, pendingPlot: { r: 0, c: 0 } } }, { confirm: true, auxOpen: true }],
    ["stepper shown", { stepperVisible: true }, { auxOpen: true }],
    ["picker on a narrow screen", { pickerCount: 2, compact: true }, { auxOpen: true }],
    ["picker on desktop", { pickerCount: 2 }, {}],
    ["roll prompt before the roll", { state: unrolled, inlineActions: ["rollBtn"] }, { inlineRoll: true, preRoll: true }],
    ["roll prompt with dice shown", { inlineActions: ["rollBtn"] }, { inlineRoll: true }],
    ["no roll prompt, no dice", { state: unrolled }, {}],
    ["finish prompt", { inlineActions: ["finishActivation"] }, { inlineFinish: true }],
    ["undo available", { canUndo: true }, { undo: true }],
    [
      "undo offered in the prompt",
      { state: unrolled, canUndo: true, inlineActions: ["rollBtn", "undoBtn"] },
      { inlineRoll: true, preRoll: true },
    ],
  ])("%s", (_name, input, expected) => {
    expect(actionBarView({ state: rolled, ...input })).toEqual({ ...idle, ...expected });
  });
});
