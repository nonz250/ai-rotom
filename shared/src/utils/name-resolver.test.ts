import { describe, it, expect } from "vitest";
import { isEnglishName, NameResolver, normalizeName } from "./name-resolver";
import { MAX_NAME_LENGTH } from "../schemas/party";
import type { NameEntry } from "./name-resolver";

const TEST_ENTRIES: NameEntry[] = [
  { id: "charizard", ja: "リザードン", en: "Charizard" },
  { id: "gyarados", ja: "ギャラドス", en: "Gyarados" },
  { id: "garchomp", ja: "ガブリアス", en: "Garchomp" },
  { id: "charizardmegax", ja: "メガリザードンX", en: "Charizard-Mega-X" },
  { id: "flamethrower", ja: "かえんほうしゃ", en: "Flamethrower" },
];

describe("NameResolver", () => {
  const resolver = new NameResolver(TEST_ENTRIES);

  it.each(["リザードン", "Charizard"])("日本語名でも英語名でも同じ ID を返す (%s)", (name) => {
    expect(resolver.findId(name)).toBe("charizard");
  });

  it.each(["ピカチュウ", "Pikachu", "charizard", ""])("知らない名前は undefined を返す (%j)", (name) => {
    expect(resolver.findId(name)).toBeUndefined();
  });

  it("英語名から日本語名を引き、知らない名前は undefined を返す", () => {
    expect(resolver.toJapanese("Charizard")).toBe("リザードン");
    expect(resolver.toJapanese("Pikachu")).toBeUndefined();
  });

  describe("suggestSimilar", () => {
    it("should suggest similar names for typos", () => {
      const suggestions = resolver.suggestSimilar("リザードソ");
      expect(suggestions).toContain("リザードン");
    });

    it.each(["Garchom", "garchomp", "GARCHOMP", "Ｇａｒｃｈｏｍ"])(
      "英字の入力 %s には、大文字と小文字の違いを数えずに、いちばん近い英語名を先頭に返す",
      (name) => {
        expect(resolver.suggestSimilar(name)[0]).toBe("Garchomp");
      },
    );

    it("英字だけの入力でも、かけ離れていれば候補を返さない", () => {
      expect(resolver.suggestSimilar("zzzzzzzz")).toEqual([]);
    });

    describe("ほかの英語名を持つ項目", () => {
      const resolverWithOtherNames = new NameResolver([
        {
          id: "aegislash",
          ja: "ギルガルド(シールドフォルム)",
          en: "Aegislash (Shield Forme)",
          otherEn: ["Aegislash", "Aegislash-Shield"],
        },
        { id: "garchomp", ja: "ガブリアス", en: "Garchomp" },
      ]);

      it.each([
        ["aegislash", ["Aegislash"]],
        ["aegislash-shiel", ["Aegislash-Shield", "Aegislash"]],
        ["Aegislash (Shield Form)", ["Aegislash (Shield Forme)", "Aegislash-Shield"]],
      ])("%s には、ほかの英語名も合わせて近い順に返す", (name, expected) => {
        expect(resolverWithOtherNames.suggestSimilar(name)).toEqual(expected);
      });

      it("日本語の入力には、ほかの英語名を返さない", () => {
        expect(resolverWithOtherNames.suggestSimilar("ギルガルド(シールドフォルム")).toEqual([
          "ギルガルド(シールドフォルム)",
        ]);
      });

      it("候補にするだけで、ほかの英語名から ID は引かない", () => {
        expect(resolverWithOtherNames.findId("Aegislash")).toBeUndefined();
      });
    });

    it("空文字には候補を返さない", () => {
      expect(resolver.suggestSimilar("")).toEqual([]);
    });

    it("should return empty for completely different input", () => {
      const suggestions = resolver.suggestSimilar("あいうえおかきくけこさしすせそ");
      expect(suggestions).toHaveLength(0);
    });

    it("正規化後の長さが名前の最大文字数ちょうどの入力には候補を返す", () => {
      const atLimit = "あ".repeat(MAX_NAME_LENGTH);
      const longNameResolver = new NameResolver([{ id: "atlimit", ja: atLimit, en: "AtLimit" }]);
      expect(longNameResolver.suggestSimilar(atLimit)).toEqual([atLimit]);
    });

    it("正規化後の長さが名前の最大文字数を超える入力には候補を返さない", () => {
      const overLimit = "あ".repeat(MAX_NAME_LENGTH + 1);
      const longNameResolver = new NameResolver([{ id: "overlimit", ja: overLimit, en: "OverLimit" }]);
      expect(longNameResolver.suggestSimilar(overLimit)).toEqual([]);
    });

    it("正規化で最大文字数を超える入力には、正規化前が最大文字数以内でも候補を返さない", () => {
      const expandingChar = "㍿";
      const expandedLength = expandingChar.normalize("NFKC").length;
      const input = expandingChar.repeat(Math.ceil((MAX_NAME_LENGTH + 1) / expandedLength));
      const normalized = input.normalize("NFKC");
      const expandingResolver = new NameResolver([{ id: "expanded", ja: normalized, en: "Expanded" }]);
      expect(input.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
      expect(expandingResolver.suggestSimilar(input)).toEqual([]);
    });
  });
});

describe("NameResolver 全角・半角の表記ゆれ", () => {
  const resolver = new NameResolver([
    { id: "thunderbolt", ja: "１０まんボルト", en: "Thunderbolt" },
    { id: "charizarditex", ja: "リザードナイトＸ", en: "Charizardite X" },
    { id: "charizardmegax", ja: "メガリザードンX", en: "Charizard-Mega-X" },
    { id: "garchomp", ja: "ガブリアス", en: "Garchomp" },
  ]);

  it("データが全角英数字でも半角英数字の入力で引ける", () => {
    expect(resolver.findId("10まんボルト")).toBe("thunderbolt");
    expect(resolver.findId("リザードナイトX")).toBe("charizarditex");
  });

  it("データが半角英数字でも全角英数字の入力で引ける", () => {
    expect(resolver.findId("メガリザードンＸ")).toBe("charizardmegax");
  });

  it("半角カタカナの入力でも引ける", () => {
    expect(resolver.findId("ｶﾞﾌﾞﾘｱｽ")).toBe("garchomp");
  });

  it("英語名から引いた日本語名はデータの表記のまま返す", () => {
    expect(resolver.toJapanese("Thunderbolt")).toBe("１０まんボルト");
  });

  it("類似候補は入力の表記ゆれを吸収して探す", () => {
    expect(resolver.suggestSimilar("10まんボル")).toContain("１０まんボルト");
  });
});

describe("isEnglishName", () => {
  it.each(["Garchomp", "Farfetch'd", "Tauros-Paldea-Aqua", "Pyroar ♂", "Pyroar♀"])("%s は英語名として扱う", (name) => {
    expect(isEnglishName(name)).toBe(true);
  });

  it.each(["", "ガブリアス", "メガリザードンX", "ニャオニクス(オス)", "カエンジシ♂"])("%j は英語名として扱わない", (name) => {
    expect(isEnglishName(name)).toBe(false);
  });
});

describe("normalizeName", () => {
  it.each([
    ["King’s Rock", "King's Rock"],
    ["King's Rock", "King's Rock"],
    ["１０まんボルト", "10まんボルト"],
  ])("%s を %s にそろえる", (name, expected) => {
    expect(normalizeName(name)).toBe(expected);
  });
});
