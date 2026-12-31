// The sheet's score chips and the population/housing, influence and turn tracks.
import {
  scoreOverlayBuildingsEl,
  scoreOverlayGuildsEl,
  scoreOverlayReputationEl,
  popHousingOverlay,
  influenceOverlay,
  turnTrackOverlay,
  clearElement,
} from "./dom-manager.js";
import { ICONS, scoringSpots, TURN_TRACK_LENGTH } from "./ui-renderer.js";
import { earnedInfluenceFromPopulation, isInfluenceMilestone } from "./influence.js";
import { t } from "./i18n.js";
import { setPopover } from "./popover.js";
import { popHousingTooltip, renderPopHousingTooltip } from "./pop-housing-info.js";

const POP_LAYOUT = { rows: [3, 3, 3, 3, 3, 3], pipsPerCell: 4 };
const POP_TRACK_TOTAL_CELLS = POP_LAYOUT.rows.reduce((sum, len) => sum + len, 0);
const POP_TRACK_TOTAL_PIPS = POP_TRACK_TOTAL_CELLS * POP_LAYOUT.pipsPerCell;
const INFLUENCE_TRACK_SLOTS = Math.max(1, earnedInfluenceFromPopulation(POP_TRACK_TOTAL_PIPS));

export function createScoreTracks({ state, activeChallenge }) {
  function updateScoreOverlays(breakdown, total = 0, marketDetails = [], nodeToMarket = new Map()) {
    if (!scoreOverlayBuildingsEl || !scoreOverlayGuildsEl || !scoreOverlayReputationEl) return;
    const buildingTotals = breakdown["buildings-total"] || 0;
    const formatScoreValue = (value, key) => {
      if (typeof value !== "number") return "0";
      if (key === "reputation") return `${value}`; // reputation spot shows negatives
      return `${Math.abs(value)}`;
    };
    clearElement(scoreOverlayBuildingsEl);
    clearElement(scoreOverlayGuildsEl);
    clearElement(scoreOverlayReputationEl);
    const computedSpots = scoringSpots.map((spot) => {
      let val;
      if (spot.key === "reputation") {
        val = total;
      } else if (spot.key === "buildings-total") {
        val = buildingTotals;
      } else {
        val = typeof breakdown[spot.key] === "number" ? breakdown[spot.key] : 0;
      }
      return { spot, val };
    });
    // Some spots intentionally share coordinates when a challenge's building replaces another's
    // on the fixed scoresheet art (e.g. Barracks reusing Cottage's slot) — the score-chip text has
    // no background, so rendering both would visually overlap. Keep only the nonzero one per spot.
    const seenCoords = new Map();
    const spotsToRender = [];
    computedSpots.forEach((entry) => {
      const coordKey = `${entry.spot.x},${entry.spot.y}`;
      const existingIdx = seenCoords.get(coordKey);
      if (existingIdx === undefined) {
        seenCoords.set(coordKey, spotsToRender.length);
        spotsToRender.push(entry);
      } else if (entry.val !== 0 && spotsToRender[existingIdx].val === 0) {
        spotsToRender[existingIdx] = entry;
      }
    });
    spotsToRender.forEach(({ spot, val }) => {
      const leftPos = typeof spot.x === "number" ? spot.x : 0;
      const topPos = typeof spot.y === "number" ? spot.y : 30;
      const negative = typeof val === "number" && val < 0;
      const forceNegative = spot.key === "vagrants" || spot.key === "springhouse";
      const chip = document.createElement("div");
      chip.className = ["score-chip"]
        .concat(negative || forceNegative ? ["negative"] : [])
        .join(" ");
      chip.id = `score-chip-${spot.key}`;
      const isGuildSpot = spot.key.startsWith("guilds-");
      const isReputationSpot = spot.key === "reputation" || spot.key === "vagrants" || spot.key === "buildings-total";
      let targetEl = scoreOverlayBuildingsEl;
      if (isGuildSpot) {
        targetEl = scoreOverlayGuildsEl;
      } else if (isReputationSpot) {
        targetEl = scoreOverlayReputationEl;
      }
      chip.style.left = `${leftPos}px`;
      chip.style.top = `${topPos}px`;
      chip.textContent = formatScoreValue(val, spot.key); // board art includes negatives for most spots
      
      // Add market details tooltip
      if (spot.key === "market" && marketDetails.length > 0) {
        setPopover(
          chip,
          marketDetails
            .map((m) => t("market.tooltipRow", { row: m.row + 1, col: m.col + 1, points: m.points }))
            .join('\n')
        );
      }
      
      targetEl.appendChild(chip);
    });
    
    // Store for hover interactions
    state.currentMarketDetails = marketDetails;
    state.currentNodeToMarket = nodeToMarket;
  }

  function renderPopHousingTrack(pop = 0, housing = 0, vagrants = 0) {
    if (!popHousingOverlay) return;
    clearElement(popHousingOverlay);
    const track = document.createElement("div");
    track.className = "pop-track";
    const housingUnits = Math.max(0, Math.floor(housing / 4));
    let remainingPop = Math.max(0, pop);
    let cellIdx = 0;
    POP_LAYOUT.rows.forEach((cols) => {
      for (let c = 0; c < cols; c += 1) {
        const cell = document.createElement("div");
        cell.className = "pop-cell";
        if (cellIdx < housingUnits) cell.classList.add("has-housing");

        const pipGrid = document.createElement("div");
        pipGrid.className = "pip-grid";
        const pipsThisCell = Math.max(0, Math.min(POP_LAYOUT.pipsPerCell, remainingPop));
        for (let i = 0; i < POP_LAYOUT.pipsPerCell; i += 1) {
          const pip = document.createElement("div");
          pip.className = "pop-pip";
          const pipIndex = cellIdx * POP_LAYOUT.pipsPerCell + i + 1;
          const milestone = isInfluenceMilestone(pipIndex);
          if (milestone) pip.classList.add("influence-marker");
          if (i < pipsThisCell) {
            pip.classList.add("filled-pop");
            if (milestone) {
              pip.classList.add("influence-bonus");
            }
          }
          pipGrid.appendChild(pip);
        }
        remainingPop -= pipsThisCell;
        cell.appendChild(pipGrid);
        track.appendChild(cell);
        cellIdx += 1;
      }
    });
    popHousingOverlay.appendChild(track);

    const tooltipOptions = { buildingOverrides: activeChallenge()?.rules?.buildingOverrides };
    setPopover(popHousingOverlay, popHousingTooltip(pop, housing, vagrants, tooltipOptions), {
      render: (container) => renderPopHousingTooltip(container, pop, housing, vagrants, tooltipOptions),
    });
  }

  function renderInfluenceTrack({ influenceEarned = 0, influenceSpent = 0 } = {}) {
    if (!influenceOverlay) return;
    clearElement(influenceOverlay);
    const track = document.createElement("div");
    track.className = "influence-track";
    const spentCount = Math.min(influenceEarned, influenceSpent);
    for (let i = 0; i < INFLUENCE_TRACK_SLOTS; i += 1) {
      const slot = document.createElement("div");
      slot.className = "influence-slot";
      if (i < influenceEarned) {
        const icon = document.createElement("img");
        icon.src = ICONS.influenceOutline;
        icon.alt = "";
        icon.className = "influence-icon";
        slot.appendChild(icon);
        slot.classList.add("earned");
        if (i < spentCount) {
          slot.classList.add("spent");
          const scribble = document.createElement("img");
          scribble.src = ICONS.influenceScribble;
          scribble.alt = "";
          scribble.className = "influence-scribble";
          slot.appendChild(scribble);
          setPopover(slot, t("influence.spentTitle"));
        } else {
          slot.classList.add("available");
          setPopover(slot, t("influence.availableTitle"));
        }
      }
      track.appendChild(slot);
    }
    influenceOverlay.appendChild(track);
  }

  function renderTurnTrack(filled = 0) {
    if (!turnTrackOverlay) return;
    const count = Math.max(0, Math.min(TURN_TRACK_LENGTH, Number(filled) || 0));
    // Challenges with a shortened turn limit (e.g. Social Contract's 24) never play the
    // remaining track slots; cross those out in a distinct color so it's clear they're unused
    // rather than just "not reached yet".
    const turnLimit = Math.min(TURN_TRACK_LENGTH, state.turnLimit || TURN_TRACK_LENGTH);
    clearElement(turnTrackOverlay);
    for (let i = 0; i < TURN_TRACK_LENGTH; i += 1) {
      const slot = document.createElement("div");
      slot.className = "turn-slot";
      const unused = i >= turnLimit;
      if (unused) {
        slot.classList.add("turn-slot-unused");
        setPopover(slot, t("turn.unusedTurnMarkerTitle"));
      }
      if (i < count || unused) {
        const icon = document.createElement("img");
        icon.src = "assets/img/forfeit.svg";
        icon.alt = "";
        icon.setAttribute("aria-hidden", "true");
        slot.appendChild(icon);
      }
      turnTrackOverlay.appendChild(slot);
    }
  }

  return { updateScoreOverlays, renderPopHousingTrack, renderInfluenceTrack, renderTurnTrack };
}
