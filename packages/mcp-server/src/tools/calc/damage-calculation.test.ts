import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerDamageCalculationTools } from "./damage-calculation";

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(toolName: string): ToolHandler {
  const handlers = new Map<string, ToolHandler>();
  const mockServer = {
    tool: (
      name: string,
      _description: string,
      _schema: unknown,
      handler: ToolHandler,
    ) => {
      handlers.set(name, handler);
      return {} as never;
    },
  } as unknown as McpServer;
  registerDamageCalculationTools(mockServer);
  const handler = handlers.get(toolName);
  if (handler === undefined) {
    throw new Error(`${toolName} handler was not registered.`);
  }
  return handler;
}

describe("calculate_damage_party_matchup の出力", () => {
  it("技構成がすべて無効な相手も、ダメージなしとして結果に残す", async () => {
    const res = await captureHandler("calculate_damage_party_matchup")({
      myParty: [{ name: "カイリキー", moves: ["インファイト", "ばくれつパンチ"] }],
      opponentParty: [{ name: "ゲンガー" }, { name: "カビゴン" }],
    });
    const output = JSON.parse(res.content[0].text);
    const results = output.matchups[0].results;

    expect(results.map((r: { defender: string }) => r.defender)).toEqual([
      "Gengar",
      "Snorlax",
    ]);
    expect(results[0]).toMatchObject({
      defenderNameJa: "ゲンガー",
      bestMove: null,
      bestMoveJa: null,
      maxDamagePercent: 0,
      koChance: null,
    });
  });
});

describe("calculate_damage_all_moves の出力", () => {
  it("技ごとの結果は要約形式で、乱数配列を含まず、説明文は最大打点の技にだけ付く", async () => {
    const res = await captureHandler("calculate_damage_all_moves")({
      attacker: { name: "ガブリアス", moves: ["じしん", "げきりん"] },
      defender: { name: "サーフゴー" },
    });
    const output = JSON.parse(res.content[0].text);
    const earthquake = output.results.find(
      (r: { move: string }) => r.move === "Earthquake",
    );

    expect(earthquake.moveJa).toBe("じしん");
    for (const entry of output.results) {
      expect(entry).not.toHaveProperty("damage");
      expect(entry).not.toHaveProperty("min");
      expect(entry).not.toHaveProperty("max");
    }
    expect(output.results[0]).toHaveProperty("description");
    expect(output.results[1]).not.toHaveProperty("description");
  });
});

describe("calculate_damage_single の出力", () => {
  it("無効の技は、エラーにせずダメージ 0 と効果がないことを返す", async () => {
    const res = await captureHandler("calculate_damage_single")({
      attacker: { name: "カビゴン" },
      defender: { name: "ゲンガー" },
      moveName: "すてみタックル",
    });
    const output = JSON.parse(res.content[0].text);

    expect(res.isError).toBeUndefined();
    expect(output).toMatchObject({
      min: 0,
      max: 0,
      typeMultiplier: 0,
      hasNoEffect: true,
      koChance: "",
    });
  });
});
