import { describe, expect, it } from "vitest";
import { abilitiesById, toDataId } from "./data-store";
import { abilityNameResolver, itemNameResolver } from "./name-resolvers";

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
