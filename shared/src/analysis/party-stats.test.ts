import { describe, it, expect } from "vitest";
import {
  baseStatsTotal,
  classifyPokemonTypeMatchups,
  classifyTypeMultipliers,
  collectPartyResistanceTypes,
  collectPartyWeaknessTypes,
  computeNumericStats,
  type PokemonTypeMatchups,
  type TypeChart,
} from "./party-stats";

const IMMUNE = 0;
const NEUTRAL = 1;
const QUARTER = 0.25;
const HALF = 0.5;
const DOUBLE = 2;
const QUADRUPLE = 4;
/** フィルターで抜群の倍率に掛かる補正 */
const FILTER_MODIFIER = 0.75;
const SLIGHTLY_ABOVE_NEUTRAL = 1.25;
const SLIGHTLY_BELOW_NEUTRAL = 0.75;

/**
 * 分類のしかたを確かめるための、一部のタイプだけの相性表。載っていない組み合わせは等倍。
 * 値はタイプ相性の仕様どおり。
 */
const PARTIAL_CHART: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  Fire: { Grass: DOUBLE, Bug: DOUBLE, Fire: HALF, Water: HALF, Rock: HALF },
  Water: { Fire: DOUBLE, Ground: DOUBLE, Rock: DOUBLE, Water: HALF, Grass: HALF },
  Grass: { Water: DOUBLE, Ground: DOUBLE, Fire: HALF, Flying: HALF, Bug: HALF, Grass: HALF },
  Electric: { Water: DOUBLE, Flying: DOUBLE, Electric: HALF, Grass: HALF, Ground: IMMUNE },
  Ground: { Fire: DOUBLE, Electric: DOUBLE, Rock: DOUBLE, Grass: HALF, Bug: HALF, Flying: IMMUNE },
  Rock: { Fire: DOUBLE, Flying: DOUBLE, Bug: DOUBLE, Ground: HALF },
  Normal: { Rock: HALF },
};

const typeChart: TypeChart = {
  attackTypes: Object.keys(PARTIAL_CHART),
  effectiveness: (attackType, defenderTypes) =>
    defenderTypes.reduce((product, defender) => product * (PARTIAL_CHART[attackType]?.[defender] ?? NEUTRAL), NEUTRAL),
};

describe("classifyPokemonTypeMatchups", () => {
  it("ほのお/ひこうは、いわが 4 倍・みずとでんきが 2 倍の弱点、くさが 1/4・ほのおが半減、じめんが無効になる", () => {
    const result = classifyPokemonTypeMatchups(["Fire", "Flying"], typeChart);

    expect(result.weaknesses).toEqual([
      { type: "Water", multiplier: DOUBLE },
      { type: "Electric", multiplier: DOUBLE },
      { type: "Rock", multiplier: QUADRUPLE },
    ]);
    expect(result.resistances).toEqual([
      { type: "Fire", multiplier: HALF },
      { type: "Grass", multiplier: QUARTER },
    ]);
    expect(result.immunities).toEqual(["Ground"]);
  });

  it("等倍の攻撃タイプは、弱点・耐性・無効のどれにも入れない", () => {
    const result = classifyPokemonTypeMatchups(["Electric"], typeChart);
    const classified = [
      ...result.weaknesses.map((w) => w.type),
      ...result.resistances.map((r) => r.type),
      ...result.immunities,
    ];

    expect(classified).not.toContain("Normal");
    expect(classified).not.toContain("Fire");
  });

  it("ふゆうを渡すと、じめんが弱点から無効に移る", () => {
    const withoutAbility = classifyPokemonTypeMatchups(["Electric"], typeChart);
    const withLevitate = classifyPokemonTypeMatchups(["Electric"], typeChart, { ability: "Levitate" });

    expect(withoutAbility.weaknesses.map((w) => w.type)).toContain("Ground");
    expect(withoutAbility.immunities).not.toContain("Ground");
    expect(withLevitate.weaknesses.map((w) => w.type)).not.toContain("Ground");
    expect(withLevitate.immunities).toContain("Ground");
  });

  it("フィルターを渡すと、抜群の倍率に 0.75 を掛けたうえで弱点のしきい値で分類する", () => {
    const result = classifyPokemonTypeMatchups(["Fire", "Flying"], typeChart, { ability: "Filter" });

    expect(result.weaknesses).toEqual([
      { type: "Rock", multiplier: QUADRUPLE * FILTER_MODIFIER },
    ]);
  });
});

describe("classifyTypeMultipliers", () => {
  it("等倍を境に、1 倍より大きいタイプを弱点、1 倍より小さいタイプを耐性、0 倍のタイプを無効に分ける", () => {
    const result = classifyTypeMultipliers([
      { type: "Rock", multiplier: QUADRUPLE },
      { type: "Fire", multiplier: SLIGHTLY_ABOVE_NEUTRAL },
      { type: "Normal", multiplier: NEUTRAL },
      { type: "Water", multiplier: SLIGHTLY_BELOW_NEUTRAL },
      { type: "Grass", multiplier: QUARTER },
      { type: "Ground", multiplier: IMMUNE },
    ]);

    expect(result).toEqual({
      weaknesses: [
        { type: "Rock", multiplier: QUADRUPLE },
        { type: "Fire", multiplier: SLIGHTLY_ABOVE_NEUTRAL },
      ],
      resistances: [
        { type: "Water", multiplier: SLIGHTLY_BELOW_NEUTRAL },
        { type: "Grass", multiplier: QUARTER },
      ],
      immunities: ["Ground"],
    });
  });

  it("倍率が 1 つもなければ、どの分類も空になる", () => {
    expect(classifyTypeMultipliers([])).toEqual({ weaknesses: [], resistances: [], immunities: [] });
  });
});

const FIRE_FLYING_MATCHUPS: PokemonTypeMatchups = {
  weaknesses: [
    { type: "Rock", multiplier: QUADRUPLE },
    { type: "Water", multiplier: DOUBLE },
  ],
  resistances: [
    { type: "Grass", multiplier: QUARTER },
    { type: "Fire", multiplier: HALF },
  ],
  immunities: ["Ground"],
};
const GRASS_MATCHUPS: PokemonTypeMatchups = {
  weaknesses: [{ type: "Fire", multiplier: DOUBLE }],
  resistances: [
    { type: "Grass", multiplier: HALF },
    { type: "Water", multiplier: HALF },
  ],
  immunities: [],
};

describe("collectPartyWeaknessTypes", () => {
  it("メンバーのどれか 1 匹でも弱点にするタイプを、重ねずに集める", () => {
    const set = collectPartyWeaknessTypes([FIRE_FLYING_MATCHUPS, GRASS_MATCHUPS, GRASS_MATCHUPS]);

    expect([...set].sort()).toEqual(["Fire", "Rock", "Water"]);
  });
});

describe("collectPartyResistanceTypes", () => {
  it("メンバーのどれか 1 匹でも耐性を持つか無効にするタイプを、重ねずに集める", () => {
    const set = collectPartyResistanceTypes([FIRE_FLYING_MATCHUPS, GRASS_MATCHUPS]);

    expect([...set].sort()).toEqual(["Fire", "Grass", "Ground", "Water"]);
  });
});

describe("computeNumericStats", () => {
  it("奇数長の中央値は中央要素、偶数長は 2 要素の平均", () => {
    expect(computeNumericStats([1, 2, 3])).toEqual({
      min: 1,
      max: 3,
      mean: 2,
      median: 2,
    });
    expect(computeNumericStats([1, 2, 3, 4])).toEqual({
      min: 1,
      max: 4,
      mean: 2.5,
      median: 2.5,
    });
  });

  it("空配列は全て 0", () => {
    expect(computeNumericStats([])).toEqual({
      min: 0,
      max: 0,
      mean: 0,
      median: 0,
    });
  });

  it("未ソートでも結果は同じ", () => {
    const unsorted = computeNumericStats([5, 1, 4, 2, 3]);
    expect(unsorted).toEqual({ min: 1, max: 5, mean: 3, median: 3 });
  });
});

describe("baseStatsTotal", () => {
  it("6 ステータスの合計を返す", () => {
    const EXPECTED = 600;
    expect(
      baseStatsTotal({ hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100 }),
    ).toBe(EXPECTED);
  });
});
