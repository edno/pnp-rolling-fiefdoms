import { describe, expect, it, vi } from "vitest";
import { createUndoHistory } from "../app/undo.js";

function setup() {
  const state = { board: [[null]], populationNodes: [], diceRolling: true, note: "a" };
  const onRecorded = vi.fn();
  const history = createUndoHistory({ getState: () => state, onRecorded });
  const build = (code) => () => {
    state.board[0][0] = code;
  };
  return { state, onRecorded, history, build };
}

describe("undo history", () => {
  it("records only actions that change the game", () => {
    const { state, onRecorded, history, build } = setup();
    history.run(() => {
      state.note = "b";
    });
    expect(history.size()).toBe(0);
    expect(onRecorded).not.toHaveBeenCalled();
    history.run(build("F"));
    expect(history.size()).toBe(1);
    expect(onRecorded).toHaveBeenCalledTimes(1);
  });

  it("returns the action's result and shares one snapshot across nested calls", () => {
    const { onRecorded, history, build } = setup();
    const result = history.run(() => {
      history.run(build("F"));
      history.run(build("Q"));
      return "done";
    });
    expect(result).toBe("done");
    expect(history.size()).toBe(1);
    expect(onRecorded).toHaveBeenCalledTimes(1);
    expect(history.pop().board[0][0]).toBeNull();
  });

  it("folds into a previous step, or records one when there is none", () => {
    const { history, build } = setup();
    history.run(build("F"), { foldIntoPrevious: true });
    expect(history.size()).toBe(1);
    history.run(build("Q"), { foldIntoPrevious: true });
    expect(history.size()).toBe(1);
  });

  it("calls onSettled once per outermost action, after onRecorded, even without a step or on a throw", () => {
    const { state, build } = setup();
    const calls = [];
    const history = createUndoHistory({
      getState: () => state,
      onRecorded: () => calls.push("recorded"),
      onSettled: () => calls.push("settled"),
    });
    history.run(() => history.run(build("F")));
    expect(calls).toEqual(["recorded", "settled"]);
    history.run(() => {}, { foldIntoPrevious: true });
    history.run(() => {});
    expect(() =>
      history.run(() => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(calls).toEqual(["recorded", "settled", "settled", "settled", "settled"]);
  });

  it("records a step when a changing action throws", () => {
    const { history, build } = setup();
    expect(() =>
      history.run(() => {
        build("F")();
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(history.size()).toBe(1);
    history.run(build("Q"));
    expect(history.size()).toBe(2);
  });

  it("pops an independent copy with diceRolling false", () => {
    const { state, history, build } = setup();
    history.run(build("F"));
    const snapshot = history.pop();
    expect(snapshot.board).toEqual([[null]]);
    expect(snapshot.board).not.toBe(state.board);
    expect(snapshot.diceRolling).toBe(false);
    expect(state.diceRolling).toBe(true);
    expect(history.pop()).toBeUndefined();
  });

  it("clears every step", () => {
    const { history, build } = setup();
    history.run(build("F"));
    history.clear();
    expect(history.size()).toBe(0);
  });
});
