import { createBuild, getLearnset, getMega, pokemon } from "@nonz250/pokemon-damage-calculator";
import type { NatureId, StatsValues } from "@nonz250/pokemon-damage-calculator";
import {
  calculateStatValue,
  MAX_STAT_POINT_PER_STAT,
  type StatId,
} from "@ai-rotom/shared";
import { describe, it, expect } from "vitest";
import {
  championsAbilities,
  championsItems,
  championsMoves,
  championsNatures,
  championsPokemon,
  getItemEntry,
  getNatureEntry,
  getPokemonEntry,
  megaPokemonIds,
  megaStoneIdByPokemonId,
} from "./data-store";

const NO_STAT_POINT = 0;
const ENGINE_STATS: Readonly<Record<StatId, keyof StatsValues>> = {
  hp: "h",
  atk: "a",
  def: "b",
  spa: "c",
  spd: "d",
  spe: "s",
};
const STAT_IDS = Object.keys(ENGINE_STATS) as StatId[];

describe("ポケモンのデータ", () => {
  it.each([
    { natureId: "Serious", statPoint: NO_STAT_POINT },
    { natureId: "Adamant", statPoint: NO_STAT_POINT },
    { natureId: "Adamant", statPoint: MAX_STAT_POINT_PER_STAT },
    { natureId: "Bold", statPoint: 1 },
    { natureId: "Timid", statPoint: MAX_STAT_POINT_PER_STAT },
    { natureId: "Sassy", statPoint: 1 },
  ] satisfies { natureId: NatureId; statPoint: number }[])(
    "すべてのポケモンで、種族値から出した実数値が、$natureId・各能力 $statPoint 振りの計算エンジンの実数値と一致する",
    ({ natureId, statPoint }) => {
      const { plus, minus } = getNatureEntry(natureId);
      const mismatches = championsPokemon.flatMap(({ id, baseStats }) =>
        STAT_IDS.filter((stat) => {
          const key = ENGINE_STATS[stat];
          const sp = { h: 0, a: 0, b: 0, c: 0, d: 0, s: 0, [key]: statPoint };
          const actual = pokemon(createBuild({ pokemonId: id, natureId, sp }))?.realStats[key];
          return calculateStatValue(stat, baseStats[stat], statPoint, plus, minus) !== actual;
        }).map((stat) => `${id} ${stat}`),
      );

      expect(mismatches).toEqual([]);
    },
  );

  it.each([
    { id: "Garchomp", baseStats: { hp: 108, atk: 130, def: 95, spa: 80, spd: 85, spe: 102 } },
    { id: "Snorlax", baseStats: { hp: 160, atk: 110, def: 65, spa: 65, spd: 110, spe: 30 } },
    { id: "Regieleki", baseStats: { hp: 80, atk: 100, def: 50, spa: 100, spd: 50, spe: 200 } },
    { id: "Mega-Starmie", baseStats: { hp: 60, atk: 100, def: 105, spa: 130, spd: 105, spe: 120 } },
  ] as const)("$id の種族値を返す", ({ id, baseStats }) => {
    expect(getPokemonEntry(id).baseStats).toEqual(baseStats);
  });

  it("すべてのポケモンが、タイプと特性を持つ", () => {
    const incomplete = championsPokemon.filter(
      (entry) => entry.types.length === 0 || entry.abilities.length === 0,
    );

    expect(incomplete).toEqual([]);
  });

  it("重さで威力が決まる技が最低威力にならないよう、すべてのポケモンが 0 より大きい体重を持つ", () => {
    expect(championsPokemon.filter(({ weightkg }) => !(weightkg > 0))).toEqual([]);
  });

  it("すべてのポケモンが、覚える技のデータを持つ", () => {
    expect(championsPokemon.filter(({ id }) => getLearnset(id) === undefined)).toEqual([]);
  });

  it("知らない ID はエラーにする", () => {
    expect(() => getPokemonEntry("Sonic" as never)).toThrow("Unknown id: Sonic");
  });
});

describe("メガシンカ後のポケモンのメガストーン", () => {
  it("メガシンカ後のポケモンすべてに、メガストーンが 1 つだけ対応する", () => {
    const stonesOf = (megaPokemonId: string) =>
      championsItems
        .filter(({ id }) => getMega(id)?.some((mega) => mega.megaPokemonId === megaPokemonId))
        .map(({ id }) => id);

    expect([...megaPokemonIds]).not.toEqual([]);
    for (const id of megaPokemonIds) {
      expect(stonesOf(id), id).toEqual([megaStoneIdByPokemonId.get(id)]);
    }
  });

  it("メガシンカ後でないポケモンには、メガストーンが対応しない", () => {
    const others = championsPokemon.filter(({ id }) => !megaPokemonIds.has(id));

    expect(others.filter(({ id }) => megaStoneIdByPokemonId.has(id))).toEqual([]);
  });

  it.each([
    { nameJa: "メガリザードンX", stoneJa: "リザードナイトX" },
    { nameJa: "メガリザードンY", stoneJa: "リザードナイトY" },
  ])("メガシンカ前が同じでも、$nameJa には $stoneJa が対応する", ({ nameJa, stoneJa }) => {
    const { id } = championsPokemon.find((entry) => entry.nameJa === nameJa)!;

    expect(getItemEntry(megaStoneIdByPokemonId.get(id)!).nameJa).toBe(stoneJa);
  });
});

describe("名前", () => {
  it.each([
    { kind: "ポケモン", entries: championsPokemon },
    { kind: "技", entries: championsMoves },
    { kind: "特性", entries: championsAbilities },
    { kind: "持ち物", entries: championsItems },
    { kind: "性格", entries: championsNatures },
  ])("$kind の日本語名と英語名は、どの 2 つを取り出しても重ならない", ({ entries }) => {
    const names = entries.flatMap(({ name, nameJa }) => [name, nameJa].map((n) => n.normalize("NFKC")));

    expect(new Set(names).size).toBe(names.length);
  });
});
