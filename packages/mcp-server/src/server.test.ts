import { afterEach, describe, it, expect, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as moveDamage from "./calc/move-damage";
import { createCoreServer } from "./core-server";
import { CORE_INSTRUCTIONS, SERVER_INSTRUCTIONS } from "./instructions";
import { createServer } from "./server";

const PARTY_STORAGE_TOOLS = [
  "save_party",
  "load_party",
  "list_parties",
  "delete_party",
  "import_party_from_text",
];

/** ツールの説明をこの文字数で切り詰めるクライアントがある。 */
const MAX_TOOL_DESCRIPTION_LENGTH = 4096;

const REMOVED_INFO_TOOLS = ["get_ability_info", "get_item_info", "get_condition_info"];

/** ツール名は snake_case で、入力の項目名は camelCase なので、案内の文からツール名だけを取り出せる。 */
const TOOL_NAME_PATTERN = /\b[a-z]+(?:_[a-z0-9]+)+\b/g;

async function connect(server: McpServer): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

async function withClient<T>(server: McpServer, fn: (client: Client) => Promise<T>): Promise<T> {
  const client = await connect(server);
  try {
    return await fn(client);
  } finally {
    await client.close();
  }
}

async function listToolNames(server: McpServer): Promise<string[]> {
  const { tools } = await withClient(server, (client) => client.listTools());
  return tools.map((tool) => tool.name);
}

describe("createCoreServer", () => {
  it("パーティ保存系のツールを登録しない", async () => {
    const names = await listToolNames(createCoreServer(CORE_INSTRUCTIONS));

    expect(names).toContain("calculate_damage_all_moves");
    for (const name of PARTY_STORAGE_TOOLS) {
      expect(names).not.toContain(name);
    }
  });

  it("パーティ保存系のツールを instructions で案内しない", async () => {
    const coreNames = new Set(await listToolNames(createCoreServer(CORE_INSTRUCTIONS)));
    const storageOnly = (await listToolNames(createServer())).filter((name) => !coreNames.has(name));

    expect(storageOnly).toEqual(expect.arrayContaining(PARTY_STORAGE_TOOLS));
    for (const name of storageOnly) {
      expect(CORE_INSTRUCTIONS).not.toContain(name);
    }
  });

  it("渡した instructions をクライアントに返す", async () => {
    const instructions = await withClient(createCoreServer(CORE_INSTRUCTIONS), async (client) =>
      client.getInstructions(),
    );
    expect(instructions).toBe(CORE_INSTRUCTIONS);
  });
});

describe.each([
  ["createCoreServer", () => createCoreServer(CORE_INSTRUCTIONS)],
  ["createServer", () => createServer()],
])("%s のツールと案内", (_name, create) => {
  it("すべてのツールの説明が 4,096 文字に収まる", async () => {
    const { tools } = await withClient(create(), (client) => client.listTools());
    const lengths = tools.map(({ name, description }) => ({ name, length: description!.length }));

    expect(lengths).not.toEqual([]);
    expect(lengths.filter(({ length }) => length > MAX_TOOL_DESCRIPTION_LENGTH)).toEqual([]);
  });

  it("効果の説明を返していたツールを登録しない", async () => {
    const names = await listToolNames(create());

    expect(names).toContain("get_move_info");
    for (const name of REMOVED_INFO_TOOLS) {
      expect(names).not.toContain(name);
    }
  });

  it("instructions・ツールの説明・入力の説明で、登録していないツールを案内しない", async () => {
    const { instructions, tools } = await withClient(create(), async (client) => ({
      instructions: client.getInstructions() ?? "",
      tools: (await client.listTools()).tools,
    }));
    const registeredNames = new Set(tools.map((tool) => tool.name));
    const guidance = [
      instructions,
      ...tools.map((tool) => `${tool.description}\n${JSON.stringify(tool.inputSchema)}`),
    ].join("\n");
    const mentionedNames = guidance.match(TOOL_NAME_PATTERN) ?? [];

    expect(mentionedNames.length).toBeGreaterThan(0);
    expect(mentionedNames.filter((name) => !registeredNames.has(name))).toEqual([]);
  });
});

interface JsonSchemaNode {
  properties?: unknown;
  additionalProperties?: unknown;
}

function objectSchemasIn(node: unknown): JsonSchemaNode[] {
  if (typeof node !== "object" || node === null) return [];
  const nested = Object.values(node).flatMap(objectSchemasIn);
  const isObjectSchema = "properties" in node && (node as { type?: unknown }).type === "object";
  return isObjectSchema ? [node, ...nested] : nested;
}

type NestedArguments = Record<string, unknown>;

interface InputSchemaNode {
  properties?: Record<string, InputSchemaNode>;
  items?: InputSchemaNode;
}

/** 引数の直下と入れ子のオブジェクトのそれぞれに unknown を書いた引数を、1 つずつ返す。 */
function argumentsWithUnknownIn(node: InputSchemaNode, unknown: NestedArguments): NestedArguments[] {
  const nested = Object.entries(node.properties ?? {}).flatMap(([key, field]) =>
    argumentsInObject(field.items ?? field, unknown).map(
      (inner): NestedArguments => ({ [key]: field.items === undefined ? inner : [inner] }),
    ),
  );
  return [unknown, ...nested];
}

function argumentsInObject(node: InputSchemaNode, unknown: NestedArguments): NestedArguments[] {
  return node.properties === undefined ? [] : argumentsWithUnknownIn(node, unknown);
}

function propertyNamesIn({ properties = {}, items }: InputSchemaNode): string[] {
  const nested = [...Object.values(properties), ...(items === undefined ? [] : [items])];
  return [...Object.keys(properties), ...nested.flatMap(propertyNamesIn)];
}

describe("createServer の知らない項目", () => {
  it.each(["opponent", "target", "maxStat", "exclude", "build", "options"])(
    "どのツールのどの場所でも、%s の中に書いた項目の場所を案内しない",
    async (unknownKey) => {
      const guided = await withClient(createServer(), async (client) => {
        const { tools } = await client.listTools();
        const calls = tools.flatMap(({ name, inputSchema }) => {
          const schema = inputSchema as InputSchemaNode;
          const inner = Object.fromEntries(propertyNamesIn(schema).map((key) => [key, {}]));
          return argumentsWithUnknownIn(schema, { [unknownKey]: inner }).map((args) => ({ name, arguments: args }));
        });
        expect(calls.length).toBeGreaterThan(tools.length);
        const texts = await Promise.all(
          calls.map(async (call) => {
            const { content } = await client.callTool(call);
            return (content as { text: string }[])[0]!.text;
          }),
        );
        return texts.filter(
          (text) => !text.includes(`${unknownKey} という項目はありません。`) || text.includes("書いてください"),
        );
      });

      expect(guided).toEqual([]);
    },
  );

  it("どのツールの入力スキーマも、引数の直下と入れ子の中で知らない項目を受け取らないと示す", async () => {
    const { tools } = await withClient(createServer(), (client) => client.listTools());
    const schemas = tools.flatMap(({ name, inputSchema }) =>
      objectSchemasIn(inputSchema).map((schema) => ({ name, schema })),
    );

    expect(schemas.length).toBeGreaterThan(tools.length);
    expect(schemas.filter(({ schema }) => schema.additionalProperties !== false)).toEqual([]);
  });

  it("どのツールも、引数の直下の知らない項目をエラーにする", async () => {
    const outcomes = await withClient(createServer(), async (client) => {
      const { tools } = await client.listTools();
      return Promise.all(
        tools.map(async ({ name }) => {
          const result = await client.callTool({ name, arguments: { unknownKey: 1 } });
          const [first] = result.content as { text: string }[];
          return { name, isError: result.isError, text: first!.text };
        }),
      );
    });

    expect(outcomes.length).toBeGreaterThan(0);
    expect(
      outcomes.filter(({ isError, text }) => isError !== true || !text.includes("unknownKey という項目はありません。")),
    ).toEqual([]);
  });
});

describe("createServer", () => {
  it("共通のツールに加えてパーティ保存系のツールを登録する", async () => {
    const coreNames = await listToolNames(createCoreServer(CORE_INSTRUCTIONS));
    const names = await listToolNames(createServer());

    expect([...names].sort()).toEqual([...coreNames, ...PARTY_STORAGE_TOOLS].sort());
  });

  it("パーティ保存の使い方を含む instructions を返す", async () => {
    const instructions = await withClient(createServer(), async (client) => client.getInstructions());
    expect(instructions).toBe(SERVER_INSTRUCTIONS);
  });
});

describe("ツールのエラー応答", () => {
  const GENERIC_ERROR_MESSAGE = "ツールの実行中に予期しないエラーが発生しました。";
  const DAMAGE_SINGLE_ARGS = {
    attacker: { name: "ガブリアス" },
    defender: { name: "リザードン" },
    moveName: "じしん",
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function callToolError(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ isError: unknown; error: unknown }> {
    const result = await withClient(createCoreServer(CORE_INSTRUCTIONS), (client) =>
      client.callTool({ name, arguments: args }),
    );
    const [first] = result.content as { type: string; text: string }[];
    return { isError: result.isError, error: (JSON.parse(first!.text) as { error: unknown }).error };
  }

  it("存在しないポケモン名を渡すと、候補を添えた文面をそのまま返す", async () => {
    const { isError, error } = await callToolError("get_pokemon_info", { name: "リザードソ" });

    expect(isError).toBe(true);
    expect(error).toEqual(expect.stringContaining("ポケモン「リザードソ」が見つかりません。"));
    expect(error).toEqual(expect.stringContaining("もしかして"));
    expect(error).toEqual(expect.stringContaining("リザードン"));
  });

  it("ダメ計エンジン内の名前解決で見つからない技名は、文面をそのまま返す", async () => {
    const { isError, error } = await callToolError("calculate_damage_single", {
      ...DAMAGE_SINGLE_ARGS,
      moveName: "じしんじしん",
    });

    expect(isError).toBe(true);
    expect(error).toEqual(expect.stringContaining("技「じしんじしん」が見つかりません。"));
  });

  it("ダメ計の処理が TypeError を投げても、その文面は返さず固定の文面を返す", async () => {
    vi.spyOn(moveDamage, "calculateMoveDamage").mockImplementation(() => {
      throw new TypeError("Cannot read properties of undefined (reading 'species')");
    });

    const { isError, error } = await callToolError("calculate_damage_single", DAMAGE_SINGLE_ARGS);

    expect(isError).toBe(true);
    expect(error).toBe(GENERIC_ERROR_MESSAGE);
  });

  it("ダメ計の処理が Error 以外の値を投げても固定の文面を返す", async () => {
    vi.spyOn(moveDamage, "calculateMoveDamage").mockImplementation(() => {
      throw "engine exploded";
    });

    const { isError, error } = await callToolError("calculate_damage_single", DAMAGE_SINGLE_ARGS);

    expect(isError).toBe(true);
    expect(error).toBe(GENERIC_ERROR_MESSAGE);
  });
});
