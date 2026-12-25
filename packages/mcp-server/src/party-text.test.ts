import { describe, expect, it } from "vitest";
import { UserFacingError } from "@ai-rotom/shared";
import {
  championsAbilities,
  championsItems,
  championsMoves,
  championsNatures,
  championsPokemon,
  getAbilityEntry,
  getPokemonEntry,
  megaEvolutions,
} from "./data-store.js";
import { toPartyTextMoveName } from "./party-text-errors.js";
import {
  DEFAULT_NATURE_NAME,
  mapPokesolResultToPartyMember,
  parsePokesolTextMultiple,
  splitPokesolTextBlocks,
} from "./party-text.js";

type ParsedPokemon = ReturnType<typeof parsePokesolTextMultiple>[number];

describe("splitPokesolTextBlocks", () => {
  it("空行で複数ブロックに分割する", () => {
    const text = `ガブリアス @ こだわりスカーフ
特性: さめはだ
能力補正: いじっぱり

ギャラドス @ たつじんのおび
特性: いかく
能力補正: ようき`;
    expect(splitPokesolTextBlocks(text)).toHaveLength(2);
  });

  it("CRLF 改行コードにも対応する", () => {
    const text =
      "ガブリアス\r\n特性: さめはだ\r\n能力補正: いじっぱり\r\n\r\nギャラドス\r\n特性: いかく\r\n能力補正: ようき";
    expect(splitPokesolTextBlocks(text)).toHaveLength(2);
  });

  it("末尾に連続改行があっても空ブロックを生成しない", () => {
    const text = `ガブリアス
特性: さめはだ
能力補正: いじっぱり


`;
    expect(splitPokesolTextBlocks(text)).toHaveLength(1);
  });

  it("空白のみのブロックは除外する", () => {
    const text = `ガブリアス
特性: さめはだ
能力補正: いじっぱり


ギャラドス
特性: いかく
能力補正: ようき`;
    expect(splitPokesolTextBlocks(text)).toHaveLength(2);
  });
});

describe("parsePokesolTextMultiple", () => {
  it("1 匹のみのポケソルテキストをパースする", () => {
    const text = `ガブリアス @ こだわりスカーフ
特性: さめはだ
能力補正: いじっぱり
170(2)-200(32)-115-90-100-167(32)
じしん / ドラゴンクロー / つのドリル / いわなだれ`;
    const results = parsePokesolTextMultiple(text);
    expect(results).toHaveLength(1);
    expect(results[0]!.pokemonName).toBe("ガブリアス");
    expect(results[0]!.itemName).toBe("こだわりスカーフ");
    expect(results[0]!.abilityNames).toEqual(["さめはだ"]);
    expect(results[0]!.natureName).toBe("いじっぱり");
    expect(results[0]!.moveNames).toEqual([
      "じしん",
      "ドラゴンクロー",
      "つのドリル",
      "いわなだれ",
    ]);
  });

  it("6 匹 (空行区切り) をパースする", () => {
    const member = (name: string): string =>
      `${name}\n特性: さめはだ\n能力補正: いじっぱり`;
    const text = [
      member("ガブリアス"),
      member("リザードン"),
      member("ピカチュウ"),
      member("ゲンガー"),
      member("カイリュー"),
      member("ハッサム"),
    ].join("\n\n");
    const results = parsePokesolTextMultiple(text);
    expect(results).toHaveLength(6);
    expect(results.map((r) => r.pokemonName)).toEqual([
      "ガブリアス",
      "リザードン",
      "ピカチュウ",
      "ゲンガー",
      "カイリュー",
      "ハッサム",
    ]);
  });

  it("パース失敗時にはブロック番号付きエラーを投げる", () => {
    const text = `ガブリアス
特性: さめはだ
能力補正: いじっぱり

これはめちゃくちゃな入力`;
    expect(() => parsePokesolTextMultiple(text)).toThrow(/ブロック 2/);
  });

  it("メガシンカ記法 `(メガ前特性)` をパースする", () => {
    const text = `バンギラス @ バンギラスナイト
特性: すなのちから(さめはだ)
能力補正: いじっぱり`;
    const results = parsePokesolTextMultiple(text);
    expect(results).toHaveLength(1);
    expect(results[0]!.abilityNames).toEqual(["すなのちから", "さめはだ"]);
  });

  it("`@` を省略した (持ち物なし) ポケモンをパースする", () => {
    const text = `ガブリアス
特性: さめはだ
能力補正: いじっぱり`;
    const results = parsePokesolTextMultiple(text);
    expect(results[0]!.itemName).toBeNull();
  });

  it("実数値行を省略した入力をパースする", () => {
    const text = `ガブリアス
特性: さめはだ
能力補正: いじっぱり
じしん / ドラゴンクロー`;
    const results = parsePokesolTextMultiple(text);
    expect(results[0]!.actualValue.hp).toBeNull();
    expect(results[0]!.evs.hp).toBe(0);
    expect(results[0]!.moveNames).toEqual(["じしん", "ドラゴンクロー"]);
  });

  it("技行を省略した入力をパースする", () => {
    const text = `ガブリアス
特性: さめはだ
能力補正: いじっぱり`;
    const results = parsePokesolTextMultiple(text);
    expect(results[0]!.moveNames).toEqual([]);
  });

  it.each([
    {
      label: "ポケモン",
      names: championsPokemon.map(({ nameJa }) => nameJa),
      toText: (name: string) => `${name}\n特性: さめはだ\n能力補正: いじっぱり`,
      read: (result: ParsedPokemon) => result.pokemonName,
    },
    {
      label: "持ち物",
      names: championsItems.map(({ nameJa }) => nameJa),
      toText: (name: string) =>
        `ガブリアス @ ${name}\n特性: さめはだ\n能力補正: いじっぱり`,
      read: (result: ParsedPokemon) => result.itemName,
    },
    {
      label: "特性",
      names: championsAbilities.map(({ nameJa }) => nameJa),
      toText: (name: string) => `ガブリアス\n特性: ${name}\n能力補正: いじっぱり`,
      read: (result: ParsedPokemon) => result.abilityNames[0],
    },
    {
      label: "性格",
      names: championsNatures.map(({ nameJa }) => nameJa),
      toText: (name: string) => `ガブリアス\n特性: さめはだ\n能力補正: ${name}`,
      read: (result: ParsedPokemon) => result.natureName,
    },
    {
      label: "技",
      names: championsMoves.map(({ nameJa }) => toPartyTextMoveName(nameJa)),
      toText: (name: string) =>
        `ガブリアス\n特性: さめはだ\n能力補正: いじっぱり\n${name}`,
      read: (result: ParsedPokemon) => result.moveNames[0],
    },
  ])("$labelの日本語名を、取り込みの案内どおりの表記で書けば、すべて書いたとおりに読む", ({ names, toText, read }) => {
    expect(names).not.toHaveLength(0);
    for (const name of names) {
      expect(read(parsePokesolTextMultiple(toText(name))[0]!)).toBe(name);
    }
  });
});

describe("mapPokesolResultToPartyMember", () => {
  function parsed(text: string) {
    return parsePokesolTextMultiple(text)[0]!;
  }

  it("パーサー出力を PartyMember に変換する (evs は atk/spe 互換名)", () => {
    const result = parsed(
      `ガブリアス @ こだわりスカーフ
特性: さめはだ
能力補正: いじっぱり
170(2)-200(32)-115-90-100-167(32)
じしん / ドラゴンクロー / つのドリル / いわなだれ`,
    );
    const { member, warnings } = mapPokesolResultToPartyMember(result, 1);
    expect(member.name).toBe("ガブリアス");
    expect(member.item).toBe("こだわりスカーフ");
    expect(member.ability).toBe("さめはだ");
    expect(member.nature).toBe("いじっぱり");
    expect(member.evs).toEqual({
      hp: 2,
      atk: 32,
      def: 0,
      spa: 0,
      spd: 0,
      spe: 32,
    });
    expect(member.moves).toEqual([
      "じしん",
      "ドラゴンクロー",
      "つのドリル",
      "いわなだれ",
    ]);
    expect(warnings).toEqual([]);
  });

  it("名前がメガシンカ前なら、メガ進化特性はメガ前特性 (preMega) を ability として保存し warning を記録する", () => {
    const result = parsed(
      `バンギラス @ バンギラスナイト
特性: すなのちから(さめはだ)
能力補正: いじっぱり`,
    );
    const { member, warnings } = mapPokesolResultToPartyMember(result, 3);
    expect(member.ability).toBe("さめはだ");
    expect(warnings.some((w) => w.includes("ブロック 3"))).toBe(true);
    expect(warnings.some((w) => w.includes("すなのちから"))).toBe(true);
  });

  it("名前がメガシンカ前なら、現在の特性が省略されていても括弧内の特性を ability として保存し warning を記録しない", () => {
    const result = parsed(
      `バンギラス @ バンギラスナイト
特性: (さめはだ)
能力補正: いじっぱり`,
    );
    expect(result.abilityNames).toEqual([null, "さめはだ"]);
    const { member, warnings } = mapPokesolResultToPartyMember(result, 1);
    expect(member.ability).toBe("さめはだ");
    expect(warnings.some((w) => w.includes("特性"))).toBe(false);
  });

  it("名前がメガシンカ前なら、括弧内が空の場合は現在の特性を ability として保存する", () => {
    const result = parsed(
      `バンギラス @ バンギラスナイト
特性: すなのちから()
能力補正: いじっぱり`,
    );
    expect(result.abilityNames).toEqual(["すなのちから", null]);
    const { member, warnings } = mapPokesolResultToPartyMember(result, 1);
    expect(member.ability).toBe("すなのちから");
    expect(warnings.some((w) => w.includes("特性"))).toBe(false);
  });

  it("名前がメガシンカ前なら、括弧内に複数の特性がある場合は末尾 (最も元の状態) を ability として保存する", () => {
    const result = parsed(
      `バンギラス @ バンギラスナイト
特性: すなのちから(いかく)(さめはだ)
能力補正: いじっぱり`,
    );
    const { member, warnings } = mapPokesolResultToPartyMember(result, 1);
    expect(member.ability).toBe("さめはだ");
    expect(warnings.some((w) => w.includes("すなのちから"))).toBe(true);
    expect(warnings.some((w) => w.includes("いかく"))).toBe(true);
  });

  it("名前がメガシンカ前なら、特性が省略された場合は ability を設定しない", () => {
    const result = parsed(
      `ガブリアス
特性:
能力補正: いじっぱり`,
    );
    const { member } = mapPokesolResultToPartyMember(result, 1);
    expect(member.ability).toBeUndefined();
  });

  it("性格が省略された場合はデフォルトを補完し warning を記録する", () => {
    const result = parsed(
      `ガブリアス
特性: さめはだ
能力補正:`,
    );
    const { member, warnings } = mapPokesolResultToPartyMember(result, 2);
    expect(member.nature).toBe(DEFAULT_NATURE_NAME);
    expect(warnings.some((w) => w.includes("ブロック 2"))).toBe(true);
    expect(warnings.some((w) => w.includes(DEFAULT_NATURE_NAME))).toBe(true);
  });

  it("全て 0 の SP は evs フィールド自体を省く", () => {
    const result = parsed(
      `ガブリアス
特性: さめはだ
能力補正: いじっぱり
170-200-115-90-100-167`,
    );
    const { member } = mapPokesolResultToPartyMember(result, 1);
    expect(member.evs).toBeUndefined();
  });

  it("技行がなければ moves を設定せず warning を記録する", () => {
    const result = parsed(
      `ガブリアス
特性: さめはだ
能力補正: いじっぱり`,
    );
    const { member, warnings } = mapPokesolResultToPartyMember(result, 1);
    expect(member.moves).toBeUndefined();
    expect(warnings.some((w) => w.includes("技行"))).toBe(true);
  });
});

describe("メガシンカするポケモンの特性の保存", () => {
  const BLOCK_NUMBER = 2;

  function importMember(heading: string, ability: string) {
    const [result] = parsePokesolTextMultiple(
      `${heading}\n特性: ${ability}\n能力補正: ひかえめ\nまもる`,
    );
    return mapPokesolResultToPartyMember(result!, BLOCK_NUMBER);
  }

  it.each([
    { name: "メガリザードンＹ", written: "ひでり(もうか)", saved: "ひでり" },
    { name: "メガリザードンＹ", written: "もうか(ひでり)", saved: "ひでり" },
    { name: "メガリザードンＹ", written: "ひでり", saved: "ひでり" },
    { name: "メガリザードンＹ", written: "ひでり()", saved: "ひでり" },
    { name: "メガリザードンＹ", written: "ひでり(いかく)", saved: "ひでり" },
    { name: "メガリザードンＸ", written: "かたいツメ(もうか)", saved: "かたいツメ" },
    { name: "メガバンギラス", written: "すなおこし", saved: "すなおこし" },
    { name: "メガバンギラス", written: "すなおこし(きんちょうかん)", saved: "すなおこし" },
  ])(
    "$name に「$written」と書けば、メガシンカ後の特性「$saved」を警告なしで保存する",
    ({ name, written, saved }) => {
      const { member, warnings } = importMember(name, written);

      expect(member).toMatchObject({ name, ability: saved });
      expect(warnings).toEqual([]);
    },
  );

  it.each([
    { heading: "メガリザードンＹ @ リザードナイトＹ", written: "もうか", replaced: "「もうか」" },
    { heading: "メガリザードンＹ @ リザードナイトＹ", written: "(もうか)", replaced: "「もうか」" },
    { heading: "メガリザードンＹ @ リザードナイトＹ", written: "サンパワー", replaced: "「サンパワー」" },
    {
      heading: "メガリザードンＹ @ リザードナイトＹ",
      written: "もうか(サンパワー)",
      replaced: "「もうか」「サンパワー」",
    },
    { heading: "メガリザードンＹ @ リザードナイトＸ", written: "もうか", replaced: "「もうか」" },
    { heading: "メガリザードンＹ", written: "もうか", replaced: "「もうか」" },
  ])(
    "「$heading」にメガシンカ前の特性「$written」だけを書けば、ひでりに置き換えて警告する",
    ({ heading, written, replaced }) => {
      const { member, warnings } = importMember(heading, written);

      expect(member.ability).toBe("ひでり");
      expect(warnings).toEqual([
        `ブロック 2: 「メガリザードンＹ」はメガシンカ後の名前なので、特性${replaced}をメガシンカ後の特性「ひでり」に置き換えて保存しました。`,
      ]);
    },
  );

  it.each([
    { name: "メガバンギラス", written: "きんちょうかん", saved: "すなおこし" },
    { name: "メガシャリタツ", written: "しれいとう", saved: "とくじょう" },
  ])(
    "$name にメガシンカ前の特性「$written」だけを書けば、「$saved」に置き換えて警告する",
    ({ name, written, saved }) => {
      const { member, warnings } = importMember(name, written);

      expect(member.ability).toBe(saved);
      expect(warnings).toEqual([
        `ブロック 2: 「${name}」はメガシンカ後の名前なので、特性「${written}」をメガシンカ後の特性「${saved}」に置き換えて保存しました。`,
      ]);
    },
  );

  it.each(["", "()"])(
    "名前がメガシンカ後で特性の値が「%s」なら、メガシンカ後の特性を補って警告する",
    (written) => {
      const { member, warnings } = importMember("メガリザードンＹ", written);

      expect(member.ability).toBe("ひでり");
      expect(warnings).toEqual([
        "ブロック 2: 特性が省略されていたため、「メガリザードンＹ」の特性「ひでり」を補完しました。",
      ]);
    },
  );

  it("名前がメガシンカ前なら、メガストーンを持っていてもメガシンカ前の特性を保存する", () => {
    const { member, warnings } = importMember(
      "リザードン @ リザードナイトＹ",
      "ひでり(もうか)",
    );

    expect(member.ability).toBe("もうか");
    expect(warnings).toEqual([
      "ブロック 2: メガ進化特性「ひでり」は無視し、メガ前特性「もうか」を ability として保存しました。",
    ]);
  });

  it.each(["いかく", "いかく(もうか)", "もうか(いかく)"])(
    "メガリザードンＹに、メガシンカの前後どちらの特性でもない名前を「%s」と書けばエラーにする",
    (written) => {
      expect(() => importMember("メガリザードンＹ", written)).toThrow(
        new UserFacingError(
          "ブロック 2: 特性「いかく」は、「メガリザードンＹ」の特性ではありません。メガシンカ後の特性「ひでり」を書くか、ポケモン名を直してください。",
        ),
      );
    },
  );

  it.each(["でたらめ", "でたらめ(もうか)", "ひでり(でたらめ)"])(
    "メガリザードンＹの特性の「%s」に実在しない特性があればエラーにする",
    (written) => {
      expect(() => importMember("メガリザードンＹ", written)).toThrow(
        "ブロック 2: 特性「でたらめ」が見つかりません",
      );
    },
  );

  it("メガシンカ後のすべてのポケモンで、メガシンカ前のどの特性を書いても、メガシンカ後の特性を保存する", () => {
    const cases = megaEvolutions.flatMap(({ pokemonId, megaPokemonId, abilityId }) =>
      getPokemonEntry(pokemonId).abilitiesJa.map((written) => ({
        name: getPokemonEntry(megaPokemonId).nameJa,
        written,
        saved: getAbilityEntry(abilityId).nameJa,
      })),
    );

    expect(cases).not.toEqual([]);
    for (const { name, written, saved } of cases) {
      expect(importMember(name, written).member, `${name} ${written}`).toMatchObject({
        name,
        ability: saved,
      });
    }
  });
});
