import { describe, expect, it } from "vitest";
import { getPokemonEntry } from "./data-store";
import { PREVIOUS_ENGLISH_NAMES } from "./legacy-pokemon-names.fixture";
import { resolvePokemonId } from "./name-resolvers";

const PREVIOUS_POKEMON_COUNT = 390;

describe("以前のバージョンのポケモン名", () => {
  it("以前の英語名を 1 件も漏らさずに確かめる", () => {
    expect(new Set(PREVIOUS_ENGLISH_NAMES.map(([previous]) => previous)).size).toBe(PREVIOUS_POKEMON_COUNT);
  });

  it.each(PREVIOUS_ENGLISH_NAMES)("以前の英語名 %s は %s を指す", (previous, current) => {
    expect(getPokemonEntry(resolvePokemonId(previous)).name).toBe(current);
  });

  it.each([
    ["イッカネズミ(3びきかぞく)", "Maushold"],
    ["ミミッキュ(ばれたすがた)", "Mimikyu"],
    ["ポットデス(しんさくフォルム)", "Polteageist"],
    ["ヤバソチャ(けっさくフォルム)", "Sinistcha"],
    ["ビビヨン(ファンシーなもよう)", "Vivillon"],
    ["ビビヨン(モンスターボールもよう)", "Vivillon"],
    ["メガシャリタツ(そったすがた)", "Mega Tatsugiri"],
    ["メガシャリタツ(たれたすがた)", "Mega Tatsugiri"],
    ["メガシャリタツ(のびたすがた)", "Mega Tatsugiri"],
  ])("以前の日本語名 %s は %s を指す", (previous, current) => {
    expect(getPokemonEntry(resolvePokemonId(previous)).name).toBe(current);
  });
});
