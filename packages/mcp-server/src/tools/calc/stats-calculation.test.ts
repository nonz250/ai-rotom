import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { MAX_STAT_POINT_PER_STAT, MAX_STAT_POINT_TOTAL } from "@ai-rotom/shared";
import { registerStatsCalculationTool, type StatsOutput } from "./stats-calculation";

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
  registerStatsCalculationTool(mockServer);
  if (handler === undefined) {
    throw new Error("calculate_stats handler was not registered.");
  }
  return handler;
}

const handler = captureHandler();

async function callTool(args: unknown): Promise<{ isError: boolean; text: string }> {
  const res = await handler(args);
  return { isError: res.isError === true, text: res.content[0].text };
}

async function calculateStats(args: unknown): Promise<StatsOutput> {
  const res = await callTool(args);
  if (res.isError) {
    throw new Error(res.text);
  }
  return JSON.parse(res.text);
}

describe("calculate_stats", () => {
  describe("実数値", () => {
    it("無補正の性格で能力ポイントを振らないリザードンは、Lv50・個体値 31 の式どおりの実数値になる", async () => {
      // 種族値 78/84/78/109/85/100。HP は floor((種族値*2+31)*50/100)+60、それ以外は +5。
      const EXPECTED = { hp: 153, atk: 104, def: 98, spa: 129, spd: 105, spe: 120 };

      const result = await calculateStats({ name: "リザードン" });

      expect(result.actualStats).toEqual(EXPECTED);
      expect(result.nature).toBe("Serious");
      expect(result.natureJa).toBe("まじめ");
    });

    it("能力ポイントは 1 につき、性格の補正を掛ける前の値に 1 足される", async () => {
      // ひかえめは特攻 1.1 倍・攻撃 0.9 倍。特攻 floor((124+5+32)*1.1)=177、攻撃 floor(104*0.9)=93。
      const EXPECTED = { hp: 153, atk: 93, def: 98, spa: 177, spd: 105, spe: 152 };

      const result = await calculateStats({
        name: "Charizard",
        nature: "ひかえめ",
        evs: { spa: MAX_STAT_POINT_PER_STAT, spe: MAX_STAT_POINT_PER_STAT },
      });

      expect(result.actualStats).toEqual(EXPECTED);
      expect(result.nature).toBe("Modest");
      expect(result.natureJa).toBe("ひかえめ");
    });

    // 無振り・補正なしのガブリアスのこうげきは 150、素早さは 122。
    const RAISED_ATK_BEFORE_JUMP = { statPoint: 9, actual: 174 }; // floor(159 * 1.1)
    const RAISED_ATK_AFTER_JUMP = { statPoint: 10, actual: 176 }; // floor(160 * 1.1)
    const LOWERED_ATK_WITHOUT_SP = { statPoint: 0, actual: 135 }; // floor(150 * 0.9)
    const LOWERED_ATK_UNCHANGED = { statPoint: 1, actual: 135 }; // floor(151 * 0.9)
    const LOWERED_SPE_BEFORE = { statPoint: 8, actual: 117 }; // floor(130 * 0.9)
    const LOWERED_SPE_UNCHANGED = { statPoint: 9, actual: 117 }; // floor(131 * 0.9)

    it.each([
      { effect: "上がる能力は 1 SP で 2 上がる所がある", nature: "いじっぱり", stat: "atk", before: RAISED_ATK_BEFORE_JUMP, after: RAISED_ATK_AFTER_JUMP },
      { effect: "下がる能力は 1 SP 振っても上がらない所がある", nature: "ひかえめ", stat: "atk", before: LOWERED_ATK_WITHOUT_SP, after: LOWERED_ATK_UNCHANGED },
      { effect: "下がる素早さは 1 SP 多く振っても同速のままの所がある", nature: "ゆうかん", stat: "spe", before: LOWERED_SPE_BEFORE, after: LOWERED_SPE_UNCHANGED },
    ] as const)("性格で$effect", async ({ nature, stat, before, after }) => {
      for (const { statPoint, actual } of [before, after]) {
        const result = await calculateStats({ name: "ガブリアス", nature, evs: { [stat]: statPoint } });

        expect(result.actualStats[stat]).toBe(actual);
      }
    });

    it("使った能力ポイントと残りを、合計の上限から出す", async () => {
      const USED_HP = 10;
      const USED_DEF = 20;

      const result = await calculateStats({
        name: "Charizard",
        evs: { hp: USED_HP, def: USED_DEF },
      });

      expect(result.statPoints).toEqual({
        used: USED_HP + USED_DEF,
        remaining: MAX_STAT_POINT_TOTAL - USED_HP - USED_DEF,
      });
      expect(result.evs).toEqual({ hp: USED_HP, atk: 0, def: USED_DEF, spa: 0, spd: 0, spe: 0 });
    });
  });

  describe("エラー", () => {
    it("データにないポケモン名はエラーにする", async () => {
      const res = await callTool({ name: "ソニック" });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("ポケモン「ソニック」が見つかりません");
    });

    it("データにない性格名はエラーにする", async () => {
      const res = await callTool({ name: "リザードン", nature: "でたらめ" });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("性格「でたらめ」が見つかりません");
    });
  });
});
