import {
  calculateTypeEffectiveness,
  createBuild,
  pokemon,
  TYPELESS,
} from "@nonz250/pokemon-damage-calculator";
import type {
  AbilityId,
  BattlePokemon,
  MoveId,
  PokemonId,
  TypeId,
} from "@nonz250/pokemon-damage-calculator";
import { describe, expect, it } from "vitest";
import { championsAbilities, championsMoves, championsPokemon, championsTypes } from "../data-store";
import { createOffensiveMatchups, multiplierAgainst } from "./offensive-matchups";
import type { OffensiveMatchups } from "./offensive-matchups";
import { typeEffectiveness } from "./type-matchup";

const NO_EFFECT = 0;
const NEUTRAL = 1;
const DOUBLE = 2;
const QUADRUPLE = 4;
const DUAL_TYPE_COUNT = 2;
const NO_STAT_POINTS = { h: 0, a: 0, b: 0, c: 0, d: 0, s: 0 };

const attackingMoves = championsMoves.filter(({ category }) => category !== "Status");
const attackingMoveIds = attackingMoves.map(({ id }) => id);

const realDualTypes = [
  ...new Map(
    championsPokemon
      .filter(({ types }) => types.length === DUAL_TYPE_COUNT)
      .map(({ types }) => [[...types].sort().join(), types]),
  ).values(),
];

function matchupsOf(
  pokemonId: PokemonId,
  abilityId: AbilityId | undefined,
  moveId: MoveId,
): OffensiveMatchups {
  const [matchups] = createOffensiveMatchups()(pokemonId, abilityId, [moveId]);
  return matchups;
}

function battlePokemon(pokemonId: PokemonId, abilityId: AbilityId): BattlePokemon {
  const real = pokemon(
    createBuild({ pokemonId, abilityId, natureId: "Serious", sp: NO_STAT_POINTS }),
  );
  if (real === undefined) throw new Error(`${pokemonId} が見つかりません。`);
  return real;
}

describe("createOffensiveMatchups", () => {
  it.each<[string, PokemonId, AbilityId, MoveId, TypeId]>([
    ["フェアリースキンのノーマル技はフェアリー", "Sylveon", "Pixilate", "Hyper-Beam", "Fairy"],
    ["フリーズスキンのノーマル技はこおり", "Aurorus", "Refrigerate", "Hyper-Beam", "Ice"],
    ["スカイスキンのノーマル技はひこう", "Mega-Pinsir", "Aerilate", "Hyper-Beam", "Flying"],
    ["ドラゴンスキンのノーマル技はドラゴン", "Mega-Feraligatr", "Dragonize", "Hyper-Beam", "Dragon"],
    ["うるおいボイスの音の技はみず", "Primarina", "Liquid-Voice", "Hyper-Voice", "Water"],
    ["メガソーラーのウェザーボールはほのお", "Mega-Meganium", "Mega-Sol", "Weather-Ball", "Fire"],
  ])("%sになる", (_label, pokemonId, abilityId, moveId, expectedType) => {
    expect(matchupsOf(pokemonId, abilityId, moveId).moveType).toBe(expectedType);
  });

  it.each<[string, PokemonId, AbilityId, MoveId, TypeId]>([
    ["ドラゴンスキンでも、ノーマル以外の技", "Mega-Feraligatr", "Dragonize", "Earthquake", "Ground"],
    ["うるおいボイスでも、音でない技", "Primarina", "Liquid-Voice", "Hyper-Beam", "Normal"],
  ])("%sのタイプは変わらない", (_label, pokemonId, abilityId, moveId, expectedType) => {
    expect(matchupsOf(pokemonId, abilityId, moveId).moveType).toBe(expectedType);
  });

  it.each<[PokemonId, TypeId]>([
    ["Paldean-Tauros-Combat-Breed", "Fighting"],
    ["Paldean-Tauros-Blaze-Breed", "Fire"],
    ["Paldean-Tauros-Aqua-Breed", "Water"],
  ])("%s のレイジングブルは %s になる", (pokemonId, expectedType) => {
    expect(matchupsOf(pokemonId, undefined, "Raging-Bull").moveType).toBe(expectedType);
  });

  it.each<[PokemonId, TypeId]>([
    ["Morpeko", "Electric"],
    ["Morpeko-Hangry-Mode", "Dark"],
  ])("%s のオーラぐるまは %s になる", (pokemonId, expectedType) => {
    expect(matchupsOf(pokemonId, undefined, "Aura-Wheel").moveType).toBe(expectedType);
  });

  it("きもったまのノーマル技とかくとう技は、ゴーストに等倍になる", () => {
    for (const moveId of ["Hyper-Beam", "Close-Combat"] as const) {
      expect(multiplierAgainst(matchupsOf("Kangaskhan", "Scrappy", moveId), ["Ghost"])).toBe(NEUTRAL);
      expect(multiplierAgainst(matchupsOf("Kangaskhan", undefined, moveId), ["Ghost"])).toBe(NO_EFFECT);
    }
  });

  it("特性を省くと、1 つ目の特性ではなく、特性の効果なしで判定する", () => {
    const [aurorus] = championsPokemon.filter(({ id }) => id === "Aurorus");

    expect(aurorus.abilitiesJa[0]).toBe("フリーズスキン");
    expect(matchupsOf("Aurorus", undefined, "Hyper-Beam").moveType).toBe("Normal");
  });

  it("特性の効果がなければ、仕様で相性が変わる技を除いて、すべての攻撃技の倍率が相性表と一致する", () => {
    const movesWithOwnMatchups = new Set<MoveId>(["Freeze-Dry", "Flying-Press", "Sheer-Cold"]);
    const moves = attackingMoves.filter(({ id }) => !movesWithOwnMatchups.has(id));
    const matchups = createOffensiveMatchups()("Snorlax", undefined, moves.map(({ id }) => id));

    const mismatches = moves.flatMap((move, index) =>
      championsTypes
        .filter(({ id }) => multiplierAgainst(matchups[index], [id]) !== typeEffectiveness(move.type, [id]))
        .map(({ nameJa }) => `${move.nameJa} → ${nameJa}`),
    );

    expect(moves.length).toBeGreaterThan(0);
    expect(mismatches).toEqual([]);
  });

  it.each<[string, MoveId, TypeId[], number]>([
    ["フリーズドライは、みずに 2 倍", "Freeze-Dry", ["Water"], DOUBLE],
    ["フリーズドライは、みず・じめんに 4 倍", "Freeze-Dry", ["Water", "Ground"], QUADRUPLE],
    ["フライングプレスは、くさ・かくとうに 4 倍", "Flying-Press", ["Grass", "Fighting"], QUADRUPLE],
    ["フライングプレスは、ゴーストに無効", "Flying-Press", ["Ghost"], NO_EFFECT],
    ["ぜったいれいどは、こおりに無効", "Sheer-Cold", ["Ice"], NO_EFFECT],
  ])("%sになる", (_label, moveId, defenderTypes, expected) => {
    expect(multiplierAgainst(matchupsOf("Snorlax", undefined, moveId), defenderTypes)).toBe(expected);
  });

  it("わるあがきはタイプを持たず、どのタイプにも等倍になる", () => {
    const matchups = matchupsOf("Snorlax", undefined, "Struggle");

    expect(matchups.moveType).toBe(TYPELESS);
    expect([...matchups.multipliers.values()]).toEqual(championsTypes.map(() => NEUTRAL));
  });

  it("同じ技を続けて調べても、特性や使用者の違うポケモンの倍率が混ざらない", () => {
    const offensiveMatchups = createOffensiveMatchups();
    const [liquidVoice] = offensiveMatchups("Primarina", "Liquid-Voice", ["Hyper-Voice"]);
    const [torrent] = offensiveMatchups("Primarina", "Torrent", ["Hyper-Voice"]);
    const [scrappy] = offensiveMatchups("Kangaskhan", "Scrappy", ["Hyper-Voice"]);
    const [blaze] = offensiveMatchups("Paldean-Tauros-Blaze-Breed", undefined, ["Raging-Bull"]);
    const [aqua] = offensiveMatchups("Paldean-Tauros-Aqua-Breed", undefined, ["Raging-Bull"]);

    expect(multiplierAgainst(liquidVoice, ["Fire"])).toBe(DOUBLE);
    expect(multiplierAgainst(torrent, ["Fire"])).toBe(NEUTRAL);
    expect(multiplierAgainst(torrent, ["Ghost"])).toBe(NO_EFFECT);
    expect(multiplierAgainst(scrappy, ["Ghost"])).toBe(NEUTRAL);
    expect(multiplierAgainst(blaze, ["Grass"])).toBe(DOUBLE);
    expect(multiplierAgainst(aqua, ["Fire"])).toBe(DOUBLE);
  });

  it("1 つの関数で続けて調べても、どの特性でも、すべての攻撃技の倍率が計算機の値と一致する", () => {
    const offensiveMatchups = createOffensiveMatchups();
    const defenders = championsTypes.map(({ id }) => ({
      ...battlePokemon("Garchomp", "Run-Away"),
      types: [id],
    }));

    const mismatches = championsAbilities.flatMap(({ id: abilityId, nameJa }) => {
      const attacker = battlePokemon("Snorlax", abilityId);
      const matchups = offensiveMatchups("Snorlax", abilityId, attackingMoveIds);
      return attackingMoveIds
        .filter((moveId, index) =>
          defenders.some(
            (defender) =>
              multiplierAgainst(matchups[index], defender.types) !==
              calculateTypeEffectiveness({ moveId, attacker, defender }),
          ),
        )
        .map((moveId) => `${nameJa}: ${moveId}`);
    });

    expect(championsAbilities.length).toBeGreaterThan(0);
    expect(mismatches).toEqual([]);
  });

  it("変化技は相性の倍率を持たないので、例外にする", () => {
    expect(() => matchupsOf("Snorlax", undefined, "Swords-Dance")).toThrow("Swords-Dance");
  });
});

describe("multiplierAgainst", () => {
  it.each<[string, PokemonId, AbilityId | undefined]>([
    ["特性の効果なし", "Snorlax", undefined],
    ["フェアリースキン", "Sylveon", "Pixilate"],
    ["フリーズスキン", "Aurorus", "Refrigerate"],
    ["スカイスキン", "Mega-Pinsir", "Aerilate"],
    ["ドラゴンスキン", "Mega-Feraligatr", "Dragonize"],
    ["うるおいボイス", "Primarina", "Liquid-Voice"],
    ["きもったま", "Kangaskhan", "Scrappy"],
    ["メガソーラー", "Mega-Meganium", "Mega-Sol"],
  ])("%sで、すべての攻撃技の実在する複合タイプへの倍率が、計算機の値と一致する", (_label, pokemonId, abilityId) => {
    const attacker = battlePokemon(pokemonId, abilityId ?? "Run-Away");
    const defender = battlePokemon("Garchomp", "Run-Away");
    const matchups = createOffensiveMatchups()(pokemonId, abilityId, attackingMoveIds);

    const mismatches = attackingMoveIds.flatMap((moveId, index) =>
      realDualTypes
        .filter(
          (types) =>
            multiplierAgainst(matchups[index], types) !==
            calculateTypeEffectiveness({ moveId, attacker, defender: { ...defender, types } }),
        )
        .map((types) => `${moveId} → ${types.join()}`),
    );

    expect(realDualTypes.length).toBeGreaterThan(0);
    expect(mismatches).toEqual([]);
  });
});
