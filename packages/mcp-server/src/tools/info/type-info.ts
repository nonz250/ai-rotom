import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { nameInputSchema } from "@ai-rotom/shared";
import { typeEffectiveness } from "../../calc/type-matchup.js";
import { championsTypes, getTypeEntry } from "../../data-store.js";
import { resolveTypeId } from "../../name-resolvers.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

const TOOL_NAME = "get_type_info";
const TOOL_DESCRIPTION =
  "ポケモンのタイプの相性情報（攻撃時・防御時の倍率）を取得する。対戦でタイプ相性を確認したいときに使用する。ポケモンチャンピオンズ対応。倍率はタイプだけで決まる値で、特性・持ち物・技の仕様は見ない。";

const inputSchema = toolInput({
  type: nameInputSchema.describe("タイプ名（日本語 or 英語、例: 'ほのお'、'Fire'）"),
});

/**
 * タイプ名と倍率のペア。
 */
export interface TypeEffectivenessEntry {
  multiplier: number;
  nameJa: string;
}

/**
 * get_type_info ツールの出力形式。
 * attackingEffectiveness: 自分が攻撃する時の相性（キーは防御側のタイプ英名）。
 * defendingEffectiveness: 自分が受ける時の相性（キーは攻撃側のタイプ英名）。
 */
export interface TypeInfoOutput {
  name: string;
  nameJa: string;
  attackingEffectiveness: Record<string, TypeEffectivenessEntry>;
  defendingEffectiveness: Record<string, TypeEffectivenessEntry>;
}

export function registerTypeInfoTool(server: McpServer): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      const typeId = resolveTypeId(args.type);
      const typeEntry = getTypeEntry(typeId);

      // 自分が攻撃する時の相性: 18 タイプそれぞれを単一防御タイプとして計算
      const attackingEffectiveness: Record<string, TypeEffectivenessEntry> = {};
      for (const defenderType of championsTypes) {
        const multiplier = typeEffectiveness(typeId, [defenderType.id]);
        attackingEffectiveness[defenderType.name] = {
          multiplier,
          nameJa: defenderType.nameJa,
        };
      }

      // 自分が受ける時の相性: 自分を単一防御タイプとして、各攻撃タイプから計算
      const defendingEffectiveness: Record<string, TypeEffectivenessEntry> = {};
      for (const attackerType of championsTypes) {
        const multiplier = typeEffectiveness(attackerType.id, [typeId]);
        defendingEffectiveness[attackerType.name] = {
          multiplier,
          nameJa: attackerType.nameJa,
        };
      }

      const output: TypeInfoOutput = {
        name: typeEntry.name,
        nameJa: typeEntry.nameJa,
        attackingEffectiveness,
        defendingEffectiveness,
      };

      return withHint({ type: "text" as const, text: JSON.stringify(output) });
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
