import { describe, expect, it } from "vitest";
import { MIN_CURRENT_HP } from "@ai-rotom/shared";
import { resolveConditions, resolvePokemon } from "./damage-input";

// レベル 50・個体値 31 の実数値は、HP が種族値 + 75、ほかは種族値 + 20 になる。
const GARCHOMP_MAX_HP = 183;
const MEGA_GARCHOMP_ATTACK = 190;

describe("resolvePokemon", () => {
  it("省略した性格・SP・ランクを、まじめ・無振り・ランク 0 として組み立てる", () => {
    const { entry, build, pokemon } = resolvePokemon({ name: "ガブリアス" });

    expect(entry.id).toBe("Garchomp");
    expect(build.natureId).toBe("Serious");
    expect(build.sp).toEqual({ h: 0, a: 0, b: 0, c: 0, d: 0, s: 0 });
    expect(pokemon.realStats.h).toBe(GARCHOMP_MAX_HP);
    expect(pokemon.ranks).toEqual({ a: 0, b: 0, c: 0, d: 0, s: 0 });
    expect(pokemon.currentHp).toBeUndefined();
  });

  it("性格を日本語名でも英語名でも受け付ける", () => {
    expect(resolvePokemon({ name: "ガブリアス", nature: "ひかえめ" }).build.natureId).toBe("Modest");
    expect(resolvePokemon({ name: "ガブリアス", nature: "Adamant" }).build.natureId).toBe("Adamant");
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

  it("特性を省略すると 1 つ目の特性になる", () => {
    expect(resolvePokemon({ name: "ガブリアス" }).pokemon.abilityId).toBe("Sand-Veil");
  });

  it("特性と持ち物を日本語名で指定できる", () => {
    const { pokemon } = resolvePokemon({ name: "ガブリアス", ability: "さめはだ", item: "いのちのたま" });

    expect(pokemon.abilityId).toBe("Rough-Skin");
    expect(pokemon.itemId).toBe("Life-Orb");
  });

  it.each([
    { name: "メガリザードンX", itemId: "Charizardite-X" },
    { name: "メガリザードンY", itemId: "Charizardite-Y" },
    { name: "メガニャオニクス(オス)", itemId: "Meowsticite" },
    { name: "メガニャオニクス(メス)", itemId: "Meowsticite" },
  ])("$name の持ち物を省略すると、対応するメガストーン $itemId を持つ", ({ name, itemId }) => {
    const { build, pokemon } = resolvePokemon({ name });

    expect(build.itemId).toBe(itemId);
    expect(pokemon.itemId).toBe(itemId);
  });

  it("メガシンカ前の名前で持ち物を省略すると、持ち物なしになる", () => {
    expect(resolvePokemon({ name: "リザードン" }).pokemon.itemId).toBeUndefined();
  });

  it.each([
    { item: "いのちのたま", itemId: "Life-Orb" },
    { item: "リザードナイトY", itemId: "Charizardite-Y" },
  ])("メガリザードンX に $item を指定すると、メガストーンで置き換えずに指定した持ち物を使う", ({ item, itemId }) => {
    expect(resolvePokemon({ name: "メガリザードンX", item }).pokemon.itemId).toBe(itemId);
  });

  it("省略された持ち物を補っても、渡された入力を書き換えない", () => {
    const input = { name: "メガリザードンX" };

    resolvePokemon(input);

    expect(input).toEqual({ name: "メガリザードンX" });
  });

  it.each([
    [{ name: "ガブリアスx" }, "ポケモン「ガブリアスx」が見つかりません。"],
    [{ name: "ガブリアス", nature: "でたらめ" }, "性格「でたらめ」が見つかりません。"],
    [{ name: "ガブリアス", ability: "でたらめ" }, "特性「でたらめ」が見つかりません。"],
    [{ name: "ガブリアス", ability: "いろめがね" }, "特性「いろめがね」が見つかりません。"],
    [{ name: "ガブリアス", item: "でたらめ" }, "持ち物「でたらめ」が見つかりません。"],
    [{ name: "メガリザードンX", item: "でたらめ" }, "持ち物「でたらめ」が見つかりません。"],
    [{ name: "メガリザードンX", item: "" }, "持ち物「」が見つかりません。"],
  ])("チャンピオンズに無い名前は、無視して計算せずエラーにする (%o)", (input, message) => {
    expect(() => resolvePokemon(input)).toThrow(message);
  });

  it.each([
    ["ビビヨン(ファンシーなもよう)", "Vivillon"],
    ["Pyroar", "Pyroar-Male"],
    ["メガシャリタツ(そったすがた)", "Mega-Tatsugiri"],
  ])("以前の名前 %s を %s として計算する", (name, expected) => {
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
    ["Maushold", "Maushold"],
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

  it("最大 HP には HP の能力ポイントを含める", () => {
    const HP_STAT_POINT = 32;
    const maxHp = GARCHOMP_MAX_HP + HP_STAT_POINT;
    const evs = { hp: HP_STAT_POINT };

    expect(resolvePokemon({ name: "ガブリアス", evs, currentHp: maxHp }).pokemon.currentHp).toBe(maxHp);
    expect(() => resolvePokemon({ name: "ガブリアス", evs, currentHp: maxHp + 1 })).toThrow(
      `ガブリアス の残り HP (currentHp) は ${MIN_CURRENT_HP} 以上 ${maxHp} 以下の整数で指定してください。`,
    );
  });

  it("0 以下の残り HP はエラーにする", () => {
    expect(() => resolvePokemon({ name: "ガブリアス", currentHp: MIN_CURRENT_HP - 1 })).toThrow(
      "ガブリアス の残り HP (currentHp)",
    );
  });

  it("最大 HP を超える残り HP は満タンに丸めずエラーにする", () => {
    expect(() => resolvePokemon({ name: "ガブリアス", currentHp: GARCHOMP_MAX_HP + 1 })).toThrow(
      `ガブリアス の残り HP (currentHp) は ${MIN_CURRENT_HP} 以上 ${GARCHOMP_MAX_HP} 以下の整数で指定してください。`,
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
