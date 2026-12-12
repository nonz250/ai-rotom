import { describe, it, expect } from "vitest";
import { abilitiesById, toDataId } from "../../data-store";
import { abilityNameResolver } from "../../name-resolvers";

describe("get_ability_info logic", () => {
  describe("データ取得", () => {
    it("英語名から特性データが取得できる", () => {
      const entry = abilitiesById.get(toDataId("Blaze"));
      expect(entry).toBeDefined();
      expect(entry!.name).toBe("Blaze");
      expect(entry!.desc.length).toBeGreaterThan(0);
      expect(entry!.shortDesc.length).toBeGreaterThan(0);
    });

    it("日本語名から英語名に解決できる", () => {
      const englishName = abilityNameResolver.toEnglish("もうか");
      expect(englishName).toBe("Blaze");

      const entry = abilitiesById.get(toDataId(englishName!));
      expect(entry).toBeDefined();
      expect(entry!.name).toBe("Blaze");
    });

    it("英語名から日本語名に逆引きできる", () => {
      const jaName = abilityNameResolver.toJapanese("Blaze");
      expect(jaName).toBe("もうか");
    });

    it("日本語名からすべてのデータが復元できる", () => {
      const englishName = abilityNameResolver.toEnglish("てきおうりょく");
      expect(englishName).toBe("Adaptability");

      const entry = abilitiesById.get(toDataId(englishName!));
      expect(entry).toBeDefined();
      expect(entry!.name).toBe("Adaptability");
    });
  });

  describe("はどうのぼうご", () => {
    it("日本語名から英語名に解決でき、desc が返る", () => {
      const englishName = abilityNameResolver.toEnglish("はどうのぼうご");
      expect(englishName).toBe("Aura Guard");

      const entry = abilitiesById.get(toDataId(englishName!));
      expect(entry).toBeDefined();
      expect(entry!.desc.length).toBeGreaterThan(0);
    });

    it("英語名から特性データが取得でき、desc が返る", () => {
      const entry = abilitiesById.get(toDataId("Aura Guard"));
      expect(entry).toBeDefined();
      expect(entry!.name).toBe("Aura Guard");
      expect(entry!.desc.length).toBeGreaterThan(0);
    });
  });

  describe("ききかいひ", () => {
    it("日本語名から英語名に解決でき、desc が返る", () => {
      const englishName = abilityNameResolver.toEnglish("ききかいひ");
      expect(englishName).toBe("Emergency Exit");

      const entry = abilitiesById.get(toDataId(englishName!));
      expect(entry).toBeDefined();
      expect(entry!.desc.length).toBeGreaterThan(0);
    });

    it("英語名から特性データが取得でき、desc が返る", () => {
      const entry = abilitiesById.get(toDataId("Emergency Exit"));
      expect(entry).toBeDefined();
      expect(entry!.name).toBe("Emergency Exit");
      expect(entry!.desc.length).toBeGreaterThan(0);
    });
  });

  describe("メガシンカで得る特性の英語名", () => {
    it.each([
      { nameJa: "メガソーラー", name: "Mega Sol" },
      { nameJa: "とびだすハバネロ", name: "Spicy Spray" },
    ])("$nameJa は計算エンジンと同じ英語名 $name に解決され、日本語の説明が返る", ({ nameJa, name }) => {
      const englishName = abilityNameResolver.toEnglish(nameJa);
      expect(englishName).toBe(name);

      const entry = abilitiesById.get(toDataId(englishName!));
      expect(entry).toBeDefined();
      expect(entry!.nameJa).toBe(nameJa);
      expect(entry!.desc).toMatch(/[ぁ-ん]/);
    });

    it.each(["Mega Solar", "Spicy Extract"])(
      "計算エンジンにない英語名 %s の特性データを持たない",
      (name) => {
        expect(abilitiesById.get(toDataId(name))).toBeUndefined();
      },
    );
  });

  describe("追加特性 9 件", () => {
    // 件数が多いため table-driven に統一する
    it.each([
      { nameJa: "くさのけがわ", name: "Grass Pelt" },
      { nameJa: "ばんけん", name: "Guard Dog" },
      { nameJa: "リベロ", name: "Libero" },
      { nameJa: "サイコメイカー", name: "Psychic Surge" },
      { nameJa: "パンクロック", name: "Punk Rock" },
      { nameJa: "にげあし", name: "Run Away" },
      { nameJa: "こぼれダネ", name: "Seed Sower" },
      { nameJa: "はりこみ", name: "Stakeout" },
      { nameJa: "はがねのせいしん", name: "Steely Spirit" },
    ])(
      // Guard Dog / Stakeout / Libero は文言の確度が低いため、完全一致・部分一致は取らず非空のみ検証する
      "$nameJa（$name）が日英双方向で解決でき、desc / shortDesc が取得できる",
      ({ nameJa, name }) => {
        expect(abilityNameResolver.toEnglish(nameJa)).toBe(name);
        expect(abilityNameResolver.toJapanese(name)).toBe(nameJa);

        const entry = abilitiesById.get(toDataId(name));
        expect(entry).toBeDefined();
        expect(entry!.desc.length).toBeGreaterThan(0);
        expect(entry!.shortDesc.length).toBeGreaterThan(0);
      },
    );
  });

  describe("レギュレーション M-D で追加した特性 8 件", () => {
    it.each([
      { nameJa: "しれいとう", name: "Commander" },
      { nameJa: "きょうえん", name: "Costar" },
      { nameJa: "ダウンロード", name: "Download" },
      { nameJa: "りゅうのあぎと", name: "Dragon's Maw" },
      { nameJa: "とくじょう", name: "Special Order" },
      { nameJa: "どくぼうそう", name: "Toxic Boost" },
      { nameJa: "トランジスタ", name: "Transistor" },
      { nameJa: "みずがため", name: "Water Compaction" },
    ])(
      "$nameJa（$name）が日英双方向で解決でき、desc / shortDesc が取得できる",
      ({ nameJa, name }) => {
        expect(abilityNameResolver.toEnglish(nameJa)).toBe(name);
        expect(abilityNameResolver.toJapanese(name)).toBe(nameJa);

        const entry = abilitiesById.get(toDataId(name));
        expect(entry!.desc.length).toBeGreaterThan(0);
        expect(entry!.shortDesc.length).toBeGreaterThan(0);
      },
    );

    it("とくじょうは登場時にとくこうを 1 段階上げる", () => {
      const entry = abilitiesById.get(toDataId("Special Order"));
      expect(entry!.shortDesc).toBe("On switch-in, this Pokemon's Sp. Atk is raised by 1 stage.");
    });

    it("みずがためはみずタイプの技でダメージを受けるとぼうぎょを 2 段階上げる", () => {
      const entry = abilitiesById.get(toDataId("Water Compaction"));
      expect(entry!.shortDesc).toBe(
        "This Pokemon's Defense is raised 2 stages after it is damaged by a Water-type move.",
      );
    });
  });

  describe("2026 年 12 月 2 日のバランス調整", () => {
    it("もらいびの効果説明に、ほのおの威力アップがメガシンカ後も続くことが書かれている", () => {
      const entry = abilitiesById.get(toDataId(abilityNameResolver.toEnglish("もらいび")!));
      expect(entry!.desc).toContain("kept even if this Pokemon Mega Evolves");
      expect(entry!.shortDesc).toContain("kept after Mega Evolution");
    });

    it("すじがねいりの効果説明に、みがわりを無視することが書かれている", () => {
      const entry = abilitiesById.get(toDataId(abilityNameResolver.toEnglish("すじがねいり")!));
      expect(entry!.desc).toContain("ignore substitutes");
      expect(entry!.shortDesc).toContain("ignore substitutes");
    });
  });

  describe("存在しない特性", () => {
    it("toEnglish で存在しない日本語名は undefined を返す", () => {
      const result = abilityNameResolver.toEnglish("ない特性");
      expect(result).toBeUndefined();
    });

    it("toDataId で存在しない ID は Map に無い", () => {
      const entry = abilitiesById.get(toDataId("NoSuchAbility"));
      expect(entry).toBeUndefined();
    });
  });
});
