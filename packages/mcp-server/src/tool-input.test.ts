import {
  boostsSchema,
  evsSchema,
  MAX_STAT_POINT_PER_STAT,
  movesByPokemonSchema,
  unusedMovesInputSchema,
} from "@ai-rotom/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { toolInput } from "./tool-input";

const buildSchema = z.object({
  name: z.string(),
  evs: z.object({ hp: z.number().optional(), atk: z.number().optional() }).optional(),
  boosts: z.object({ atk: z.number().optional() }).optional(),
});

const damageInput = toolInput({
  attacker: buildSchema,
  party: z.array(buildSchema).optional(),
  conditions: z.object({ weather: z.string().optional() }).optional(),
});

const ATTACKER = { name: "ガブリアス" };

function messagesOf(schema: z.ZodType, input: unknown): string[] {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map(({ message }) => message);
}

describe("toolInput の知らない項目", () => {
  it.each([
    ["引数の直下", { attacker: ATTACKER, foo: 1 }, "attacker、party、conditions"],
    ["オブジェクト", { attacker: { ...ATTACKER, foo: 1 } }, "name、evs、boosts"],
    ["省略できるオブジェクト", { attacker: ATTACKER, conditions: { foo: 1 } }, "weather"],
    ["オブジェクトの中のオブジェクト", { attacker: { ...ATTACKER, evs: { foo: 1 } } }, "hp、atk"],
    ["配列の要素", { attacker: ATTACKER, party: [ATTACKER, { ...ATTACKER, foo: 1 }] }, "name、evs、boosts"],
  ])("%s に書くと、項目の名前と使える項目を伝える", (_label, input, usableKeys) => {
    expect(messagesOf(damageInput, input)).toEqual([
      `foo という項目はありません。使える項目は ${usableKeys} です。`,
    ]);
  });

  it("同じ場所に 2 つ書くと、どちらの名前も伝える", () => {
    expect(messagesOf(damageInput, { attacker: ATTACKER, foo: 1, bar: 2 })).toEqual([
      "foo という項目はありません。bar という項目はありません。使える項目は attacker、party、conditions です。",
    ]);
  });

  it("2 つの場所に 1 つずつ書くと、どちらの場所の誤りも伝える", () => {
    const messages = messagesOf(damageInput, { attacker: { ...ATTACKER, foo: 1 }, bar: 2 });

    expect(messages).toEqual([
      expect.stringContaining("foo という項目はありません。"),
      expect.stringContaining("bar という項目はありません。"),
    ]);
  });

  it.each([
    ["空文字", ""],
    ["null", null],
    ["空の配列", []],
    ["正しい項目名を持つオブジェクトの配列", [{ weather: "Sun" }]],
    ["空のオブジェクト", {}],
    ["知らない項目だけのオブジェクト", { bar: 1 }],
  ])("値が%sでも、項目の名前と使える項目を伝える", (_label, foo) => {
    expect(messagesOf(damageInput, { attacker: ATTACKER, foo })).toEqual([
      "foo という項目はありません。使える項目は attacker、party、conditions です。",
    ]);
  });

  it("項目の無い入力に書くと、引数を受け取らないと伝える", () => {
    expect(messagesOf(toolInput({}), { foo: 1 })).toEqual([
      "foo という項目はありません。このツールは引数を受け取りません。",
    ]);
  });
});

describe("toolInput の正しい場所の案内", () => {
  it.each([
    [
      "下の階層にある項目を引数の直下に書く",
      { attacker: ATTACKER, weather: "Sun" },
      "weather は conditions の中に書いてください。",
    ],
    [
      "上の階層にある項目を入れ子の中に書く",
      { attacker: { ...ATTACKER, conditions: {} } },
      "conditions は引数の直下に書いてください。",
    ],
    [
      "別の枝にある項目を書く",
      { attacker: { ...ATTACKER, weather: "Sun" } },
      "weather は conditions の中に書いてください。",
    ],
    [
      "2 つの場所のうち近いほうを案内できる項目を書く",
      { attacker: { ...ATTACKER, evs: { boosts: {} } } },
      "boosts は attacker の中に書いてください。",
    ],
    [
      "同じ近さの場所が複数ある項目を書く",
      { attacker: ATTACKER, name: "ガブリアス" },
      "name は attacker、party[] のどれかの中に書いてください。",
    ],
    [
      "知らない項目のオブジェクトの中に、正しい項目を書く",
      { attacker: ATTACKER, defender: { name: "カビゴン", evs: {}, weather: "Sun", foo: 1 } },
      "defender の中の name、evs は attacker、party[] のどれかの中に書いてください。"
        + "defender の中の weather は conditions の中に書いてください。",
    ],
  ])("%sと、正しい場所を伝える", (_label, input, guide) => {
    expect(messagesOf(damageInput, input)).toEqual([
      expect.stringContaining(`という項目はありません。${guide}使える項目は`),
    ]);
  });

  it("同じ形をした別の場所にしか無い項目は、場所を案内しない", () => {
    expect(messagesOf(damageInput, { attacker: { ...ATTACKER, boosts: { hp: 1 } } })).toEqual([
      "hp という項目はありません。使える項目は atk です。",
    ]);
  });

  it.each([
    ["hp", { hp: 1 }],
    ["能力名だけを持つ sp", { sp: { atk: 1 } }],
  ])("%sは、能力ポイントやランク補正に書くとは案内しない", (_label, unknown) => {
    const input = toolInput({
      attacker: z.object({ name: z.string(), evs: evsSchema.optional(), boosts: boostsSchema.optional() }),
    });

    expect(messagesOf(input, { attacker: { ...ATTACKER, ...unknown } })).toEqual([
      expect.stringContaining("という項目はありません。使える項目は name、evs、boosts です。"),
    ]);
  });

  it("計算に使わない moves の場所は案内しない", () => {
    const input = toolInput({ defender: z.object({ name: z.string(), moves: unusedMovesInputSchema }) });

    expect(messagesOf(input, { defender: { name: "カビゴン" }, moves: ["じしん"] })).toEqual([
      "moves という項目はありません。使える項目は defender です。",
    ]);
  });
});

describe("toolInput が案内しない、別の側の場所", () => {
  const usedMoves = z.array(z.string()).optional();
  const attacker = z.object({ name: z.string(), evs: evsSchema.optional(), moves: usedMoves });
  const defender = z.object({ name: z.string(), evs: evsSchema.optional(), moves: unusedMovesInputSchema });
  const conditions = z.object({ isReflect: z.boolean().optional(), weather: z.string().optional() }).optional();
  const oneOnOne = toolInput({ attacker, defender, conditions });
  const POKEMON = { name: "カビゴン" };
  const MOVES = ["のしかかり"];

  it("防御側の中に書き間違えた moves を、攻撃側に書くとは案内しない", () => {
    expect(messagesOf(oneOnOne, { attacker: POKEMON, defender: { ...POKEMON, evs: { moves: MOVES } } })).toEqual([
      "moves という項目はありません。使える項目は hp、atk、def、spa、spd、spe です。",
    ]);
  });

  it("どちらの側かわからない項目の中の moves は、場所を案内しない", () => {
    const messages = messagesOf(oneOnOne, { attacker: POKEMON, defender: POKEMON, target: { ...POKEMON, moves: MOVES } });

    expect(messages).toEqual([
      "target という項目はありません。target の中の name は attacker、defender のどれかの中に書いてください。"
        + "使える項目は attacker、defender、conditions です。",
    ]);
  });

  it("攻撃側の中の知らない項目に書いた moves は、攻撃側に書くと案内する", () => {
    const messages = messagesOf(oneOnOne, { attacker: { ...POKEMON, build: { moves: MOVES } }, defender: POKEMON });

    expect(messages).toEqual([expect.stringContaining("build の中の moves は attacker の中に書いてください。")]);
  });

  it("ポケモン名ごとに技を書く場所に、配列の moves を書くとは案内しない", () => {
    const selection = toolInput({ myParty: z.array(attacker), moves: movesByPokemonSchema.optional() });

    expect(messagesOf(selection, { myParty: [], opponent: { ...POKEMON, moves: MOVES } })).toEqual([
      "opponent という項目はありません。使える項目は myParty、moves です。",
    ]);
    expect(messagesOf(selection, { myParty: [], options: { moves: { カビゴン: MOVES } } })).toEqual([
      expect.stringContaining("options の中の moves は引数の直下に書いてください。"),
    ]);
  });

  it("攻撃側に書いた壁は、防御側の壁を書く conditions に書くとは案内しない", () => {
    const messages = messagesOf(oneOnOne, {
      attacker: { ...POKEMON, isReflect: true, weather: "Sun" },
      defender: POKEMON,
    });

    expect(messages).toEqual([
      "isReflect という項目はありません。weather という項目はありません。weather は conditions の中に書いてください。"
        + "使える項目は name、evs、moves です。",
    ]);
  });

  const WALL_SIDE_NOTE = "conditions の壁は、防御側に張られたものとして計算します。";
  const WALL = { conditions: { isReflect: true } };

  it.each([
    ["攻撃側", { ...POKEMON, ...WALL }, "conditions は引数の直下に書いてください。"],
    ["攻撃側の evs", { ...POKEMON, evs: WALL }, "conditions は引数の直下に書いてください。"],
    ["攻撃側の知らない項目", { ...POKEMON, build: WALL }, "build の中の conditions は引数の直下に書いてください。"],
  ])("%sに conditions ごと書いた壁は、正しい場所と、防御側の壁になることを伝える", (_label, own, guide) => {
    expect(messagesOf(oneOnOne, { attacker: own, defender: POKEMON })).toEqual([
      expect.stringContaining(`${guide}${WALL_SIDE_NOTE}使える項目は`),
    ]);
  });

  it.each([
    ["攻撃側に書いた壁の無い conditions", { attacker: { ...POKEMON, conditions: { weather: "Sun" } }, defender: POKEMON }],
    ["防御側に書いた壁のある conditions", { attacker: POKEMON, defender: { ...POKEMON, ...WALL } }],
  ])("%sは、正しい場所だけを伝える", (_label, input) => {
    expect(messagesOf(oneOnOne, input)).toEqual([
      expect.stringContaining("conditions は引数の直下に書いてください。使える項目は"),
    ]);
  });

  it("防御側に書いた壁は、conditions に書くと案内する", () => {
    const messages = messagesOf(oneOnOne, { attacker: POKEMON, defender: { ...POKEMON, isReflect: true } });

    expect(messages).toEqual([expect.stringContaining("isReflect は conditions の中に書いてください。")]);
  });
});

describe("toolInput が元のスキーマから引き継ぐもの", () => {
  const MAX_MEMBERS = 2;
  const shape = {
    name: z.string().describe("名前"),
    evs: evsSchema.optional().describe("能力ポイント"),
    members: z.array(z.object({ name: z.string() })).max(MAX_MEMBERS).optional(),
  };

  it.each([
    ["必須の項目の抜け", {}],
    ["型の誤り", { name: 1 }],
    ["オブジェクトの代わりに文字列", { name: "a", evs: "hp" }],
    ["上限を超えた値", { name: "a", evs: { hp: MAX_STAT_POINT_PER_STAT + 1 } }],
    [
      "合計の超過",
      { name: "a", evs: { hp: MAX_STAT_POINT_PER_STAT, atk: MAX_STAT_POINT_PER_STAT, spe: MAX_STAT_POINT_PER_STAT } },
    ],
    ["要素の超過", { name: "a", members: Array.from({ length: MAX_MEMBERS + 1 }, () => ({ name: "b" })) }],
  ])("%sは、元のスキーマと同じ文のエラーになる", (_label, input) => {
    const messages = messagesOf(toolInput(shape), input);

    expect(messages).not.toEqual([]);
    expect(messages).toEqual(messagesOf(z.object(shape), input));
  });

  it("正しい入力は、元のスキーマと同じ値になる", () => {
    const input = { name: "a", evs: { hp: MAX_STAT_POINT_PER_STAT }, members: [{ name: "b" }] };

    expect(toolInput(shape).parse(input)).toEqual(z.object(shape).parse(input));
  });

  it("元のスキーマが知らない項目に専用の文を返せばその文を、返さなければ共通の文を使う", () => {
    const conditions = z.object(
      { weather: z.string().optional() },
      { error: (issue) => (issue.code === "unrecognized_keys" && issue.keys.includes("old") ? "専用の文" : undefined) },
    );
    const input = toolInput({ conditions });

    expect(messagesOf(input, { conditions: { old: 1 } })).toEqual(["専用の文"]);
    expect(messagesOf(input, { conditions: { foo: 1 } })).toEqual([
      "foo という項目はありません。使える項目は weather です。",
    ]);
    expect(messagesOf(input, { conditions: { old: 1, foo: 1 } })).toEqual([
      "専用の文foo という項目はありません。使える項目は weather です。",
    ]);
  });

  it("項目の説明を引き継ぐ", () => {
    const { properties } = z.toJSONSchema(toolInput(shape));

    expect(properties).toMatchObject({ name: { description: "名前" }, evs: { description: "能力ポイント" } });
  });

  it("元のスキーマは、知らない項目があっても今までどおり読める", () => {
    toolInput(shape);

    expect(evsSchema.parse({ hp: 1, foo: 1 })).toEqual({ hp: 1 });
  });
});
