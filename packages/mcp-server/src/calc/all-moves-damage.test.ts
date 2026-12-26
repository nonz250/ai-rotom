import { describe, expect, it } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerSelectionAnalysisTool } from "../tools/analysis/selection-analysis";
import { registerDamageCalculationTools } from "../tools/calc/damage-calculation";

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(toolName: string, register: (server: McpServer) => void): ToolHandler {
  const handlers = new Map<string, ToolHandler>();
  register({
    tool: (name: string, _description: string, _schema: unknown, handler: ToolHandler) => {
      handlers.set(name, handler);
    },
  } as unknown as McpServer);
  const handler = handlers.get(toolName);
  if (handler === undefined) throw new Error(`${toolName} が登録されていません。`);
  return handler;
}

const calculatePartyMatchup = captureHandler("calculate_damage_party_matchup", registerDamageCalculationTools);
const analyzeSelection = captureHandler("analyze_selection", registerSelectionAnalysisTool);

interface Parties {
  myParty: { name: string; ability?: string; moves: string[] }[];
  opponentParty: { name: string }[];
}

async function callTool(handler: ToolHandler, args: unknown) {
  const { content, isError } = await handler(args);
  expect(isError).toBeUndefined();
  return JSON.parse(content[0].text);
}

/** 対面ごとに選ばれた技の日本語名。ダメージを与えられる技がない対面は null。 */
const SELECTED_MOVES_BY_TOOL: {
  toolName: string;
  selectedMoves: (parties: Parties) => Promise<(string | null)[]>;
}[] = [
  {
    toolName: "calculate_damage_party_matchup",
    selectedMoves: async (parties) => {
      const { matchups } = await callTool(calculatePartyMatchup, parties);
      return matchups.flatMap(({ results }: { results: { bestMoveJa: string | null }[] }) =>
        results.map(({ bestMoveJa }) => bestMoveJa),
      );
    },
  },
  {
    toolName: "analyze_selection",
    selectedMoves: async (parties) => {
      const { matchupMatrix } = await callTool(analyzeSelection, { ...parties, battleFormat: "singles" });
      return matchupMatrix.map(
        ({ damageEstimate }: { damageEstimate: { move: { nameJa: string } } | null }) =>
          damageEstimate?.move.nameJa ?? null,
      );
    },
  },
];

describe.each(SELECTED_MOVES_BY_TOOL)("$toolName が対面ごとに選ぶ技", ({ selectedMoves }) => {
  it.each([
    { moves: ["かみくだく", "じごくづき"], first: "かみくだく" },
    { moves: ["じごくづき", "かみくだく"], first: "じごくづき" },
  ])("同じダメージの $moves では、先に指定した $first を選ぶ", async ({ moves, first }) => {
    expect(
      await selectedMoves({
        myParty: [{ name: "カビゴン", moves }],
        opponentParty: [{ name: "メタグロス" }],
      }),
    ).toEqual([first]);
  });
});
