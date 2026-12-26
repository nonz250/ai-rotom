import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  nameInputSchema,
  MAX_STAT_POINT_TOTAL,
  evsSchema,
} from "@ai-rotom/shared";
import { getNatureEntry, type BaseStats } from "../../data-store.js";
import { realStatsOf, resolvePokemon } from "../../calc/damage-input.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

const TOOL_NAME = "calculate_stats";
const TOOL_DESCRIPTION =
  "ポケモンの実数値を計算する。種族値・性格・能力ポイントから各ステータスの実数値を算出する。"
  + "育成方針の検討や調整ラインの確認に使用する。"
  + "SP 振りを提案するときは、ブッパ (各ステ 32 振り切り) を勧めるのではなく、本ツールで実数値を試算しつつ目的駆動で刻むこと"
  + "（ポケチャンは 1 SP 単位で振れる / 合計上限は 66 SP / 火力調整・耐久調整・S 調整のいずれも最小限の SP で要求を満たすのが基本）。"
  + "ポケモンチャンピオンズの計算式に対応。";

const statsCalcInputSchema = toolInput({
  name: nameInputSchema.describe("ポケモン名（日本語 or 英語）"),
  nature: nameInputSchema.optional().describe("性格名（省略時: まじめ）"),
  evs: evsSchema
    .optional()
    .describe("能力ポイント(SP)。各ステ 0-32、合計 0-66。省略時は全 0 (無振り)。"),
});

export interface StatsOutput {
  name: string;
  nameJa: string;
  nature: string;
  natureJa: string;
  baseStats: BaseStats;
  evs: BaseStats;
  actualStats: BaseStats;
  statPoints: {
    used: number;
    remaining: number;
  };
}

export function registerStatsCalculationTool(server: McpServer): void {
  server.registerTool(
    TOOL_NAME,
    { description: TOOL_DESCRIPTION, inputSchema: statsCalcInputSchema },
    async (args) => {
      try {
        const evs = {
          hp: args.evs?.hp ?? 0,
          atk: args.evs?.atk ?? 0,
          def: args.evs?.def ?? 0,
          spa: args.evs?.spa ?? 0,
          spd: args.evs?.spd ?? 0,
          spe: args.evs?.spe ?? 0,
        };

        const resolved = resolvePokemon({ name: args.name, nature: args.nature, evs });
        const { entry } = resolved;
        const nature = getNatureEntry(resolved.build.natureId);

        const used =
          evs.hp + evs.atk + evs.def + evs.spa + evs.spd + evs.spe;

        const output: StatsOutput = {
          name: entry.name,
          nameJa: entry.nameJa,
          nature: nature.name,
          natureJa: nature.nameJa,
          baseStats: { ...entry.baseStats },
          evs,
          actualStats: realStatsOf(resolved),
          statPoints: {
            used,
            remaining: MAX_STAT_POINT_TOTAL - used,
          },
        };

        return withHint({ type: "text" as const, text: JSON.stringify(output) });
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );
}
