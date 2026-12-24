import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerNatureInfoTool, type NatureInfoOutput } from "./nature-info";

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
  registerNatureInfoTool(mockServer);
  if (handler === undefined) {
    throw new Error("get_nature_info handler was not registered.");
  }
  return handler;
}

async function getNatureInfo(name: string): Promise<NatureInfoOutput> {
  const res = await captureHandler()({ name });
  if (res.isError === true) {
    throw new Error(res.content[0].text);
  }
  return JSON.parse(res.content[0].text);
}

describe("get_nature_info", () => {
  // どの能力を上げ下げするかを取り違えないよう、上がる能力と下がる能力が 1 度ずつ出るように選んだ
  it.each([
    { name: "Adamant", nameJa: "いじっぱり", plus: "atk", minus: "spa" },
    { name: "Bold", nameJa: "ずぶとい", plus: "def", minus: "atk" },
    { name: "Modest", nameJa: "ひかえめ", plus: "spa", minus: "atk" },
    { name: "Sassy", nameJa: "なまいき", plus: "spd", minus: "spe" },
    { name: "Jolly", nameJa: "ようき", plus: "spe", minus: "spa" },
    { name: "Hasty", nameJa: "せっかち", plus: "spe", minus: "def" },
    { name: "Naive", nameJa: "むじゃき", plus: "spe", minus: "spd" },
    { name: "Serious", nameJa: "まじめ", plus: null, minus: null },
  ])("$nameJa は $plus が上がり $minus が下がる", async (expected) => {
    expect(await getNatureInfo(expected.nameJa)).toEqual(expected);
    expect(await getNatureInfo(expected.name)).toEqual(expected);
  });

  it("見つからない性格はエラーにする", async () => {
    await expect(getNatureInfo("ない性格")).rejects.toThrow("性格「ない性格」が見つかりません。");
  });
});
