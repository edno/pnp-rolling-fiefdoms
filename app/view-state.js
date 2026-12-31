/**
 * View models derived from game state plus a few in-memory UI facts. DOM-free:
 * app.js writes the result to the page and never reads it back.
 */

/**
 * What the action bar shows.
 * - inlineActions: target ids of the buttons inside the message the banner shows now
 * - canUndo: an undo step is available
 * - pickerCount: buttons rendered in the narrow-screen building picker
 * - stepperVisible: the influence stepper is shown
 * - compact: narrow layout (the only one that displays the picker)
 */
export function actionBarView({ state, inlineActions = [], canUndo = false, pickerCount = 0, stepperVisible = false, compact = false }) {
  const confirm = Boolean(state.pendingPlot);
  const inlineRoll = inlineActions.includes("rollBtn");
  return {
    confirm,
    auxOpen: confirm || Boolean(stepperVisible) || (compact && pickerCount > 0),
    // Dice badges are only on screen while the state holds dice (prepareNextRoll() clears both).
    preRoll: inlineRoll && !state.dice?.length,
    inlineRoll,
    inlineFinish: inlineActions.includes("finishActivation"),
    // The roll prompt's inline Undo button is the standalone button's twin.
    undo: Boolean(canUndo) && !inlineActions.includes("undoBtn"),
  };
}
