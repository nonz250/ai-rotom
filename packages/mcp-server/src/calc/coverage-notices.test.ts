import { describe, expect, it, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TOOL_RESPONSE_HINT_TEXT } from "../tool-response-hint";
import { registerComparePartiesTool } from "../tools/analysis/compare-parties";
import { registerPartyCoverageTool } from "../tools/analysis/party-coverage";

const { WITHOUT_LEARNSET } = vi.hoisted(() => ({
  WITHOUT_LEARNSET: new Set(["Garchomp", "Charizard"]),
}));

/** 覚える技のデータがないポケモンは実データに 1 匹しかいないので、2 匹のデータを隠して複数の場合を作る。 */
vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const original = await importOriginal<typeof import("@nonz250/pokemon-damage-calculator")>();
  return {
    ...original,
    getLearnset: (id: Parameters<typeof original.getLearnset>[0]) =>
      WITHOUT_LEARNSET.has(id) ? undefined : original.getLearnset(id),
  };
});

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(register: (server: McpServer) => void): ToolHandler {
  let handler: ToolHandler | undefined;
  register({
    tool: (_name: string, _description: string, _schema: unknown, h: ToolHandler) => {
      handler = h;
    },
  } as unknown as McpServer);
  if (handler === undefined) throw new Error("ツールが登録されていません。");
  return handler;
}

const analyzePartyCoverage = captureHandler(registerPartyCoverageTool);
const compareParties = captureHandler(registerComparePartiesTool);

async function textsAfterResult(handler: ToolHandler, args: unknown): Promise<string[]> {
  const { content, isError } = await handler(args);
  expect(isError).toBeUndefined();
  const [, ...rest] = content;
  return rest.map(({ text }) => text);
}

const XATU = { name: "ネイティオ" };
const GARCHOMP = { name: "ガブリアス" };
const CHARIZARD = { name: "Charizard" };
const PIKACHU = { name: "ピカチュウ" };

function coverageNotice(nameJa: string): string {
  return `- ${nameJa}は覚える技のデータがないため、攻撃範囲に含めていません。技を覚えないという意味ではありません。moves に${nameJa}の技を指定すると、攻撃範囲に含められます。`;
}

function comparisonNotice(key: string, nameJa: string): string {
  return `- ${key} の${nameJa}は覚える技のデータがないため、カバレッジに含めていません。技を覚えないという意味ではありません。analyze_party_coverage に ${key} のパーティを渡し、moves に${nameJa}の技を指定すると、技を含めた攻撃範囲を調べられます。`;
}

describe("analyze_party_coverage の、覚える技のデータがないポケモンの注意書き", () => {
  it("技を指定しないと、攻撃範囲に含めていないことを知らせる", async () => {
    expect(await textsAfterResult(analyzePartyCoverage, { myParty: [XATU, PIKACHU] })).toEqual([
      `注意\n${coverageNotice("ネイティオ")}`,
      TOOL_RESPONSE_HINT_TEXT,
    ]);
  });

  it("当てはまるポケモンが複数いれば、全員分を日本語名で知らせる", async () => {
    const [notices] = await textsAfterResult(analyzePartyCoverage, {
      myParty: [XATU, PIKACHU, GARCHOMP, CHARIZARD],
    });

    expect(notices).toBe(
      ["注意", ...["ネイティオ", "ガブリアス", "リザードン"].map(coverageNotice)].join("\n"),
    );
  });

  it.each(["ネイティオ", "Xatu"])("%s の技を指定すると知らせない", async (name) => {
    expect(
      await textsAfterResult(analyzePartyCoverage, {
        myParty: [XATU],
        moves: { [name]: ["サイコキネシス"] },
      }),
    ).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });

  it("一部のポケモンの技だけを指定すると、指定のないポケモンだけを知らせる", async () => {
    const [notices] = await textsAfterResult(analyzePartyCoverage, {
      myParty: [XATU, GARCHOMP],
      moves: { ネイティオ: ["サイコキネシス"] },
    });

    expect(notices).toBe(`注意\n${coverageNotice("ガブリアス")}`);
  });

  it("全員に覚える技のデータがあれば知らせない", async () => {
    expect(await textsAfterResult(analyzePartyCoverage, { myParty: [PIKACHU] })).toEqual([
      TOOL_RESPONSE_HINT_TEXT,
    ]);
  });

  it("見つからないポケモンがいてエラーになるときは、注意書きを付けない", async () => {
    const { content, isError } = await analyzePartyCoverage({
      myParty: [XATU, { name: "ソニック" }],
    });

    expect(isError).toBe(true);
    expect(content.map(({ text }) => text)).toEqual([
      expect.stringContaining("ポケモン「ソニック」が見つかりません"),
    ]);
  });
});

describe("compare_parties の、覚える技のデータがないポケモンの注意書き", () => {
  it.each([
    { key: "partyA", args: { partyA: [XATU], partyB: [PIKACHU] } },
    { key: "partyB", args: { partyA: [PIKACHU], partyB: [XATU] } },
  ])("$key だけにいれば、$key のポケモンとして知らせる", async ({ key, args }) => {
    expect(await textsAfterResult(compareParties, args)).toEqual([
      `注意\n${comparisonNotice(key, "ネイティオ")}`,
      TOOL_RESPONSE_HINT_TEXT,
    ]);
  });

  it("両方のパーティにいれば、同じポケモンでもパーティごとに知らせる", async () => {
    const [notices] = await textsAfterResult(compareParties, {
      partyA: [XATU, GARCHOMP],
      partyB: [PIKACHU, XATU],
    });

    expect(notices).toBe(
      [
        "注意",
        comparisonNotice("partyA", "ネイティオ"),
        comparisonNotice("partyA", "ガブリアス"),
        comparisonNotice("partyB", "ネイティオ"),
      ].join("\n"),
    );
  });

  it("全員に覚える技のデータがあれば知らせない", async () => {
    expect(
      await textsAfterResult(compareParties, { partyA: [PIKACHU], partyB: [PIKACHU] }),
    ).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });
});
