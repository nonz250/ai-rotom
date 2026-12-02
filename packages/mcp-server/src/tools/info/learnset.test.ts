import { describe, it, expect } from "vitest";
import {
  championsLearnsets,
  movesById,
  toDataId,
} from "../../data-store";
import {
  moveNameResolver,
  pokemonNameResolver,
} from "../../name-resolvers";

describe("get_learnset logic", () => {
  describe("データ取得", () => {
    it("英語名で learnset が取得できる", () => {
      const charizardId = toDataId("Charizard");
      const moveIds = championsLearnsets[charizardId];
      expect(moveIds).toBeDefined();
      expect(moveIds.length).toBeGreaterThan(0);
    });

    it("日本語名→英語名→learnset の経路で取得できる", () => {
      const englishName = pokemonNameResolver.toEnglish("リザードン");
      expect(englishName).toBe("Charizard");

      const moveIds = championsLearnsets[toDataId(englishName!)];
      expect(moveIds).toBeDefined();
      expect(moveIds.length).toBeGreaterThan(0);
    });

    it("learnset 内の各 move ID は movesById に登録されている", () => {
      const moveIds = championsLearnsets[toDataId("Charizard")];
      expect(moveIds).toBeDefined();

      for (const moveId of moveIds) {
        const entry = movesById.get(moveId);
        expect(entry, `moveId=${moveId} not found in movesById`).toBeDefined();
      }
    });

    it("リザードンは「かえんほうしゃ」を覚える", () => {
      const moveIds = championsLearnsets[toDataId("Charizard")];
      const flamethrowerId = toDataId("Flamethrower");
      expect(moveIds).toContain(flamethrowerId);
    });

    it("move ID から英名・日本語名が取得できる", () => {
      const moveId = toDataId("Flamethrower");
      const entry = movesById.get(moveId);
      expect(entry!.name).toBe("Flamethrower");
      expect(moveNameResolver.toJapanese(entry!.name)).toBe("かえんほうしゃ");
    });
  });

  describe("存在しないポケモン", () => {
    it("learnset に存在しない ID は undefined", () => {
      const moveIds = championsLearnsets[toDataId("NoSuchPokemon")];
      expect(moveIds).toBeUndefined();
    });
  });

  describe("追加した learnset 26 キー", () => {
    // 件数が多いため table-driven に統一する。件数固定はマージ漏れ・二重マージの検知が目的。
    it.each([
      { id: "arboliva", count: 44 },
      { id: "baxcalibur", count: 51 },
      { id: "cinderace", count: 64 },
      { id: "farfetchd", count: 50 },
      { id: "gogoat", count: 54 },
      { id: "golisopod", count: 67 },
      { id: "grapploct", count: 49 },
      { id: "indeedee", count: 46 },
      { id: "indeedeef", count: 45 },
      { id: "inteleon", count: 62 },
      { id: "mabosstiff", count: 44 },
      { id: "mrmime", count: 78 },
      { id: "pawmot", count: 64 },
      { id: "perrserker", count: 74 },
      { id: "persian", count: 66 },
      { id: "persianalola", count: 73 },
      { id: "pincurchin", count: 48 },
      { id: "rillaboom", count: 67 },
      { id: "salamence", count: 62 },
      { id: "sirfetchd", count: 48 },
      { id: "squawkabilly", count: 43 },
      { id: "swalot", count: 62 },
      { id: "thievul", count: 51 },
      { id: "toxtricity", count: 68 },
      { id: "toxtricitylowkey", count: 68 },
      { id: "wigglytuff", count: 98 },
    ])("$id の learnset が $count 件になる", ({ id, count }) => {
      expect(championsLearnsets[id]).toBeDefined();
      expect(championsLearnsets[id].length).toBe(count);
    });

    it.each([
      { pokemonJa: "エースバーン", moveJa: "かえんボール" },
      { pokemonJa: "ゴリランダー", moveJa: "ドラムアタック" },
      { pokemonJa: "パーモット", moveJa: "さいきのいのり" },
      { pokemonJa: "インテレオン", moveJa: "ねらいうち" },
      { pokemonJa: "ストリンダー(ロー)", moveJa: "オーバードライブ" },
    ])("$pokemonJa は専用技「$moveJa」を覚える", ({ pokemonJa, moveJa }) => {
      const pokemonEn = pokemonNameResolver.toEnglish(pokemonJa);
      const moveEn = moveNameResolver.toEnglish(moveJa);
      expect(pokemonEn).toBeDefined();
      expect(moveEn).toBeDefined();

      const learnset = championsLearnsets[toDataId(pokemonEn!)];
      expect(learnset).toContain(toDataId(moveEn!));
    });
  });
  describe("レギュレーション M-D の追加ポケモン 23 種", () => {
    // 件数は攻略サイトのチャンピオンズ図鑑に載っている技の数
    it.each([
      { id: "cobalion", count: 56 },
      { id: "cryogonal", count: 46 },
      { id: "dondozo", count: 40 },
      { id: "flamigo", count: 49 },
      { id: "flygon", count: 78 },
      { id: "grafaiai", count: 55 },
      { id: "grumpig", count: 83 },
      { id: "heatran", count: 58 },
      { id: "kecleon", count: 58 },
      { id: "latias", count: 81 },
      { id: "latios", count: 80 },
      { id: "porygonz", count: 55 },
      { id: "regice", count: 52 },
      { id: "regidrago", count: 37 },
      { id: "regieleki", count: 43 },
      { id: "regigigas", count: 55 },
      { id: "regirock", count: 59 },
      { id: "registeel", count: 58 },
      { id: "seviper", count: 76 },
      { id: "tatsugiri", count: 32 },
      { id: "terrakion", count: 53 },
      { id: "virizion", count: 56 },
      { id: "zangoose", count: 78 },
    ])("$id の learnset が $count 件になる", ({ id, count }) => {
      expect(championsLearnsets[id].length).toBe(count);
    });

    it.each([
      { pokemonJa: "ヒードラン", moveJa: "マグマストーム" },
      { pokemonJa: "ラティアス", moveJa: "ミストボール" },
      { pokemonJa: "ラティオス", moveJa: "ラスターパージ" },
      { pokemonJa: "レジギガス", moveJa: "にぎりつぶす" },
      { pokemonJa: "レジエレキ", moveJa: "サンダープリズン" },
      { pokemonJa: "レジドラゴ", moveJa: "ドラゴンエナジー" },
      { pokemonJa: "ヘイラッシャ", moveJa: "いっちょうあがり" },
      { pokemonJa: "タギングル", moveJa: "うつしえ" },
      { pokemonJa: "ポリゴンＺ", moveJa: "テクスチャー２" },
    ])("$pokemonJa は専用技「$moveJa」を覚える", ({ pokemonJa, moveJa }) => {
      const pokemonEn = pokemonNameResolver.toEnglish(pokemonJa);
      const moveEn = moveNameResolver.toEnglish(moveJa);
      expect(championsLearnsets[toDataId(pokemonEn!)]).toContain(toDataId(moveEn!));
    });
  });

  describe("2026 年 12 月 2 日のバランス調整で使えるようになった技", () => {
    it.each([
      { moveJa: "じこあんじ", pokemonIds: ["alakazam", "starmie", "mrmime", "mawile", "altaria", "castform", "absol", "roserade", "weavile", "rotom", "rotomheat", "rotomwash", "rotomfrost", "rotomfan", "rotommow", "liepard", "musharna", "audino", "cofagrigus", "slurpuff", "drampa", "annihilape"] },
      { moveJa: "なまける", pokemonIds: ["emboar"] },
      { moveJa: "はねやすめ", pokemonIds: ["beedrill", "hydreigon"] },
      { moveJa: "おいかぜ", pokemonIds: ["emolga"] },
      { moveJa: "ワンダールーム", pokemonIds: ["umbreon"] },
      { moveJa: "じゃれつく", pokemonIds: ["vaporeon", "jolteon", "flareon", "espeon", "umbreon", "leafeon", "glaceon"] },
    ])("「$moveJa」を公式お知らせのポケモンすべてが覚える", ({ moveJa, pokemonIds }) => {
      const moveId = toDataId(moveNameResolver.toEnglish(moveJa)!);
      for (const pokemonId of pokemonIds) {
        expect(championsLearnsets[pokemonId], pokemonId).toContain(moveId);
      }
    });
  });
});
