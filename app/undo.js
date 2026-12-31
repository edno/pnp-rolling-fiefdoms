// DOM-free undo history: in-memory snapshots of the game state, one per committed action.

function undoFingerprint(state) {
  return JSON.stringify([
    state.board,
    state.populationNodes,
    state.barricadedNodes,
    state.workerAllocations,
    state.populationAvailable,
  ]);
}

export function createUndoHistory({ getState, onRecorded }) {
  const undoStack = [];
  let undoDepth = 0;

  // Runs a committing action; keeps a pre-action snapshot only if the game actually changed.
  // Nested calls (placeBuilding -> handleSpringhouseTargeting, confirmPendingPlot -> ...) share the outermost snapshot.
  function run(fn, { foldIntoPrevious = false } = {}) {
    if (undoDepth > 0) return fn();
    // A build's follow-up steps (its population placement, a Springhouse target) belong to the
    // build: they add no undo step of their own, so one undo takes back the whole build.
    if (foldIntoPrevious && undoStack.length > 0) return fn();
    const snapshot = JSON.parse(JSON.stringify(getState()));
    snapshot.diceRolling = false;
    const before = undoFingerprint(getState());
    undoDepth++;
    try {
      return fn();
    } finally {
      undoDepth--;
      if (undoFingerprint(getState()) !== before) {
        undoStack.push(snapshot);
        onRecorded();
      }
    }
  }

  return {
    run,
    clear() {
      undoStack.length = 0;
    },
    pop: () => undoStack.pop(),
    size: () => undoStack.length,
  };
}
