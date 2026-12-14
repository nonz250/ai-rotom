import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { nameInputSchema, MAX_STAT_POINT_PER_STAT, UserFacingError } from "@ai-rotom/shared";
import { championsPokemon, type PokemonEntry } from "../../data-store.js";
import { resolvePokemon } from "../../calc/damage-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

/** デフォルト素早さ計算に使う無補正性格の英名 */
const NEUTRAL_NATURE_EN = "Serious";

/** 素早さに振らないときの能力ポイント */
const NO_STAT_POINT = 0;

/** 最速性格の英名（Spe +） */
const JOLLY_NATURE_EN = "Jolly";

/** around 指定時に参照する実数値の許容幅（±N） */
const AROUND_WINDOW = 10;

const TOOL_NAME = "list_speed_tiers";
const TOOL_DESCRIPTION =
  "素早さの実数値ライン一覧を取得する。"
  + "各エントリには finalSpeed（無振り無補正）・withNeutralMax（準速＝無補正性格で素早さに 32 SP 振り切り）・withJollyMax（最速＝補正性格で素早さに 32 SP 振り切り）の 3 列をデフォルトで含めて返す。"
  + "S ライン比較や対面の先後判定では準速・最速の双方を必ずユーザーに提示すること（最速だけ示すと準速個体を取りこぼす）。"
  + "さらに「○○族を抜くために spe を何 SP 振れば良いか」のような S 調整振りの提案にも本ツールを起点にすること。"
  + "ポケチャンは 1 SP 単位で振れるため、ブッパ (spe 32 SP 振り切り) 一択ではなく、必要なラインを抜く最小 SP を逆算して残りを別ステに回すのが基本。"
  + "around で指定ポケモン付近、range で実数値範囲を指定できる。省略時は全ポケモンを返す。"
  + "計算エンジンが未対応のポケモンは一覧に含めず、around に指定するとエラーになる。"
  + "ポケモンチャンピオンズ仕様（Lv50・IV31・SP 0〜32）で計算。";

const rangeSchema = z
  .object({
    min: z.number().optional(),
    max: z.number().optional(),
  })
  .optional()
  .describe("実数値 (finalSpeed) の範囲フィルタ");

const inputSchema = {
  around: nameInputSchema
    .optional()
    .describe(
      `指定ポケモン付近(±${AROUND_WINDOW})の素早さラインのみを返す。`,
    ),
  range: rangeSchema,
};

interface SpeedTierEntry {
  pokemon: string;
  pokemonJa: string;
  baseSpeed: number;
  finalSpeed: number;
  withJollyMax: number;
  withNeutralMax: number;
}

export interface SpeedTiersOutput {
  entries: SpeedTierEntry[];
}

/** 指定した性格と素早さの能力ポイントで、新しい計算機が出す素早さの実数値。 */
function calculateSpeedStat(name: string, natureEn: string, speStatPoint: number): number {
  return resolvePokemon({ name, nature: natureEn, evs: { spe: speStatPoint } }).pokemon.realStats.s;
}

/** 素早さの 3 列。計算機が持たないポケモンは undefined にする。 */
function toSpeedTierEntry(entry: PokemonEntry): SpeedTierEntry | undefined {
  let finalSpeed: number;
  try {
    finalSpeed = calculateSpeedStat(entry.name, NEUTRAL_NATURE_EN, NO_STAT_POINT);
  } catch (error: unknown) {
    // 名前・性格・能力ポイントはデータと定数なので、ここで出るのは計算機が持たないことだけになる。
    if (error instanceof UserFacingError) return undefined;
    throw error;
  }
  return {
    pokemon: entry.name,
    pokemonJa: entry.nameJa ?? entry.name,
    baseSpeed: entry.baseStats.spe,
    finalSpeed,
    withJollyMax: calculateSpeedStat(entry.name, JOLLY_NATURE_EN, MAX_STAT_POINT_PER_STAT),
    withNeutralMax: calculateSpeedStat(entry.name, NEUTRAL_NATURE_EN, MAX_STAT_POINT_PER_STAT),
  };
}

export function registerSpeedTiersTool(server: McpServer): void {
  server.tool(TOOL_NAME, TOOL_DESCRIPTION, inputSchema, async (args) => {
    try {
      const allEntries = championsPokemon
        .map(toSpeedTierEntry)
        .filter((entry): entry is SpeedTierEntry => entry !== undefined);

      let filtered = allEntries;

      // around: 指定ポケモン付近（±AROUND_WINDOW）
      if (args.around !== undefined) {
        const targetSpeed = calculateSpeedStat(args.around, NEUTRAL_NATURE_EN, NO_STAT_POINT);
        filtered = filtered.filter(
          (e) => Math.abs(e.finalSpeed - targetSpeed) <= AROUND_WINDOW,
        );
      }

      // range
      if (args.range !== undefined) {
        const { min, max } = args.range;
        filtered = filtered.filter((e) => {
          if (min !== undefined && e.finalSpeed < min) return false;
          if (max !== undefined && e.finalSpeed > max) return false;
          return true;
        });
      }

      // 最速性格 + 振り切り時の実数値を基本ソートキーに
      // 同値時は finalSpeed 降順のサブソート
      filtered.sort((a, b) => {
        if (b.withJollyMax !== a.withJollyMax) {
          return b.withJollyMax - a.withJollyMax;
        }
        return b.finalSpeed - a.finalSpeed;
      });

      const output: SpeedTiersOutput = { entries: filtered };

      return withHint({ type: "text" as const, text: JSON.stringify(output) });
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
