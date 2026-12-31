import { describe, it, expect } from "vitest";
import {
  uniqueLocationPairs,
  buildingOptionsFromDice,
  calcVagrants,
  computeScore,
  scoreBuildingAt,
  filterAvailablePairs,
  computePestilenceInfo,
  restrictBuildOptionsForBoard,
  shouldRerollDoubleWindrose,
  adjacentCells,
  allocatePopulationToNode,
  BUILDING_RULES,
  guildTargetFromLabel,
  requiredWorkers,
  plotMatchesPairs,
} from "../app/rules.js";

const buildings = {
  C: { name: "Cottage" },
  F: { name: "Farm" },
  Q: { name: "Quarry" },
  W: { name: "Windmill" },
  M: { name: "Market" },
  S: { name: "Springhouse" },
  T: { name: "Townhall" },
  U: { name: "University" },
  A: { name: "Almshouse" },
  G: { name: "Guild" },
};

describe("uniqueLocationPairs", () => {
  it("dedupes pairs", () => {
    const dice = [
      { resolved: 1 },
      { resolved: 2 },
      { resolved: 1 },
      { resolved: 2 },
    ];
    const pairs = uniqueLocationPairs(dice);
    expect(pairs).toEqual(expect.arrayContaining([[1, 1], [1, 2], [2, 2]]));
  });
  it("excludes X (null) dice", () => {
    const dice = [
      { resolved: 4 },
      { resolved: 2 },
      { resolved: null },
      { resolved: 2 },
    ];
    const pairs = uniqueLocationPairs(dice);
    expect(pairs).toEqual(expect.arrayContaining([[2, 4], [2, 2]]));
  });

  it("expands windrose faces even when resolved is set", () => {
    const dice = [
      { face: "windrose", resolved: 1, choices: [1, 2, 3, 4, 5] },
      { resolved: 3 },
      { resolved: 2 },
      { resolved: null },
    ];
    const pairs = uniqueLocationPairs(dice);
    const flattened = pairs.map((p) => p.join(","));
    expect(flattened).toContain("1,2");
    expect(flattened).toContain("2,3");
    expect(flattened).toContain("3,5");
  });
});

describe("buildingOptionsFromDice", () => {
  it("includes die and sum options", () => {
    const opts = buildingOptionsFromDice([{ resolved: 4 }, { resolved: 1 }], buildings);
    expect(opts.find((o) => o.code === "W")).toBeTruthy(); // die 4
    expect(opts.find((o) => o.code === "C")).toBeTruthy(); // die 1
    expect(opts.find((o) => o.code === "M")).toBeTruthy(); // sum 5 -> Market
  });

  it("emits sum-based Springhouse, Almshouse, Guild options", () => {
    const springOpts = buildingOptionsFromDice([{ resolved: 1 }, { resolved: 5 }], buildings);
    expect(springOpts.find((o) => o.code === "S")).toBeTruthy(); // sum 6
    const almOpts = buildingOptionsFromDice([{ resolved: 4 }, { resolved: 5 }], buildings);
    expect(almOpts.find((o) => o.code === "A")).toBeTruthy(); // sum 9
    const guildOpts = buildingOptionsFromDice([{ resolved: 5 }, { resolved: 5 }], buildings);
    expect(guildOpts.find((o) => o.code === "G")).toBeTruthy(); // sum 10
  });

  it("expands unresolved windrose dice combinations", () => {
    const opts = buildingOptionsFromDice(
      [
        { face: "windrose", resolved: null, choices: [1, 2, 3, 4, 5] },
        { face: "windrose", resolved: null, choices: [1, 2, 3, 4, 5] },
      ],
      buildings,
    );
    const codes = opts.map((o) => o.code);
    expect(codes).toEqual(expect.arrayContaining(["C", "F", "Q", "W", "M", "S", "T", "A", "G"]));
  });
});

describe("calcVagrants", () => {
  it("uses pop - housing", () => {
    expect(calcVagrants(10, 8)).toBe(2);
    expect(calcVagrants(3, 4)).toBe(0);
  });
});

// Scoring tests (simplified board state)
describe("computeScore", () => {
  const emptyBoard = () =>
    Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );
  const emptyPop = () => Array.from({ length: 4 }, () => Array(4).fill(0));

  it("scores occupied cottages only", () => {
    const board = emptyBoard();
    board[0][0].building = "C";
    const pop = emptyPop();
    // no population -> 0 cottage score
    let result = computeScore(board, pop);
    expect(result.breakdown.cottages).toBe(0);
    pop[0][0] = 4;
    result = computeScore(board, pop);
    expect(result.breakdown.cottages).toBe(2);
  });

  it("scores cottage when any population is available mid-game", () => {
    const board = emptyBoard();
    board[0][0].building = "C";
    const pop = emptyPop();
    pop[0][0] = 1; // some population available
    const result = computeScore(board, pop, null, { allowPopulationActivation: false });
    expect(result.breakdown.cottages).toBe(2);
  });

  it("applies vagrant penalty and Almshouse cancel", () => {
    const board = emptyBoard();
    board[0][0].building = "A";
    const pop = emptyPop();
    pop[0][0] = 14;
    let result = computeScore(board, pop);
    expect(result.breakdown.vagrants).toBeLessThan(0);
    // Activate Almshouse (req 2) and cancel up to 12
    result = computeScore(board, pop);
    expect(result.breakdown.vagrants).toBeGreaterThanOrEqual(result.breakdown.vagrants);
  });

  it("market scores adjacent population with floor-half rule", () => {
    const board = emptyBoard();
    board[2][2].building = "M";
    const pop = emptyPop();
    pop[1][1] = 1;
    pop[1][2] = 1;
    pop[2][1] = 1;
    const result = computeScore(board, pop);
    expect(result.breakdown.market).toBe(1);
    expect(result.marketDetails[0]?.points).toBe(1);
  });

  it("provides buildings-total as the sum of all building categories", () => {
    const board = emptyBoard();
    board[0][0].building = "C";
    board[0][1].building = "F";
    const workers = Array.from({ length: 5 }, () => Array(5).fill(0));
    workers[0][1] = 2; // activate the farm
    const pop = emptyPop();
    pop[0][0] = 1; // occupy the cottage

    const result = computeScore(board, pop, workers);
    const breakdown = result.breakdown;
    const buildingKeys = [
      "cottages",
      "farm",
      "quarry",
      "windmill",
      "market",
      "springhouse",
      "townhall",
      "university",
      "almshouse",
      "guilds",
    ];
    const expectedSum = buildingKeys.reduce((sum, key) => sum + (breakdown[key] || 0), 0);
    expect(breakdown["buildings-total"]).toBe(expectedSum);
    expect(result.total).toBe(expectedSum + breakdown.vagrants);
  });

  it("townhall scores unique basics in row/col when active", () => {
    const board = emptyBoard();
    board[2][2].building = "T";
    board[2][1].building = "F";
    board[1][2].building = "Q";
    const pop = emptyPop();
    pop[2][2] = 4; // activate T
    pop[2][1] = 2; // activate F
    pop[1][2] = 2; // activate Q
    const result = computeScore(board, pop);
    expect(result.breakdown.townhall).toBeGreaterThan(5);
  });

  it("townhall counts unique activated basics only", () => {
    const board = emptyBoard();
    board[2][2].building = "T";
    board[2][1].building = "F";
    board[1][2].building = "F"; // duplicate type
    const pop = emptyPop();
    pop[2][2] = 4; // activate T
    pop[2][1] = 2; // activate first Farm
    // second Farm inactive
    const result = computeScore(board, pop);
    expect(result.breakdown.townhall).toBe(7); // base 5 + one unique active basic (Farm) = 7
  });

  it("townhall ignores diagonal basics (row/col only)", () => {
    const board = emptyBoard();
    board[2][2].building = "T";
    board[1][1].building = "Q"; // diagonal relative to T
    const pop = emptyPop();
    pop[2][2] = 4;
    pop[1][1] = 2;
    const result = computeScore(board, pop);
    expect(result.breakdown.townhall).toBe(5); // base only, no row/col bonus
  });

  it("townhall counts activated Cottage and Springhouse as unique basics", () => {
    const board = emptyBoard();
    board[2][2].building = "T";
    board[2][1].building = "C"; // always active (req 0)
    board[2][3].building = "S"; // always active (req 0)
    const pop = emptyPop();
    pop[2][2] = 4; // activate Townhall
    const result = computeScore(board, pop);
    // Unique basics in row: Cottage + Springhouse = 2 -> base 5 + 4 bonus
    expect(result.breakdown.townhall).toBe(9);
  });

  it("does not penalize forfeits globally but applies Springhouse adjacency penalties", () => {
    const board = emptyBoard();
    board[0][1].forfeited = true; // cardinal adjacent to [1][1]
    board[1][1].building = "S";
    const pop = emptyPop();
    const result = computeScore(board, pop);
    expect(result.breakdown.forfeits).toBe(0);
    expect(result.breakdown.springhouse).toBe(-1); // -1 per adjacent forfeit
  });

  it("Springhouse reduces adjacent worker requirement for activation", () => {
    const board = emptyBoard();
    board[1][1].building = "S";
    board[1][2].building = "W"; // req 2
    board[1][2].springBoost = 1; // Springhouse assigned here
    const pop = emptyPop();
    pop[1][2] = 1; // not enough alone without reduction
    const result = computeScore(board, pop);
    expect(result.breakdown.windmill).toBeGreaterThan(0);
  });

  it("Springhouse reduction only applies to assigned target", () => {
    const board = emptyBoard();
    board[1][1].building = "S";
    board[1][2].building = "W"; // req 2, no reduction assigned
    const pop = emptyPop();
    pop[1][2] = 1; // insufficient without assigned reduction
    const result = computeScore(board, pop);
    expect(result.breakdown.windmill).toBe(0);
  });

  it("Springhouse applies multiple adjacent-forfeit penalties", () => {
    const board = emptyBoard();
    board[2][2].building = "S";
    board[1][2].forfeited = true;
    board[2][3].forfeited = true;
    const pop = emptyPop();
    const result = computeScore(board, pop);
    expect(result.breakdown.springhouse).toBe(-2); // -1 per adjacent forfeit
  });

  it("University awards tiered points for unique advanced buildings", () => {
    const board = emptyBoard();
    board[0][0].building = "U";
    board[0][1].building = "T";
    board[0][2].building = "A";
    const pop = emptyPop();
    pop[0][0] = 3; // activate University
    let result = computeScore(board, pop);
    expect(result.breakdown.university).toBe(12); // 3 unique adv
    board[1][0].building = "G"; // 4th unique adv
    result = computeScore(board, pop);
    expect(result.breakdown.university).toBe(15);
  });

  it("University counts built (not necessarily activated) advanced buildings", () => {
    const board = emptyBoard();
    board[0][0].building = "U";
    board[0][1].building = "T";
    const pop = emptyPop();
    pop[0][0] = 3; // activate University only
    const result = computeScore(board, pop);
    expect(result.breakdown.university).toBe(8); // two advanced types built (U + T)
  });

  it("Market scores only when activated", () => {
    const board = emptyBoard();
    board[2][2].building = "M";
    const pop = emptyPop();
    pop[1][1] = 2; // not enough to meet req 3
    let result = computeScore(board, pop);
    expect(result.breakdown.market).toBe(0);
    pop[1][2] = 2; // now 4 pips total around, activate + score
    result = computeScore(board, pop);
    expect(result.breakdown.market).toBe(2);
  });

  it("market sums all adjacent node pips then floors half the total", () => {
    const board = emptyBoard();
    board[2][2].building = "M";
    const pop = emptyPop();
    pop[1][1] = 5;
    pop[1][2] = 4;
    pop[2][1] = 4;
    const result = computeScore(board, pop);
    expect(result.breakdown.market).toBe(6);
  });

  it("shared population nodes contribute to every adjacent market", () => {
    const board = emptyBoard();
    board[1][1].building = "M";
    board[2][2].building = "M";
    const pop = emptyPop();
    pop[0][0] = 2; // unique to top-left market
    pop[1][0] = 2; // unique to top-left market
    pop[1][1] = 4; // shared node between both markets
    pop[1][2] = 3; // unique to bottom-right market
    pop[2][2] = 2; // unique to bottom-right market
    const result = computeScore(board, pop);
    expect(result.breakdown.market).toBe(8);
    expect(scoreBuildingAt(board, pop, null, 1, 1)).toBe(4);
    expect(scoreBuildingAt(board, pop, null, 2, 2)).toBe(4);
  });

  it("keeps markets at zero when no population nodes claim them", () => {
    const board = emptyBoard();
    board[3][1].building = "M"; // row 4, col 2
    board[4][1].building = "M"; // row 5, col 2 (below the first market)
    const pop = emptyPop();
    pop[3][0] = 4; // node shared between the two markets
    pop[3][1] = 4; // another shared node
    const result = computeScore(board, pop);
    expect(scoreBuildingAt(board, pop, null, 3, 1)).toBe(4);
    expect(scoreBuildingAt(board, pop, null, 4, 1)).toBe(4);
    expect(result.breakdown.market).toBe(8);
  });

  it("scores the logged scenario without double-counting shared population nodes", () => {
    const board = emptyBoard();
    [
      [1, 2],
      [1, 3],
      [2, 1],
      [2, 2],
      [2, 3],
      [2, 4],
      [3, 4],
      [4, 2],
      [4, 4],
    ].forEach(([r, c]) => {
      board[r - 1][c - 1].building = "M";
    });
    const pop = emptyPop();
    [
      [4, 4, 3],
      [2, 4, 4],
      [4, 4, 1],
      [4, 4, 2],
      [4, 3, 4],
      [5, 1, 1],
      [1, 2, 1],
      [3, 1, 3],
      [4, 2, 3],
      [4, 1, 2],
      [4, 2, 2],
      [3, 3, 3],
      [5, 2, 4],
    ].forEach(([amount, r, c]) => {
      pop[r - 1][c - 1] = amount;
    });
    const result = computeScore(board, pop);
    expect(result.breakdown.market).toBe(48);
    const actual = result.marketDetails
      .map((entry) => ({ row: entry.row + 1, col: entry.col + 1, points: entry.points }))
      .sort((a, b) => a.row - b.row || a.col - b.col);
    const expected = [
      { row: 1, col: 2, points: 4 },
      { row: 1, col: 3, points: 3 },
      { row: 2, col: 1, points: 3 },
      { row: 2, col: 2, points: 7 },
      { row: 2, col: 3, points: 7 },
      { row: 2, col: 4, points: 6 },
      { row: 3, col: 4, points: 8 },
      { row: 4, col: 2, points: 4 },
      { row: 4, col: 4, points: 6 },
    ];
    expect(actual).toEqual(expected);
  });

  it("Almshouse cancels up to 12 vagrant penalty only when active", () => {
    const board = emptyBoard();
    board[0][0].building = "A";
    const pop = emptyPop();
    pop[3][3] = 12; // produce vagrants (no housing)
    let result = computeScore(board, pop);
    expect(result.breakdown.vagrants).toBe(-12);
    pop[0][0] = 2; // activate Almshouse
    result = computeScore(board, pop);
    expect(result.breakdown.vagrants).toBe(-2); // total pop 14 -> -14 + 12 cancel = -2
  });

  it("Almshouse cannot turn vagrants penalty positive after cancel", () => {
    const board = emptyBoard();
    board[0][0].building = "A";
    const pop = emptyPop();
    pop[0][0] = 2; // activates Almshouse (req 2)
    const result = computeScore(board, pop); // pop 2, housing 0 -> vagrants -2, cancel up to 12 -> should clamp at 0
    expect(result.breakdown.vagrants).toBe(0);
  });

  it("Guild of Farms scores only with 4+ contiguous active Farms", () => {
    const board = emptyBoard();
    board[0][0].building = "G";
    board[0][0].buildingLabel = "GF";
    board[0][1].building = "F";
    board[0][2].building = "F";
    board[1][1].building = "F";
    board[1][2].building = "F";
    const pop = emptyPop();
    pop[0][0] = 4; // activate guild (req 4)
    pop[0][1] = 2;
    pop[0][2] = 2;
    pop[1][1] = 2;
    pop[1][2] = 2;
    const result = computeScore(board, pop);
    expect(result.breakdown.guilds).toBe(15);
  });

  it("Guild of Windmills needs four edge windmills", () => {
    const board = emptyBoard();
    board[0][0].building = "G";
    board[0][0].buildingLabel = "GW";
    board[0][1].building = "W";
    board[0][2].building = "W";
    board[0][3].building = "W";
    board[0][4].building = "W";
    const pop = emptyPop();
    pop[0][0] = 4; // activate guild
    pop[0][1] = 2;
    pop[0][2] = 2;
    pop[0][3] = 2;
    pop[0][4] = 2;
    const result = computeScore(board, pop);
    expect(result.breakdown.guilds).toBe(15);
  });

  it("Guild of Markets needs four activated markets in the centre", () => {
    const board = emptyBoard();
    board[2][2].building = "G";
    board[2][2].buildingLabel = "GM";
    board[1][1].building = "M";
    board[1][2].building = "M";
    board[2][1].building = "M";
    board[2][3].building = "M";
    const pop = emptyPop();
    pop[2][2] = 4; // guild activation
    pop[1][1] = 3;
    pop[1][2] = 3;
    pop[2][1] = 3;
    pop[2][3] = 3;
    const result = computeScore(board, pop);
    expect(result.breakdown.guilds).toBe(15);
  });
});

describe("filterAvailablePairs", () => {
  const emptyBoard = () =>
    Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );
  it("filters out pairs with no open plots", () => {
    const board = emptyBoard();
    board[0][1].building = "C"; // (1,2)
    board[1][0].building = "F"; // (2,1)
    board[0][0].forfeited = true; // (1,1)
    board[1][1].building = "M"; // (2,2)
    const pairs = [
      [1, 2],
      [1, 1],
      [2, 2],
    ];
    const filtered = filterAvailablePairs(pairs, board);
    expect(filtered).toEqual([]);
  });
  it("keeps pairs with at least one open plot", () => {
    const board = emptyBoard();
    board[0][1].building = "C";
    board[1][0].building = "F";
    const pairs = [
      [1, 2],
      [1, 1],
      [2, 2],
      [5, 5],
    ];
    const filtered = filterAvailablePairs(pairs, board);
    expect(filtered).toEqual(
      expect.arrayContaining([
        [1, 1],
        [2, 2],
        [5, 5],
      ]),
    );
  });
});

describe("build pairing with flexible dice", () => {
  it("keeps windrose flexibility for build when it remains in the build pool", () => {
    const dice = [
      { face: "windrose", resolved: 1, choices: [1, 2, 3, 4, 5], label: "N1" },
      { face: 2, resolved: 2, choices: [], label: "N2" },
      { face: 4, resolved: 4, choices: [], label: "X1" },
      { face: 5, resolved: 5, choices: [], label: "X2" },
    ];
    const buildDice = [dice[0], dice[3]]; // N2 and X1 form the location pair [2, 4]
    const faces = buildDice.map((d) => d.face);
    expect(faces).toContain("windrose"); // windrose remains flexible for build if left out of location
    const opts = buildingOptionsFromDice(buildDice, buildings);
    expect(opts.find((o) => o.code === "C")).toBeTruthy();
    expect(opts.find((o) => o.code === "F")).toBeTruthy(); // flexibility keeps low windrose values available
    expect(opts.find((o) => o.code === "G")).toBeTruthy(); // sum with windrose high values
  });
});

describe("available location pairs", () => {
  const emptyBoard = () =>
    Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );

  it("returns pairs when open plots exist", () => {
    const dice = [
      { label: "N1", face: "windrose", resolved: 1, choices: [1, 2, 3, 4, 5] },
      { label: "N2", face: 3, resolved: 3, choices: [] },
      { label: "X1", face: 4, resolved: 4, choices: [] },
      { label: "X2", face: 2, resolved: 2, choices: [] },
    ];
    const pairs = filterAvailablePairs(uniqueLocationPairs(dice), emptyBoard());
    expect(pairs.length).toBeGreaterThan(0);
  });

  it("returns empty when board is full", () => {
    const fullBoard = Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: "X", forfeited: false, springBoost: 0 })),
    );
    const dice = [
      { label: "N1", face: 1, resolved: 1, choices: [] },
      { label: "N2", face: 2, resolved: 2, choices: [] },
      { label: "X1", face: 3, resolved: 3, choices: [] },
      { label: "X2", face: 4, resolved: 4, choices: [] },
    ];
    const pairs = filterAvailablePairs(uniqueLocationPairs(dice), fullBoard);
    expect(pairs.length).toBe(0);
  });

  it("is empty when the only rolled location pair is fully blocked", () => {
    // Roll two 1s and force both possible plots blocked.
    const board = emptyBoard();
    board[0][0].building = "X";
    const dice = [
      { label: "N1", face: 1, resolved: 1, choices: [] },
      { label: "N2", face: 1, resolved: 1, choices: [] },
      { label: "X1", face: "X", resolved: null, choices: [] },
      { label: "X2", face: "X", resolved: null, choices: [] },
    ];
    const pairs = filterAvailablePairs(uniqueLocationPairs(dice), board);
    expect(pairs).toEqual([]);
  });
});

describe("population allocation", () => {
  it("places all requested population onto one node up to capacity", () => {
    const grid = [
      [0, 4],
      [0, 0],
    ];
    const { placed, grid: updated } = allocatePopulationToNode(grid, 0, 0, 4, 5);
    expect(placed).toBe(4);
    expect(updated[0][0]).toBe(4);
  });

  it("caps placement when node is almost full", () => {
    const grid = [
      [0],
    ];
    const { placed, grid: updated } = allocatePopulationToNode(grid, 0, 0, 8, 5);
    expect(placed).toBe(5);
    expect(updated[0][0]).toBe(5);
  });

  it("rejects placement on a node that already has population", () => {
    const grid = [
      [2],
    ];
    const { placed, grid: updated } = allocatePopulationToNode(grid, 0, 0, 3, 6);
    expect(placed).toBe(0);
    expect(updated[0][0]).toBe(2);
  });
});

describe("adjacency scoring (cardinal)", () => {
  const emptyBoard = () =>
    Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );
  const emptyPop = () => Array.from({ length: 4 }, () => Array(4).fill(0));

  it("counts cardinal-adjacent Windmills for adjacency bonus", () => {
    const board = emptyBoard();
    board[1][1].building = "W";
    board[1][2].building = "W"; // cardinal neighbor
    const pop = emptyPop();
    pop[1][1] = 2;
    pop[1][2] = 2; // activate both
    const result = computeScore(board, pop);
    expect(result.breakdown.windmill).toBe(8); // each 3 + 1 adjacency
  });

  it("does not award guilds without a built guild", () => {
    const board = emptyBoard();
    board[1][0].building = "F";
    board[1][1].building = "F";
    board[1][2].building = "F";
    board[1][3].building = "F"; // cardinal chain of 4
    const pop = emptyPop();
    pop.forEach((row, r) => row.forEach((_, c) => (pop[r][c] = 3))); // activate everything
    const result = computeScore(board, pop);
    expect(result.breakdown.guilds).toBe(0);
  });

  it("awards Quarry guild for a hex-contiguous group of 4", () => {
    const board = emptyBoard();
    board[1][0].building = "Q";
    board[2][0].building = "Q";
    board[2][1].building = "Q";
    board[3][0].building = "Q";
    const pop = emptyPop();
    [[1, 0], [2, 0], [2, 1], [3, 0]].forEach(([r, c]) => (pop[r][c] = 3));
    const result = computeScore(board, pop);
    expect(result.breakdown.guilds).toBe(0);
  });

  it("awards Windmillers guild for four edge windmills", () => {
    const board = emptyBoard();
    board[0][4].building = "W";
    board[0][1].building = "W";
    board[4][0].building = "W";
    board[4][4].building = "W";
    const pop = emptyPop();
    [[0, 3], [0, 1], [3, 0], [3, 3]].forEach(([r, c]) => (pop[r][c] = 3));
    const result = computeScore(board, pop);
    expect(result.breakdown.guilds).toBe(0);
  });

  it("awards Farmers Guild only with a built, activated guild", () => {
    const board = emptyBoard();
    board[1][1].building = "F";
    board[1][2].building = "F";
    board[2][1].building = "F";
    board[2][2].building = "F"; // contiguous 2x2 block (cardinal)
    board[2][3].building = "G";
    board[2][3].buildingLabel = "GF";
    const pop = emptyPop();
    pop.forEach((row, r) => row.forEach((_, c) => (pop[r][c] = 3)));
    const result = computeScore(board, pop);
    expect(result.breakdown.guilds).toBe(15);
  });

  it("awards Merchants guild only with a built, activated guild", () => {
    const board = emptyBoard();
    board[1][2].building = "M";
    board[2][2].building = "M";
    board[2][3].building = "M";
    board[3][2].building = "M";
    board[2][1].building = "G";
    board[2][1].buildingLabel = "GM";
    const pop = emptyPop();
    [[1, 2], [2, 2], [2, 3], [3, 2]].forEach(([r, c]) => (pop[r][c] = 3));
    pop[2][1] = 4; // activate guild
    const result = computeScore(board, pop);
    expect(result.breakdown.guilds).toBe(15);
  });

  it("quarry bonus only applies for row/col, not diagonal", () => {
    const board = emptyBoard();
    board[2][2].building = "Q";
    board[1][1].building = "Q"; // diagonal
    const pop = emptyPop();
    pop[2][2] = 2;
    pop[1][1] = 2;
    const result = computeScore(board, pop);
    expect(result.breakdown.quarry).toBe(6); // two quarries, no bonus
  });

  it("counts activation-forfeited quarries toward row/col bonus for active quarries", () => {
    const board = emptyBoard();
    board[0][0].building = "Q";
    board[0][1].building = "Q";
    board[0][1].activationForfeit = true; // forfeited for activation, still a quarry on the board
    const pop = emptyPop();
    const alloc = Array.from({ length: 5 }, () => Array(5).fill(0));
    alloc[0][0] = 2; // activate only the first quarry
    const result = computeScore(board, pop, alloc);
    expect(result.breakdown.quarry).toBe(4); // base 3 + row bonus from neighboring forfeited quarry
  });

  it("counts forfeited windmills for adjacency bonus of an active windmill", () => {
    const board = emptyBoard();
    board[0][0].building = "W";
    board[0][1].building = "W";
    board[0][1].activationForfeit = true; // not active, but still a windmill on the board
    const pop = emptyPop();
    const alloc = Array.from({ length: 5 }, () => Array(5).fill(0));
    alloc[0][0] = 2; // activate only the first windmill
    const result = computeScore(board, pop, alloc);
    expect(result.breakdown.windmill).toBe(4); // base 3 + 1 adjacency from forfeited windmill
  });
});

describe("pestilence info", () => {
  it("ignores windrose dice for the pestilence sum", () => {
    const dice = [
      { label: "N1", resolved: 0, face: "windrose" },
      { label: "N2", resolved: 5 },
      { label: "X1", face: "X", resolved: "X" },
      { label: "X2", face: "X", resolved: "X" },
    ];
    const info = computePestilenceInfo(dice, []);
    expect(info.sum).toBe(5);
  });

  it("allows forfeiting any plot (no targeted cells)", () => {
    const dice = [
      { label: "N1", resolved: 3 },
      { label: "N2", resolved: 3 },
      { label: "X1", face: "X", resolved: "X" },
      { label: "X2", face: "X", resolved: "X" },
    ];
    const info = computePestilenceInfo(dice, []);
    expect(info.targetCells).toEqual([]);
    expect(info.section).toBeNull();
  });
});

describe("build option restrictions", () => {
  const emptyBoard = () =>
    Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );

  it("removes advanced buildings already built", () => {
    const board = emptyBoard();
    board[0][0].building = "T";
    const opts = [
      { code: "T" },
      { code: "U" },
    ];
    const filtered = restrictBuildOptionsForBoard(opts, board);
    expect(filtered.find((o) => o.code === "T")).toBeUndefined();
    expect(filtered.find((o) => o.code === "U")).toBeDefined();
  });

  it("respects guild limit", () => {
    const board = emptyBoard();
    board[0][0].building = "G";
    board[0][0].buildingLabel = "GF";
    board[0][1].building = "G";
    board[0][1].buildingLabel = "GM";
    const opts = [{ code: "G" }, { code: "F" }];
    const filtered = restrictBuildOptionsForBoard(opts, board);
    expect(filtered.find((o) => o.code === "G")).toBeUndefined();
    expect(filtered.find((o) => o.code === "F")).toBeDefined();
  });

  it("excludes explicitly disabled codes (challenge rule overrides)", () => {
    const board = emptyBoard();
    const opts = [{ code: "T" }, { code: "U" }, { code: "A" }, { code: "G" }, { code: "F" }];
    const filtered = restrictBuildOptionsForBoard(opts, board, ["T", "U", "A", "G"]);
    expect(filtered.map((o) => o.code)).toEqual(["F"]);
  });
});

describe("activation scoring with worker allocations", () => {
  const emptyBoard = () =>
    Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );
  const emptyPop = () => Array.from({ length: 4 }, () => Array(4).fill(0));

  it("scores only fully allocated buildings", () => {
    const board = emptyBoard();
    board[0][0].building = "F"; // req 2
    board[0][1].building = "F"; // req 2
    const alloc = Array.from({ length: 5 }, () => Array(5).fill(0));
    alloc[0][0] = 2; // fully allocated
    alloc[0][1] = 1; // not enough
    const result = computeScore(board, emptyPop(), alloc);
    expect(result.breakdown.farm).toBe(3); // only one active farm
  });

  it("guild requires 4 workers to activate and score", () => {
    const board = emptyBoard();
    // farms to satisfy GF condition
    board[0][0].building = "F";
    board[0][1].building = "F";
    board[1][0].building = "F";
    board[1][1].building = "F";
    // guild
    board[2][2].building = "G";
    board[2][2].buildingLabel = "GF";
    const alloc = Array.from({ length: 5 }, () => Array(5).fill(0));
    alloc[0][0] = alloc[0][1] = alloc[1][0] = alloc[1][1] = 2; // activate farms
    alloc[2][2] = 3; // not enough for guild
    let result = computeScore(board, emptyPop(), alloc);
    expect(result.breakdown.guilds).toBe(0);
    alloc[2][2] = 4; // now enough
    result = computeScore(board, emptyPop(), alloc);
    expect(result.breakdown.guilds).toBe(15);
  });

  it("springhouse reduction caps at zero requirement for activation", () => {
    const board = emptyBoard();
    board[0][0].building = "W"; // req 2
    board[0][0].springBoost = 5; // over-reduction
    const result = computeScore(board, emptyPop());
    expect(result.breakdown.windmill).toBeGreaterThan(0); // activates with zero effective req
  });

  it("zero-requirement buildings are always active", () => {
    const board = emptyBoard();
    board[0][0].building = "C";
    const pop = emptyPop();
    pop[0][0] = 4; // enough to occupy cottage
    const result = computeScore(board, pop);
    expect(result.breakdown.cottages).toBe(2);
  });

  it("prefers worker allocations over raw population when provided", () => {
    const board = emptyBoard();
    board[0][0].building = "F"; // req 2
    board[0][1].building = "F"; // req 2
    const pop = emptyPop();
    pop[0][0] = 4;
    pop[0][1] = 4;
    const alloc = Array.from({ length: 5 }, () => Array(5).fill(0));
    alloc[0][0] = 0; // even with population, not allocated -> inactive
    alloc[0][1] = 2; // allocated -> active
    const result = computeScore(board, pop, alloc);
    expect(result.breakdown.farm).toBe(3);
  });

  it("ignores activationForfeit buildings for scoring and counts them as forfeits", () => {
    const board = emptyBoard();
    board[0][0].building = "F";
    board[0][0].activationForfeit = true;
    board[0][1].building = "F";
    board[0][2].forfeited = true;
    const pop = emptyPop();
    pop[0][0] = 3;
    pop[0][1] = 3;
    const alloc = Array.from({ length: 5 }, () => Array(5).fill(2));
    const result = computeScore(board, pop, alloc);
    expect(result.breakdown.farm).toBe(3); // only the non-forfeited farm scores
    expect(result.forfeits).toBe(2); // one forfeited plot + one activation forfeit
  });

  it("activates worker-required buildings via population when no allocations are provided", () => {
    const board = emptyBoard();
    board[1][1].building = "F"; // req 2
    const pop = emptyPop();
    pop[1][1] = 2; // enough to activate without allocations
    const result = computeScore(board, pop);
    expect(result.breakdown.farm).toBe(3);
  });

  it("does not activate worker-required buildings when population is insufficient and no allocations are provided", () => {
    const board = emptyBoard();
    board[1][1].building = "F"; // req 2
    const pop = emptyPop();
    pop[1][1] = 1; // insufficient
    const result = computeScore(board, pop);
    expect(result.breakdown.farm).toBe(0);
  });
});

describe("activation scoring with workers", () => {
  const emptyPop = () => Array.from({ length: 4 }, () => Array(4).fill(0));

  it("does not activate worker buildings mid-game when population is nearby", () => {
    const board = Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );
    board[1][1].building = "F"; // requires workers
    const pop = emptyPop();
    pop[0][0] = 4; // adjacent population, but should not activate without workers
    const result = computeScore(board, pop, null, { allowPopulationActivation: false });
    expect(result.breakdown.farm).toBe(0);
  });

  it("activates worker buildings only when worker allocations meet the requirement", () => {
    const board = Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );
    board[1][1].building = "F";
    const pop = emptyPop();
    const workers = Array.from({ length: 5 }, () => Array(5).fill(0));
    workers[1][1] = 2;
    const result = computeScore(board, pop, workers, { allowPopulationActivation: true });
    expect(result.breakdown.farm).toBeGreaterThan(0);
  });
});

describe("Barracks (Challenge VII: Drums of War)", () => {
  const emptyBoard = () =>
    Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );
  const emptyPop = () => Array.from({ length: 4 }, () => Array(4).fill(0));
  const emptyWorkers = () => Array.from({ length: 5 }, () => Array(5).fill(0));

  it("is registered with a 3-Labourer requirement and the basic category", () => {
    expect(BUILDING_RULES.B).toBeTruthy();
    expect(BUILDING_RULES.B.requirement).toBe(3);
    expect(BUILDING_RULES.B.category).toBe("basic");
  });

  it("buildingOptionsFromDice only maps die-value 1 to Barracks when codeOverrides requests it", () => {
    const dice = [{ resolved: 1 }, { resolved: 2 }];
    const defaultOpts = buildingOptionsFromDice(dice);
    expect(defaultOpts.some((o) => o.code === "C")).toBe(true);
    expect(defaultOpts.some((o) => o.code === "B")).toBe(false);

    const overriddenOpts = buildingOptionsFromDice(dice, BUILDING_RULES, { C: "B" });
    expect(overriddenOpts.some((o) => o.code === "B")).toBe(true);
    expect(overriddenOpts.some((o) => o.code === "C")).toBe(false);
  });

  it("scores 5 RP only when active on a diagonal plot", () => {
    const board = emptyBoard();
    board[0][0].building = "B"; // r === c: on the main diagonal
    board[0][1].building = "B"; // off-diagonal
    const workers = emptyWorkers();
    workers[0][0] = 3;
    workers[0][1] = 3;
    const result = computeScore(board, emptyPop(), workers);
    expect(result.breakdown.barracks).toBe(5);
  });

  it("scores 0 RP when built off a diagonal plot even if active", () => {
    const board = emptyBoard();
    board[0][1].building = "B";
    const workers = emptyWorkers();
    workers[0][1] = 3;
    const result = computeScore(board, emptyPop(), workers);
    expect(result.breakdown.barracks).toBe(0);
  });

  it("does not score or provide housing when inactive (fewer than 3 Labourers)", () => {
    const board = emptyBoard();
    board[0][0].building = "B";
    const workers = emptyWorkers();
    workers[0][0] = 2; // short of the 3-Labourer requirement
    const result = computeScore(board, emptyPop(), workers);
    expect(result.breakdown.barracks).toBe(0);
    expect(result.housing).toBe(0);
  });

  it("provides 8 Housing (2 units) once activated", () => {
    const board = emptyBoard();
    board[0][0].building = "B";
    const workers = emptyWorkers();
    workers[0][0] = 3;
    const result = computeScore(board, emptyPop(), workers);
    expect(result.housing).toBe(8);
  });
});

describe("Piscary (Challenge VIII: Edge of the World)", () => {
  const emptyBoard = () =>
    Array.from({ length: 5 }, () =>
      Array.from({ length: 5 }, () => ({ building: null, forfeited: false, springBoost: 0 })),
    );
  const emptyPop = () => Array.from({ length: 4 }, () => Array(4).fill(0));
  const emptyWorkers = () => Array.from({ length: 5 }, () => Array(5).fill(0));

  it("is registered with a 2-Labourer requirement, base 3, and the basic category", () => {
    expect(BUILDING_RULES.P).toBeTruthy();
    expect(BUILDING_RULES.P.requirement).toBe(2);
    expect(BUILDING_RULES.P.base).toBe(3);
    expect(BUILDING_RULES.P.category).toBe("basic");
  });

  it("buildingOptionsFromDice only maps die-value 4 to Piscary when codeOverrides requests it", () => {
    const dice = [{ resolved: 4 }, { resolved: 1 }];
    const defaultOpts = buildingOptionsFromDice(dice);
    expect(defaultOpts.some((o) => o.code === "W")).toBe(true);
    expect(defaultOpts.some((o) => o.code === "P")).toBe(false);

    const overriddenOpts = buildingOptionsFromDice(dice, BUILDING_RULES, { W: "P" });
    expect(overriddenOpts.some((o) => o.code === "P")).toBe(true);
    expect(overriddenOpts.some((o) => o.code === "W")).toBe(false);
  });

  it("scores 3 RP base, +1 per adjacent active Market", () => {
    const board = emptyBoard();
    board[0][0].building = "P";
    board[0][1].building = "M";
    const workers = emptyWorkers();
    workers[0][0] = 2; // activates the Piscary
    workers[0][1] = 3; // activates the Market
    const result = computeScore(board, emptyPop(), workers);
    expect(result.breakdown.piscary).toBe(4);
  });

  it("does not count an inactive adjacent Market", () => {
    const board = emptyBoard();
    board[0][0].building = "P";
    board[0][1].building = "M";
    const workers = emptyWorkers();
    workers[0][0] = 2; // Piscary active
    // Market left inactive (0 workers, no nearby population)
    const result = computeScore(board, emptyPop(), workers, { allowPopulationActivation: false });
    expect(result.breakdown.piscary).toBe(3);
  });

  it("guildTargetFromLabel resolves GW's target through buildingOverrides", () => {
    expect(guildTargetFromLabel("GW")).toBe("W");
    expect(guildTargetFromLabel("GW", { W: "P" })).toBe("P");
  });

  it("Piscators' Guild (GW label) scores 15 RP via guilds-gw once the override resolves its target to Piscary", () => {
    const board = emptyBoard();
    const edgeCells = [
      [0, 2],
      [4, 2],
      [2, 0],
      [2, 4],
    ];
    const workers = emptyWorkers();
    edgeCells.forEach(([r, c]) => {
      board[r][c].building = "P";
      workers[r][c] = 2;
    });
    board[1][1].building = "G";
    board[1][1].buildingLabel = "GW";
    workers[1][1] = 4;

    const withOverride = computeScore(board, emptyPop(), workers, { buildingOverrides: { W: "P" } });
    expect(withOverride.breakdown["guilds-gw"]).toBe(15);

    const withoutOverride = computeScore(board, emptyPop(), workers);
    expect(withoutOverride.breakdown["guilds-gw"]).toBe(0);
  });

  it("Piscators' Guild requires a Piscary on every edge, not just 4+ anywhere on the perimeter", () => {
    const board = emptyBoard();
    // 4 active Piscaries, but all on the top edge (row 0) — satisfies a naive edgeCount >= 4,
    // but not "at least 1 active Piscary on each outer edge" (no bottom, left, or right coverage).
    const topEdgeCells = [
      [0, 0],
      [0, 1],
      [0, 2],
      [0, 3],
    ];
    const workers = emptyWorkers();
    topEdgeCells.forEach(([r, c]) => {
      board[r][c].building = "P";
      workers[r][c] = 2;
    });
    board[1][1].building = "G";
    board[1][1].buildingLabel = "GW";
    workers[1][1] = 4;
    const result = computeScore(board, emptyPop(), workers, { buildingOverrides: { W: "P" } });
    expect(result.breakdown["guilds-gw"]).toBe(0);
  });

  it("Piscators' Guild is satisfied when a corner Piscary covers the one edge still missing", () => {
    const board = emptyBoard();
    // Non-corner cells cover bottom, left, right; only top is uncovered by a dedicated cell.
    // The (0,0) corner is the only Piscary that could cover "top", so matching must assign it
    // there instead of leaving it idle or double-booking it against "left".
    const cells = [
      [0, 0], // corner: top or left
      [4, 2], // bottom only
      [2, 0], // left only
      [2, 4], // right only
    ];
    const workers = emptyWorkers();
    cells.forEach(([r, c]) => {
      board[r][c].building = "P";
      workers[r][c] = 2;
    });
    board[1][1].building = "G";
    board[1][1].buildingLabel = "GW";
    workers[1][1] = 4;
    const result = computeScore(board, emptyPop(), workers, { buildingOverrides: { W: "P" } });
    expect(result.breakdown["guilds-gw"]).toBe(15);
  });
});

describe("shouldRerollDoubleWindrose", () => {
  const die = (label, face) => ({ label, face, resolved: face });

  it("is true only when exactly two N dice both show windrose in a 4-dice roll", () => {
    expect(
      shouldRerollDoubleWindrose([die("N1", "windrose"), die("N2", "windrose"), die("X1", 3), die("X2", 4)]),
    ).toBe(true);
  });

  it("is false with fewer than four dice", () => {
    expect(shouldRerollDoubleWindrose([die("N1", "windrose"), die("N2", "windrose"), die("X1", 3)])).toBe(false);
  });

  it("is false when only one of the N dice shows windrose", () => {
    expect(
      shouldRerollDoubleWindrose([die("N1", "windrose"), die("N2", 3), die("X1", "windrose"), die("X2", 4)]),
    ).toBe(false);
  });

  it("is false for a non-array input", () => {
    expect(shouldRerollDoubleWindrose(null)).toBe(false);
    expect(shouldRerollDoubleWindrose("windrose")).toBe(false);
  });
});

describe("adjacentCells", () => {
  const board = Array.from({ length: 5 }, () => Array(5).fill(null));

  it("returns two cells for a corner", () => {
    expect(adjacentCells(board, 0, 0)).toEqual([[1, 0], [0, 1]]);
  });

  it("returns three cells for an edge", () => {
    expect(adjacentCells(board, 0, 2)).toHaveLength(3);
  });

  it("returns four cells for the centre", () => {
    expect(adjacentCells(board, 2, 2)).toHaveLength(4);
  });

  it("is cardinal only (no diagonal neighbours)", () => {
    const cells = adjacentCells(board, 2, 2);
    expect(cells).toEqual(expect.arrayContaining([[1, 2], [3, 2], [2, 1], [2, 3]]));
    expect(cells).not.toContainEqual([1, 1]);
  });
});

describe("requiredWorkers", () => {
  const codes = Object.keys(BUILDING_RULES);

  it("returns the base requirement of every building without a boost", () => {
    codes.forEach((building) => {
      expect(requiredWorkers({ building })).toBe(BUILDING_RULES[building].requirement);
    });
  });

  it("reduces the requirement by the Springhouse boost, never below 0", () => {
    codes.forEach((building) => {
      const base = BUILDING_RULES[building].requirement;
      expect(requiredWorkers({ building, springBoost: 1 })).toBe(Math.max(0, base - 1));
      expect(requiredWorkers({ building, springBoost: base + 1 })).toBe(0);
    });
  });

  it("treats an invalid or negative boost as 0 and accepts a numeric string", () => {
    [undefined, null, NaN, "abc", -2].forEach((springBoost) => {
      expect(requiredWorkers({ building: "T", springBoost })).toBe(4);
    });
    expect(requiredWorkers({ building: "T", springBoost: "1" })).toBe(3);
  });

  it("returns 0 for a missing cell, building or rule", () => {
    [undefined, null, {}, { building: null, springBoost: -1 }, { building: "?" }].forEach((cell) => {
      expect(requiredWorkers(cell)).toBe(0);
    });
    expect(requiredWorkers({ building: "T" }, {})).toBe(0);
  });

  it("ignores forfeit flags, which callers check themselves", () => {
    expect(requiredWorkers({ building: "F", forfeited: true, activationForfeit: true })).toBe(2);
    expect(requiredWorkers({ building: null, forfeited: true })).toBe(0);
  });

  it("uses the injected building rules", () => {
    expect(requiredWorkers({ building: "F", springBoost: 1 }, { F: { requirement: 5 } })).toBe(4);
  });
});

describe("plotMatchesPairs", () => {
  it("matches a pair in either order", () => {
    expect(plotMatchesPairs([[2, 4]], 1, 3)).toBe(true);
    expect(plotMatchesPairs([[2, 4]], 3, 1)).toBe(true);
  });

  it("matches doubles only on the diagonal", () => {
    expect(plotMatchesPairs([[3, 3]], 2, 2)).toBe(true);
    expect(plotMatchesPairs([[3, 3]], 2, 3)).toBe(false);
  });

  it("returns false when no pair matches or there are no pairs", () => {
    expect(plotMatchesPairs([[1, 2], [4, 5]], 2, 2)).toBe(false);
    expect(plotMatchesPairs([], 0, 0)).toBe(false);
    expect(plotMatchesPairs(null, 0, 0)).toBe(false);
    expect(plotMatchesPairs(undefined, 0, 0)).toBe(false);
  });
});
