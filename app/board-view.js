// Drawing the board: plots, highlights, market claims and population squares.
// Click handling and rules stay in app.js and arrive as callbacks.
import { computeActivationMap, scoreBuildingAt, requiredWorkers, plotMatchesPairs } from "./rules.js";
import { boardEl, forEachCell, createOctagon, clearElement } from "./dom-manager.js";
import { ICONS } from "./ui-renderer.js";
import { t } from "./i18n.js";
import { onMouseHover } from "./hover.js";
import { setPopover } from "./popover.js";
import { setControlState, captureFocus, restoreFocus } from "./a11y.js";
import { buildingTooltip, renderBuildingTooltip } from "./building-info.js";

export function createBoardView({
  state,
  BOARD_SIZE,
  activeChallenge,
  currentWorkerAllocationsForScore,
  buildingDisplayLetter,
  guildDisplayLabel,
  guildPickLabel,
  nodesForCell,
  effectiveLockedLocationPairs,
  onCellClick,
  onPopulationNodeClick,
  renderDice,
  updateActionBanner,
}) {
  function highlightMarketClaims(marketRow, marketCol) {
    if (!state.currentNodeToMarket) return;
    
    // Find all nodes claimed by this market
    state.currentNodeToMarket.forEach((data, nodeKey) => {
      const claims = Array.isArray(data) ? data : data ? [data] : [];
      if (claims.some((entry) => entry.marketRow === marketRow && entry.marketCol === marketCol)) {
        const [nr, nc] = nodeKey.split(',').map(Number);
        const nodeEl = document.querySelector(`.population-node[data-node-row="${nr}"][data-node-col="${nc}"]`);
        if (nodeEl) {
          nodeEl.classList.add("market-claimed");
        }
      }
    });
  }

  function clearMarketHighlights() {
    document.querySelectorAll('.population-node.market-claimed').forEach(node => {
      node.classList.remove('market-claimed');
    });
  }

  function renderBoard() {
    const focusToken = captureFocus(boardEl);
    clearElement(boardEl);
    // Dims other highlighted candidates while a plot/forfeit placement is pending
    // confirm (see #board.has-pending in styles.css); JS-managed rather than
    // :has(.cell-pending), which WebKit doesn't reliably re-evaluate on touch.
    const pendingKind = state.pendingPlot?.kind;
    if (boardEl) {
      boardEl.classList.toggle("has-pending", pendingKind === "build" || pendingKind === "forfeit");
    }
    const activationMap =
      state.activationMode || state.activationComplete
        ? computeActivationMap(state.board, state.populationNodes, currentWorkerAllocationsForScore())
        : null;
    state.board.forEach((row, r) => {
      row.forEach((data, c) => {
        const cell = document.createElement("div");
        cell.className = "cell terrain";
        cell.dataset.row = r;
        cell.dataset.col = c;
        cell.style.gridRowStart = r + 1;
        cell.style.gridColumnStart = c + 1;
        if (data.forfeited) {
          cell.classList.add("forfeited");
          const forfeiture = document.createElement("img");
          forfeiture.src = "assets/img/forfeit.svg";
          forfeiture.alt = t("forfeit.forfeitedAlt");
          forfeiture.className = "forfeit-icon";
          cell.appendChild(forfeiture);
        } else if (data.building) {
          cell.classList.remove("terrain");
          const label = document.createElement("div");
          label.className = "label building";
          label.textContent =
            data.building === "G" ? guildDisplayLabel(data.buildingLabel) : buildingDisplayLetter(data.building);
          cell.appendChild(label);
          if (data.activationForfeit) {
            cell.classList.add("forfeit");
            cell.classList.add("disabled");
          }
          // Add market hover to highlight claimed nodes
          if (data.building === "M") {
            cell._hoverDispose = onMouseHover(
              cell,
              () => highlightMarketClaims(r, c),
              () => clearMarketHighlights()
            );
          }
          if (state.activationMode && state.activationSelection.building?.[0] === r && state.activationSelection.building?.[1] === c) {
            cell.classList.add("selected-building");
          }
          const req = requiredWorkers(data);
          const filled = Math.max(0, state.workerAllocations?.[r]?.[c] || 0);
          {
            const tooltipOptions = {
              context: "board",
              guildLabel: data.building === "G" ? data.buildingLabel : undefined,
              springBoost: data.springBoost,
              filled: state.activationMode ? filled : undefined,
              buildingOverrides: activeChallenge()?.rules?.buildingOverrides,
            };
            setPopover(cell, buildingTooltip(data.building, tooltipOptions), {
              tap: false,
              render: (container) => renderBuildingTooltip(container, data.building, tooltipOptions),
            });
          }
          const isActivated = req === 0 || filled >= req;
          if (isActivated) {
            cell.classList.add("activated-building");
            const outline = document.createElement("img");
            outline.className = "plot-outline";
            outline.src = ICONS.plotOutline;
            outline.alt = "";
            cell.appendChild(outline);
            if (
              activationMap &&
              !data.forfeited &&
              !data.activationForfeit &&
              data.building !== "C" &&
              data.building !== "A"
            ) {
              const scoreVal = scoreBuildingAt(
                state.board,
                state.populationNodes,
                currentWorkerAllocationsForScore(),
                r,
                c,
                activationMap,
                activeChallenge()?.rules?.buildingOverrides,
              );
              const scoreLabel = document.createElement("div");
              scoreLabel.className = "cell-score";
              scoreLabel.textContent = `${scoreVal >= 0 ? "+" : ""}${scoreVal}`;
              cell.appendChild(scoreLabel);
            }
          }
          if (req > 0) {
            const worker = document.createElement("div");
            worker.className = "worker-pips";
            worker.dataset.row = r;
            worker.dataset.col = c;
            for (let i = 0; i < Math.min(req, 4); i++) {
              const pip = document.createElement("div");
              pip.className = "worker-pip";
              if (filled > i) pip.classList.add("filled");
              worker.appendChild(pip);
            }
            cell.appendChild(worker);
          }
        } else {
          cell.classList.add("terrain");
          const pending = state.pendingPlot;
          if (pending && (pending.kind === "build" || pending.kind === "forfeit") && pending.r === r && pending.c === c) {
            cell.classList.add("cell-pending");
            if (pending.kind === "build") {
              const label = document.createElement("div");
              label.className = "label building building-preview";
              label.textContent = buildingDisplayLetter(pending.code);
              cell.appendChild(label);
            }
          }
        }
        cell.onclick = () => onCellClick(r, c);
        boardEl.appendChild(cell);
      });
    });
    renderPopulationNodes();
    highlightLocations();
    restoreFocus(boardEl, focusToken);
    // The roving tab stop was chosen before focus came back; make the restored plot the tab stop.
    if (focusToken) syncBoardA11y();
    renderDice();
    updateActionBanner();
  }

  /**
   * Syncs role/label/aria-disabled/roving tabindex on board cells from the classes
   * highlightLocationsCore() just set (.highlight = candidate, .disabled = click no-op).
   * Cells with neither class (e.g. before a location is chosen) stay enabled.
   */
  function syncBoardA11y() {
    if (!boardEl) return;
    const cells = Array.from(boardEl.querySelectorAll(".cell"));
    if (!cells.length) return;
    const focused = cells.find((cell) => cell === document.activeElement);
    const rovingCell = focused || cells.find((cell) => cell.classList.contains("highlight")) || cells[0];
    cells.forEach((cell) => {
      const r = Number(cell.dataset.row);
      const c = Number(cell.dataset.col);
      const data = state.board?.[r]?.[c] || {};
      const pos = { row: r + 1, col: c + 1 };
      let label;
      if (data.forfeited) {
        label = t("a11y.forfeitedPlot", pos);
      } else if (data.building) {
        const building = data.building === "G" ? guildPickLabel(data.buildingLabel) : t(`buildings.${data.building}`);
        label = t("a11y.builtPlot", { ...pos, building });
      } else {
        label = t("a11y.emptyPlot", pos);
      }
      if (cell.classList.contains("highlight")) label += t("a11y.availableSuffix");
      setControlState(cell, {
        label,
        disabled: cell.classList.contains("disabled"),
        tabindex: cell === rovingCell ? 0 : -1,
      });
    });
  }

  function highlightLocations() {
    highlightLocationsCore();
    syncBoardA11y();
  }

  function highlightLocationsCore() {
    forEachCell((cell) => {
      cell.classList.remove("highlight", "disabled");
      const oct = cell.querySelector(".octagon");
      if (oct) oct.remove();
    });
    if (state.pendingCenterBuilding?.active) {
      const centerRow = Math.floor(BOARD_SIZE / 2);
      const centerCol = Math.floor(BOARD_SIZE / 2);
      forEachCell((cell) => {
        const r = parseInt(cell.dataset.row, 10);
        const c = parseInt(cell.dataset.col, 10);
        if (r === centerRow && c === centerCol) {
          cell.classList.add("highlight");
          cell.appendChild(createOctagon());
        } else {
          cell.classList.add("disabled");
        }
      });
      return;
    }
    if (state.activationMode) {
      const selPop = state.activationSelection.pop;
        forEachCell((cell) => {
          const r = parseInt(cell.dataset.row, 10);
          const c = parseInt(cell.dataset.col, 10);
          const data = state.board[r][c];
          const req = requiredWorkers(data);
          const filled = Math.max(0, state.workerAllocations?.[r]?.[c] || 0);
          const canSelect =
            data.building && !data.forfeited && !data.activationForfeit && req > filled && (selPop
              ? nodesForCell(r, c).some(([nr, nc]) => nr === selPop[0] && nc === selPop[1])
              : true);
          if (canSelect) {
            cell.classList.add("highlight");
          } else {
            cell.classList.add("disabled");
          }
          // Merge the building-info tooltip renderBoard() already set on this cell with
          // activation-mode's filled/required (and, if applicable, forfeited) detail, rather
          // than overwriting it with workers-only text.
          if (data.building && !data.forfeited) {
            const tooltipOptions = {
              context: "board",
              guildLabel: data.building === "G" ? data.buildingLabel : undefined,
              springBoost: data.springBoost,
              filled,
              buildingOverrides: activeChallenge()?.rules?.buildingOverrides,
              forfeitedNote: data.activationForfeit ? t("build.workersForfeitedTitle", { filled, req }) : undefined,
            };
            setPopover(cell, buildingTooltip(data.building, tooltipOptions), {
              tap: false,
              render: (container) => renderBuildingTooltip(container, data.building, tooltipOptions),
            });
          }
          if ((req === 0 && data.building) || filled >= req) {
            cell.classList.add("activated-building");
          }
        });
      return;
    }
    if (state.pendingSpringhouseTarget) {
      const options = state.pendingSpringhouseTarget.options || [];
      forEachCell((cell) => {
        const r = parseInt(cell.dataset.row, 10);
        const c = parseInt(cell.dataset.col, 10);
        const data = state.board[r][c];
        const match = options.some(([rr, cc]) => rr === r && cc === c);
        if (match && data.building && !data.forfeited) {
          cell.classList.add("highlight");
          cell.appendChild(createOctagon());
        } else {
          cell.classList.add("disabled");
        }
      });
      return;
    }
    const lockedAgainstPlacement = state.pestilence || (state.diceLocked);
    if (lockedAgainstPlacement) {
      if (!state.pestilence) return;
      const targetCells = state.pestilenceInfo?.targetCells || [];
      const highlightAny = targetCells.length === 0;
      forEachCell((cell) => {
        const r = parseInt(cell.dataset.row, 10);
        const c = parseInt(cell.dataset.col, 10);
        const data = state.board[r][c];
        const match =
          (!data.building && !data.forfeited && highlightAny) ||
          targetCells.some(([tr, tc]) => tr === r && tc === c);
        if (match && !data.building && !data.forfeited) {
          cell.classList.add("highlight");
          cell.appendChild(createOctagon());
        } else {
          cell.classList.add("disabled");
        }
      });
      return;
    }
    
    if (state.forceForfeitHighlight) {
      forEachCell((cell) => {
        const r = parseInt(cell.dataset.row, 10);
        const c = parseInt(cell.dataset.col, 10);
        const data = state.board[r][c];
        if (!data.building && !data.forfeited) {
          cell.classList.add("highlight");
          cell.appendChild(createOctagon());
        } else {
          cell.classList.add("disabled");
        }
      });
      return;
    }
    // Regular location highlighting for building placement
    const showLockedHighlight =
      Array.isArray(state.lockedLocationDice) && state.lockedLocationDice.length === 2;
    const locPairs = showLockedHighlight ? effectiveLockedLocationPairs() : state.locationPairs;
    if ((state.locationSelection.length !== 2 && !showLockedHighlight) || !locPairs?.length) return;
    forEachCell((cell) => {
      const r = parseInt(cell.dataset.row, 10);
      const c = parseInt(cell.dataset.col, 10);
      const data = state.board[r][c];
      if (plotMatchesPairs(locPairs, r, c) && !data.building && !data.forfeited) {
        cell.classList.add("highlight");
        cell.appendChild(createOctagon());
      } else {
        cell.classList.add("disabled");
      }
    });
  }

  function renderPopulationNodes() {
    const existingGrid = boardEl.querySelector(".pop-node-grid");
    const focusToken = captureFocus(existingGrid);
    if (existingGrid) existingGrid.remove();
    const gridSource =
      state.activationMode && state.populationAvailable ? state.populationAvailable : state.populationNodes;
    const rows = gridSource.length;
    const cols = gridSource[0]?.length || 0;
    const pendingCell = state.pendingPopulation?.cell || null;
    const eligibleNodes = pendingCell ? nodesForCell(pendingCell[0], pendingCell[1]) : [];
    const grid = document.createElement("div");
    grid.className = "pop-node-grid";
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const node = document.createElement("div");
        node.className = "population-node";
        const originalVal = state.populationNodes?.[r]?.[c] || 0;
        const availableVal = state.populationAvailable?.[r]?.[c];
        const val = state.activationMode ? availableVal || 0 : originalVal;
        const isBarricaded = Boolean(state.barricadedNodes?.[r]?.[c]);
        node.dataset.nodeRow = r;
        node.dataset.nodeCol = c;
        if (isBarricaded) {
          node.classList.add("barricaded");
        }
        if (state.pendingPlot?.kind === "population" && state.pendingPlot.r === r && state.pendingPlot.c === c) {
          node.classList.add("cell-pending");
        }
        if (state.pendingBarricade?.active) {
          if (!isBarricaded && val === 0) {
            node.classList.add("highlight");
          } else {
            node.classList.add("disabled");
          }
        } else if (state.activationMode) {
          if (val > 0) node.classList.add("has-pop");
          if (val > 0) {
            node.classList.add("highlight");
          } else {
            node.classList.add("disabled");
          }
          const selPop = state.activationSelection.pop;
          if (selPop && selPop[0] === r && selPop[1] === c) {
            node.classList.add("selected-pop");
          }
        } else {
          const isEligible = eligibleNodes.some(([nr, nc]) => nr === r && nc === c) && val === 0 && !isBarricaded;
          if (state.pendingPopulation) {
            if (isEligible) {
              node.classList.add("highlight");
            } else {
              node.classList.add("disabled");
            }
          }
          if (originalVal > 0) {
            node.classList.add("disabled");
            node.classList.add("has-pop");
          }
        }
        if (originalVal > 0) {
          const pipGrid = document.createElement("div");
          pipGrid.className = "node-pip-grid";
          const pipLayouts = {
            1: [{ x: 50, y: 50 }],
            2: [
              { x: 22, y: 22 },
              { x: 78, y: 78 },
            ],
            3: [
              { x: 22, y: 22 },
              { x: 50, y: 50 },
              { x: 78, y: 78 },
            ],
            4: [
              { x: 22, y: 22 },
              { x: 78, y: 22 },
              { x: 22, y: 78 },
              { x: 78, y: 78 },
            ],
            5: [
              { x: 22, y: 22 },
              { x: 78, y: 22 },
              { x: 50, y: 50 },
              { x: 22, y: 78 },
              { x: 78, y: 78 },
            ],
            6: [
              { x: 22, y: 22 },
              { x: 78, y: 22 },
              { x: 22, y: 50 },
              { x: 78, y: 50 },
              { x: 22, y: 78 },
              { x: 78, y: 78 },
            ],
          };
          const positions = pipLayouts[Math.min(originalVal, 6)] || pipLayouts[6];
          const remaining = typeof availableVal === "number" ? availableVal : originalVal;
          positions.slice(0, originalVal).forEach((pos, idx) => {
            const pip = document.createElement("div");
            pip.className = "node-pip";
            if (idx >= remaining) pip.classList.add("spent");
            pip.style.left = `${pos.x}%`;
            pip.style.top = `${pos.y}%`;
            pipGrid.appendChild(pip);
          });
          node.appendChild(pipGrid);
        }
        node.onclick = () => {
          if (state.diceRolling) return;
          onPopulationNodeClick(r, c);
        };
        const isCandidate = node.classList.contains("highlight");
        // A square sits at the corner shared by plot rows r+1/r+2 and columns c+1/c+2. During
        // activation, announce what is left of its population, as the pips show.
        const squarePos = { row1: r + 1, row2: r + 2, col1: c + 1, col2: c + 2 };
        const squareLabel =
          state.activationMode && typeof availableVal === "number"
            ? t("a11y.populationSquareRemaining", { ...squarePos, remaining: availableVal, count: originalVal })
            : t("a11y.populationSquare", { ...squarePos, count: originalVal });
        setControlState(node, {
          label: squareLabel + (isCandidate ? t("a11y.availableSuffix") : ""),
          disabled: !isCandidate,
        });
        grid.appendChild(node);
      }
    }
    boardEl.appendChild(grid);
    restoreFocus(grid, focusToken);
  }

  return { renderBoard, highlightLocations, renderPopulationNodes };
}
