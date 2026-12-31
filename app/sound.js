// Sound effects: the saved on/off preference, the header toggle and audio playback.
import { sfxToggleBtn, sfxToggleLabel, sfxToggleIcon } from "./dom-manager.js";
import { t } from "./i18n.js";

const SFX_PATH = "assets/sounds/sfx.mp3";
const DICE_SFX_PATH = "assets/sounds/dice.mp3";
const SFX_ICON_ON = "assets/img/sfx-on.svg";
const SFX_ICON_OFF = "assets/img/sfx-off.svg";
const DEFAULT_DICE_ANIM_MS = 1200;
const SFX_STORAGE_KEY = "rf-sfx-enabled";

// autoplayMuted silences everything without touching the saved preference.
export function createSound({ autoplayMuted = false } = {}) {
  let sfxEnabled = true;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      const stored = window.localStorage.getItem(SFX_STORAGE_KEY);
      if (stored !== null) {
        sfxEnabled = stored !== "false";
      }
    }
  } catch {
    // ignore storage failures
  }

  let sfxAudio = null;
  let diceAudio = null;
  let diceAudioDurationMs = DEFAULT_DICE_ANIM_MS;

  function persistSfxPreference() {
    if (typeof window === "undefined" || !window.localStorage) return;
    try {
      window.localStorage.setItem(SFX_STORAGE_KEY, sfxEnabled ? "true" : "false");
    } catch {
      // ignore storage failures
    }
  }

  function updateSfxToggleButton() {
    if (!sfxToggleBtn) return;
    // Reflect the effective (autoplay-muted) state in the header toggle, without touching the
    // underlying sfxEnabled preference that gets persisted to localStorage.
    const effectiveOn = sfxEnabled && !autoplayMuted;
    sfxToggleBtn.setAttribute("aria-pressed", effectiveOn ? "true" : "false");
    sfxToggleBtn.classList.toggle("is-off", !effectiveOn);
    sfxToggleBtn.disabled = autoplayMuted;
    if (sfxToggleLabel) {
      sfxToggleLabel.textContent = effectiveOn ? t("sfx.on") : t("sfx.off");
    }
    if (sfxToggleIcon) {
      sfxToggleIcon.src = effectiveOn ? SFX_ICON_ON : SFX_ICON_OFF;
      sfxToggleIcon.alt = effectiveOn ? t("sfx.onAlt") : t("sfx.offAlt");
    }
  }

  function stopAllSfx() {
    [sfxAudio, diceAudio].forEach((audio) => {
      if (audio && typeof audio.pause === "function") {
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {
          // ignore audio failures
        }
      }
    });
  }

  function setSfxEnabled(enabled) {
    const next = Boolean(enabled);
    if (sfxEnabled === next) return;
    sfxEnabled = next;
    if (!sfxEnabled) {
      stopAllSfx();
    }
    persistSfxPreference();
    updateSfxToggleButton();
  }

  function toggleSfxEnabled() {
    if (autoplayMuted) return;
    setSfxEnabled(!sfxEnabled);
  }

  function safePlayAudio(instance, source, { onCreate } = {}) {
    if (!sfxEnabled || autoplayMuted || typeof Audio === "undefined") return null;
    if (!instance) {
      instance = new Audio(source);
      instance.preload = "auto";
      if (typeof onCreate === "function") {
        onCreate(instance);
      }
    }
    try {
      instance.currentTime = 0;
      const playPromise = instance.play();
      if (playPromise?.catch) {
        playPromise.catch(() => {});
      }
    } catch {
      // Ignore playback failures (e.g., autoplay restrictions).
    }
    return instance;
  }

  function playSfx() {
    if (!sfxEnabled || autoplayMuted) return;
    sfxAudio = safePlayAudio(sfxAudio, SFX_PATH);
  }

  function playDiceSfx() {
    if (!sfxEnabled || autoplayMuted) return;
    const updateDuration = (audio) => {
      if (!audio) return;
      const duration = typeof audio.duration === "number" ? audio.duration : NaN;
      if (Number.isFinite(duration) && duration > 0) {
        diceAudioDurationMs = Math.max(200, Math.round(duration * 1000));
      }
    };
    diceAudio = safePlayAudio(diceAudio, DICE_SFX_PATH, {
      onCreate: (audio) => {
        audio.addEventListener("loadedmetadata", () => updateDuration(audio), { once: true });
      },
    });
    updateDuration(diceAudio);
  }

  function diceAnimationDuration(offsetMs = 0, tailMs = 0) {
    const base = diceAudioDurationMs || DEFAULT_DICE_ANIM_MS;
    const extra = 500;
    return Math.max(200, base + extra + Math.max(0, tailMs) - Math.max(0, offsetMs));
  }

  return { updateSfxToggleButton, toggleSfxEnabled, playSfx, playDiceSfx, diceAnimationDuration };
}
