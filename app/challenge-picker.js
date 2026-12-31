// The challenge picker (cards and carousel), the challenge info modal and the active-challenge badge.
import {
  activeChallengeBadge,
  challengeInfoModal,
  challengeInfoTitle,
  challengeInfoDifficulty,
  challengeInfoDescription,
  challengeInfoVictory,
  challengeInfoRules,
  challengeInfoSetup,
  challengeInfoCloseBtn,
  challengePickerEl,
  challengeCardsEl,
  challengeConfirmBtn,
  challengeCancelBtn,
  challengePickerLocaleSelect,
  challengeCarouselPrev,
  challengeCarouselNext,
  challengeCarouselDots,
  challengeOutcomeOverlay,
  clearElement,
} from "./dom-manager.js";
import { getLocale, t, hasOwnTranslation, tEnglish, escapeHtml } from "./i18n.js";
import { CHALLENGES, CHALLENGE_ORDER } from "./challenges.js";
import { openModal, closeModal } from "./a11y.js";
import { updateScrollCue } from "./scroll-cue.js";

// Challenge display names all start with a roman numeral ("I. Foundations", "VI. Embers
// of Revolt", ...); wrap just the numeral in a dedicated font (Roboto) distinct from the
// display font used for the rest of the name, for every render site that shows it.
export function formatChallengeNameHtml(name) {
  const match = /^([IVXLCDM]+)(\.\s*)(.*)$/.exec(name);
  if (!match) return escapeHtml(name);
  const [, numeral, separator, rest] = match;
  return `<span class="challenge-name"><span class="challenge-roman-numeral">${escapeHtml(numeral)}</span>${escapeHtml(separator)}${escapeHtml(rest)}</span>`;
}

// A plain circle+"i" glyph (not a text/emoji character) so it renders identically across
// platforms instead of inheriting whatever font is active; uses currentColor so it always
// matches the badge's text color.
const CHALLENGE_INFO_ICON_HTML = `<span class="challenge-badge-info-icon" aria-hidden="true"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="8" r="7" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="4.6" r="1.05" fill="currentColor"/><rect x="7.15" y="7" width="1.7" height="5.3" rx="0.85" fill="currentColor"/></svg></span>`;

const UPCOMING_CHALLENGES = [];

const DIFFICULTY_LABEL_KEYS = {
  1: "challenges.picker.difficultyEasy",
  2: "challenges.picker.difficultyMedium",
  3: "challenges.picker.difficultyHard",
};

export function createChallengePicker({ activeChallenge, newGame, gameSaver, hideChallengeOutcomeOverlay }) {
  let pickedChallengeId = null;

  function setupChallengePicker() {
    if (challengeConfirmBtn) {
      challengeConfirmBtn.onclick = () => {
        closeChallengePicker();
        newGame(pickedChallengeId);
      };
    }
    if (challengeCancelBtn) {
      challengeCancelBtn.onclick = () => closeChallengePicker();
    }
    if (challengeCarouselPrev) {
      challengeCarouselPrev.onclick = () => scrollChallengeCarousel(-1);
    }
    if (challengeCarouselNext) {
      challengeCarouselNext.onclick = () => scrollChallengeCarousel(1);
    }
    if (challengeCardsEl) {
      let scrollRaf = null;
      let scrollSettleTimer = null;
      challengeCardsEl.addEventListener("scroll", () => {
        if (scrollRaf) return;
        scrollRaf = requestAnimationFrame(() => {
          scrollRaf = null;
          updateChallengeCarouselDots();
        });
        if (scrollSettleTimer) clearTimeout(scrollSettleTimer);
        scrollSettleTimer = setTimeout(() => {
          scrollSettleTimer = null;
          selectCenteredChallengeCardOnSmallScreens();
        }, 120);
      });
    }
    document.addEventListener("keydown", (e) => {
      if (!challengePickerEl || challengePickerEl.hidden) return;
      if (e.key === "ArrowRight") scrollChallengeCarousel(1);
      else if (e.key === "ArrowLeft") scrollChallengeCarousel(-1);
      else if (e.key === "Escape" && gameSaver.started()) closeChallengePicker();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && challengeInfoModal && !challengeInfoModal.hidden) closeChallengeInfoModal();
    });
    if (challengeOutcomeOverlay) {
      challengeOutcomeOverlay.onclick = (e) => {
        if (e.target === challengeOutcomeOverlay) hideChallengeOutcomeOverlay();
      };
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !challengeOutcomeOverlay.hidden) hideChallengeOutcomeOverlay();
      });
    }
    if (activeChallengeBadge) {
      activeChallengeBadge.onclick = () => openChallengeInfoModal();
    }
    if (challengeInfoCloseBtn) {
      challengeInfoCloseBtn.onclick = () => closeChallengeInfoModal();
    }
    if (challengeInfoModal) {
      challengeInfoModal.onclick = (e) => {
        if (e.target === challengeInfoModal) closeChallengeInfoModal();
      };
    }
  }

  function openChallengeInfoModal() {
    const challenge = activeChallenge();
    if (!challenge || !challengeInfoModal) return;
    if (challengeInfoTitle) challengeInfoTitle.innerHTML = formatChallengeNameHtml(t(challenge.nameKey));
    if (challengeInfoDifficulty) {
      clearElement(challengeInfoDifficulty);
      appendDifficultyDots(challengeInfoDifficulty, challenge.difficulty);
    }
    if (challengeInfoDescription) challengeInfoDescription.textContent = t(challenge.descKey);
    if (challengeInfoVictory) {
      clearElement(challengeInfoVictory);
      appendChallengeCardSection(challengeInfoVictory, "challenges.picker.victoryLabel", challenge.victoryKeys);
    }
    if (challengeInfoRules) {
      clearElement(challengeInfoRules);
      appendChallengeCardSection(challengeInfoRules, "challenges.picker.rulesLabel", challenge.ruleKeys);
    }
    if (challengeInfoSetup) {
      clearElement(challengeInfoSetup);
      appendChallengeCardSection(challengeInfoSetup, "challenges.picker.setupLabel", challenge.setupKeys);
    }
    challengeInfoModal.hidden = false;
    openModal(challengeInfoModal, { initialFocus: challengeInfoCloseBtn });
  }

  function closeChallengeInfoModal() {
    if (!challengeInfoModal) return;
    challengeInfoModal.hidden = true;
    closeModal(challengeInfoModal);
  }

  function updateActiveChallengeBadge() {
    if (!activeChallengeBadge) return;
    const challenge = activeChallenge();
    if (!challenge) {
      activeChallengeBadge.classList.add("hidden");
      activeChallengeBadge.setAttribute("aria-hidden", "true");
      return;
    }
    const label = t(challenge.nameKey);
    const tooltip = t("challenges.picker.badgeTooltip");
    activeChallengeBadge.innerHTML = formatChallengeNameHtml(label) + CHALLENGE_INFO_ICON_HTML;
    activeChallengeBadge.setAttribute("aria-label", `${label} — ${tooltip}`);
    activeChallengeBadge.title = tooltip;
    activeChallengeBadge.classList.remove("hidden");
    activeChallengeBadge.removeAttribute("aria-hidden");
  }

  let cachedCarouselCardStep = null;

  if (typeof window !== "undefined") {
    window.addEventListener("resize", () => {
      cachedCarouselCardStep = null;
    });
  }

  // Cached to avoid forcing a layout (getBoundingClientRect) on every scroll-throttled
  // animation frame while the picker carousel is being dragged/scrolled - the card width only
  // changes on a window resize, which invalidates the cache above.
  function carouselCardStep() {
    if (cachedCarouselCardStep !== null) return cachedCarouselCardStep;
    const card = challengeCardsEl?.querySelector(".challenge-card");
    cachedCarouselCardStep = card ? card.getBoundingClientRect().width + 14 : 264;
    return cachedCarouselCardStep;
  }

  function scrollChallengeCarousel(direction) {
    if (!challengeCardsEl) return;
    challengeCardsEl.scrollBy({ left: direction * carouselCardStep(), behavior: "smooth" });
  }

  function updateChallengeCarouselDots() {
    if (!challengeCarouselDots || !challengeCardsEl) return;
    const dots = challengeCarouselDots.querySelectorAll(".carousel-dot");
    const step = carouselCardStep();
    const maxScrollLeft = challengeCardsEl.scrollWidth - challengeCardsEl.clientWidth;
    let activeIndex = step ? Math.round(challengeCardsEl.scrollLeft / step) : 0;
    // Near-max scroll may fall short of the last dot's nominal step position (no trailing
    // gap after the final card), so snap to the last dot once we're effectively at the end.
    if (maxScrollLeft > 0 && challengeCardsEl.scrollLeft >= maxScrollLeft - 4) {
      activeIndex = dots.length - 1;
    }
    dots.forEach((dot, idx) => dot.classList.toggle("active", idx === activeIndex));
    // Edge fades only where there is more to scroll (see .challenge-carousel in styles.css).
    challengeCardsEl.classList.toggle("can-scroll-left", challengeCardsEl.scrollLeft > 4);
    challengeCardsEl.classList.toggle("can-scroll-right", challengeCardsEl.scrollLeft < maxScrollLeft - 4);
  }

  // On small screens (<=600px, see @media (max-width: 600px) in styles.css) the carousel
  // arrows are hidden and cards snap-center on swipe/dot-tap, so there's no click to select
  // the card the player ends up looking at. Once scroll settles on such screens, select the
  // card nearest the carousel's horizontal center (matching click-to-select behavior),
  // skipping disabled/placeholder cards so the previous selection is kept.
  function selectCenteredChallengeCardOnSmallScreens() {
    if (!challengeCardsEl) return;
    if (!window.matchMedia || !window.matchMedia("(max-width: 600px)").matches) return;
    const cards = Array.from(challengeCardsEl.querySelectorAll(".challenge-card"));
    if (!cards.length) return;
    const containerRect = challengeCardsEl.getBoundingClientRect();
    const containerCenter = containerRect.left + containerRect.width / 2;
    let nearest = null;
    let nearestDist = Infinity;
    cards.forEach((card) => {
      const rect = card.getBoundingClientRect();
      const cardCenter = rect.left + rect.width / 2;
      const dist = Math.abs(cardCenter - containerCenter);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = card;
      }
    });
    // If the card the player actually scrolled to is a disabled placeholder, leave the
    // previous selection alone rather than selecting (and smooth-scrolling to) some other
    // enabled card elsewhere in the carousel.
    if (!nearest || nearest.classList.contains("challenge-card-disabled")) return;
    nearest.dispatchEvent(new CustomEvent("challenge-select"));
  }

  // Same breakpoint as selectCenteredChallengeCardOnSmallScreens: the Start button is hidden
  // there and tapping the (auto-selected) centred card starts the game instead.
  function challengeCardTapStarts() {
    return Boolean(window.matchMedia && window.matchMedia("(max-width: 600px)").matches);
  }

  function openChallengePicker() {
    if (!challengePickerEl || !challengeCardsEl) {
      newGame();
      return;
    }
    pickedChallengeId = null;
    renderChallengeCards();
    if (challengePickerLocaleSelect) challengePickerLocaleSelect.value = getLocale();
    if (challengeCancelBtn) challengeCancelBtn.style.display = gameSaver.started() ? "inline-block" : "none";
    challengePickerEl.hidden = false;
    const dialog = challengePickerEl.querySelector(".modal-dialog");
    // Focus the dialog itself rather than a card: the picker opens on page load, and a
    // programmatic focus on a card would draw a focus ring there for every visitor.
    if (dialog && !dialog.hasAttribute("tabindex")) dialog.setAttribute("tabindex", "-1");
    openModal(challengePickerEl, { initialFocus: dialog });
    if (dialog) {
      updateScrollCue(dialog);
      if (!dialog.dataset.scrollCueBound) {
        dialog.dataset.scrollCueBound = "true";
        dialog.addEventListener("scroll", () => updateScrollCue(dialog));
        window.addEventListener("resize", () => {
          if (!challengePickerEl.hidden) updateScrollCue(dialog);
        });
      }
    }
    // The cards were measured while the modal was still [hidden] (all 0-height,
    // so every card was marked is-at-end); re-measure now that the reveal has
    // been applied, once layout has actually happened.
    requestAnimationFrame(() => {
      if (challengePickerEl.hidden) return;
      challengeCardsEl.querySelectorAll(".challenge-card").forEach((card) => updateScrollCue(card));
      updateChallengeCarouselDots();
    });
  }

  function closeChallengePicker() {
    if (!challengePickerEl) return;
    challengePickerEl.hidden = true;
    closeModal(challengePickerEl);
  }

  // Appends a labeled bullet list (Setup / Rules / Victory) to a challenge card, skipped
  // entirely when the challenge has no keys for that section (e.g. "no changes" challenges).
  function appendChallengeCardSection(card, labelKey, keys) {
    if (!keys?.length) return;
    const label = document.createElement("p");
    label.className = "challenge-card-section-label";
    label.textContent = t(labelKey);
    card.appendChild(label);
    const list = document.createElement("ul");
    keys.forEach((key) => {
      const li = document.createElement("li");
      li.textContent = t(key);
      list.appendChild(li);
    });
    card.appendChild(list);
  }

  // Small crown-icon row (1-3) matching the rulebook's difficulty rating per challenge.
  function appendDifficultyDots(card, level) {
    if (!level) return;
    const wrap = document.createElement("div");
    wrap.className = "difficulty-dots";
    const label = `${t("challenges.picker.difficultyLabel")}: ${t(DIFFICULTY_LABEL_KEYS[level] || DIFFICULTY_LABEL_KEYS[3])}`;
    wrap.setAttribute("role", "img");
    wrap.setAttribute("aria-label", label);
    wrap.title = label;
    for (let i = 1; i <= 3; i++) {
      const icon = document.createElement("img");
      icon.src = "assets/img/crown.webp";
      icon.alt = "";
      icon.className = "difficulty-crown" + (i <= level ? " filled" : "");
      wrap.appendChild(icon);
    }
    card.appendChild(wrap);
  }

  // Renders a non-selectable card for content that either isn't implemented yet (VII/VIII)
  // or isn't translated into the active locale. `titleText`/`descText` are already-resolved
  // strings (not i18n keys) so callers can force the English fallback when a locale is missing.
  function appendChallengePlaceholderCard(titleText, descText = null, difficulty = null) {
    const card = document.createElement("div");
    card.className = "challenge-card challenge-card-disabled";
    const badge = document.createElement("span");
    badge.className = "challenge-card-badge";
    badge.textContent = t("challenges.comingSoon");
    const title = document.createElement("h3");
    title.innerHTML = formatChallengeNameHtml(titleText);
    card.appendChild(badge);
    card.appendChild(title);
    appendDifficultyDots(card, difficulty);
    if (descText) {
      const desc = document.createElement("p");
      desc.textContent = descText;
      card.appendChild(desc);
    }
    card.addEventListener("scroll", () => updateScrollCue(card));
    challengeCardsEl.appendChild(card);
  }

  function renderChallengeCarouselDots(count) {
    if (!challengeCarouselDots) return;
    clearElement(challengeCarouselDots);
    for (let i = 0; i < count; i++) {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "carousel-dot" + (i === 0 ? " active" : "");
      dot.setAttribute("aria-label", `${i + 1}/${count}`);
      dot.onclick = () => {
        challengeCardsEl.scrollTo({ left: i * carouselCardStep(), behavior: "smooth" });
      };
      challengeCarouselDots.appendChild(dot);
    }
  }

  function renderChallengeCards() {
    cachedCarouselCardStep = null;
    // Rebuilding the cards removes the focused one; remember its position to refocus it below.
    const focusedCardIndex = challengeCardsEl.contains(document.activeElement)
      ? Array.from(challengeCardsEl.children).indexOf(document.activeElement)
      : -1;
    clearElement(challengeCardsEl);
    const entries = [
      { id: null, nameKey: "challenges.picker.normalGameName", descKey: "challenges.picker.normalGameDescription" },
      ...CHALLENGE_ORDER.map((id) => CHALLENGES[id]),
    ];
    entries.forEach((entry) => {
      if (!hasOwnTranslation(entry.nameKey)) {
        appendChallengePlaceholderCard(tEnglish(entry.nameKey), null, entry.difficulty);
        return;
      }
      const card = document.createElement("button");
      card.type = "button";
      card.className = "challenge-card";
      if (entry.id === null) card.classList.add("challenge-card-normal");
      card.classList.toggle("selected", pickedChallengeId === entry.id);
      const title = document.createElement("h3");
      title.innerHTML = formatChallengeNameHtml(t(entry.nameKey));
      card.appendChild(title);
      appendDifficultyDots(card, entry.difficulty);
      const desc = document.createElement("p");
      desc.textContent = t(entry.descKey);
      card.appendChild(desc);
      appendChallengeCardSection(card, "challenges.picker.victoryLabel", entry.victoryKeys);
      appendChallengeCardSection(card, "challenges.picker.rulesLabel", entry.ruleKeys);
      appendChallengeCardSection(card, "challenges.picker.setupLabel", entry.setupKeys);
      const selectCard = () => {
        pickedChallengeId = entry.id;
        challengeCardsEl.querySelectorAll(".challenge-card").forEach((el) => el.classList.remove("selected"));
        card.classList.add("selected");
        card.scrollIntoView?.({ behavior: "smooth", inline: "center", block: "nearest" });
      };
      card.addEventListener("challenge-select", selectCard);
      card.onclick = () => {
        // Tapping a peeking neighbour only centres/selects it, so a stray tap never starts
        // a game the player wasn't looking at.
        if (challengeCardTapStarts() && card.classList.contains("selected")) {
          challengeConfirmBtn?.click();
          return;
        }
        selectCard();
      };
      card.addEventListener("scroll", () => updateScrollCue(card));
      challengeCardsEl.appendChild(card);
    });
    UPCOMING_CHALLENGES.forEach((entry) => {
      appendChallengePlaceholderCard(t(entry.nameKey), t(entry.descKey), entry.difficulty);
    });
    if (focusedCardIndex !== -1 && !challengePickerEl?.hidden) {
      challengeCardsEl.children[focusedCardIndex]?.focus?.({ preventScroll: true });
    }
    renderChallengeCarouselDots(challengeCardsEl.children.length);
    challengeCardsEl.querySelectorAll(".challenge-card").forEach((card) => updateScrollCue(card));
    if (!window.__rfChallengeCardResizeBound) {
      window.__rfChallengeCardResizeBound = true;
      window.addEventListener("resize", () => {
        challengeCardsEl.querySelectorAll(".challenge-card").forEach((card) => updateScrollCue(card));
      });
    }
  }

  function isOpen() {
    return Boolean(challengePickerEl && !challengePickerEl.hidden);
  }

  // True once a card has been chosen in the picker since it was last opened.
  function hasPick() {
    return pickedChallengeId !== null;
  }

  return {
    setupChallengePicker,
    openChallengePicker,
    closeChallengePicker,
    isOpen,
    hasPick,
    renderChallengeCards,
    updateActiveChallengeBadge,
  };
}
