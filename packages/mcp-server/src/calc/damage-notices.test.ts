import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  getCatalog,
  getMega,
  getMoves,
  getPokemonAbilities,
  isItemId,
  isMoveId,
} from "@nonz250/pokemon-damage-calculator";
import type { ConditionsInput, PokemonInput } from "@ai-rotom/shared";
import { createCoreServer } from "../core-server";
import {
  championsPokemon,
  getItemEntry,
  getPokemonEntry,
  megaPokemonIds,
  megaStoneIdByPokemonId,
} from "../data-store";
import { CORE_INSTRUCTIONS } from "../instructions";
import { TOOL_RESPONSE_HINT_TEXT } from "../tool-response-hint";
import { describeDamageAssumptions, MAX_DAMAGE_MOVE_DESCRIPTION } from "./damage-assumptions";
import { resolveConditions, resolvePokemon } from "./damage-input";
import { damageNotices, preMegaAnalysisNotices } from "./damage-notices";
import { calculateMoveDamage, isOneHitKnockOutMove } from "./move-damage";

const MOVE_NAME = "かえんほうしゃ";
const OPPONENT: PokemonInput = { name: "ガブリアス", ability: "さめはだ" };
const CHARIZARD: PokemonInput = { name: "リザードン", ability: "もうか" };
const CHARIZARD_WITH_STONE_Y: PokemonInput = { ...CHARIZARD, item: "リザードナイトＹ" };
const CHARIZARD_Y_NOTICE =
  "リザードンはリザードナイトYを持っていますが、メガシンカ前の能力で計算しています。メガシンカ後は、name に「メガリザードンY」、ability に「ひでり」を指定すると計算できます。";

const SHIELD_FORME: PokemonInput = { name: "ギルガルド(シールドフォルム)" };
const BLADE_FORME: PokemonInput = { name: "ギルガルド(ブレードフォルム)" };
const SHIELD_FORME_NOTICE =
  "ギルガルド(シールドフォルム)は攻撃技を使うとギルガルド(ブレードフォルム)になるため、与えるダメージはギルガルド(ブレードフォルム)の能力で計算しています。受けるダメージを計算するときは、渡されたフォルムの能力を使います。";

const TORKOAL: PokemonInput = { name: "コータス", ability: "ひでり" };
const TORKOAL_NOTICE =
  "コータスの特性「ひでり」で変わる天候は、結果に入っていません。conditions.weather に Sun を指定すると計算に入ります。conditions.weather は、1 回の呼び出しで計算するすべての対面に掛かります。";
const TORKOAL_UNSUPPORTED_NOTICE =
  "コータスの特性「ひでり」で変わる天候は、このツールでは反映できません。calculate_damage_all_moves などで conditions.weather に Sun を指定すると、天候を入れたダメージを計算できます。ダブルでは conditions.battleFormat に doubles も指定します。";

const MEGA_SALAMENCE: PokemonInput = { name: "メガボーマンダ", ability: "いかく" };
const MEGA_SALAMENCE_ABILITY_NOTICE =
  "メガボーマンダの特性に「いかく」が指定されていますが、メガシンカ後の特性は「スカイスキン」です。ダメージの計算には、指定された「いかく」を使います。ability を省略すると、「スカイスキン」で計算します。";
const MEGA_SCIZOR: PokemonInput = { name: "メガハッサム", item: "いのちのたま" };
const MEGA_SCIZOR_ITEM_NOTICE =
  "メガハッサムの持ち物に「いのちのたま」が指定されていますが、対応するメガストーンは「ハッサムナイト」です。ダメージの計算には、指定された「いのちのたま」を使います。item を省略すると、「ハッサムナイト」を持つものとして計算します。";

function noticesOf(inputs: readonly PokemonInput[], conditions?: ConditionsInput): string[] {
  return damageNotices(inputs, { attackers: [], conditions, acceptsFieldConditions: true });
}

function omittedAbilityNotice(usedAbilities: string): string {
  return `ability の指定がないポケモンは、ダメージの計算に 1 つ目の特性を使います。1 つ目の特性は、${usedAbilities}です。ability を指定すると、その特性で計算します。`;
}

function namesInNotice(notice: string): string[] {
  const [beforeAbility] = notice.split("、ability に");
  return [...beforeAbility!.matchAll(/「(.+?)」/g)].map((match) => match[1]!.normalize("NFKC"));
}

function abilityInNotice(notice: string): string | undefined {
  return /ability に「(.+?)」/.exec(notice)?.[1];
}

describe("damageNotices のメガシンカの注意書き", () => {
  it.each([
    { item: "リザードナイトＹ", megaName: "メガリザードンY" },
    { item: "リザードナイトX", megaName: "メガリザードンX" },
    { item: "Charizardite X", megaName: "メガリザードンX" },
  ])("リザードンに $item を持たせると、$megaName だけを示す", ({ item, megaName }) => {
    const notices = noticesOf([{ ...CHARIZARD, item }]);

    expect(notices.map(namesInNotice)).toEqual([[megaName]]);
  });

  it("メガシンカ前の計算であることと、メガシンカ後を計算する指定を知らせる", () => {
    expect(noticesOf([CHARIZARD_WITH_STONE_Y])).toEqual([CHARIZARD_Y_NOTICE]);
  });

  it.each(["シャリタツ(そったすがた)", "シャリタツ(たれたすがた)", "シャリタツ(のびたすがた)"])(
    "%s は、どの姿でも同じメガシンカ後の名前を示す",
    (name) => {
      const [notice] = noticesOf([{ name, item: "シャリタツナイト" }]);

      expect(namesInNotice(notice!)).toEqual(["メガシャリタツ"]);
    },
  );

  it.each(["ゲッコウガ", "ゲッコウガ(きずなへんげ)"])(
    "%s にゲッコウガナイトを持たせると、メガゲッコウガを示す",
    (name) => {
      const [notice] = noticesOf([{ name, item: "ゲッコウガナイト" }]);

      expect(namesInNotice(notice!)).toEqual(["メガゲッコウガ"]);
      expect(abilityInNotice(notice!)).toBe("へんげんじざい");
    },
  );

  const MEGA_STONES = getCatalog("item")
    .filter(({ id }) => isItemId(id) && getMega(id) !== undefined)
    .map(({ name }) => name.ja);

  it("計算エンジンがメガストーンを 1 つ以上持つ", () => {
    expect(MEGA_STONES.length).toBeGreaterThan(0);
  });

  it.each(MEGA_STONES)(
    "%s を対応するポケモンに持たせると、メガシンカ後のポケモンとして計算できる名前と特性を示す",
    (item) => {
      const megas = getMega(resolvePokemon({ ...OPPONENT, item }).build.itemId!) ?? [];
      const holders = championsPokemon.flatMap((entry) => {
        const mega = megas.find(({ pokemonId }) => pokemonId === entry.id);
        return mega === undefined ? [] : [{ name: entry.name, mega }];
      });
      expect(holders).not.toEqual([]);

      for (const { name, mega } of holders) {
        const notice = noticesOf([{ name, item }]).find((text) => text.includes("メガシンカ前"));
        const megaNames = namesInNotice(notice ?? "");
        const ability = abilityInNotice(notice ?? "");
        expect(ability).toBeDefined();
        expect(megaNames).not.toEqual([]);
        for (const megaName of megaNames) {
          expect(resolvePokemon({ name: megaName, ability }).build).toMatchObject({
            pokemonId: mega.megaPokemonId,
            abilityId: mega.abilityId,
          });
        }
      }
    },
  );

  it.each<[string, PokemonInput]>([
    ["メガシンカ後の名前を渡した", { name: "メガリザードンＹ", item: "リザードナイトＹ" }],
    ["ほかのポケモンのメガストーンを持たせた", { ...OPPONENT, item: "リザードナイトＹ" }],
    ["メガストーンでない持ち物を持たせた", { name: "リザードン", item: "こだわりメガネ" }],
    ["持ち物を省略した", { name: "リザードン" }],
  ])("%sときは知らせない", (_label, input) => {
    const notices = noticesOf([input]);

    expect(notices.filter((notice) => notice.includes("メガシンカ"))).toEqual([]);
  });
});

describe("damageNotices のメガシンカ後の姿と違う特性と持ち物の注意書き", () => {
  function mismatchNoticesOf(input: PokemonInput): string[] {
    return noticesOf([input]).filter((notice) => notice.includes("が指定されていますが"));
  }

  it.each<[string, PokemonInput, string[]]>([
    ["特性だけが違えば、特性", MEGA_SALAMENCE, [MEGA_SALAMENCE_ABILITY_NOTICE]],
    ["持ち物だけが違えば、持ち物", MEGA_SCIZOR, [MEGA_SCIZOR_ITEM_NOTICE]],
    [
      "英語名でも、日本語名と同じ文で特性",
      { name: "Mega Salamence", ability: "Intimidate" },
      [MEGA_SALAMENCE_ABILITY_NOTICE],
    ],
    [
      "英語名でも、日本語名と同じ文で持ち物",
      { name: "Mega Scizor", item: "Life Orb" },
      [MEGA_SCIZOR_ITEM_NOTICE],
    ],
    [
      "両方が違えば、特性と持ち物",
      { ...MEGA_SCIZOR, ability: "むしのしらせ" },
      [
        "メガハッサムの特性に「むしのしらせ」が指定されていますが、メガシンカ後の特性は「テクニシャン」です。ダメージの計算には、指定された「むしのしらせ」を使います。ability を省略すると、「テクニシャン」で計算します。",
        MEGA_SCIZOR_ITEM_NOTICE,
      ],
    ],
  ])("%sが違うことと、省略したときの計算を知らせる", (_label, input, expected) => {
    expect(noticesOf([input])).toEqual(expected);
  });

  it.each([
    { name: "メガリザードンX", item: "リザードナイトＹ", megaStone: "リザードナイトX" },
    { name: "メガリザードンY", item: "リザードナイトＸ", megaStone: "リザードナイトY" },
  ])("$name に $item を渡すと、$megaStone が対応すると知らせる", ({ name, item, megaStone }) => {
    expect(mismatchNoticesOf({ name, item })).toEqual([
      expect.stringContaining(`対応するメガストーンは「${megaStone}」です`),
    ]);
  });

  it("どのメガシンカ後のポケモンも、メガシンカ後の特性と対応するメガストーンを渡すか、省略すると知らせない", () => {
    expect([...megaPokemonIds]).not.toEqual([]);
    for (const id of megaPokemonIds) {
      const { nameJa: name, abilitiesJa } = getPokemonEntry(id);
      const ability = abilitiesJa[0]!;
      const item = getItemEntry(megaStoneIdByPokemonId.get(id)!).nameJa;

      for (const input of [{ name }, { name, ability }, { name, item }, { name, ability, item }]) {
        expect(mismatchNoticesOf(input), JSON.stringify(input)).toEqual([]);
      }
    }
  });

  it.each<[string, PokemonInput]>([
    ["メガシンカ前の名前にメガシンカ後の特性を渡した", { name: "ボーマンダ", ability: "スカイスキン" }],
    ["メガシンカ前の名前にメガストーンでない持ち物を渡した", { name: "ハッサム", item: "いのちのたま" }],
    ["名前が「メガ」で始まる、メガシンカ前のポケモンを渡した", { name: "メガニウム", item: "いのちのたま" }],
    ["メガシンカしないポケモンを渡した", { name: "カバルドン", ability: "いかく", item: "いのちのたま" }],
  ])("%sときは知らせない", (_label, input) => {
    expect(mismatchNoticesOf(input)).toEqual([]);
  });

  it.each<[string, Partial<PokemonInput>]>([
    ["空文字の特性", { ability: "" }],
    ["存在しない特性", { ability: "存在しない特性" }],
    ["空文字の持ち物", { item: "" }],
    ["存在しない持ち物", { item: "存在しない持ち物" }],
  ])("%sは、注意書きにせずエラーにする", (_label, invalid) => {
    expect(() => noticesOf([{ name: "メガハッサム", ...invalid }])).toThrow("見つかりません");
  });
});

describe("preMegaAnalysisNotices", () => {
  const CHARIZARD_WITH_STONE_X: PokemonInput = { ...CHARIZARD, item: "リザードナイトＸ" };
  const CHARIZARD_X_ANALYSIS_NOTICE =
    "リザードンはリザードナイトXを持っていますが、メガシンカ前の姿で調べています。メガシンカ後は、name に「メガリザードンX」、ability に「かたいツメ」を指定すると調べられます。";
  const HP_OVER_MAX = 999;

  it("メガシンカ前の姿で調べたことと、メガシンカ後を調べる指定を知らせる", () => {
    expect(preMegaAnalysisNotices([CHARIZARD_WITH_STONE_X])).toEqual([CHARIZARD_X_ANALYSIS_NOTICE]);
  });

  it("英語名で渡しても、日本語名で渡したときと同じ文で知らせる", () => {
    expect(preMegaAnalysisNotices([{ name: "Charizard", item: "Charizardite X" }])).toEqual([
      CHARIZARD_X_ANALYSIS_NOTICE,
    ]);
  });

  it.each([
    { name: "リザードン", item: "リザードナイトＹ", megaName: "メガリザードンY", ability: "ひでり" },
    {
      name: "ニャオニクス(オス)",
      item: "ニャオニクスナイト",
      megaName: "メガニャオニクス(オス)",
      ability: "トレース",
    },
    {
      name: "ニャオニクス(メス)",
      item: "ニャオニクスナイト",
      megaName: "メガニャオニクス(メス)",
      ability: "トレース",
    },
  ])("$item を持つ $name には、$megaName と$abilityを案内する", ({ name, item, megaName, ability }) => {
    const [notice] = preMegaAnalysisNotices([{ name, item }]);

    expect(namesInNotice(notice!)).toEqual([megaName]);
    expect(abilityInNotice(notice!)).toBe(ability);
  });

  it.each(["partyA", "partyB"] as const)("引数の名前に %s を渡すと、主語に付ける", (field) => {
    expect(preMegaAnalysisNotices([CHARIZARD_WITH_STONE_X], field)).toEqual([
      `${field} の${CHARIZARD_X_ANALYSIS_NOTICE}`,
    ]);
  });

  it.each<[string, PokemonInput]>([
    ["メガシンカ後の名前を渡した", { name: "メガリザードンＸ", item: "リザードナイトＸ" }],
    ["ほかのポケモンのメガストーンを持たせた", { ...OPPONENT, item: "リザードナイトＸ" }],
    ["メガストーンでない持ち物を持たせた", { ...CHARIZARD, item: "こだわりメガネ" }],
    ["持ち物を省略した", CHARIZARD],
    ["持ち物を空文字にした", { ...CHARIZARD, item: "" }],
    ["存在しない持ち物を持たせた", { ...CHARIZARD, item: "存在しない持ち物" }],
  ])("%sときは知らせない", (_label, input) => {
    expect(preMegaAnalysisNotices([input])).toEqual([]);
  });

  it.each<[string, Partial<PokemonInput>]>([
    ["存在しない性格", { nature: "存在しない性格" }],
    ["最大 HP を超える残り HP", { currentHp: HP_OVER_MAX }],
  ])("分析に使わない%sを指定しても、エラーにせず知らせる", (_label, unused) => {
    const input = { ...CHARIZARD_WITH_STONE_X, ...unused };

    expect(() => resolvePokemon(input)).toThrow();
    expect(preMegaAnalysisNotices([input])).toEqual([CHARIZARD_X_ANALYSIS_NOTICE]);
  });
});

const FIELD_CHANGES = [
  { ability: "ひでり", condition: "weather", value: "Sun" },
  { ability: "あめふらし", condition: "weather", value: "Rain" },
  { ability: "すなおこし", condition: "weather", value: "Sand" },
  { ability: "ゆきふらし", condition: "weather", value: "Snow" },
  { ability: "エレキメイカー", condition: "terrain", value: "Electric" },
  { ability: "グラスメイカー", condition: "terrain", value: "Grassy" },
  { ability: "サイコメイカー", condition: "terrain", value: "Psychic" },
] as const;

describe("damageNotices の天候とフィールドの注意書き", () => {
  it.each(FIELD_CHANGES)(
    "$ability は conditions.$condition に $value を示して掛かる範囲を伝え、指定すると知らせない",
    ({ ability, condition, value }) => {
      const input = { ...OPPONENT, ability };

      const notices = noticesOf([input]);

      expect(notices).toEqual([expect.stringContaining(`特性「${ability}」`)]);
      expect(notices).toEqual([
        expect.stringContaining(`conditions.${condition} に ${value} を指定`),
      ]);
      expect(notices).toEqual([
        expect.stringContaining(`conditions.${condition} は、1 回の呼び出しで計算するすべての対面に掛かります。`),
      ]);
      expect(() => resolveConditions({ [condition]: value })).not.toThrow();
      expect(noticesOf([input], { [condition]: value })).toEqual([]);
    },
  );

  it.each<[string, ConditionsInput | undefined]>([
    ["バトル条件を省略した", undefined],
    ["天候を空文字にした", { weather: "" }],
    ["フィールドだけを指定した", { terrain: "Grassy" }],
  ])("%sときは、天候が結果に入っていないことを知らせる", (_label, conditions) => {
    expect(noticesOf([TORKOAL], conditions)).toEqual([TORKOAL_NOTICE]);
  });

  it("違う天候に変えるポケモンが複数いると、どの文でも conditions.weather がすべての対面に掛かることを知らせる", () => {
    const inputs = [TORKOAL, { name: "バンギラス", ability: "すなおこし" }];

    const notices = noticesOf(inputs);

    expect(notices).toEqual([TORKOAL_NOTICE, expect.stringContaining("weather に Sand を指定")]);
    expect(notices).toEqual(
      inputs.map(() => expect.stringContaining("conditions.weather は、1 回の呼び出しで計算するすべての対面に掛かります。")),
    );
  });

  it.each(["Sun", "はれ", "Rain"])("天候に %s を指定すると知らせない", (weather) => {
    expect(noticesOf([TORKOAL], { weather })).toEqual([]);
  });

  it("天候だけを指定しても、フィールドが結果に入っていないことを知らせる", () => {
    const input = { ...OPPONENT, ability: "エレキメイカー" };

    expect(noticesOf([input], { weather: "Sun" })).toEqual([
      expect.stringContaining("変わるフィールドは、結果に入っていません"),
    ]);
  });

  it("特性を省略したポケモンは、計算に使う特性で知らせる", () => {
    expect(noticesOf([{ name: "バンギラス" }])).toEqual([
      expect.stringContaining("特性「すなおこし」"),
      omittedAbilityNotice("バンギラスが「すなおこし」"),
    ]);
  });

  it.each([
    { name: "メガリザードンY", notice: "特性「ひでり」で変わる天候" },
    { name: "メガライチュウX", notice: "特性「エレキメイカー」で変わるフィールド" },
  ])("$nameの特性を省略すると、$noticeを知らせる", ({ name, notice }) => {
    expect(noticesOf([{ name }])).toEqual([expect.stringContaining(notice)]);
  });

  it.each([
    { name: "メガリザードンY", ability: "もうか" },
    { name: "メガライチュウX", ability: "せいでんき" },
  ])("$name にメガシンカ前の特性の $ability を渡すと、天候やフィールドではなく、特性が違うことだけを知らせる", ({ name, ability }) => {
    expect(noticesOf([{ name, ability }])).toEqual([
      expect.stringContaining(`${name}の特性に「${ability}」が指定されています`),
    ]);
  });

  it("メガシンカ後のポケモンはどれも特性が 1 つで、省略するとメガシンカ後の特性になる", () => {
    const megas = getCatalog("item").flatMap(({ id }) => (isItemId(id) ? (getMega(id) ?? []) : []));

    expect(megas.length).toBeGreaterThan(0);
    for (const { megaPokemonId, abilityId } of megas) {
      expect(getPokemonAbilities(megaPokemonId), megaPokemonId).toEqual([abilityId]);
    }
  });

  it.each(["すなはき", "こぼれダネ", "さめはだ"])(
    "場に出ても天候やフィールドを変えない%sでは知らせない",
    (ability) => {
      expect(noticesOf([{ ...OPPONENT, ability }])).toEqual([]);
    },
  );

  it("メガシンカと天候の両方に当てはまるポケモンでは、両方を知らせる", () => {
    expect(noticesOf([{ ...CHARIZARD_WITH_STONE_Y, ability: "ひでり" }])).toEqual([
      CHARIZARD_Y_NOTICE,
      expect.stringContaining("特性「ひでり」"),
    ]);
  });

  it.each(FIELD_CHANGES)(
    "天候とフィールドを受け取らないツールでは、$ability を反映できないと知らせる",
    ({ ability, condition, value }) => {
      const notices = damageNotices([{ ...OPPONENT, ability }], {
        attackers: [],
        acceptsFieldConditions: false,
      });

      expect(notices).toEqual([expect.stringContaining("このツールでは反映できません")]);
      expect(notices).toEqual([
        expect.stringContaining(
          `calculate_damage_all_moves などで conditions.${condition} に ${value} を指定`,
        ),
      ]);
    },
  );
});

describe("damageNotices の天候と合わないポワルンの注意書き", () => {
  const FORMS = [
    { name: "ポワルン(たいようのすがた)", weather: "Sun" },
    { name: "ポワルン(あまみずのすがた)", weather: "Rain" },
    { name: "ポワルン(ゆきぐものすがた)", weather: "Snow" },
  ];
  const WEATHERS = ["Sun", "Rain", "Sand", "Snow"];
  const NORMAL_FORM = "ポワルン";

  function mismatchedFormNotice(name: string): string {
    return `${name}は、conditions.weather の天候のときの姿ではありませんが、指定された姿のタイプで計算しています。天候に合わせて計算するには、name に「ポワルン」を指定してください。`;
  }

  it.each(
    FORMS.flatMap(({ name, weather: matching }) =>
      WEATHERS.filter((weather) => weather !== matching).map((weather) => ({ name, weather })),
    ),
  )("$name に合わない $weather を指定すると、姿のタイプで計算したことと直し方を知らせる", ({ name, weather }) => {
    expect(noticesOf([{ name }], { weather })).toEqual([mismatchedFormNotice(name)]);
  });

  it.each(["はれ", "にほんばれ", "sunny"])("天候を別名の %s で指定しても、合わない姿だけを知らせる", (weather) => {
    const [sunny, rainy] = FORMS;

    expect(noticesOf([sunny!, rainy!].map(({ name }) => ({ name })), { weather })).toEqual([
      mismatchedFormNotice(rainy!.name),
    ]);
  });

  it.each(FORMS)("$name に合う $weather を指定すると知らせない", ({ name, weather }) => {
    expect(noticesOf([{ name }], { weather })).toEqual([]);
  });

  it.each(WEATHERS)("天候が %s でも、姿を指定しないポワルンとほかのポケモンでは知らせない", (weather) => {
    expect(noticesOf([{ name: NORMAL_FORM }, { name: "ダイケンキ", ability: "げきりゅう" }], { weather })).toEqual([]);
  });

  it.each<[string, ConditionsInput | undefined]>([
    ["バトル条件を省略した", undefined],
    ["天候を空文字にした", { weather: "" }],
    ["フィールドだけを指定した", { terrain: "Grassy" }],
  ])("%sときは知らせない", (_label, conditions) => {
    expect(noticesOf(FORMS.map(({ name }) => ({ name })), conditions)).toEqual([]);
  });

  it("てんきや以外の特性を指定すると、天候で姿が変わらないので知らせない", () => {
    expect(noticesOf([{ name: "ポワルン(たいようのすがた)", ability: "ふゆう" }], { weather: "Rain" })).toEqual([]);
  });

  it.each(FORMS)("$weather の「ポワルン」は、計算機でも $name と同じダメージを受ける", ({ name, weather }) => {
    // みず・ほのお・いわのどれかは、3 つの姿とノーマルタイプの姿で相性が違う。
    const damageTo = (defenderName: string) =>
      ["ハイドロポンプ", "だいもんじ", "いわなだれ"].map(
        (moveName) =>
          calculateMoveDamage({
            attacker: OPPONENT,
            defender: { name: defenderName },
            moveName,
            conditions: { weather },
          }).result.damage,
      );
    const otherForms = FORMS.filter((form) => form.name !== name);

    expect(damageTo(NORMAL_FORM)).toEqual(damageTo(name));
    for (const other of otherForms) expect(damageTo(NORMAL_FORM)).not.toEqual(damageTo(other.name));
  });
});

describe("damageNotices の攻撃するとフォルムが変わるポケモンの注意書き", () => {
  function attackerNoticesOf(attacker: PokemonInput): string[] {
    return damageNotices([attacker, OPPONENT], {
      attackers: [attacker],
      acceptsFieldConditions: true,
    });
  }

  it.each<[string, PokemonInput]>([
    ["省略した", SHIELD_FORME],
    ["バトルスイッチにした", { ...SHIELD_FORME, ability: "バトルスイッチ" }],
  ])("特性を%sシールドフォルムが攻撃側にいると知らせる", (_label, attacker) => {
    expect(attackerNoticesOf(attacker)).toEqual([SHIELD_FORME_NOTICE]);
  });

  it.each<[string, PokemonInput]>([
    ["ブレードフォルム", BLADE_FORME],
    ["バトルスイッチでない特性のシールドフォルム", { ...SHIELD_FORME, ability: "さめはだ" }],
  ])("%sが攻撃側にいても知らせない", (_label, attacker) => {
    expect(attackerNoticesOf(attacker)).toEqual([]);
  });
});

describe("damageNotices の省略された特性の注意書き", () => {
  it.each([
    { name: "ガブリアス", usedAbility: "すながくれ", abilityCount: 2 },
    { name: "ピジョット", usedAbility: "するどいめ", abilityCount: 3 },
  ])(
    "特性が $abilityCount つある $name の特性を省略すると、計算に使った $usedAbility を知らせる",
    ({ name, usedAbility, abilityCount }) => {
      expect(getPokemonAbilities(resolvePokemon({ name }).build.pokemonId)).toHaveLength(
        abilityCount,
      );
      expect(noticesOf([{ name }])).toEqual([
        omittedAbilityNotice(`${name}が「${usedAbility}」`),
      ]);
    },
  );

  it.each(["ウォッシュロトム", "メガガブリアス", "ギルガルド(シールドフォルム)"])(
    "特性が 1 つしかない%sの特性を省略しても知らせない",
    (name) => {
      expect(noticesOf([{ name }])).toEqual([]);
    },
  );

  it.each([
    ["1 つ目の特性", "あついしぼう"],
    ["2 つ目の特性", "ちからもち"],
    ["ポケモンが持たない特性", "さめはだ"],
  ])("%sを指定すると知らせない", (_label, ability) => {
    expect(noticesOf([{ name: "マリルリ", ability }])).toEqual([]);
  });

  it("英語名で渡しても、日本語名で渡したときと同じ文で 1 回だけ知らせる", () => {
    expect(noticesOf([{ name: "Azumarill" }, { name: "マリルリ" }])).toEqual([
      omittedAbilityNotice("マリルリが「あついしぼう」"),
    ]);
  });

  it("同じポケモンの片方だけ特性を指定すると、省略したほうの特性だけを知らせる", () => {
    expect(noticesOf([OPPONENT, { name: "ガブリアス" }])).toEqual([
      omittedAbilityNotice("ガブリアスが「すながくれ」"),
    ]);
  });

  it("メガストーンを持つポケモンの特性を省略すると、メガシンカ前の特性を知らせる", () => {
    expect(noticesOf([{ name: "リザードン", item: "リザードナイトＹ" }])).toEqual([
      CHARIZARD_Y_NOTICE,
      omittedAbilityNotice("リザードンが「もうか」"),
    ]);
  });

  it("ポケモンがいなければ知らせない", () => {
    expect(noticesOf([])).toEqual([]);
  });
});

type Side = "attacker" | "defender";

interface ToolCall {
  name: string;
  argumentsOf: (attacker: PokemonInput, defender: PokemonInput) => Record<string, unknown>;
}

const SELECTION_TOOL_NAME = "analyze_selection";
const MATCHUP_TOOL_NAME = "analyze_matchup";

const DAMAGE_TOOLS: ToolCall[] = [
  {
    name: "calculate_damage_single",
    argumentsOf: (attacker, defender) => ({ attacker, defender, moveName: MOVE_NAME }),
  },
  {
    name: "calculate_damage_all_moves",
    argumentsOf: (attacker, defender) => ({
      attacker: { ...attacker, moves: [MOVE_NAME] },
      defender,
    }),
  },
  {
    name: "calculate_damage_party_matchup",
    argumentsOf: (attacker, defender) => ({
      myParty: [{ ...attacker, moves: [MOVE_NAME] }],
      opponentParty: [defender],
    }),
  },
  {
    name: "analyze_damage_range",
    argumentsOf: (attacker, defender) => ({ attacker, defender, moveName: MOVE_NAME }),
  },
  {
    name: MATCHUP_TOOL_NAME,
    argumentsOf: (attacker, defender) => ({
      pokemon1: { ...attacker, moves: [MOVE_NAME] },
      pokemon2: { ...defender, moves: [MOVE_NAME] },
    }),
  },
  {
    name: SELECTION_TOOL_NAME,
    argumentsOf: (attacker, defender) => ({
      myParty: [{ ...attacker, moves: [MOVE_NAME] }],
      opponentParty: [defender],
      battleFormat: "singles",
    }),
  },
];

/** 特性を省略すると補正が入らないタイプ相性の倍率を除いて、ダメージの結果だけを比べられるようにする。 */
function omittingTypeMultipliers(json: string): unknown {
  return JSON.parse(json, (key, value) =>
    key === "typeSummary" || key === "typeAdvantage" ? undefined : value,
  );
}

const SIDES: Side[] = ["attacker", "defender"];
const TOOL_SIDES = DAMAGE_TOOLS.flatMap((tool) =>
  SIDES.map((side) => ({ tool, toolName: tool.name, side })),
);

describe("ダメージを計算するツールの注意書き", () => {
  let client: Client;

  beforeAll(async () => {
    const server = createCoreServer(CORE_INSTRUCTIONS);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  });

  afterAll(async () => {
    await client.close();
  });

  async function callTool(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as { text: string }[];
    return { isError: result.isError === true, texts: content.map((item) => item.text) };
  }

  function argumentsWith(tool: ToolCall, side: Side, input: PokemonInput) {
    return side === "attacker"
      ? tool.argumentsOf(input, OPPONENT)
      : tool.argumentsOf(OPPONENT, input);
  }

  it("ダメージの前提を説明に持つツールは、ここで確かめるツールと一致する", async () => {
    const field = "damage";
    const sharedAssumptions = describeDamageAssumptions(field).split(field).at(-1)!;
    const { tools } = await client.listTools();

    const damageToolNames = tools
      .filter((tool) => tool.description?.includes(sharedAssumptions))
      .map((tool) => tool.name);

    expect(damageToolNames.sort()).toEqual(DAMAGE_TOOLS.map((tool) => tool.name).sort());
  });

  it.each(DAMAGE_TOOLS.map(({ name }) => name))(
    "%s の説明に、特性を省略すると 1 つ目の特性で計算し、使った特性を知らせることを書く",
    async (toolName) => {
      const { tools } = await client.listTools();
      const description = tools.find(({ name }) => name === toolName)?.description;

      expect(description).toContain(
        "ability を省略すると 1 つ目の特性で出し、特性が 2 つ以上あるポケモンなら、使った特性を注意書きで知らせる。",
      );
      expect(description).not.toContain("通常特性");
    },
  );

  it("ダメージを計算するツールの説明に、ギルガルドの与えるダメージと受けるダメージを出すフォルムを書く", async () => {
    const { tools } = await client.listTools();

    for (const { name } of DAMAGE_TOOLS) {
      expect(tools.find((tool) => tool.name === name)?.description, name).toContain(
        "ギルガルド(シールドフォルム)が与えるダメージは、特性がバトルスイッチならブレードフォルムの能力で出し、受けるダメージは渡されたフォルムの能力で出す。攻撃したあとに受けるダメージは、name にギルガルド(ブレードフォルム)を指定して確かめる。",
      );
    }
  });

  it.each(TOOL_SIDES)(
    "$toolName は $side のメガストーンを、結果の JSON を変えずに同じ文で知らせる",
    async ({ tool, side }) => {
      const withStone = await callTool(
        tool.name,
        argumentsWith(tool, side, CHARIZARD_WITH_STONE_Y),
      );
      const withoutItem = await callTool(
        tool.name,
        argumentsWith(tool, side, CHARIZARD),
      );

      expect(withoutItem.isError).toBe(false);
      expect(withoutItem.texts).toEqual([withoutItem.texts[0], TOOL_RESPONSE_HINT_TEXT]);
      expect(withStone.texts).toEqual([
        withoutItem.texts[0],
        `注意\n- ${CHARIZARD_Y_NOTICE}`,
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    },
  );

  it.each(
    TOOL_SIDES.flatMap((toolSide) => [
      { ...toolSide, label: "特性", input: MEGA_SALAMENCE, notice: MEGA_SALAMENCE_ABILITY_NOTICE },
      { ...toolSide, label: "持ち物", input: MEGA_SCIZOR, notice: MEGA_SCIZOR_ITEM_NOTICE },
    ]),
  )(
    "$toolName は $side のメガシンカ後のポケモンの $label が違うことを知らせる",
    async ({ tool, side, input, notice }) => {
      const { isError, texts } = await callTool(tool.name, argumentsWith(tool, side, input));

      expect(isError).toBe(false);
      expect(texts.slice(1)).toEqual([`注意\n- ${notice}`, TOOL_RESPONSE_HINT_TEXT]);
    },
  );

  it.each(TOOL_SIDES)(
    "$toolName は $side のメガシンカ後のポケモンに、メガシンカ後の特性と対応するメガストーンを渡すか、両方を省略すると知らせない",
    async ({ tool, side }) => {
      const name = "メガハッサム";
      const matching = { name, ability: "テクニシャン", item: "ハッサムナイト" };

      for (const input of [matching, { name }]) {
        const { isError, texts } = await callTool(tool.name, argumentsWith(tool, side, input));

        expect(isError).toBe(false);
        expect(texts.slice(1)).toEqual([TOOL_RESPONSE_HINT_TEXT]);
      }
    },
  );

  it.each([
    {
      attacker: MEGA_SALAMENCE,
      defender: { name: "カバルドン", ability: "すなのちから" },
      moveName: "すてみタックル",
      expected: { min: 55, max: 65, koChance: "確定 4 発 / 乱数 3 発 (27.1%)" },
    },
    {
      attacker: MEGA_SCIZOR,
      defender: { name: "サーナイト", ability: "シンクロ" },
      moveName: "バレットパンチ",
      expected: { min: 174, max: 211, koChance: "確定 1 発" },
    },
  ])(
    "$attacker.name の $moveName は、注意書きを出しても、指定された特性と持ち物で計算する",
    async ({ expected, ...args }) => {
      const { texts } = await callTool("calculate_damage_single", args);

      expect(JSON.parse(texts[0]!)).toMatchObject(expected);
    },
  );

  it.each(TOOL_SIDES)(
    "$toolName は $side の特性で変わる天候が、結果に入っていないことを知らせる",
    async ({ tool, side }) => {
      const { texts } = await callTool(tool.name, argumentsWith(tool, side, TORKOAL));

      const notice =
        tool.name === SELECTION_TOOL_NAME ? TORKOAL_UNSUPPORTED_NOTICE : TORKOAL_NOTICE;
      expect(texts.slice(1)).toEqual([`注意\n- ${notice}`, TOOL_RESPONSE_HINT_TEXT]);
    },
  );

  it.each(TOOL_SIDES.filter(({ toolName }) => toolName !== SELECTION_TOOL_NAME))(
    "$toolName は $side のポワルンの姿が天候と合わないことを知らせる",
    async ({ tool, side }) => {
      const { isError, texts } = await callTool(tool.name, {
        ...argumentsWith(tool, side, { name: "ポワルン(たいようのすがた)" }),
        conditions: { weather: "Rain" },
      });

      expect(isError).toBe(false);
      expect(texts.slice(1)).toEqual([
        expect.stringMatching(/^注意\n- ポワルン\(たいようのすがた\)は、conditions\.weather の天候のときの姿ではありませんが/),
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    },
  );

  it.each(TOOL_SIDES.filter(({ toolName }) => toolName !== SELECTION_TOOL_NAME))(
    "$toolName は $side の特性で変わる天候を指定すると知らせない",
    async ({ tool, side }) => {
      const { isError, texts } = await callTool(tool.name, {
        ...argumentsWith(tool, side, TORKOAL),
        conditions: { weather: "Sun" },
      });

      expect(isError).toBe(false);
      expect(texts.slice(1)).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    },
  );

  it.each([
    {
      attacker: { name: "マリルリ" },
      defender: OPPONENT,
      moveName: "アクアジェット",
      omittedSide: "attacker",
      usedAbility: "マリルリが「あついしぼう」",
      omittedDamage: { min: 15, max: 18 },
      specifiedAbility: "ちからもち",
      specifiedDamage: { min: 28, max: 34 },
    },
    {
      attacker: { name: "ニンフィア" },
      defender: OPPONENT,
      moveName: "ハイパーボイス",
      omittedSide: "attacker",
      usedAbility: "ニンフィアが「メロメロボディ」",
      omittedDamage: { min: 43, max: 51 },
      specifiedAbility: "フェアリースキン",
      specifiedDamage: { min: 152, max: 180 },
    },
    {
      attacker: OPPONENT,
      defender: { name: "カイリュー" },
      moveName: "げきりん",
      omittedSide: "defender",
      usedAbility: "カイリューが「せいしんりょく」",
      omittedDamage: { min: 176, max: 210 },
      specifiedAbility: "マルチスケイル",
      specifiedDamage: { min: 88, max: 105 },
    },
  ] as const)(
    "$moveName の $omittedSide の特性を省略すると $usedAbility と知らせ、$specifiedAbility を指定するとその特性で計算して知らせない",
    async ({
      attacker,
      defender,
      moveName,
      omittedSide,
      usedAbility,
      omittedDamage,
      specifiedAbility,
      specifiedDamage,
    }) => {
      const args = { attacker, defender, moveName };
      const omitted = await callTool("calculate_damage_single", args);
      const specified = await callTool("calculate_damage_single", {
        ...args,
        [omittedSide]: { ...args[omittedSide], ability: specifiedAbility },
      });

      expect(JSON.parse(omitted.texts[0]!)).toMatchObject(omittedDamage);
      expect(omitted.texts.slice(1)).toEqual([
        `注意\n- ${omittedAbilityNotice(usedAbility)}`,
        TOOL_RESPONSE_HINT_TEXT,
      ]);
      expect(JSON.parse(specified.texts[0]!)).toMatchObject(specifiedDamage);
      expect(specified.texts.slice(1)).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    },
  );

  it.each(TOOL_SIDES)(
    "$toolName は $side の省略された特性を知らせ、ダメージと確定数は 1 つ目の特性を指定したときと同じになる",
    async ({ tool, side }) => {
      const omitted = await callTool(tool.name, argumentsWith(tool, side, { name: "マリルリ" }));
      const specified = await callTool(
        tool.name,
        argumentsWith(tool, side, { name: "マリルリ", ability: "あついしぼう" }),
      );

      expect(specified.isError).toBe(false);
      expect(omittingTypeMultipliers(omitted.texts[0]!)).toEqual(
        omittingTypeMultipliers(specified.texts[0]!),
      );
      expect(omitted.texts[1]!.split("\n")).toContain(
        `- ${omittedAbilityNotice("マリルリが「あついしぼう」")}`,
      );
      expect(specified.texts.slice(1)).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    },
  );

  it.each([
    { toolName: "calculate_damage_party_matchup", options: {} },
    { toolName: SELECTION_TOOL_NAME, options: { battleFormat: "singles" } },
  ])(
    "$toolName は両方のパーティの省略された特性を 1 行にまとめ、同じポケモンは 1 回だけ知らせる",
    async ({ toolName, options }) => {
      const toParty = (names: string[]) => names.map((name) => ({ name }));

      const { isError, texts } = await callTool(toolName, {
        myParty: toParty(["マリルリ", "ニンフィア", "カイリュー", "ガブリアス", "メタグロス", "カバルドン"]),
        opponentParty: toParty(["ガブリアス", "カイリュー", "バンギラス", "マリルリ", "ニンフィア", "メタグロス"]),
        ...options,
      });

      expect(isError).toBe(false);
      expect(texts[1]!.split("\n").filter((line) => line.includes("1 つ目の特性"))).toEqual([
        `- ${omittedAbilityNotice(
          "マリルリが「あついしぼう」、ニンフィアが「メロメロボディ」、カイリューが「せいしんりょく」、ガブリアスが「すながくれ」、メタグロスが「クリアボディ」、カバルドンが「すなおこし」、バンギラスが「すなおこし」",
        )}`,
      ]);
    },
  );

  it.each(["singles", "doubles"])(
    "analyze_selection は battleFormat が %s でも、ダブルで足す指定を含む同じ文で知らせる",
    async (battleFormat) => {
      const { isError, texts } = await callTool(SELECTION_TOOL_NAME, {
        myParty: [{ ...TORKOAL, moves: [MOVE_NAME] }],
        opponentParty: [OPPONENT],
        battleFormat,
      });

      expect(isError).toBe(false);
      expect(texts.slice(1)).toEqual([
        `注意\n- ${TORKOAL_UNSUPPORTED_NOTICE}`,
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    },
  );

  it.each(
    ["calculate_damage_party_matchup", SELECTION_TOOL_NAME].flatMap((toolName) => [
      { toolName, name: "リザードン", input: CHARIZARD_WITH_STONE_Y, notice: CHARIZARD_Y_NOTICE },
      { toolName, name: "メガハッサム", input: MEGA_SCIZOR, notice: MEGA_SCIZOR_ITEM_NOTICE },
    ]),
  )(
    "$toolName は両方のパーティに同じ $name がいても、同じ注意書きを 1 回だけ出す",
    async ({ toolName, input, notice }) => {
      const tool = DAMAGE_TOOLS.find(({ name }) => name === toolName)!;

      const { texts } = await callTool(toolName, tool.argumentsOf(input, input));

      expect(texts[1]).toBe(`注意\n- ${notice}`);
    },
  );

  it.each(DAMAGE_TOOLS.map((tool) => ({ tool, toolName: tool.name })))(
    "$toolName は、攻撃側のシールドフォルムをブレードフォルムの能力で計算したことを知らせ、ブレードフォルムでは知らせない",
    async ({ tool }) => {
      const shield = await callTool(tool.name, tool.argumentsOf(SHIELD_FORME, OPPONENT));
      const blade = await callTool(tool.name, tool.argumentsOf(BLADE_FORME, OPPONENT));

      expect(shield.texts.slice(1)).toEqual([
        `注意\n- ${SHIELD_FORME_NOTICE}`,
        TOOL_RESPONSE_HINT_TEXT,
      ]);
      expect(blade.isError).toBe(false);
      expect(blade.texts.slice(1)).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    },
  );

  it.each(
    DAMAGE_TOOLS.filter(({ name }) => name !== MATCHUP_TOOL_NAME).map((tool) => ({
      tool,
      toolName: tool.name,
    })),
  )("$toolName は、シールドフォルムが防御側にしかいなければ知らせない", async ({ tool }) => {
    const { isError, texts } = await callTool(tool.name, tool.argumentsOf(OPPONENT, SHIELD_FORME));

    expect(isError).toBe(false);
    expect(texts.slice(1)).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });

  it.each([
    ["pokemon2 だけ", OPPONENT],
    ["両方", SHIELD_FORME],
  ])("analyze_matchup は、シールドフォルムが%sにいるとき、1 回だけ知らせる", async (_label, pokemon1) => {
    const { texts } = await callTool(MATCHUP_TOOL_NAME, {
      pokemon1: { ...pokemon1, moves: [MOVE_NAME] },
      pokemon2: { ...SHIELD_FORME, moves: [MOVE_NAME] },
    });

    expect(texts.slice(1)).toEqual([`注意\n- ${SHIELD_FORME_NOTICE}`, TOOL_RESPONSE_HINT_TEXT]);
  });

  it.each([
    { attacker: CHARIZARD_WITH_STONE_Y, moveName: "おにび" },
    { attacker: SHIELD_FORME, moveName: "キングシールド" },
    { attacker: { name: "マリルリ" }, moveName: "まもる" },
  ])("変化技の$moveName の指定でエラーになるときは、注意書きを付けない", async ({ attacker, moveName }) => {
    const { isError, texts } = await callTool("calculate_damage_single", {
      attacker,
      defender: OPPONENT,
      moveName,
    });

    expect(isError).toBe(true);
    expect(texts).toEqual([expect.stringContaining("変化技")]);
  });

  it("変化技だけを指定されて結果が空でも、省略された特性を、計算したとは言わずに知らせる", async () => {
    const { isError, texts } = await callTool("calculate_damage_all_moves", {
      attacker: { name: "マリルリ", moves: ["まもる"] },
      defender: OPPONENT,
    });

    expect(isError).toBe(false);
    expect(JSON.parse(texts[0]!)).toMatchObject({ results: [] });
    expect(texts.slice(1)).toEqual([
      `注意\n- ${omittedAbilityNotice("マリルリが「あついしぼう」")}`,
      TOOL_RESPONSE_HINT_TEXT,
    ]);
  });

  describe("一撃必殺の技の注意書き", () => {
    const HIPPOWDON: PokemonInput = { name: "カバルドン", ability: "すなのちから" };
    const KINGAMBIT: PokemonInput = { name: "ドドゲザン", ability: "そうだいしょう" };
    const GENGAR: PokemonInput = { name: "ゲンガー", ability: "のろわれボディ" };
    const AGGRON: PokemonInput = { name: "ボスゴドラ", ability: "がんじょう" };
    const MAMOSWINE: PokemonInput = { name: "マンムー", ability: "どんかん" };
    const ONE_HIT_KNOCK_OUT_MOVES = ["じわれ", "つのドリル", "ハサミギロチン", "ぜったいれいど"];

    function noticeOf(move: string): string {
      return `カバルドンの${move}は一撃必殺の技です。ダメージと確定数は技が当たる前提の値で、命中率を考えていません。命中率は get_move_info で確認できます。`;
    }

    async function noticesWith(
      toolName: string,
      moves: string[],
      opponentParty: PokemonInput[],
    ): Promise<string[]> {
      const { isError, texts } = await callTool(toolName, {
        myParty: [{ ...HIPPOWDON, moves }],
        opponentParty,
        ...(toolName === SELECTION_TOOL_NAME ? { battleFormat: "singles" } : {}),
      });
      expect(isError).toBe(false);
      return texts.slice(1);
    }

    const MAX_DAMAGE_MOVE_TOOL_NAMES = ["calculate_damage_party_matchup", SELECTION_TOOL_NAME];

    it("一撃必殺の技を比較から外すことを、最大ダメージの技だけを返すツールの説明にだけ書く", async () => {
      const { tools } = await client.listTools();

      const toolNames = tools
        .filter(({ description }) => description?.includes(MAX_DAMAGE_MOVE_DESCRIPTION))
        .map(({ name }) => name);

      expect(toolNames.sort()).toEqual([...MAX_DAMAGE_MOVE_TOOL_NAMES].sort());
    });

    it("説明に挙げた技は、比較から外す技と過不足なく一致する", () => {
      const described = /一撃必殺の技（(.+?)）/.exec(MAX_DAMAGE_MOVE_DESCRIPTION)?.[1]?.split("・");
      const excluded = getCatalog("move")
        .filter(({ id }) => isMoveId(id) && isOneHitKnockOutMove(getMoves(id)))
        .map(({ name }) => name.ja);

      expect(described?.sort()).toEqual(excluded.sort());
      expect(excluded).toEqual([...ONE_HIT_KNOCK_OUT_MOVES].sort());
    });

    describe.each(MAX_DAMAGE_MOVE_TOOL_NAMES)("%s", (toolName) => {
      it.each(ONE_HIT_KNOCK_OUT_MOVES)(
        "%s だけを指定すると、命中率を考えていないことを知らせる",
        async (move) => {
          expect(await noticesWith(toolName, [move], [KINGAMBIT])).toEqual([
            `注意\n- ${noticeOf(move)}`,
            TOOL_RESPONSE_HINT_TEXT,
          ]);
        },
      );

      it("ほかの技がすべて無効の相手に一撃必殺の技を返すと知らせる", async () => {
        expect(await noticesWith(toolName, ["じわれ", "のしかかり"], [GENGAR])).toEqual([
          `注意\n- ${noticeOf("じわれ")}`,
          TOOL_RESPONSE_HINT_TEXT,
        ]);
      });

      it("ほかの技を返すと知らせない", async () => {
        expect(await noticesWith(toolName, ["じわれ", "じしん"], [KINGAMBIT])).toEqual([
          TOOL_RESPONSE_HINT_TEXT,
        ]);
      });

      it.each([
        { move: "じわれ", defender: CHARIZARD },
        { move: "じわれ", defender: AGGRON },
        { move: "ぜったいれいど", defender: MAMOSWINE },
      ])("$move が効かない$defender.name だけなら知らせない", async ({ move, defender }) => {
        expect(await noticesWith(toolName, [move], [defender])).toEqual([TOOL_RESPONSE_HINT_TEXT]);
      });

      it("2 匹の相手に同じ一撃必殺の技を返しても、1 回だけ知らせる", async () => {
        expect(await noticesWith(toolName, ["じわれ"], [KINGAMBIT, GENGAR])).toEqual([
          `注意\n- ${noticeOf("じわれ")}`,
          TOOL_RESPONSE_HINT_TEXT,
        ]);
      });

      it("ほかの技を返す相手がいても、一撃必殺の技を返す相手がいれば知らせる", async () => {
        expect(
          await noticesWith(toolName, ["じわれ", "のしかかり"], [KINGAMBIT, GENGAR]),
        ).toEqual([`注意\n- ${noticeOf("じわれ")}`, TOOL_RESPONSE_HINT_TEXT]);
      });
    });

    it.each<[string, Record<string, unknown>]>([
      ["calculate_damage_single", { attacker: HIPPOWDON, defender: KINGAMBIT, moveName: "じわれ" }],
      [
        "calculate_damage_all_moves",
        { attacker: { ...HIPPOWDON, moves: ["じわれ", "じしん"] }, defender: KINGAMBIT },
      ],
    ])("一撃必殺の技を比較から外さない %s では知らせない", async (toolName, args) => {
      const { isError, texts } = await callTool(toolName, args);

      expect(isError).toBe(false);
      expect(texts.slice(1)).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    });
  });
});
