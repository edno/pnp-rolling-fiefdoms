/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const html = `
  <div id="scoreOverlayBuildings"></div>
  <div id="scoreOverlayGuilds"></div>
  <div id="scoreOverlayReputation"></div>
  <div id="popHousingOverlay"></div>
  <div id="influenceOverlay"></div>
  <div id="turnTrackOverlay"></div>
`;

describe("score tracks", () => {
  let state;
  let tracks;
  const count = (selector) => document.querySelectorAll(selector).length;

  beforeEach(async () => {
    vi.resetModules();
    document.body.innerHTML = html;
    const { createScoreTracks } = await import("../app/score-tracks.js");
    state = { turnLimit: null };
    tracks = createScoreTracks({ state, activeChallenge: () => null });
  });

  it("shows the total in the reputation spot, negatives included", () => {
    tracks.updateScoreOverlays({}, -3);
    expect(document.getElementById("score-chip-reputation").textContent).toBe("-3");
  });

  it("fills population pips and housing cells", () => {
    tracks.renderPopHousingTrack(5, 8, 0);
    expect(count(".pop-pip.filled-pop")).toBe(5);
    expect(count(".pop-cell.has-housing")).toBe(2);
  });

  it("marks earned and spent influence", () => {
    tracks.renderInfluenceTrack({ influenceEarned: 3, influenceSpent: 1 });
    expect(count(".influence-slot.earned")).toBe(3);
    expect(count(".influence-slot.spent")).toBe(1);
  });

  it("crosses out turns beyond the limit", () => {
    state.turnLimit = 24;
    tracks.renderTurnTrack(2);
    const unused = count(".turn-slot-unused");
    expect(unused).toBe(count(".turn-slot") - 24);
    expect(count(".turn-slot img")).toBe(2 + unused);
  });
});
