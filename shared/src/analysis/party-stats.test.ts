import { describe, it, expect } from "vitest";
import {
  baseStatsTotal,
  classifyTypeMultipliers,
  collectPartyResistanceTypes,
  collectPartyWeaknessTypes,
  computeNumericStats,
  type PokemonTypeMatchups,
} from "./party-stats";

const IMMUNE = 0;
const NEUTRAL = 1;
const QUARTER = 0.25;
const HALF = 0.5;
const DOUBLE = 2;
const QUADRUPLE = 4;
const SLIGHTLY_ABOVE_NEUTRAL = 1.25;
const SLIGHTLY_BELOW_NEUTRAL = 0.75;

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
