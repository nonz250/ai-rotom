import { describe, expect, it } from "vitest";
import { MIN_CURRENT_HP } from "@ai-rotom/shared";
import {
  assertValidPokemonInput,
  hasEnginePokemon,
  resolveConditions,
  resolveMove,
  resolvePokemon,
} from "./damage-input";

// レベル 50・個体値 31 の実数値は、HP が種族値 + 75、ほかは種族値 + 20 になる。
const GARCHOMP_MAX_HP = 183;
const MEGA_GARCHOMP_ATTACK = 190;

describe("resolveMove", () => {
  it("日本語名と英語名のどちらでも同じ技を指す", () => {
    expect(resolveMove("じしん").id).toBe(resolveMove("Earthquake").id);
  });

  it("全角英数字を含む日本語名を半角で書いても引ける", () => {
    expect(resolveMove("10まんボルト")).toEqual({ englishName: "Thunderbolt", id: "Thunderbolt" });
  });

  it("データにない技は類似候補を添えてエラーにする", () => {
    expect(() => resolveMove("じしんx")).toThrow("技「じしんx」が見つかりません。 もしかして: じしん");
  });

  it("データにはあるがチャンピオンズで使えない技は未対応のエラーにする", () => {
    expect(() => resolveMove("たいあたり")).toThrow(
      "技「たいあたり」は計算エンジンが未対応のため計算できません。この技を除いて呼び出してください。",
    );
  });
});

describe("resolvePokemon", () => {
  it("省略した性格・SP・ランクを、まじめ・無振り・ランク 0 として組み立てる", () => {
    const { englishName, build, pokemon } = resolvePokemon({ name: "ガブリアス" });

    expect(englishName).toBe("Garchomp");
    expect(build.natureId).toBe("Serious");
    expect(build.sp).toEqual({ h: 0, a: 0, b: 0, c: 0, d: 0, s: 0 });
    expect(pokemon.realStats.h).toBe(GARCHOMP_MAX_HP);
    expect(pokemon.ranks).toEqual({ a: 0, b: 0, c: 0, d: 0, s: 0 });
    expect(pokemon.currentHp).toBeUndefined();
  });

  it("性格を ai-rotom のデータの英語名に解決し、省略したときはまじめにする", () => {
    expect(resolvePokemon({ name: "ガブリアス", nature: "ひかえめ" }).natureEnglishName).toBe("Modest");
    expect(resolvePokemon({ name: "ガブリアス", nature: "Adamant" }).natureEnglishName).toBe("Adamant");
    expect(resolvePokemon({ name: "ガブリアス" }).natureEnglishName).toBe("Serious");
  });

  it("evs と boosts を計算エンジンの能力の並びに移す", () => {
    const { build, pokemon } = resolvePokemon({
      name: "ガブリアス",
      evs: { hp: 1, atk: 2, def: 3, spa: 4, spd: 5, spe: 6 },
      boosts: { atk: 1, def: 2, spa: 3, spd: 4, spe: 5 },
    });

    expect(build.sp).toEqual({ h: 1, a: 2, b: 3, c: 4, d: 5, s: 6 });
    expect(pokemon.ranks).toEqual({ a: 1, b: 2, c: 3, d: 4, s: 5 });
  });

  it("メガシンカ後の名前はメガシンカ後の種族値で組み立てる", () => {
    expect(resolvePokemon({ name: "メガガブリアス" }).pokemon.realStats.a).toBe(MEGA_GARCHOMP_ATTACK);
  });

  it("特性を省略すると通常特性になる", () => {
    expect(resolvePokemon({ name: "ガブリアス" }).pokemon.abilityId).toBe("Sand-Veil");
  });

  it("特性と持ち物を日本語名で指定できる", () => {
    const { pokemon } = resolvePokemon({ name: "ガブリアス", ability: "さめはだ", item: "いのちのたま" });

    expect(pokemon.abilityId).toBe("Rough-Skin");
    expect(pokemon.itemId).toBe("Life-Orb");
  });

  it("計算エンジンが持たない特性は、効果を無視して計算せず未対応のエラーにする", () => {
    expect(() => resolvePokemon({ name: "ガブリアス", ability: "いろめがね" })).toThrow(
      "特性「いろめがね」は計算エンジンが未対応のため計算できません。",
    );
  });

  it.each([
    ["ビビヨン(ファンシーなもよう)", "Vivillon"],
    ["カエンジシ", "Pyroar-Male"],
    ["メガシャリタツ(そったすがた)", "Mega-Tatsugiri"],
  ])("計算エンジンが分けて持たない見た目だけのフォルム %s を %s として計算する", (name, expected) => {
    expect(resolvePokemon({ name }).pokemon.pokemonId).toBe(expected);
  });

  it("ばれたすがたのミミッキュは、ばけのかわが剥がれたミミッキュとして計算する", () => {
    const busted = resolvePokemon({ name: "ミミッキュ(ばれたすがた)" });

    expect(busted.pokemon.pokemonId).toBe("Mimikyu");
    expect(busted.isDisguiseBroken).toBe(true);
    expect(resolvePokemon({ name: "ミミッキュ" }).isDisguiseBroken).toBe(false);
  });

  it.each([
    ["イッカネズミ(3びきかぞく)", "Maushold"],
    ["イッカネズミ(4ひきかぞく)", "Maushold-Family-of-Four"],
  ])("重さが違うイッカネズミの %s を、もう一方と取り違えずに %s として計算する", (name, expected) => {
    expect(resolvePokemon({ name }).pokemon.pokemonId).toBe(expected);
  });

  it.each([
    ["brn", "burn"],
    ["psn", "poison"],
    ["tox", "badly-poisoned"],
    ["par", "paralysis"],
    ["slp", "sleep"],
    ["frz", "freeze"],
    ["やけど", "burn"],
    ["どく", "poison"],
    ["もうどく", "badly-poisoned"],
    ["まひ", "paralysis"],
    ["ねむり", "sleep"],
    ["こおり", "freeze"],
    ["sleep", "sleep"],
  ])("状態異常 %s を %s として扱う", (status, expected) => {
    expect(resolvePokemon({ name: "ガブリアス", status }).pokemon.status).toBe(expected);
  });

  it("空文字の状態異常は状態異常なしとして扱う", () => {
    expect(resolvePokemon({ name: "ガブリアス", status: "" }).pokemon.status).toBeUndefined();
  });

  it("知らない状態異常は黙って無視せずエラーにする", () => {
    expect(() => resolvePokemon({ name: "ガブリアス", status: "confusion" })).toThrow(
      "状態異常「confusion」が見つかりません。",
    );
  });

  it("残り HP は 1 から最大 HP までを受け付ける", () => {
    expect(resolvePokemon({ name: "ガブリアス", currentHp: MIN_CURRENT_HP }).pokemon.currentHp).toBe(
      MIN_CURRENT_HP,
    );
    expect(resolvePokemon({ name: "ガブリアス", currentHp: GARCHOMP_MAX_HP }).pokemon.currentHp).toBe(
      GARCHOMP_MAX_HP,
    );
  });

  it("最大 HP を超える残り HP は満タンに丸めずエラーにする", () => {
    expect(() => resolvePokemon({ name: "ガブリアス", currentHp: GARCHOMP_MAX_HP + 1 })).toThrow(
      `ガブリアス の残り HP (currentHp) は ${MIN_CURRENT_HP} 以上 ${GARCHOMP_MAX_HP} 以下の整数で指定してください。`,
    );
  });
});

describe("hasEnginePokemon", () => {
  it("計算エンジンが持つポケモンは true を返す", () => {
    expect(hasEnginePokemon("Garchomp")).toBe(true);
  });

  it("計算エンジンが分けずに持つ見た目だけのフォルムは、対応するフォルムで見て true を返す", () => {
    expect(hasEnginePokemon("Vivillon-Fancy")).toBe(true);
  });

  it("計算エンジンにない名前は false を返す", () => {
    expect(hasEnginePokemon("NotAPokemon")).toBe(false);
  });
});

describe("assertValidPokemonInput", () => {
  it("計算エンジンが持たない特性でも、データにある特性ならエラーにしない", () => {
    expect(() => assertValidPokemonInput({ name: "ガブリアス", ability: "いろめがね" })).not.toThrow();
  });

  it.each([
    [{ name: "ガブリアスx" }, "ポケモン「ガブリアスx」が見つかりません。"],
    [{ name: "ガブリアス", nature: "でたらめ" }, "性格「でたらめ」が見つかりません。"],
    [{ name: "ガブリアス", ability: "でたらめ" }, "特性「でたらめ」が見つかりません。"],
    [{ name: "ガブリアス", item: "でたらめ" }, "持ち物「でたらめ」が見つかりません。"],
    [{ name: "ガブリアス", status: "confusion" }, "状態異常「confusion」が見つかりません。"],
  ])("データにない名前や知らない状態異常はエラーにする (%o)", (input, message) => {
    expect(() => assertValidPokemonInput(input)).toThrow(message);
  });

  it("残り HP は 1 から、HP の SP を含めた最大 HP までを受け付ける", () => {
    const HP_STAT_POINT = 32;
    const maxHpWithStatPoint = GARCHOMP_MAX_HP + HP_STAT_POINT;
    expect(() => assertValidPokemonInput({ name: "ガブリアス", currentHp: MIN_CURRENT_HP })).not.toThrow();
    expect(() =>
      assertValidPokemonInput({ name: "ガブリアス", evs: { hp: HP_STAT_POINT }, currentHp: maxHpWithStatPoint }),
    ).not.toThrow();
    expect(() =>
      assertValidPokemonInput({ name: "ガブリアス", evs: { hp: HP_STAT_POINT }, currentHp: maxHpWithStatPoint + 1 }),
    ).toThrow(`ガブリアス の残り HP (currentHp) は ${MIN_CURRENT_HP} 以上 ${maxHpWithStatPoint} 以下の整数で指定してください。`);
  });

  it("0 以下の残り HP はエラーにする", () => {
    expect(() => assertValidPokemonInput({ name: "ガブリアス", currentHp: MIN_CURRENT_HP - 1 })).toThrow(
      "ガブリアス の残り HP (currentHp)",
    );
  });
});

describe("resolveConditions", () => {
  it("省略するとシングルで、天候・フィールド・壁・急所なしになる", () => {
    expect(resolveConditions(undefined)).toEqual({
      weatherId: undefined,
      terrainId: undefined,
      battleFormat: "singles",
      screens: { isReflect: false, isLightScreen: false, isAuroraVeil: false },
      isCritical: false,
    });
  });

  it.each([
    ["Sun", "Sunny"],
    ["Rain", "Rain"],
    ["Sand", "Sandstorm"],
    ["Snow", "Snow"],
    ["sun", "Sunny"],
    ["にほんばれ", "Sunny"],
    ["Sunny", "Sunny"],
    ["Sandstorm", "Sandstorm"],
    ["はれ", "Sunny"],
    ["あめ", "Rain"],
    ["すなあらし", "Sandstorm"],
    ["ゆき", "Snow"],
  ])("天候 %s を %s として扱う", (weather, expected) => {
    expect(resolveConditions({ weather }).weatherId).toBe(expected);
  });

  it("空文字の天候は天候なしとして扱う", () => {
    expect(resolveConditions({ weather: "" }).weatherId).toBeUndefined();
  });

  it.each(["Hail", "あられ"])("チャンピオンズにないあられ (%s) はエラーにする", (weather) => {
    expect(() => resolveConditions({ weather })).toThrow(`天候「${weather}」は計算できません。`);
  });

  it.each(["おおひでり", "Harsh Sunshine", "ハレ", "晴れ", "unknown"])(
    "計算エンジンにない天候や知らない名前 (%s) は天候なしにせずエラーにする",
    (weather) => {
      expect(() => resolveConditions({ weather })).toThrow(`天候「${weather}」は計算できません。`);
    },
  );

  it.each([
    ["Electric", "Electric-Terrain"],
    ["Grassy", "Grassy-Terrain"],
    ["Misty", "Misty-Terrain"],
    ["Psychic", "Psychic-Terrain"],
    ["エレキフィールド", "Electric-Terrain"],
    ["グラスフィールド", "Grassy-Terrain"],
    ["ミストフィールド", "Misty-Terrain"],
    ["サイコフィールド", "Psychic-Terrain"],
  ])("フィールド %s を %s として扱う", (terrain, expected) => {
    expect(resolveConditions({ terrain }).terrainId).toBe(expected);
  });

  it("知らないフィールドはエラーにする", () => {
    expect(() => resolveConditions({ terrain: "Rainbow" })).toThrow("フィールド「Rainbow」は計算できません。");
  });

  it("ダブル・壁・急所の指定をそのまま渡す", () => {
    expect(
      resolveConditions({
        battleFormat: "doubles",
        isReflect: true,
        isLightScreen: true,
        isAuroraVeil: true,
        isCriticalHit: true,
      }),
    ).toMatchObject({
      battleFormat: "doubles",
      screens: { isReflect: true, isLightScreen: true, isAuroraVeil: true },
      isCritical: true,
    });
  });
});
