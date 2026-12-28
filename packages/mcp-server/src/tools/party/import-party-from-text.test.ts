import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ZodObject } from "zod";
import {
  CURRENT_PARTY_SCHEMA_VERSION,
  MAX_PARTY_MEMBERS,
  MAX_STAT_POINT_PER_STAT,
  MAX_STAT_POINT_TOTAL,
} from "@ai-rotom/shared";
import type { PartiesFile } from "@ai-rotom/shared";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import { realStatsOf, resolvePokemon } from "../../calc/damage-input.js";
import { POKESOL_TEXT_EXAMPLE } from "../../pokesol-text-example.js";
import { createCoreServer } from "../../core-server.js";
import { CORE_INSTRUCTIONS, PARTY_STORAGE_INSTRUCTIONS } from "../../instructions.js";
import { resolveMoveId, resolvePokemonId } from "../../name-resolvers.js";
import type { PartyStoreIO } from "./import-party-from-text.js";
import {
  registerImportPartyFromTextTool,
  runImportPartyFromText,
} from "./import-party-from-text.js";
import { registerPartyTools } from "./party-tools.js";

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
    registerTool(
      name: string,
      { inputSchema }: { inputSchema: ZodObject },
      handler: ToolHandler,
    ): void {
      handlers.set(name, async (args) => {
        const parsed = inputSchema.parse(args) as Record<string, unknown>;
        return handler(parsed);
      });
    },
  };
  return { server: fake as unknown as McpServer, handlers };
}

function toolDescriptions(): { tool: string; text: string } {
  let descriptions: { tool: string; text: string } | undefined;
  const fake = {
    registerTool(
      _name: string,
      { description, inputSchema }: { description: string; inputSchema: ZodObject },
    ): void {
      descriptions = { tool: description, text: inputSchema.shape.text!.description! };
    },
  };
  registerImportPartyFromTextTool(fake as unknown as McpServer);
  return descriptions!;
}

function exampleInTextDescription(): string {
  return toolDescriptions().text.split("例:\n")[1]!;
}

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

const BLOCK_MEGA_CHARIZARD_Y = `メガリザードンＹ @ リザードナイトＹ
特性: ひでり(もうか)
能力補正: ひかえめ
153-93-98-211(32)-135-120
かえんほうしゃ / ソーラービーム`;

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

  it("説明で、読めない Showdown 形式の文章を渡せると案内しない", () => {
    const { tool, text } = toolDescriptions();

    expect(tool).not.toContain("Showdown");
    expect(text).not.toContain("Showdown");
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

  it("名前がメガシンカ前なら、メガシンカ記法は preMega 特性を ability に保存し warning を返す", async () => {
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

  it("名前がメガシンカ後なら、メガシンカ後の特性を警告なしで保存する", async () => {
    const result = await handlers.get("import_party_from_text")!({
      text: BLOCK_MEGA_CHARIZARD_Y,
      name: "メガパ",
    });

    const { data, isError } = parseResult(result);
    expect(isError).toBe(false);
    expect(data.warnings).toEqual([]);
    expect(store.current().parties[0]!.members).toEqual([
      {
        name: "メガリザードンＹ",
        item: "リザードナイトＹ",
        ability: "ひでり",
        nature: "ひかえめ",
        evs: { hp: 0, atk: 0, def: 0, spa: MAX_STAT_POINT_PER_STAT, spd: 0, spe: 0 },
        moves: ["かえんほうしゃ", "ソーラービーム"],
      },
    ]);
  });

  it("2 匹目の特性がメガシンカ後の名前と合わなければ、保存済みのパーティを変えずにエラー応答", async () => {
    const importParty = handlers.get("import_party_from_text")!;
    await importParty({ text: BLOCK_GARCHOMP, name: "メインパ" });
    const savedFile = structuredClone(store.current());

    const result = await importParty({
      text: `${BLOCK_GYARADOS}\n\nメガリザードンＹ\n特性: いかく\n能力補正: ひかえめ`,
      name: "メインパ",
    });

    const { data, isError } = parseResult(result);
    expect(isError).toBe(true);
    expect(data.error).toContain("ブロック 2: 特性「いかく」は");
    expect(store.current()).toEqual(savedFile);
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

  it("持ち物を省略したメガシンカ後のポケモンに、メガストーンを書き足さない", async () => {
    const text = `メガリザードンX
特性: かたいツメ
能力補正: いじっぱり`;
    const result = await handlers.get("import_party_from_text")!({ text, name: "メガパ" });
    const { data, isError } = parseResult(result);
    const [member] = (data.party as { members: object[] }).members;

    expect(isError).toBe(false);
    expect(member).toMatchObject({ name: "メガリザードンX" });
    expect(member).not.toHaveProperty("item");
    expect(store.current().parties[0]!.members[0]).not.toHaveProperty("item");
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

  it.each([
    ["ポケモン名", { pokemon: "でたらめ" }],
    ["持ち物", { item: "でたらめ" }],
    ["特性", { ability: "でたらめ" }],
    ["性格", { nature: "でたらめ" }],
    ["技", { move: "でたらめ" }],
  ])("2 匹目の%sが未知なら、ブロック番号と項目の名前を付けたエラー応答", async (label, unknown) => {
    const { pokemon, item, ability, nature, move } = {
      pokemon: "ガブリアス",
      item: "こだわりスカーフ",
      ability: "さめはだ",
      nature: "いじっぱり",
      move: "じしん",
      ...unknown,
    };
    const text = `${POKESOL_TEXT_EXAMPLE}

${pokemon} @ ${item}
特性: ${ability}
能力補正: ${nature}
185(2)-200(32)-115-90-105-154(32)
${move}`;
    const result = await handlers.get("import_party_from_text")!({
      text,
      name: "未知パ",
    });
    const { data, isError } = parseResult(result);
    expect(isError).toBe(true);
    expect(String(data.error)).toMatch(
      new RegExp(`^ブロック 2: ${label}「でたらめ」が見つかりません。`),
    );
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

describe("取り込んだパーティのダメージ計算", () => {
  it("取り込んだメガリザードンＹを load_party で読んで計算に渡すと、天候の指定を促す", async () => {
    const { io: storeIO } = createInMemoryStore();
    const server = createCoreServer(CORE_INSTRUCTIONS);
    registerImportPartyFromTextTool(server, { storeIO });
    registerPartyTools(server, { storeIO });
    const client = new Client({ name: "test", version: "0.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const call = async (name: string, args: Record<string, unknown>): Promise<ToolResult> =>
      (await client.callTool({ name, arguments: args })) as ToolResult;

    try {
      await call("import_party_from_text", { text: BLOCK_MEGA_CHARIZARD_Y, name: "メガパ" });
      const { data } = parseResult(await call("load_party", { name: "メガパ" }));
      const { members } = data.party as { members: Record<string, unknown>[] };
      const result = await call("calculate_damage_single", {
        attacker: members[0],
        defender: { name: "カバルドン" },
        moveName: "かえんほうしゃ",
      });

      expect(result.isError).not.toBe(true);
      expect(result.content.map(({ text }) => text).join("\n")).toContain(
        "メガリザードンYの特性「ひでり」で変わる天候は、結果に入っていません。conditions.weather に Sun を指定すると計算に入ります。",
      );
    } finally {
      await client.close();
    }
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

const READABLE_BLOCK = `ギャラドス
特性: いかく
能力補正: ようき
たきのぼり`;

function garchompWith(...lines: string[]): string {
  return ["ガブリアス", "特性: さめはだ", "能力補正: いじっぱり", ...lines].join(
    "\n",
  );
}

function rotomWith(...lines: string[]): string {
  return [
    "ウォッシュロトム",
    "特性: ふゆう",
    "能力補正: ひかえめ",
    ...lines,
  ].join("\n");
}

const FOUR_MOVES = "じしん / ドラゴンクロー / がんせきふうじ / ステルスロック";

describe("読めない部分がある文章", () => {
  let handler: ToolHandler;
  let store: ReturnType<typeof createInMemoryStore>;

  beforeEach(() => {
    const fake = createFakeServer();
    store = createInMemoryStore();
    registerImportPartyFromTextTool(fake.server, { storeIO: store.io });
    handler = fake.handlers.get("import_party_from_text")!;
  });

  async function importError(text: string): Promise<string> {
    const save = vi.spyOn(store.io, "save");
    const { data, isError } = parseResult(await handler({ text, name: "メインパ" }));
    expect(isError).toBe(true);
    expect(save).not.toHaveBeenCalled();
    save.mockRestore();
    return String(data.error);
  }

  it.each([
    {
      scenario: "2 つ目の技の数字が半角である",
      text: rotomWith("ハイドロポンプ / 10まんボルト / ボルトチェンジ / トリック"),
      block: "ブロック 1（ウォッシュロトム）",
      problem: "「10まんボルト」を技として読めません。もしかして: １０まんボルト",
      rule: "技名の数字と英字は全角で",
    },
    {
      scenario: "先頭の技の数字が半角である",
      text: rotomWith("10まんボルト / ハイドロポンプ / ボルトチェンジ / トリック"),
      block: "ブロック 1（ウォッシュロトム）",
      problem: "「10まんボルト」を技として読めません。もしかして: １０まんボルト",
      rule: "技名の数字と英字は全角で",
    },
    {
      scenario: "SP が 0 のステータスに括弧を付けている",
      text: garchompWith("170(2)-200(32)-115(0)-90(0)-100(0)-167(32)", FOUR_MOVES),
      block: "ブロック 1（ガブリアス）",
      problem:
        "「170(2)-200(32)-115(0)-90(0)-100(0)-167(32)」を実数値と SP の行として読めません",
      rule: "SP が 0 のステータスには括弧を付けません",
    },
    {
      scenario: "技が 5 つある",
      text: garchompWith(`${FOUR_MOVES} / つるぎのまい`),
      block: "ブロック 1（ガブリアス）",
      problem: `「${FOUR_MOVES} / つるぎのまい」に技が 5 つあります`,
      rule: "技は 4 つまでです",
    },
    {
      scenario: "数字を半角にすると別の技名で始まる",
      text: `ポリゴンＺ\n特性: てきおうりょく\n能力補正: ひかえめ\nテクスチャー2`,
      block: "ブロック 1（ポリゴンＺ）",
      problem:
        "「テクスチャー2」を技として読めません。もしかして: テクスチャー２",
      rule: "技名の数字と英字は全角で",
    },
  ])("$scenario なら、登録せずに直す場所と書き方を返す", async ({ text, block, problem, rule }) => {
    const error = await importError(text);

    expect(error).toContain("パーティを登録していません");
    expect(error).toContain(block);
    expect(error).toContain(problem);
    expect(error).toContain(rule);
    expect(error).toContain(exampleInTextDescription());
  });

  it.each([
    {
      scenario: "最後のステータスだけが (0) である",
      text: garchompWith("185(2)-200(32)-115-90-105-154(0)", FOUR_MOVES),
      problem: "「185(2)-200(32)-115-90-105-154(0)」を実数値と SP の行として",
    },
    {
      scenario: "実数値が 5 つしかない",
      text: garchompWith("185-200-115-90-105", FOUR_MOVES),
      problem: "「185-200-115-90-105」を実数値と SP の行として",
    },
    {
      scenario: "実数値が 7 つある",
      text: garchompWith("185-200-115-90-105-154-1", FOUR_MOVES),
      problem: "「185-200-115-90-105-154-1」を実数値と SP の行として",
    },
    {
      scenario: "実数値の行を全角で書いた",
      text: garchompWith("１８５（２）－２００－１１５－９０－１０５－１５４", FOUR_MOVES),
      problem: "を実数値と SP の行として",
    },
    {
      scenario: "実数値にステータスの記号を付けた",
      text: garchompWith("H185-A200-B115-C90-D105-S154", FOUR_MOVES),
      problem: "「H185-A200-B115-C90-D105-S154」を実数値と SP の行として",
    },
    {
      scenario: "実数値を / で区切った",
      text: garchompWith("185/200/115/90/105/154", FOUR_MOVES),
      problem: "「185/200/115/90/105/154」を実数値と SP の行として",
    },
    {
      scenario: "実数値を長音記号で区切った",
      text: garchompWith("185ー200ー115ー90ー105ー154", FOUR_MOVES),
      problem: "「185ー200ー115ー90ー105ー154」を実数値と SP の行として",
    },
    {
      scenario: "全角の実数値を長音記号で区切った",
      text: garchompWith("１８５ー２００ー１１５ー９０ー１０５ー１５４", FOUR_MOVES),
      problem: "「１８５ー２００ー１１５ー９０ー１０５ー１５４」を実数値と SP の行として",
    },
    {
      scenario: "全角の実数値を長音記号で区切り、技の行を省いた",
      text: garchompWith("１８５ー２００ー１１５ー９０ー１０５ー１５４"),
      problem: "「１８５ー２００ー１１５ー９０ー１０５ー１５４」を実数値と SP の行として",
    },
    {
      scenario: "実数値の行に見出しを付けた",
      text: garchompWith("実数値: 185(2)-200(32)-115-90-105-154(32)", FOUR_MOVES),
      problem: "「実数値: 185(2)-200(32)-115-90-105-154(32)」を実数値と SP の行として",
    },
    {
      scenario: "SP を振ったステータスだけを書いた",
      text: garchompWith("H2-A32-S32", FOUR_MOVES),
      problem: "「H2-A32-S32」を実数値と SP の行として",
    },
    {
      scenario: "実数値にステータスの名前を付けた",
      text: garchompWith(
        "HP185 / 攻撃200 / 防御115 / 特攻90 / 特防105 / 素早さ154",
        FOUR_MOVES,
      ),
      problem:
        "「HP185 / 攻撃200 / 防御115 / 特攻90 / 特防105 / 素早さ154」を実数値と SP の行として",
    },
    {
      scenario: "正しい実数値の行の次に、SP だけの行がある",
      text: garchompWith("185-200-115-90-105-154", "2/32/0/0/0/32", FOUR_MOVES),
      problem: "「2/32/0/0/0/32」を実数値と SP の行として",
    },
    {
      scenario: "正しい実数値の行の次に、漢字と数字で略した技の行がある",
      text: garchompWith("185-200-115-90-105-154", "10万V / 地震"),
      problem: "「10万V」を技として読めません",
    },
    {
      scenario: "実数値の行を省き、技を漢字と数字で略した",
      text: garchompWith("10万V / 地震"),
      problem: "「10万V」を技として読めません",
    },
    {
      scenario: "全角の英数字で技を略した",
      text: garchompWith("１０万Ｖ / 地震"),
      problem: "「１０万Ｖ」を技として読めません",
    },
    {
      scenario: "漢字と数字で略した技に威力を添えた",
      text: garchompWith("10万V(90) / 地震(100) / 冷B(90)"),
      problem: "「10万V(90)」を技として読めません",
    },
    {
      scenario: "ステータスの名前と SP だけを書いた",
      text: garchompWith("攻撃32 / 特防32", FOUR_MOVES),
      problem: "「攻撃32 / 特防32」を実数値と SP の行として",
    },
    {
      scenario: "技の行の後ろに、見出しを付けた実数値の行がある",
      text: garchompWith(FOUR_MOVES, "実数値: 185(2)-200(32)-115-90-105-154(32)"),
      problem: "「実数値: 185(2)-200(32)-115-90-105-154(32)」を実数値と SP の行として",
    },
    {
      scenario: "実数値の後ろに文字がある",
      text: garchompWith("185-200-115-90-105-154 最速", FOUR_MOVES),
      problem: "「185-200-115-90-105-154 最速」を実数値と SP の行として",
    },
    {
      scenario: "実数値が、数値に直すと元の表記に戻らない桁数である",
      text: garchompWith("99999999999999999999999-200-115-90-105-154"),
      problem: "「99999999999999999999999-200-115-90-105-154」を実数値と SP の行として",
    },
    {
      scenario: "技の行の後ろに実数値の行がある",
      text: garchompWith(FOUR_MOVES, "185-200-115-90-105-154"),
      problem: "「185-200-115-90-105-154」を実数値と SP の行として",
    },
    {
      scenario: "技の区切りが全角である",
      text: garchompWith("じしん ／ ドラゴンクロー"),
      problem: "「じしん ／ ドラゴンクロー」を技として読めません",
    },
    {
      scenario: "技の行の末尾に余分な区切りがある",
      text: garchompWith("じしん /"),
      problem: "「じしん /」の区切りの / の前か後ろに技名がありません",
    },
    {
      scenario: "技を 1 行に 1 つずつ書いた",
      text: garchompWith("じしん", "ドラゴンクロー", "ステルスロック"),
      problem: "技の行の後ろにある「ドラゴンクロー」「ステルスロック」を読めません",
    },
    {
      scenario: "技の行の後ろにメモの行がある",
      text: garchompWith(FOUR_MOVES, "メモ: 先発"),
      problem: "技の行の後ろにある「メモ: 先発」を読めません",
    },
    {
      scenario: "技の行の後ろに日付の行がある",
      text: garchompWith(FOUR_MOVES, "2026-12-24"),
      problem: "技の行の後ろにある「2026-12-24」を読めません",
    },
    {
      scenario: "読めない実数値と技の行の後ろに、数字の並ぶメモの行がある",
      text: garchompWith(
        "185-200-115-90-105-154(0)",
        FOUR_MOVES,
        "ダメージ: 120-142 / 85-101",
      ),
      problem: "技の行の後ろにある「ダメージ: 120-142 / 85-101」を読めません",
    },
    {
      scenario: "数字を半角で書いた技が 4 つ並ぶ",
      text: garchompWith("10まんボルト / 3ぼんのや / 10まんばりき / テクスチャー2"),
      problem: "「3ぼんのや」を技として読めません",
    },
    {
      scenario: "技の行の後ろに区切り線がある",
      text: garchompWith(FOUR_MOVES, "-----"),
      problem: "技の行の後ろにある「-----」を読めません",
    },
    {
      scenario: "性格を片仮名で書いた",
      text: `ガブリアス\n特性: さめはだ\n能力補正: イジッパリ\n${FOUR_MOVES}`,
      problem: "「能力補正: イジッパリ」の性格を読めません",
    },
    {
      scenario: "実数値の行が正しく、性格を片仮名で書いた",
      text: `ガブリアス\n特性: さめはだ\n能力補正: イジッパリ\n185-200-115-90-105-154`,
      problem: "「能力補正: イジッパリ」の性格を読めません",
    },
    {
      scenario: "性格の途中から片仮名で書いた",
      text: `ガブリアス\nテラスタイプ:\n特性: さめはだ\n能力補正: いじッパリ`,
      problem: "「能力補正: いじッパリ」の性格を読めません",
    },
  ])("$scenario なら、登録せずにエラーを返す", async ({ text, problem }) => {
    expect(await importError(text)).toContain(problem);
  });

  it.each([{ unreadableBlock: 2 }, { unreadableBlock: MAX_PARTY_MEMBERS }])(
    "$unreadableBlock 匹目だけが読めないときも、1 匹も登録せず、同名のパーティを元のまま残す",
    async ({ unreadableBlock }) => {
      await handler({ text: READABLE_BLOCK, name: "メインパ" });
      const saved = store.current();
      const blocks = [
        ...Array.from({ length: unreadableBlock - 1 }, () => READABLE_BLOCK),
        rotomWith("10まんボルト"),
      ];

      const error = await importError(blocks.join("\n\n"));

      expect(error).toContain(`ブロック ${unreadableBlock}（ウォッシュロトム）`);
      expect(store.current()).toEqual(saved);
      expect(store.current().parties[0]!.members[0]!.name).toBe("ギャラドス");
    },
  );

  it("読めても知らない技には、書き写すとそのまま登録できる表記で候補を出す", async () => {
    const error = await importError(rotomWith("ハイドロポンプ / １０まんボルド"));

    const suggestion = /もしかして: ([^,]+)/.exec(error)?.[1];
    expect(suggestion).toBe("１０まんボルト");
    const { isError } = parseResult(
      await handler({ text: rotomWith(`ハイドロポンプ / ${suggestion}`), name: "メインパ" }),
    );
    expect(isError).toBeFalsy();
  });

  it("ポケモンの間に空行がなければ、登録せずに空行を入れるよう案内する", async () => {
    const error = await importError(
      `${garchompWith("じしん")}\n${READABLE_BLOCK}`,
    );

    expect(error).toContain("技の行の後ろにある「ギャラドス」");
    expect(error).toContain("次のポケモンの前には空行を入れます");
  });

  it.each([
    { scenario: "技の行がない", lines: [] },
    { scenario: "実数値の行で終わる", lines: ["185-200-115-90-105-154"] },
    { scenario: "読めない実数値の行で終わる", lines: ["185-200-115-90-105-154(0)"] },
  ])("$scenario ポケモンの後ろに空行がなければ、空行を入れるよう案内する", async ({ lines }) => {
    const error = await importError(
      `${garchompWith(...lines)}\nギャラドス @ たべのこし\n特性: いかく\n能力補正: ようき`,
    );

    expect(error).toContain("「ギャラドス @ たべのこし」の前に空行がありません");
    expect(error).not.toContain("を技として読めません");
  });

  it.each([
    {
      scenario: "英語の書式で書いた",
      text: `Garchomp @ Choice Scarf
Ability: Rough Skin
EVs: 252 Atk / 4 SpD / 252 Spe
Adamant Nature
- Earthquake`,
      firstLine: "Garchomp @ Choice Scarf",
    },
    {
      scenario: "特性の行がない",
      text: "ガブリアス\n能力補正: いじっぱり",
      firstLine: "ガブリアス",
    },
    {
      scenario: "能力補正の行がない",
      text: "ガブリアス\n特性: さめはだ\nじしん",
      firstLine: "ガブリアス",
    },
    {
      scenario: "コロンが全角である",
      text: "ガブリアス\n特性：さめはだ\n能力補正：いじっぱり",
      firstLine: "ガブリアス",
    },
    {
      scenario: "コメントの次の行から英語で書いた",
      text: "// 先発\nGarchomp @ Choice Scarf",
      firstLine: "Garchomp @ Choice Scarf",
    },
    {
      scenario: "コメントしかない",
      text: "// 先発",
      firstLine: "// 先発",
    },
  ])("$scenario なら、登録せずに正しい書き方を返す", async ({ text, firstLine }) => {
    const error = await importError(`${READABLE_BLOCK}\n\n${text}`);

    expect(error).toContain(`ブロック 2: 「${firstLine}」で始まる文章`);
    expect(error).toContain("ポケモン名、特性、能力補正の行を、例の順に");
    expect(error).toContain(exampleInTextDescription());
    expect(error).not.toContain("Failed to parse");
    expect(error).not.toContain("expmatches");
  });

  it.each([
    {
      scenario: "実数値と技",
      text: garchompWith("185(2)-200(32)-115(0)-90-105-154(32)", "10まんボルト"),
      problems: ["を実数値と SP の行として", "「10まんボルト」を技として"],
    },
    {
      scenario: "性格と実数値と技",
      text: "ガブリアス\n特性: さめはだ\n能力補正: イジッパリ\n185/200/115/90/105/154\n10まんボルト",
      problems: [
        "「能力補正: イジッパリ」の性格を",
        "を実数値と SP の行として",
        "「10まんボルト」を技として",
      ],
    },
    {
      scenario: "実数値とメモ",
      text: garchompWith("185-200-115-90-105-154(0)", FOUR_MOVES, "メモ: 先発"),
      problems: ["を実数値と SP の行として", "技の行の後ろにある「メモ: 先発」を"],
    },
  ])("1 匹の中で$scenario が読めなければ、すべてを 1 つのエラーで返す", async ({ text, problems }) => {
    const error = await importError(text);

    for (const problem of problems) {
      expect(error).toContain(problem);
    }
  });

  it("実数値の行だけが読めなければ、正しい技の行を誤りとして挙げない", async () => {
    const error = await importError(
      garchompWith("185(2)-200(32)-115(0)-90-105-154(32)", FOUR_MOVES),
    );

    expect(error).toContain("を実数値と SP の行として");
    expect(error).not.toContain("技の行の後ろ");
    expect(error).not.toContain("を技として読めません");
  });

  it("テラスタイプの行だけが誤っていれば省くよう案内し、省いた文章は登録できる", async () => {
    const [name, ...rest] = garchompWith(FOUR_MOVES).split("\n");

    const error = await importError(
      [name, "テラスタイプ: 炎", ...rest].join("\n"),
    );
    const { isError } = parseResult(
      await handler({ text: [name, ...rest].join("\n"), name: "メインパ" }),
    );

    expect(error).toContain("テラスタイプの行があれば省きます");
    expect(isError).toBe(false);
  });

  it("前半の行が読めないポケモンと技が読めないポケモンがいれば、両方を 1 つのエラーで返す", async () => {
    const error = await importError(
      ["ガブリアス", rotomWith("10まんボルト")].join("\n\n"),
    );

    expect(error).toContain("ブロック 1: 「ガブリアス」で始まる文章");
    expect(error).toContain("ブロック 2（ウォッシュロトム）");
  });

  it("読めないポケモンが離れて 2 匹いれば、両方の直す場所を 1 つのエラーで返す", async () => {
    const error = await importError(
      [
        rotomWith("10まんボルト"),
        READABLE_BLOCK,
        garchompWith("テクスチャー2"),
      ].join("\n\n"),
    );

    expect(error).toContain("ブロック 1（ウォッシュロトム）");
    expect(error).toContain("「10まんボルト」");
    expect(error).not.toContain("ブロック 2");
    expect(error).toContain("ブロック 3（ガブリアス）");
    expect(error).toContain("「テクスチャー2」");
  });

  it.each([
    { sp: MAX_STAT_POINT_PER_STAT + 1, statsLine: "185(33)-165-115-90-105-122" },
    {
      sp: MAX_STAT_POINT_TOTAL + 1,
      statsLine: "185(32)-165(32)-115(3)-90-105-122",
    },
  ])("SP が上限を超えて $sp なら、能力ポイントのエラーを返す", async ({ statsLine }) => {
    const error = await importError(garchompWith(statsLine));

    expect(error).toContain("能力ポイント");
    expect(error).not.toContain("読めない部分");
  });

  it.each([
    { sp: 1, statsLine: "183-165-115-90-105-123(1)" },
    {
      sp: MAX_STAT_POINT_PER_STAT,
      statsLine: "183-165-115-90-105-154(32)",
    },
  ])("最後のステータスの SP が $sp なら登録する", async ({ sp, statsLine }) => {
    const { isError } = parseResult(
      await handler({ text: garchompWith(statsLine), name: "メインパ" }),
    );

    expect(isError).toBe(false);
    expect(store.current().parties[0]!.members[0]!.evs!.spe).toBe(sp);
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

    expect(getLearnset(resolvePokemonId(member.name))).toEqual(
      expect.arrayContaining(member.moves!.map((move) => resolveMoveId(move))),
    );
  });
});
