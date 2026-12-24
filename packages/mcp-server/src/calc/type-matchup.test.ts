import { describe, expect, it } from "vitest";
import { TYPELESS } from "@nonz250/pokemon-damage-calculator";
import { maxTypeMultiplier, typeChart, typeEffectiveness } from "./type-matchup";

const IMMUNE = 0;
const QUARTER = 0.25;
const HALF = 0.5;
const NEUTRAL = 1;
const SUPER_EFFECTIVE = 2;
const DOUBLE_SUPER_EFFECTIVE = 4;

describe("typeEffectiveness", () => {
  it.each([
    ["Fire", ["Grass"], SUPER_EFFECTIVE],
    ["Fire", ["Water"], HALF],
    ["Fire", ["Normal"], NEUTRAL],
    ["Electric", ["Ground"], IMMUNE],
    ["Normal", ["Ghost"], IMMUNE],
    ["Dragon", ["Fairy"], IMMUNE],
  ] as const)("%s の技は %s に %s 倍", (attack, defenders, expected) => {
    expect(typeEffectiveness(attack, defenders)).toBe(expected);
  });

  it.each([
    ["Fire", ["Grass", "Bug"], DOUBLE_SUPER_EFFECTIVE],
    ["Water", ["Fire", "Ground"], DOUBLE_SUPER_EFFECTIVE],
    ["Fire", ["Water", "Dragon"], QUARTER],
    ["Ground", ["Flying", "Steel"], IMMUNE],
    ["Ice", ["Water", "Ground"], NEUTRAL],
  ] as const)("%s の技は複合タイプ %s に 2 つの倍率を掛けた %s 倍", (attack, defenders, expected) => {
    expect(typeEffectiveness(attack, defenders)).toBe(expected);
  });
});

describe("タイプのない技", () => {
  it.each([["Ghost"], ["Fairy", "Steel"]] as const)("%s %s にも等倍", (...defenders) => {
    expect(typeEffectiveness(TYPELESS, defenders)).toBe(NEUTRAL);
  });
});

describe("maxTypeMultiplier", () => {
  it("攻撃側のタイプのうち、いちばん高い倍率を返す", () => {
    expect(maxTypeMultiplier(["Water", "Ground"], ["Fire", "Steel"])).toBe(
      DOUBLE_SUPER_EFFECTIVE,
    );
  });
});

describe("typeChart", () => {
  it("shared に渡す表も、同じ倍率を返す", () => {
    expect(typeChart.effectiveness("Fire", ["Grass", "Bug"])).toBe(DOUBLE_SUPER_EFFECTIVE);
  });

  it.each(["fire", "ほのお", "Stellar", ""])("知らないタイプ名 %j は、等倍にせずエラーにする", (name) => {
    expect(() => typeChart.effectiveness(name, ["Grass"])).toThrow(`Unknown type: ${name}`);
    expect(() => typeChart.effectiveness("Fire", [name])).toThrow(`Unknown type: ${name}`);
  });
});
