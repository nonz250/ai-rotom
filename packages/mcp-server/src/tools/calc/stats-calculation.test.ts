import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  calculateStatValue,
  MAX_STAT_POINT_PER_STAT,
  MAX_STAT_POINT_TOTAL,
  type StatId,
} from "@ai-rotom/shared";
import { championsPokemon } from "../../data-store";
import { registerStatsCalculationTool, type StatsOutput } from "./stats-calculation";

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

const STAT_IDS: readonly StatId[] = ["hp", "atk", "def", "spa", "spd", "spe"];

/** 新しい計算機が持たないポケモン。種族値は同じでも重さが違うので、別のフォルムに読み替えない。 */
const POKEMON_NOT_IN_CALCULATOR: ReadonlySet<string> = new Set(["Maushold-Four"]);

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

    it("能力ポイントは 1 につき実数値に 1 足され、性格の補正はそのあとに掛かる", async () => {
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

  describe("pokemon.json の種族値", () => {
    const LEFTOVER_STAT_POINTS = MAX_STAT_POINT_TOTAL - MAX_STAT_POINT_PER_STAT * 2;
    const CONDITIONS = [
      { label: "無補正の性格・能力ポイントなし", nature: "Serious", evs: {} },
      {
        label: "攻撃が上がり特攻が下がる性格・能力ポイントあり",
        nature: "Adamant",
        evs: { hp: MAX_STAT_POINT_PER_STAT, atk: MAX_STAT_POINT_PER_STAT, spe: LEFTOVER_STAT_POINTS },
      },
    ] as const;
    const ADAMANT_PLUS: StatId = "atk";
    const ADAMANT_MINUS: StatId = "spa";

    for (const condition of CONDITIONS) {
      it(`新しい計算機が持つ全ポケモンで、${condition.label}の実数値が pokemon.json の種族値から出した値になる`, async () => {
        // 式そのものはリザードンのテストで仕様の値と比べるので、ここでは ai-rotom の式を使い、種族値の食い違いだけを見る。
        const isNeutral = condition.nature === "Serious";
        const mismatches: string[] = [];
        for (const entry of championsPokemon) {
          if (POKEMON_NOT_IN_CALCULATOR.has(entry.name)) continue;
          const result = await calculateStats({
            name: entry.name,
            nature: condition.nature,
            evs: condition.evs,
          });
          expect(result.baseStats).toEqual(entry.baseStats);
          for (const stat of STAT_IDS) {
            const sp = (condition.evs as Partial<Record<StatId, number>>)[stat] ?? 0;
            const expected = calculateStatValue(
              stat,
              entry.baseStats[stat],
              sp,
              isNeutral ? null : ADAMANT_PLUS,
              isNeutral ? null : ADAMANT_MINUS,
            );
            if (result.actualStats[stat] !== expected) {
              mismatches.push(`${entry.name} ${stat}: ${result.actualStats[stat]} != ${expected}`);
            }
          }
        }
        expect(mismatches).toEqual([]);
      });
    }
  });

  describe("エラー", () => {
    it("新しい計算機が持たないポケモンは、実数値を出さずに未対応のエラーにする", async () => {
      for (const name of POKEMON_NOT_IN_CALCULATOR) {
        const res = await callTool({ name });

        expect(res.isError).toBe(true);
        expect(res.text).toContain("未対応");
      }
    });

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
