import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { nameInputSchema, UserFacingError } from "@ai-rotom/shared";
import { toTypeId, typeEffectiveness } from "../../calc/type-matchup.js";
import { championsTypes, typesById } from "../../data-store.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

const TOOL_NAME = "get_type_info";
const TOOL_DESCRIPTION =
  "ポケモンのタイプの相性情報（攻撃時・防御時の倍率）を取得する。対戦でタイプ相性を確認したいときに使用する。ポケモンチャンピオンズ対応。倍率はタイプだけで決まる値で、ふゆうのような特性・ふうせんのような持ち物・技の仕様による無効や半減は含まない。それらを含めた倍率はダメージ計算の typeMultiplier で確認する。";

const inputSchema = {
  type: nameInputSchema.describe("タイプ名（日本語 or 英語、例: 'ほのお'、'Fire'）"),
};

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

/**
 * タイプ名を英語に解決する。日本語名・英語名どちらでも受け付ける。
 * 見つからない場合はエラーをスローする。
 */
function resolveTypeNameEn(input: string): string {
  // 日本語名から引く
  for (const entry of championsTypes) {
    if (entry.nameJa === input) {
      return entry.name;
    }
  }

  // 英語名（大文字小文字無視）で引く
  const normalized = input.toLowerCase();
  const entry = typesById.get(normalized);
  if (entry !== undefined) {
    return entry.name;
  }

  throw new UserFacingError(`タイプ「${input}」が見つかりません。`);
}

export function registerTypeInfoTool(server: McpServer): void {
  server.tool(TOOL_NAME, TOOL_DESCRIPTION, inputSchema, async (args) => {
    try {
      const englishName = resolveTypeNameEn(args.type);
      const typeEntry = typesById.get(englishName.toLowerCase());

      if (typeEntry === undefined) {
        throw new UserFacingError(
          `タイプ「${args.type}」のデータが見つかりません。`,
        );
      }

      const typeId = toTypeId(englishName);

      // 自分が攻撃する時の相性: 18 タイプそれぞれを単一防御タイプとして計算
      const attackingEffectiveness: Record<string, TypeEffectivenessEntry> = {};
      for (const defenderType of championsTypes) {
        const multiplier = typeEffectiveness(typeId, [toTypeId(defenderType.name)]);
        attackingEffectiveness[defenderType.name] = {
          multiplier,
          nameJa: defenderType.nameJa,
        };
      }

      // 自分が受ける時の相性: 自分を単一防御タイプとして、各攻撃タイプから計算
      const defendingEffectiveness: Record<string, TypeEffectivenessEntry> = {};
      for (const attackerType of championsTypes) {
        const multiplier = typeEffectiveness(toTypeId(attackerType.name), [typeId]);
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
