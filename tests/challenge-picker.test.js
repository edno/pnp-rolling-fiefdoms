/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const html = `
  <div id="challengePicker" hidden>
    <div class="modal-dialog">
      <div id="challengeCards"></div>
      <button id="challengeCancelBtn" type="button"></button>
    </div>
  </div>
`;

describe("challenge picker", () => {
  let picker;

  beforeEach(async () => {
    vi.resetModules();
    document.body.innerHTML = html;
    const { createChallengePicker } = await import("../app/challenge-picker.js");
    picker = createChallengePicker({
      activeChallenge: () => null,
      newGame: vi.fn(),
      gameSaver: { started: () => true },
      hideChallengeOutcomeOverlay: vi.fn(),
    });
  });

  it("is closed with no pick until opened", () => {
    expect(picker.isOpen()).toBe(false);
    expect(picker.hasPick()).toBe(false);
  });

  it("reports a pick once a card is chosen, and forgets it on reopening", () => {
    picker.openChallengePicker();
    expect(picker.isOpen()).toBe(true);
    expect(picker.hasPick()).toBe(false);
    document.querySelectorAll("button.challenge-card")[1].click();
    expect(picker.hasPick()).toBe(true);
    picker.closeChallengePicker();
    expect(picker.isOpen()).toBe(false);
    picker.openChallengePicker();
    expect(picker.hasPick()).toBe(false);
  });
});
