import { describe, expect, it, vi } from "vitest";
import type { PokemonId } from "@nonz250/pokemon-damage-calculator";
import {
  defensiveMatchups,
  describeDefensiveMatchups,
  matchAbilities,
  maxDefensiveTypeMultiplier,
  roundMultiplier,
} from "./defensive-matchups";

const IMMUNE = 0;
const HALF = 0.5;
const NEUTRAL = 1;
const DOUBLE = 2;
const QUADRUPLE = 4;
/** ハードロックとフィルターが抜群の倍率に掛ける補正 */
const SOLID_ROCK_MODIFIER = 0.75;
const DRY_SKIN_FIRE_MODIFIER = 1.25;
/** フェアリーオーラがフェアリー技の威力に掛ける補正 */
const FAIRY_AURA_MODIFIER = 5448 / 4096;
const ROUNDED_FAIRY_AURA_MODIFIER = 1.33;

function weaknessesOf(pokemonId: PokemonId, ability?: string): Record<string, number> {
  const { weaknesses } = defensiveMatchups(pokemonId, ability);
  return Object.fromEntries(weaknesses.map(({ type, multiplier }) => [type, multiplier]));
}

describe("roundMultiplier", () => {
  it("フェアリーオーラの補正を、小数第 3 位までに丸める", () => {
    expect(roundMultiplier(FAIRY_AURA_MODIFIER)).toBe(ROUNDED_FAIRY_AURA_MODIFIER);
  });

  it.each([0, 0.125, 0.25, 0.5, 1, 1.25, 1.5, 2, 3, 4, 8])("小数第 3 位までで表せる %s 倍は変えない", (multiplier) => {
    expect(roundMultiplier(multiplier)).toBe(multiplier);
  });
});

describe("defensiveMatchups", () => {
  it("かんそうはだのドクロッグは、みずを無効にし、ほのおが 1.25 倍の弱点になる", () => {
    const { ability, immunities } = defensiveMatchups("Toxicroak", "かんそうはだ");

    expect(ability).toEqual({ name: "Dry Skin", nameJa: "かんそうはだ" });
    expect(immunities).toEqual(["Water"]);
    expect(weaknessesOf("Toxicroak", "かんそうはだ").Fire).toBe(DRY_SKIN_FIRE_MODIFIER);
  });

  it("フィルターのメガボスゴドラは、2 倍のじめんが 1.5 倍になっても弱点に残る", () => {
    expect(weaknessesOf("Mega-Aggron")).toEqual({
      Fire: DOUBLE * SOLID_ROCK_MODIFIER,
      Fighting: DOUBLE * SOLID_ROCK_MODIFIER,
      Ground: DOUBLE * SOLID_ROCK_MODIFIER,
    });
  });

  it("ハードロックのバクーダは、みずが 3 倍、じめんが 1.5 倍の弱点になる", () => {
    expect(weaknessesOf("Camerupt", "ハードロック")).toEqual({
      Water: QUADRUPLE * SOLID_ROCK_MODIFIER,
      Ground: DOUBLE * SOLID_ROCK_MODIFIER,
    });
  });

  it("あついしぼうのメガフシギバナは、ほのおとこおりが等倍になり、どの分類にも入らない", () => {
    const { ability, weaknesses, resistances, immunities } = defensiveMatchups("Mega-Venusaur", undefined);
    const classified = [...weaknesses, ...resistances].map(({ type }) => type).concat(immunities);

    expect(ability?.nameJa).toBe("あついしぼう");
    expect(classified).not.toContain("Fire");
    expect(classified).not.toContain("Ice");
  });

  it("マルチスケイルのカイリューは、使った特性を返し、倍率はタイプ相性だけのときと同じになる", () => {
    const { ability, ...multiscale } = defensiveMatchups("Dragonite", "マルチスケイル");
    const { ability: withoutAbility, ...typeOnly } = defensiveMatchups("Dragonite", undefined);

    expect(ability).toEqual({ name: "Multiscale", nameJa: "マルチスケイル" });
    expect(withoutAbility).toBeNull();
    expect(multiscale).toEqual(typeOnly);
    expect(weaknessesOf("Dragonite", "マルチスケイル").Ice).toBe(QUADRUPLE);
  });

  it("フェアリーオーラのメガフラエッテは、等倍のフェアリーが補正の分だけ弱点になり、倍率を丸めて返す", () => {
    expect(defensiveMatchups("Mega-Floette", undefined).ability?.nameJa).toBe("フェアリーオーラ");
    expect(weaknessesOf("Mega-Floette")).toEqual({
      Poison: DOUBLE,
      Steel: DOUBLE,
      Fairy: ROUNDED_FAIRY_AURA_MODIFIER,
    });
  });

  it("ポケモンが持てない特性も、指定どおりに反映する", () => {
    const { ability, immunities } = defensiveMatchups("Snorlax", "ふゆう");

    expect(ability?.nameJa).toBe("ふゆう");
    expect(immunities).toEqual(["Ground", "Ghost"]);
  });

  it("あついしぼうのカビゴンは、ほのおとこおりが半減になる", () => {
    expect(defensiveMatchups("Snorlax", "あついしぼう").resistances).toEqual([
      { type: "Fire", multiplier: HALF },
      { type: "Ice", multiplier: HALF },
    ]);
  });
});

describe("maxDefensiveTypeMultiplier", () => {
  it("フェアリーオーラのメガフラエッテが受けるフェアリーは、丸めた倍率を返す", () => {
    expect(maxDefensiveTypeMultiplier(["Fairy"], "Mega-Floette", "Fairy-Aura")).toBe(
      ROUNDED_FAIRY_AURA_MODIFIER,
    );
  });

  it.each([[["Water", "Ground"]], [["Ground", "Water"]]] as const)(
    "攻撃側のタイプが %s の順でも、バクーダが受ける大きいほうの 4 倍を返す",
    (attackerTypes) => {
      expect(maxDefensiveTypeMultiplier(attackerTypes, "Camerupt", undefined)).toBe(QUADRUPLE);
    },
  );

  it("攻撃側のタイプが 1 つで、防御側の特性が無効にするなら 0 倍を返す", () => {
    expect(maxDefensiveTypeMultiplier(["Ground"], "Wash-Rotom", "Levitate")).toBe(IMMUNE);
  });

  it("防御側の特性が片方のタイプだけを無効にするなら、残りのタイプの倍率を返す", () => {
    expect(maxDefensiveTypeMultiplier(["Dragon", "Ground"], "Wash-Rotom", "Levitate")).toBe(NEUTRAL);
  });

  it("ハードロックのバクーダが受けるみずは、4 倍に 0.75 を掛けた 3 倍を返す", () => {
    expect(maxDefensiveTypeMultiplier(["Water"], "Camerupt", "Solid-Rock")).toBe(
      QUADRUPLE * SOLID_ROCK_MODIFIER,
    );
  });

  it("防御側の特性を渡さなければ、特性が 1 つのポケモンでもタイプ相性だけの倍率を返す", () => {
    expect(maxDefensiveTypeMultiplier(["Ground"], "Wash-Rotom", undefined)).toBe(DOUBLE);
  });
});

describe("matchAbilities", () => {
  it("条件は丸める前の倍率で判定し、返す倍率だけを丸める", () => {
    const matches = vi.fn((multiplier: number) => multiplier >= FAIRY_AURA_MODIFIER);

    expect(matchAbilities("Mega-Floette", [{ name: "fairy", attackType: "Fairy", matches }])).toEqual([
      { name: "Fairy Aura", nameJa: "フェアリーオーラ", multipliers: { fairy: ROUNDED_FAIRY_AURA_MODIFIER } },
    ]);
    expect(matches.mock.calls).toEqual([[FAIRY_AURA_MODIFIER]]);
  });

  const isDoubleOrMore = (multiplier: number): boolean => multiplier >= DOUBLE;
  const isHalfOrLess = (multiplier: number): boolean => multiplier <= HALF;

  it("条件に合う特性だけを、ポケモンの特性の並びで返す", () => {
    expect(
      matchAbilities("Camerupt", [
        { name: "ground", attackType: "Ground", matches: isDoubleOrMore },
      ]),
    ).toEqual([
      { name: "Magma Armor", nameJa: "マグマのよろい", multipliers: { ground: DOUBLE } },
      { name: "Anger Point", nameJa: "いかりのつぼ", multipliers: { ground: DOUBLE } },
    ]);
  });

  it("条件が 2 つなら、両方に合う特性だけを、条件ごとの倍率を付けて返す", () => {
    expect(
      matchAbilities("Camerupt", [
        { name: "water", attackType: "Water", matches: isDoubleOrMore },
        { name: "ground", attackType: "Ground", matches: (multiplier) => multiplier < DOUBLE },
      ]),
    ).toEqual([
      {
        name: "Solid Rock",
        nameJa: "ハードロック",
        multipliers: {
          water: QUADRUPLE * SOLID_ROCK_MODIFIER,
          ground: DOUBLE * SOLID_ROCK_MODIFIER,
        },
      },
    ]);
  });

  it("2 つの条件を別々の特性でしか満たせないなら、空の配列を返す", () => {
    const resistsIce = { name: "ice", attackType: "Ice", matches: isHalfOrLess } as const;
    const weakToFire = { name: "fire", attackType: "Fire", matches: isDoubleOrMore } as const;

    expect(matchAbilities("Mamoswine", [resistsIce])).not.toEqual([]);
    expect(matchAbilities("Mamoswine", [weakToFire])).not.toEqual([]);
    expect(matchAbilities("Mamoswine", [resistsIce, weakToFire])).toEqual([]);
  });

  it("どの特性でも条件に合わないなら、空の配列を返す", () => {
    expect(
      matchAbilities("Wash-Rotom", [
        { name: "ground", attackType: "Ground", matches: isDoubleOrMore },
      ]),
    ).toEqual([]);
  });
});

describe("describeDefensiveMatchups", () => {
  it("フェアリーオーラの補正を、受けるフェアリーの倍率に含めることを書く", () => {
    expect(describeDefensiveMatchups("ability")).toContain(
      "フェアリーオーラは場の全員のフェアリー技を強めるので、この特性のポケモンが受けるフェアリーの倍率にも含める。",
    );
  });
});
