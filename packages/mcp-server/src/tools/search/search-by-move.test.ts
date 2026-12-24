import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerSearchByMoveTool, type SearchPokemonByMoveOutput } from "./search-by-move";

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(): ToolHandler {
  let handler: ToolHandler | undefined;
  const mockServer = {
    tool: (_name: string, _description: string, _schema: unknown, h: ToolHandler) => {
      handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerSearchByMoveTool(mockServer);
  if (handler === undefined) {
    throw new Error("search_pokemon_by_move handler was not registered.");
  }
  return handler;
}

async function searchByMove(moveName: string): Promise<SearchPokemonByMoveOutput> {
  const res = await captureHandler()({ moveName });
  if (res.isError === true) {
    throw new Error(res.content[0].text);
  }
  return JSON.parse(res.content[0].text);
}

async function namesOf(moveName: string): Promise<string[]> {
  return (await searchByMove(moveName)).pokemon.map((p) => p.nameJa);
}

describe("search_pokemon_by_move", () => {
  it("技の ID・名前・タイプ・分類を返す", async () => {
    expect((await searchByMove("ステルスロック")).move).toEqual({
      id: "Stealth-Rock",
      name: "Stealth Rock",
      nameJa: "ステルスロック",
      type: "Rock",
      category: "Status",
    });
  });

  it("日本語名と英語名のどちらで検索しても同じ結果を返す", async () => {
    expect(await searchByMove("Stealth Rock")).toEqual(await searchByMove("ステルスロック"));
  });

  it.each([
    ["ステルスロック", ["バンギラス", "カバルドン"]],
    ["じしん", ["ガブリアス"]],
    ["かえんボール", ["エースバーン"]],
    ["つるぎのまい", ["エースバーン"]],
    ["ハイドロポンプ", ["ウォッシュロトム"]],
  ])("%s を覚える %j を含める", async (moveName, expected) => {
    expect(await namesOf(moveName)).toEqual(expect.arrayContaining(expected));
  });

  it("メガシンカ後の姿も、元のポケモンと一緒に返す", async () => {
    expect(await namesOf("かえんほうしゃ")).toEqual(
      expect.arrayContaining(["リザードン", "メガリザードンX", "メガリザードンY"]),
    );
  });

  it("ポケモンを英語名の昇順に返す", async () => {
    const names = (await searchByMove("じしん")).pokemon.map((p) => p.name);

    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it.each(["スーパームーブ", "すいとる", "みねうち"])("チャンピオンズに無い %s はエラーにする", async (moveName) => {
    await expect(searchByMove(moveName)).rejects.toThrow(`技「${moveName}」が見つかりません`);
  });
});
