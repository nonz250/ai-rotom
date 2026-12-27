import { describe, expect, it } from "vitest";
import { isEnglishName, normalizeName, UserFacingError } from "@ai-rotom/shared";
import { championsPokemon, getAbilityEntry, getItemEntry } from "./data-store";
import {
  findItemId,
  resolveAbilityId,
  resolveItemId,
  resolveMoveId,
  resolveNatureId,
  resolvePokemonId,
  resolvePokemonReference,
  resolveTypeId,
} from "./name-resolvers";

describe("resolveAbilityId", () => {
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
    { nameJa: "りゅうのあぎと", name: "Dragon’s Maw" },
    { nameJa: "とくじょう", name: "Special Order" },
    { nameJa: "どくぼうそう", name: "Toxic Boost" },
    { nameJa: "トランジスタ", name: "Transistor" },
    { nameJa: "みずがため", name: "Water Compaction" },
    { nameJa: "メガソーラー", name: "Mega Sol" },
    { nameJa: "とびだすハバネロ", name: "Spicy Spray" },
  ])("日本語名 $nameJa と英語名 $name のどちらでも、同じ特性を引ける", ({ nameJa, name }) => {
    const { name: actualName, nameJa: actualNameJa } = getAbilityEntry(resolveAbilityId(nameJa));

    expect(actualName).toBe(name);
    expect(actualNameJa.normalize("NFKC")).toBe(nameJa.normalize("NFKC"));
    expect(resolveAbilityId(name)).toBe(resolveAbilityId(nameJa));
  });

  it.each(["Mega Solar", "Spicy Extract"])("チャンピオンズの英語名と違う %s はエラーにする", (name) => {
    expect(() => resolveAbilityId(name)).toThrow(`特性「${name}」が見つかりません。`);
  });
});

describe("resolveItemId", () => {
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
  ])("日本語名 $nameJa と英語名 $name のどちらでも、同じ持ち物を引ける", ({ nameJa, name }) => {
    const { name: actualName, nameJa: actualNameJa } = getItemEntry(resolveItemId(nameJa));

    expect(actualName).toBe(name);
    expect(actualNameJa.normalize("NFKC")).toBe(nameJa.normalize("NFKC"));
    expect(resolveItemId(name)).toBe(resolveItemId(nameJa));
  });
});

describe("findItemId", () => {
  it.each(["リザードナイトＸ", "Charizardite X"])("%s は、resolveItemId と同じ持ち物を引ける", (name) => {
    expect(findItemId(name)).toBe(resolveItemId(name));
  });

  it.each(["存在しない持ち物", ""])("「%s」は、エラーにせず undefined を返す", (name) => {
    expect(findItemId(name)).toBeUndefined();
  });
});

describe("resolvePokemonId", () => {
  it.each([
    ["ガブリアス", "Garchomp"],
    ["Garchomp", "Garchomp"],
    ["ｶﾞﾌﾞﾘｱｽ", "Garchomp"],
    ["メガリザードンX", "Mega-Charizard-X"],
    ["メガリザードンＸ", "Mega-Charizard-X"],
    ["Mega Charizard X", "Mega-Charizard-X"],
    ["ポリゴンZ", "Porygon-Z"],
    ["ポリゴンＺ", "Porygon-Z"],
    ["イッカネズミ(4ひきかぞく)", "Maushold-Family-of-Four"],
    ["イッカネズミ（４ひきかぞく）", "Maushold-Family-of-Four"],
  ])("日本語名でも英語名でも、全角でも半角でも引ける (%s)", (name, expected) => {
    expect(resolvePokemonId(name)).toBe(expected);
  });

  it("名前を打ち間違えると、似た名前を添えてエラーにする", () => {
    expect(() => resolvePokemonId("ガブリヤス")).toThrow(
      /^ポケモン「ガブリヤス」が見つかりません。 もしかして: .*ガブリアス/,
    );
  });

  it("英語名を打ち間違えると、似た英語名を添えてエラーにする", () => {
    expect(() => resolvePokemonId("Garchom")).toThrow(
      /^ポケモン「Garchom」が見つかりません。 もしかして: Garchomp/,
    );
  });

  it("以前の英語名を候補に加えても、今の英語名は候補に残る", () => {
    expect(() => resolvePokemonId("pyroar")).toThrow("もしかして: Pyroar, Pyroar ♂, Pyroar ♀");
  });

  it.each([
    ["Pyroar♂", "Pyroar ♂"],
    ["Pyroar♀", "Pyroar ♀"],
    ["Pyroa ♂", "Pyroar ♂"],
  ])("性別の記号を含む英語名を打ち間違えた %s には、%s を最初に示す", (name, suggestion) => {
    expect(() => resolvePokemonId(name)).toThrow(`もしかして: ${suggestion},`);
  });

  it("英語名はすべて英語名として、日本語名はどれも英語名でないとして扱う", () => {
    expect(championsPokemon.filter(({ name }) => !isEnglishName(normalizeName(name)))).toEqual([]);
    expect(championsPokemon.filter(({ nameJa }) => isEnglishName(normalizeName(nameJa)))).toEqual([]);
  });

  it.each([
    ["aegislash", "Aegislash", "Aegislash-Shield-Forme"],
    ["palafin", "Palafin", "Palafin-Zero-Form"],
    ["rotom-wash", "Rotom-Wash", "Wash-Rotom"],
    ["Charizard-Mega-Yy", "Charizard-Mega-Y", "Mega-Charizard-Y"],
  ])("以前の英語名に近い %s には %s を示し、その名前で引ける", (name, suggestion, id) => {
    expect(() => resolvePokemonId(name)).toThrow(
      new RegExp(`^ポケモン「${name}」が見つかりません。 もしかして: ${suggestion}(,|$)`),
    );
    expect(resolvePokemonId(suggestion)).toBe(id);
  });

  it.each(["", "zzzzzzzzzzzz"])(
    "似た名前がなければ、候補を付けずにエラーにする (%j)",
    (name) => {
      expect(() => resolvePokemonId(name)).toThrow(
        new UserFacingError(`ポケモン「${name}」が見つかりません。`),
      );
    },
  );

  it("オブジェクトの組み込みの項目名を、ポケモンの名前として引かない", () => {
    expect(() => resolvePokemonId("constructor")).toThrow("ポケモン「constructor」が見つかりません。");
  });

  it("呼び出し側が渡した呼び名でエラーにする", () => {
    expect(() => resolvePokemonId("zzzzzzzzzzzz", "ブロック 2: ポケモン名")).toThrow(
      new UserFacingError("ブロック 2: ポケモン名「zzzzzzzzzzzz」が見つかりません。"),
    );
  });
});

describe("フォルムを省いたポケモン名", () => {
  it.each([
    ["パルデアケンタロス", ["パルデアケンタロス(かくとう)", "パルデアケンタロス(ほのお)", "パルデアケンタロス(みず)"]],
    ["カエンジシ", ["カエンジシ(オスのすがた)", "カエンジシ(メスのすがた)"]],
    ["フラエッテ", ["フラエッテ(えいえんのはな)"]],
    ["メガフラエッテ", ["メガフラエッテ(えいえんのはな)"]],
    ["ニャオニクス", ["ニャオニクス(オス)", "ニャオニクス(メス)"]],
    ["メガニャオニクス", ["メガニャオニクス(オス)", "メガニャオニクス(メス)"]],
    ["ギルガルド", ["ギルガルド(シールドフォルム)", "ギルガルド(ブレードフォルム)"]],
    ["パンプジン", ["パンプジン(こだましゅ)", "パンプジン(ちゅうだましゅ)", "パンプジン(おおだましゅ)", "パンプジン(ギガだましゅ)"]],
    ["ルガルガン", ["ルガルガン(まひる)", "ルガルガン(まよなか)", "ルガルガン(たそがれ)"]],
    ["ストリンダー", ["ストリンダー(ハイ)", "ストリンダー(ロー)"]],
    ["イエッサン", ["イエッサン(オス)", "イエッサン(メス)"]],
    ["イダイトウ", ["イダイトウ(オス)", "イダイトウ(メス)"]],
    ["イキリンコ", ["イキリンコ(グリーンフェザー)", "イキリンコ(ブルーフェザー)", "イキリンコ(イエローフェザー)", "イキリンコ(ホワイトフェザー)"]],
    ["イルカマン", ["イルカマン(ナイーブ)", "イルカマン(マイティ)"]],
    ["シャリタツ", ["シャリタツ(そったすがた)", "シャリタツ(たれたすがた)", "シャリタツ(のびたすがた)"]],
    ["Paldean Tauros", ["Paldean Tauros (Combat Breed)", "Paldean Tauros (Blaze Breed)", "Paldean Tauros (Aqua Breed)"]],
  ])("%s は、どれかに決めずに、選べる名前を並べたエラーにする", (name, formNames) => {
    expect(() => resolvePokemonId(name)).toThrow(
      new UserFacingError(
        `ポケモン「${name}」はフォルムを省いた名前です。次の名前で指定してください: ${formNames.join(", ")}`,
      ),
    );
    for (const formName of formNames) {
      expect(() => resolvePokemonId(formName)).not.toThrow();
    }
  });

  it.each([
    ["イッカネズミ", "Maushold"],
    ["ロトム", "Rotom"],
    ["ポワルン", "Castform"],
    ["ゲッコウガ", "Greninja"],
    ["モルペコ", "Morpeko"],
  ])("%s は、ほかの姿があっても、それだけで 1 匹に決まる名前として引く", (name, expected) => {
    expect(resolvePokemonId(name)).toBe(expected);
  });

  it.each(["ネイティオ", "Xatu"])("チャンピオンズで使えない %s は、見つからないエラーにする", (name) => {
    expect(() => resolvePokemonId(name)).toThrow(`ポケモン「${name}」が見つかりません。`);
  });

  it("以前の正式な英語名は、選べる名前を並べずに引く", () => {
    expect(resolvePokemonId("Aegislash")).toBe("Aegislash-Shield-Forme");
    expect(resolvePokemonId("Pyroar")).toBe("Pyroar-Male");
  });

  it.each(["ギルガル", "", " ", "("])("名前の途中までや空の入力は、フォルムを省いた名前として扱わない (%j)", (name) => {
    expect(() => resolvePokemonId(name)).toThrow(`ポケモン「${name}」が見つかりません。`);
  });
});

describe("resolvePokemonReference", () => {
  it.each([
    ["ミミッキュ(ばれたすがた)", true],
    ["Mimikyu-Busted", true],
    ["ミミッキュ", false],
    ["Mimikyu", false],
  ])("%s が指すミミッキュの、ばけのかわが剥がれているかは %s", (name, isDisguiseBroken) => {
    expect(resolvePokemonReference(name)).toEqual({ id: "Mimikyu", isDisguiseBroken });
  });
});

describe("resolveMoveId", () => {
  it.each([
    ["じしん", "Earthquake"],
    ["Earthquake", "Earthquake"],
    ["１０まんボルト", "Thunderbolt"],
    ["10まんボルト", "Thunderbolt"],
  ])("日本語名でも英語名でも、全角でも半角でも引ける (%s)", (name, expected) => {
    expect(resolveMoveId(name)).toBe(expected);
  });

  it("名前を打ち間違えると、似た名前を添えてエラーにする", () => {
    expect(() => resolveMoveId("じしんx")).toThrow(
      /^技「じしんx」が見つかりません。 もしかして: .*じしん/,
    );
  });

  it("候補の名前を、呼び出し側が渡した書き方に変えて出す", () => {
    expect(() => resolveMoveId("じしんx", "技名", (name) => `<${name}>`)).toThrow(
      /^技名「じしんx」が見つかりません。 もしかして: .*<じしん>/,
    );
  });

  it("似た名前がなければ、候補を付けずにエラーにする", () => {
    expect(() => resolveMoveId("zzzzzzzzzzzz")).toThrow(
      new UserFacingError("技「zzzzzzzzzzzz」が見つかりません。"),
    );
  });
});

describe("アポストロフィのある英語名", () => {
  it.each([
    { resolve: resolveItemId, straight: "King's Rock", curly: "King’s Rock", nameJa: "おうじゃのしるし" },
    { resolve: resolveMoveId, straight: "King's Shield", curly: "King’s Shield", nameJa: "キングシールド" },
    { resolve: resolveAbilityId, straight: "Dragon's Maw", curly: "Dragon’s Maw", nameJa: "りゅうのあぎと" },
    { resolve: resolvePokemonId, straight: "Farfetch'd", curly: "Farfetch’d", nameJa: "カモネギ" },
  ])("$straight と $curly は、どちらも $nameJa を指す", ({ resolve, straight, curly, nameJa }) => {
    expect(resolve(straight)).toBe(resolve(nameJa));
    expect(resolve(curly)).toBe(resolve(nameJa));
  });
});

describe("resolveAbilityId / resolveItemId / resolveNatureId", () => {
  it.each([
    { resolve: resolveAbilityId, nameJa: "さめはだ", name: "Rough Skin", id: "Rough-Skin", typo: "さめはた", label: "特性" },
    { resolve: resolveItemId, nameJa: "いのちのたま", name: "Life Orb", id: "Life-Orb", typo: "いのちのたな", label: "持ち物" },
    { resolve: resolveNatureId, nameJa: "いじっぱり", name: "Adamant", id: "Adamant", typo: "いじっぱい", label: "性格" },
  ])("$label は日本語名でも英語名でも引け、見つからなければエラーにする", ({
    resolve,
    nameJa,
    name,
    id,
    typo,
    label,
  }) => {
    expect(resolve(nameJa)).toBe(id);
    expect(resolve(name)).toBe(id);
    expect(() => resolve(typo)).toThrow(
      new RegExp(`^${label}「${typo}」が見つかりません。 もしかして: .*${nameJa}`),
    );
    expect(() => resolve("zzzzzzzzzzzz")).toThrow(
      new UserFacingError(`${label}「zzzzzzzzzzzz」が見つかりません。`),
    );
  });
});

describe("resolveTypeId", () => {
  it.each(["ほのお", "Fire", "fire", "FIRE"])(
    "日本語名でも、大文字と小文字の違う英語名でも引ける (%s)",
    (name) => {
      expect(resolveTypeId(name)).toBe("Fire");
    },
  );

  it("半角カナの日本語名でも引ける", () => {
    expect(resolveTypeId("ﾄﾞﾗｺﾞﾝ")).toBe("Dragon");
  });

  it.each(["", "ステラ", "ほのう"])("ないタイプは、候補を付けずにエラーにする (%j)", (name) => {
    expect(() => resolveTypeId(name)).toThrow(
      new UserFacingError(`タイプ「${name}」が見つかりません。`),
    );
  });
});
