/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const html = `<button id="sfxToggle"><img id="sfxToggleIcon" /><span id="sfxToggleLabel"></span></button>`;
const KEY = "rf-sfx-enabled";

describe("sound", () => {
  let createSound;
  let play;
  const toggle = () => document.getElementById("sfxToggle");

  beforeEach(async () => {
    vi.resetModules();
    window.localStorage.clear();
    document.body.innerHTML = html;
    play = vi.fn(() => Promise.resolve());
    vi.stubGlobal("Audio", function Audio() {
      return { play, pause() {}, addEventListener() {} };
    });
    ({ createSound } = await import("../app/sound.js"));
  });

  it("restores a saved preference and stays silent when off", () => {
    window.localStorage.setItem(KEY, "false");
    const sound = createSound();
    sound.updateSfxToggleButton();
    sound.playSfx();
    expect(toggle().getAttribute("aria-pressed")).toBe("false");
    expect(play).not.toHaveBeenCalled();
  });

  it("toggling saves the preference and silences playback", () => {
    const sound = createSound();
    sound.playSfx();
    sound.toggleSfxEnabled();
    sound.playSfx();
    expect(window.localStorage.getItem(KEY)).toBe("false");
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("autoplay muting leaves the saved preference alone", () => {
    const sound = createSound({ autoplayMuted: true });
    sound.toggleSfxEnabled();
    sound.playDiceSfx();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(play).not.toHaveBeenCalled();
  });
});
