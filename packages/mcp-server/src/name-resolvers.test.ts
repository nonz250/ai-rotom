import { describe, expect, it } from "vitest";
import { UserFacingError } from "@ai-rotom/shared";
import { abilitiesById, toDataId } from "./data-store";
import {
  abilityNameResolver,
  findAbilityName,
  findPokemonName,
  itemNameResolver,
  resolveAbilityName,
  resolveItemName,
  resolveMoveName,
  resolveNatureName,
  resolvePokemonName,
  resolveTypeName,
} from "./name-resolvers";

describe("abilityNameResolver", () => {
  it.each([
    { nameJa: "もうか", name: "Blaze" },
    { nameJa: "てきおうりょく", name: "Adaptability" },
    { nameJa: "はどうのぼうご", name: "Aura Guard" },
    { nameJa: "ききかいひ", name: "Emergency Exit" },
    { nameJa: "くさのけがわ", name: "Grass Pelt" },
    { nameJa: "ばんけん", name: "Guard Dog" },
    { nameJa: "リベロ", name: "Libero" },
    { nameJa: "サイコメイカー", name: "Psychic Surge" },
    { nameJa: "パンクロック", name: "Punk Rock" },
    { nameJa: "にげあし", name: "Run Away" },
    { nameJa: "こぼれダネ", name: "Seed Sower" },
    { nameJa: "はりこみ", name: "Stakeout" },
    { nameJa: "はがねのせいしん", name: "Steely Spirit" },
    { nameJa: "しれいとう", name: "Commander" },
    { nameJa: "きょうえん", name: "Costar" },
    { nameJa: "ダウンロード", name: "Download" },
    { nameJa: "りゅうのあぎと", name: "Dragon's Maw" },
    { nameJa: "とくじょう", name: "Special Order" },
    { nameJa: "どくぼうそう", name: "Toxic Boost" },
    { nameJa: "トランジスタ", name: "Transistor" },
    { nameJa: "みずがため", name: "Water Compaction" },
  ])("$nameJa と $name を双方向に引ける", ({ nameJa, name }) => {
    expect(abilityNameResolver.toEnglish(nameJa)).toBe(name);
    expect(abilityNameResolver.toJapanese(name)).toBe(nameJa);
  });

  it.each([
    { nameJa: "メガソーラー", name: "Mega Sol" },
    { nameJa: "とびだすハバネロ", name: "Spicy Spray" },
  ])("$nameJa は計算エンジンと同じ英語名 $name になる", ({ nameJa, name }) => {
    expect(abilityNameResolver.toEnglish(nameJa)).toBe(name);
    expect(abilityNameResolver.toJapanese(name)).toBe(nameJa);
  });

  it.each(["Mega Solar", "Spicy Extract"])(
    "計算エンジンにない英語名 %s の特性データを持たない",
    (name) => {
      expect(abilitiesById.get(toDataId(name))).toBeUndefined();
    },
  );

  it("知らない特性名は undefined を返す", () => {
    expect(abilityNameResolver.toEnglish("ない特性")).toBeUndefined();
  });
});

describe("itemNameResolver", () => {
  it.each([
    { nameJa: "リザードナイトＸ", name: "Charizardite X" },
    { nameJa: "ルカリオナイトＺ", name: "Lucarionite Z" },
    { nameJa: "ボーマンダナイト", name: "Salamencite" },
    { nameJa: "ふうせん", name: "Air Balloon" },
    { nameJa: "セグレイブナイト", name: "Baxcalibrite" },
    { nameJa: "しめつけバンド", name: "Binding Band" },
    { nameJa: "だっしゅつボタン", name: "Eject Button" },
    { nameJa: "エレキシード", name: "Electric Seed" },
    { nameJa: "グソクムシャナイト", name: "Golisopite" },
    { nameJa: "グラスシード", name: "Grassy Seed" },
    { nameJa: "ながねぎ", name: "Leek" },
    { nameJa: "ミストシード", name: "Misty Seed" },
    { nameJa: "ノーマルジュエル", name: "Normal Gem" },
    { nameJa: "サイコシード", name: "Psychic Seed" },
    { nameJa: "レッドカード", name: "Red Card" },
    { nameJa: "ゴツゴツメット", name: "Rocky Helmet" },
    { nameJa: "グランドコート", name: "Terrain Extender" },
    { nameJa: "ラティアスナイト", name: "Latiasite" },
    { nameJa: "ラティオスナイト", name: "Latiosite" },
    { nameJa: "ヒードラナイト", name: "Heatranite" },
    { nameJa: "シャリタツナイト", name: "Tatsugirinite" },
    { nameJa: "こだわりハチマキ", name: "Choice Band" },
    { nameJa: "こだわりメガネ", name: "Choice Specs" },
    { nameJa: "とつげきチョッキ", name: "Assault Vest" },
    { nameJa: "じゃくてんほけん", name: "Weakness Policy" },
    { nameJa: "どくどくだま", name: "Toxic Orb" },
    { nameJa: "かえんだま", name: "Flame Orb" },
    { nameJa: "ビビリだま", name: "Adrenaline Orb" },
    { nameJa: "ものまねハーブ", name: "Mirror Herb" },
  ])("$nameJa と $name を双方向に引ける", ({ nameJa, name }) => {
    expect(itemNameResolver.toEnglish(nameJa)).toBe(name);
    expect(itemNameResolver.toJapanese(name)).toBe(nameJa);
  });

  it("知らない持ち物名は undefined を返す", () => {
    expect(itemNameResolver.toEnglish("ないアイテム")).toBeUndefined();
  });
});

describe("resolvePokemonName", () => {
  it.each([
    ["ガブリアス", "Garchomp"],
    ["Garchomp", "Garchomp"],
    ["メガリザードンX", "Charizard-Mega-X"],
    ["メガリザードンＸ", "Charizard-Mega-X"],
  ])("日本語名でも英語名でも、全角でも半角でも引ける (%s)", (name, expected) => {
    expect(resolvePokemonName(name)).toBe(expected);
  });

  it("名前を打ち間違えると、似た名前を添えてエラーにする", () => {
    expect(() => resolvePokemonName("ガブリヤス")).toThrow(
      /^ポケモン「ガブリヤス」が見つかりません。 もしかして: .*ガブリアス/,
    );
  });

  it.each(["", "zzzzzzzzzzzz"])("似た名前がなければ、候補を付けずにエラーにする (%j)", (name) => {
    expect(() => resolvePokemonName(name)).toThrow(
      new UserFacingError(`ポケモン「${name}」が見つかりません。`),
    );
  });

  it("呼び出し側が渡した呼び名でエラーにする", () => {
    expect(() => resolvePokemonName("zzzzzzzzzzzz", "ブロック 2: ポケモン名")).toThrow(
      new UserFacingError("ブロック 2: ポケモン名「zzzzzzzzzzzz」が見つかりません。"),
    );
  });
});

describe("findPokemonName", () => {
  it("日本語名と英語名を引き、知らない名前はエラーにせず undefined を返す", () => {
    expect(findPokemonName("ガブリアス")).toBe("Garchomp");
    expect(findPokemonName("Garchomp")).toBe("Garchomp");
    expect(findPokemonName("ガブリヤス")).toBeUndefined();
  });
});

describe("resolveMoveName", () => {
  it.each([
    ["じしん", "Earthquake"],
    ["Earthquake", "Earthquake"],
    ["１０まんボルト", "Thunderbolt"],
    ["10まんボルト", "Thunderbolt"],
  ])("日本語名でも英語名でも、全角でも半角でも引ける (%s)", (name, expected) => {
    expect(resolveMoveName(name)).toBe(expected);
  });

  it("名前を打ち間違えると、似た名前を添えてエラーにする", () => {
    expect(() => resolveMoveName("じしんx")).toThrow(
      /^技「じしんx」が見つかりません。 もしかして: .*じしん/,
    );
  });

  it("似た名前がなければ、候補を付けずにエラーにする", () => {
    expect(() => resolveMoveName("zzzzzzzzzzzz")).toThrow(
      new UserFacingError("技「zzzzzzzzzzzz」が見つかりません。"),
    );
  });
});

describe("resolveAbilityName / resolveItemName / resolveNatureName", () => {
  it.each([
    { resolve: resolveAbilityName, nameJa: "さめはだ", name: "Rough Skin", typo: "さめはた", label: "特性" },
    { resolve: resolveItemName, nameJa: "いのちのたま", name: "Life Orb", typo: "いのちのたな", label: "持ち物" },
    { resolve: resolveNatureName, nameJa: "いじっぱり", name: "Adamant", typo: "いじっぱい", label: "性格" },
  ])("$label は日本語名でも英語名でも引け、見つからなければエラーにする", ({
    resolve,
    nameJa,
    name,
    typo,
    label,
  }) => {
    expect(resolve(nameJa)).toBe(name);
    expect(resolve(name)).toBe(name);
    expect(() => resolve(typo)).toThrow(
      new RegExp(`^${label}「${typo}」が見つかりません。 もしかして: .*${nameJa}`),
    );
    expect(() => resolve("zzzzzzzzzzzz")).toThrow(
      new UserFacingError(`${label}「zzzzzzzzzzzz」が見つかりません。`),
    );
  });
});

describe("findAbilityName", () => {
  it("日本語名と英語名を引き、知らない名前はエラーにせず undefined を返す", () => {
    expect(findAbilityName("さめはだ")).toBe("Rough Skin");
    expect(findAbilityName("Rough Skin")).toBe("Rough Skin");
    expect(findAbilityName("さめはた")).toBeUndefined();
  });
});

describe("resolveTypeName", () => {
  it.each(["ほのお", "Fire", "fire", "FIRE"])(
    "日本語名でも、大文字と小文字の違う英語名でも引ける (%s)",
    (name) => {
      expect(resolveTypeName(name)).toBe("Fire");
    },
  );

  it.each(["", "ステラ", "ほのう"])("ないタイプは、候補を付けずにエラーにする (%j)", (name) => {
    expect(() => resolveTypeName(name)).toThrow(
      new UserFacingError(`タイプ「${name}」が見つかりません。`),
    );
  });
});
