import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { ZodType } from "zod";
import { CURRENT_PARTY_SCHEMA_VERSION } from "@ai-rotom/shared";
import type { PartiesFile } from "@ai-rotom/shared";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { realStatsOf, resolvePokemon } from "../../calc/damage-input.js";
import { learnsetProvider, toDataId } from "../../data-store.js";
import { PARTY_STORAGE_INSTRUCTIONS } from "../../instructions.js";
import { moveNameResolver, pokemonNameResolver } from "../../name-resolvers.js";
import type { PartyStoreIO } from "./import-party-from-text.js";
import {
  registerImportPartyFromTextTool,
  runImportPartyFromText,
} from "./import-party-from-text.js";

type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
};

type ToolHandler = (args: Record<string, unknown>) => Promise<ToolResult>;

function createFakeServer(): {
  server: McpServer;
  handlers: Map<string, ToolHandler>;
} {
  const handlers = new Map<string, ToolHandler>();
  const fake = {
    tool(
      name: string,
      _description: string,
      schema: Record<string, ZodType>,
      handler: ToolHandler,
    ): void {
      const validator = z.object(schema);
      handlers.set(name, async (args) => {
        const parsed = validator.parse(args) as Record<string, unknown>;
        return handler(parsed);
      });
    },
  };
  return { server: fake as unknown as McpServer, handlers };
}

/** ツールの text の説明にある、例の文章を取り出す。 */
function exampleInTextDescription(): string {
  let description: string | undefined;
  const fake = {
    tool(
      _name: string,
      _description: string,
      schema: Record<string, ZodType>,
    ): void {
      description = schema.text!.description;
    },
  };
  registerImportPartyFromTextTool(fake as unknown as McpServer);
  return description!.split("例:\n")[1]!;
}

/** instructions の「例:」の下に続く、字下げした文章を取り出す。 */
function exampleInInstructions(): string {
  return PARTY_STORAGE_INSTRUCTIONS.split("\n例:\n")[1]!.split("\n\n")[0]!;
}

function createInMemoryStore(initial?: PartiesFile): {
  io: PartyStoreIO;
  current: () => PartiesFile;
} {
  let file: PartiesFile = initial ?? {
    schemaVersion: CURRENT_PARTY_SCHEMA_VERSION,
    parties: [],
  };
  return {
    io: {
      load: () => JSON.parse(JSON.stringify(file)) as PartiesFile,
      save: (data) => {
        file = JSON.parse(JSON.stringify(data)) as PartiesFile;
      },
    },
    current: () => file,
  };
}

function parseResult(result: ToolResult): {
  data: Record<string, unknown>;
  isError: boolean;
} {
  const text = result.content[0]!.text;
  return {
    data: JSON.parse(text) as Record<string, unknown>,
    isError: result.isError ?? false,
  };
}

const BLOCK_GARCHOMP = `ガブリアス @ こだわりスカーフ
特性: さめはだ
能力補正: いじっぱり
170(2)-200(32)-115-90-100-167(32)
じしん / ドラゴンクロー / つのドリル / いわなだれ`;

const BLOCK_GYARADOS = `ギャラドス @ ギャラドスナイト
特性: いかく
能力補正: ようき`;

describe("import_party_from_text tool", () => {
  let handlers: Map<string, ToolHandler>;
  let store: ReturnType<typeof createInMemoryStore>;
  const NOW = new Date("2026-04-23T10:00:00.000Z");

  beforeEach(() => {
    const fake = createFakeServer();
    handlers = fake.handlers;
    store = createInMemoryStore();
    registerImportPartyFromTextTool(fake.server, {
      storeIO: store.io,
      now: () => NOW,
    });
  });

  it("ツールを登録する", () => {
    expect(handlers.has("import_party_from_text")).toBe(true);
  });

  it("1 匹のポケソルテキストから保存する", async () => {
    const result = await handlers.get("import_party_from_text")!({
      text: BLOCK_GARCHOMP,
      name: "メインパ",
    });
    const { data, isError } = parseResult(result);
    expect(isError).toBe(false);
    expect(data.saved).toBe(true);
    expect(data.overwrote).toBe(false);
    const party = data.party as {
      name: string;
      members: {
        name: string;
        item?: string;
        ability?: string;
        nature?: string;
        evs?: Record<string, number>;
        moves?: string[];
      }[];
      createdAt: string;
      updatedAt: string;
    };
    expect(party.name).toBe("メインパ");
    expect(party.members).toHaveLength(1);
    expect(party.members[0]!.name).toBe("ガブリアス");
    expect(party.members[0]!.item).toBe("こだわりスカーフ");
    expect(party.members[0]!.ability).toBe("さめはだ");
    expect(party.members[0]!.nature).toBe("いじっぱり");
    expect(party.members[0]!.evs).toEqual({
      hp: 2,
      atk: 32,
      def: 0,
      spa: 0,
      spd: 0,
      spe: 32,
    });
    expect(party.members[0]!.moves).toEqual([
      "じしん",
      "ドラゴンクロー",
      "つのドリル",
      "いわなだれ",
    ]);
    expect(party.createdAt).toBe(NOW.toISOString());
    expect(store.current().parties).toHaveLength(1);
  });

  it("空行区切りで 2 匹以上を保存する", async () => {
    const text = `${BLOCK_GARCHOMP}\n\n${BLOCK_GYARADOS}`;
    const result = await handlers.get("import_party_from_text")!({
      text,
      name: "混合パ",
    });
    const { data, isError } = parseResult(result);
    expect(isError).toBe(false);
    const party = data.party as { members: { name: string }[] };
    expect(party.members.map((m) => m.name)).toEqual([
      "ガブリアス",
      "ギャラドス",
    ]);
  });

  it("メガシンカ記法は preMega 特性を ability に保存し warning を返す", async () => {
    const text = `バンギラス @ バンギラスナイト
特性: すなのちから(さめはだ)
能力補正: いじっぱり`;
    const result = await handlers.get("import_party_from_text")!({
      text,
      name: "メガパ",
    });
    const { data, isError } = parseResult(result);
    expect(isError).toBe(false);
    const party = data.party as { members: { ability?: string }[] };
    expect(party.members[0]!.ability).toBe("さめはだ");
    const warnings = data.warnings as string[];
    expect(warnings.some((w) => w.includes("メガ前特性"))).toBe(true);
  });

  it("性格省略はデフォルト まじめ を補完し warning を返す", async () => {
    const text = `ガブリアス
特性: さめはだ
能力補正:`;
    const result = await handlers.get("import_party_from_text")!({
      text,
      name: "省略パ",
    });
    const { data, isError } = parseResult(result);
    expect(isError).toBe(false);
    const party = data.party as { members: { nature?: string }[] };
    expect(party.members[0]!.nature).toBe("まじめ");
    const warnings = data.warnings as string[];
    expect(warnings.some((w) => w.includes("まじめ"))).toBe(true);
  });

  it("@ 省略 (持ち物なし) は item を設定しない", async () => {
    const text = `ガブリアス
特性: さめはだ
能力補正: いじっぱり`;
    const result = await handlers.get("import_party_from_text")!({
      text,
      name: "無装備パ",
    });
    const { data, isError } = parseResult(result);
    expect(isError).toBe(false);
    const party = data.party as { members: { item?: string }[] };
    expect(party.members[0]!.item).toBeUndefined();
  });

  it("SP 合計超過はエラー応答 (partySchema 経由)", async () => {
    // 各ステ 32、合計 32*3 = 96 > 66 なのでエラー。
    const text = `ガブリアス
特性: さめはだ
能力補正: いじっぱり
170(32)-200(32)-115(32)-90-100-167`;
    const result = await handlers.get("import_party_from_text")!({
      text,
      name: "sp超過パ",
    });
    const { data, isError } = parseResult(result);
    expect(isError).toBe(true);
    expect(String(data.error)).toContain("能力ポイント");
  });

  it("メンバー 7 匹はエラー応答", async () => {
    const block = `ガブリアス
特性: さめはだ
能力補正: いじっぱり`;
    const text = Array.from({ length: 7 }, () => block).join("\n\n");
    const result = await handlers.get("import_party_from_text")!({
      text,
      name: "超過パ",
    });
    const { data, isError } = parseResult(result);
    expect(isError).toBe(true);
    expect(String(data.error)).toContain("6 匹");
  });

  it("メンバー 0 匹はエラー応答 (空文字は schema で弾かれる)", async () => {
    await expect(
      handlers.get("import_party_from_text")!({
        text: "",
        name: "空パ",
      }),
    ).rejects.toThrow();
  });

  it("未知のポケモン名は類似候補付きエラー応答", async () => {
    const text = `ソニックザヘッジホッグ
特性: さめはだ
能力補正: いじっぱり`;
    const result = await handlers.get("import_party_from_text")!({
      text,
      name: "未知パ",
    });
    const { data, isError } = parseResult(result);
    expect(isError).toBe(true);
    expect(String(data.error)).toContain("ポケモン名");
    expect(String(data.error)).toContain("見つかりません");
  });

  it("パーサーが throw するケース (不正 syntax) はブロック番号付きエラー応答", async () => {
    const text = `これは完全に\n壊れた入力`;
    const result = await handlers.get("import_party_from_text")!({
      text,
      name: "壊れ入力パ",
    });
    const { data, isError } = parseResult(result);
    expect(isError).toBe(true);
    expect(String(data.error)).toMatch(/ブロック 1/);
  });

  it("同名パーティは upsert される (createdAt 保持、updatedAt 更新)", async () => {
    const text1 = BLOCK_GARCHOMP;
    const NOW_2 = new Date("2026-04-24T00:00:00.000Z");

    // まず初回保存。
    const first = parseResult(
      await handlers.get("import_party_from_text")!({
        text: text1,
        name: "メインパ",
      }),
    );
    expect(first.isError).toBe(false);
    expect((first.data.party as { createdAt: string }).createdAt).toBe(
      NOW.toISOString(),
    );

    // now を差し替えて上書き保存。
    const fake2 = createFakeServer();
    registerImportPartyFromTextTool(fake2.server, {
      storeIO: store.io,
      now: () => NOW_2,
    });
    const second = parseResult(
      await fake2.handlers.get("import_party_from_text")!({
        text: `${text1}\n\n${BLOCK_GYARADOS}`,
        name: "メインパ",
      }),
    );
    expect(second.isError).toBe(false);
    const updated = second.data.party as {
      members: unknown[];
      createdAt: string;
      updatedAt: string;
    };
    expect(updated.createdAt).toBe(NOW.toISOString());
    expect(updated.updatedAt).toBe(NOW_2.toISOString());
    expect(updated.members).toHaveLength(2);
    expect(second.data.overwrote).toBe(true);
  });
});

describe("runImportPartyFromText", () => {
  const NOW = new Date("2026-04-23T10:00:00.000Z");

  it("メモを渡した場合は party.memo に保存される", () => {
    const store = createInMemoryStore();
    const result = runImportPartyFromText(
      {
        text: BLOCK_GARCHOMP,
        name: "メインパ",
        memo: "対面構築、ガブが起点作り",
      },
      { storeIO: store.io, now: () => NOW },
    );
    expect(result.party.memo).toBe("対面構築、ガブが起点作り");
    expect(store.current().parties[0]!.memo).toBe("対面構築、ガブが起点作り");
  });
});

describe("正しい書き方の文章の登録", () => {
  const NATURE_WARNING =
    "ブロック 1: 性格が省略されていたためデフォルト「まじめ」を補完しました。";
  const MOVES_WARNING =
    "ブロック 1: 技行が省略されていたため moves を空で登録しました。";
  const GARCHOMP = {
    name: "ガブリアス",
    item: "こだわりスカーフ",
    ability: "さめはだ",
    nature: "いじっぱり",
    evs: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
    moves: ["じしん", "ドラゴンクロー"],
  };

  it.each([
    {
      scenario: "すべての行がある",
      text: `ガブリアス @ こだわりスカーフ
テラスタイプ: ほのお
特性: さめはだ
能力補正: いじっぱり
185(2)-200(32)-115-90-105-154(32)
じしん / ドラゴンクロー`,
      member: GARCHOMP,
      warnings: [
        "ブロック 1: テラスタイプ「ほのお」はポケモンチャンピオンズ未対応のため無視しました。",
      ],
    },
    {
      scenario: "テラスタイプの行がない",
      text: `ガブリアス @ こだわりスカーフ
特性: さめはだ
能力補正: いじっぱり
185(2)-200(32)-115-90-105-154(32)
じしん / ドラゴンクロー`,
      member: GARCHOMP,
      warnings: [],
    },
    {
      scenario: "持ち物、実数値、技がない",
      text: `ガブリアス
特性: さめはだ
能力補正: いじっぱり`,
      member: { name: "ガブリアス", ability: "さめはだ", nature: "いじっぱり" },
      warnings: [MOVES_WARNING],
    },
    {
      scenario: "実数値だけがない",
      text: `ガブリアス
特性: さめはだ
能力補正: いじっぱり
じしん`,
      member: {
        name: "ガブリアス",
        ability: "さめはだ",
        nature: "いじっぱり",
        moves: ["じしん"],
      },
      warnings: [],
    },
    {
      scenario: "技だけがない",
      text: `ガブリアス
特性: さめはだ
能力補正: いじっぱり
183-200-115-90-105-123(1)`,
      member: {
        name: "ガブリアス",
        ability: "さめはだ",
        nature: "いじっぱり",
        evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 1 },
      },
      warnings: [MOVES_WARNING],
    },
    {
      scenario: "テラスタイプ、特性、性格の値が空である",
      text: `ガブリアス
テラスタイプ:
特性:
能力補正:
じしん`,
      member: { name: "ガブリアス", nature: "まじめ", moves: ["じしん"] },
      warnings: [NATURE_WARNING],
    },
    {
      scenario: "現在の特性の後ろに、括弧で以前の特性がある",
      text: `バンギラス
特性: すなのちから(すなおこし)
能力補正: いじっぱり
じしん`,
      member: {
        name: "バンギラス",
        ability: "すなおこし",
        nature: "いじっぱり",
        moves: ["じしん"],
      },
      warnings: [
        "ブロック 1: メガ進化特性「すなのちから」は無視し、メガ前特性「すなおこし」を ability として保存しました。",
      ],
    },
    {
      scenario: "括弧の中にだけ特性がある",
      text: `バンギラス
特性: (すなおこし)
能力補正: いじっぱり
じしん`,
      member: {
        name: "バンギラス",
        ability: "すなおこし",
        nature: "いじっぱり",
        moves: ["じしん"],
      },
      warnings: [],
    },
    {
      scenario: "特性の後ろの括弧が空である",
      text: `バンギラス
特性: すなおこし()
能力補正: いじっぱり
じしん`,
      member: {
        name: "バンギラス",
        ability: "すなおこし",
        nature: "いじっぱり",
        moves: ["じしん"],
      },
      warnings: [],
    },
    {
      scenario: "区切りの前後に空白がない",
      text: `ガブリアス@こだわりスカーフ
特性:さめはだ
能力補正:いじっぱり
185(2)-200(32)-115-90-105-154(32)
じしん/ドラゴンクロー`,
      member: GARCHOMP,
      warnings: [],
    },
    {
      scenario: "空白とタブが多い",
      text: `  ガブリアス \t @  こだわりスカーフ
\t特性 :   さめはだ
  能力補正\t:\tいじっぱり
  185(2)-200(32)-115-90-105-154(32)\t
  じしん  /\tドラゴンクロー  `,
      member: GARCHOMP,
      warnings: [],
    },
    {
      scenario: "改行が CRLF である",
      text: "ガブリアス @ こだわりスカーフ\r\n特性: さめはだ\r\n能力補正: いじっぱり\r\n185(2)-200(32)-115-90-105-154(32)\r\nじしん / ドラゴンクロー\r\n",
      member: GARCHOMP,
      warnings: [],
    },
    {
      scenario: "行末や行全体が // のコメントである",
      text: `// 先発
ガブリアス @ こだわりスカーフ // エース
特性: さめはだ
能力補正: いじっぱり
// 最速
185(2)-200(32)-115-90-105-154(32) // 準速
じしん / ドラゴンクロー // 10まんボルト
// メモ`,
      member: GARCHOMP,
      warnings: [],
    },
    {
      scenario: "実数値に括弧が 1 つもない",
      text: `ガブリアス
特性: さめはだ
能力補正: いじっぱり
183-165-115-90-105-122
じしん`,
      member: {
        name: "ガブリアス",
        ability: "さめはだ",
        nature: "いじっぱり",
        moves: ["じしん"],
      },
      warnings: [],
    },
    {
      scenario: "技名の数字が全角である",
      text: `ポリゴンＺ
特性: てきおうりょく
能力補正: ひかえめ
１０まんボルト / テクスチャー２`,
      member: {
        name: "ポリゴンＺ",
        ability: "てきおうりょく",
        nature: "ひかえめ",
        moves: ["１０まんボルト", "テクスチャー２"],
      },
      warnings: [],
    },
  ])("$scenario 文章を、書いたとおりに登録する", ({ text, member, warnings }) => {
    const store = createInMemoryStore();

    const result = runImportPartyFromText(
      { text, name: "メインパ" },
      { storeIO: store.io },
    );

    expect(store.current().parties[0]!.members).toEqual([member]);
    expect(result.warnings).toEqual(warnings);
  });

  it.each([
    { moves: ["じしん"] },
    { moves: ["じしん", "ドラゴンクロー"] },
    { moves: ["じしん", "ドラゴンクロー", "がんせきふうじ"] },
    { moves: ["じしん", "ドラゴンクロー", "がんせきふうじ", "ステルスロック"] },
  ])("技が $moves.length つの文章で、書いた技をその順に登録する", ({ moves }) => {
    const store = createInMemoryStore();

    runImportPartyFromText(
      {
        text: `ガブリアス\n特性: さめはだ\n能力補正: いじっぱり\n${moves.join(" / ")}`,
        name: "メインパ",
      },
      { storeIO: store.io },
    );

    expect(store.current().parties[0]!.members[0]!.moves).toEqual(moves);
  });
});

describe("AI に見せる入力の例", () => {
  it.each([
    { place: "instructions", readExample: exampleInInstructions },
    { place: "text の説明", readExample: exampleInTextDescription },
  ])("$place の例をそのまま渡すと、書いてある SP と技がすべて登録される", ({ readExample }) => {
    const store = createInMemoryStore();

    const result = runImportPartyFromText(
      { text: readExample(), name: "メインパ" },
      { storeIO: store.io },
    );

    expect(store.current().parties[0]!.members).toEqual([
      {
        name: "ガブリアス",
        item: "こだわりスカーフ",
        ability: "さめはだ",
        nature: "いじっぱり",
        evs: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
        moves: ["じしん", "ドラゴンクロー", "がんせきふうじ", "ステルスロック"],
      },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("例の実数値は、同じ性格と SP で計算した値と一致する", () => {
    const store = createInMemoryStore();
    const { party } = runImportPartyFromText(
      { text: exampleInTextDescription(), name: "メインパ" },
      { storeIO: store.io },
    );

    const stats = realStatsOf(resolvePokemon(party.members[0]!));

    const statsLine = exampleInTextDescription()
      .split("\n")
      .find((line) => /^\d/.test(line))!;
    const writtenStats = statsLine
      .split("-")
      .map((stat) => Number.parseInt(stat, 10));
    expect(writtenStats).toEqual([
      stats.hp,
      stats.atk,
      stats.def,
      stats.spa,
      stats.spd,
      stats.spe,
    ]);
  });

  it("例の技は、すべてそのポケモンが覚える技である", () => {
    const store = createInMemoryStore();
    const { party } = runImportPartyFromText(
      { text: exampleInTextDescription(), name: "メインパ" },
      { storeIO: store.io },
    );
    const member = party.members[0]!;
    const learnable = learnsetProvider.getMoveIds(
      pokemonNameResolver.toEnglish(member.name)!,
    );

    const unlearnable = member.moves!.filter(
      (move) => !learnable.has(toDataId(moveNameResolver.toEnglish(move)!)),
    );

    expect(unlearnable).toEqual([]);
  });
});
