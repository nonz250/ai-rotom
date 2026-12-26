import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import { baseStatsTotal, nameInputSchema } from "@ai-rotom/shared";
import { resolvePokemonId, resolveTypeId } from "../../name-resolvers.js";
import {
  championsPokemon,
  getPokemonEntry,
  type BaseStats,
  type PokemonEntry,
} from "../../data-store.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withHint, withNotices } from "../../tool-response-hint.js";

const DEFAULT_SEARCH_LIMIT = 20;

const GET_POKEMON_INFO_TOOL_NAME = "get_pokemon_info";
const GET_POKEMON_INFO_DESCRIPTION =
  "ポケモンの詳細情報（種族値・タイプ・特性・体重）を取得する。"
  + "ユーザー発話にポケモン名が出てきたら、知識ベースで即答せず、まずこのツールを呼んでデータを引くこと"
  + "（ポケモンチャンピオンズは従来作と種族値・タイプ・特性等で差異がある）。"
  + "ポケモンの強さや役割の把握、パーティ構築、ダメージ計算の前提情報として活用できる。";

const SEARCH_POKEMON_TOOL_NAME = "search_pokemon";
const SEARCH_POKEMON_DESCRIPTION =
  "ポケモンチャンピオンズに登場するポケモンを検索する。タイプや種族値の条件で絞り込める。パーティ構築で特定の条件を満たすポケモンを探すときに使用する。";

interface PokemonInfoResult {
  name: string;
  nameJa: string;
  types: string[];
  baseStats: BaseStats;
  bst: number;
  abilities: string[];
  abilitiesJa: string[];
  weightkg: number;
  /**
   * ポケモンチャンピオンズで覚えられる技の総数。
   * 覚える技のデータが存在しないポケモンの場合は null。
   */
  learnableMoveCount: number | null;
}

interface SearchPokemonResult {
  name: string;
  nameJa: string;
  types: string[];
  bst: number;
}

/**
 * PokemonEntry から PokemonInfoResult を構築する。
 */
export function buildPokemonInfoResult(entry: PokemonEntry): PokemonInfoResult {
  return {
    name: entry.name,
    nameJa: entry.nameJa,
    types: [...entry.types],
    baseStats: { ...entry.baseStats },
    bst: baseStatsTotal(entry.baseStats),
    abilities: [...entry.abilities],
    abilitiesJa: [...entry.abilitiesJa],
    weightkg: entry.weightkg,
    learnableMoveCount: getLearnset(entry.id)?.length ?? null,
  };
}

function truncationNotices(total: number, returned: number): string[] {
  if (returned >= total) return [];
  return [
    `条件に合うポケモンは ${total} 匹で、そのうち ${returned} 匹を返しました。limit を ${total} にすると全件を返します。`,
  ];
}

const pokemonInfoInputSchema = toolInput({
  name: nameInputSchema.describe("ポケモン名（日本語 or 英語）"),
});

const searchPokemonInputSchema = toolInput({
  type: nameInputSchema
    .optional()
    .describe("タイプで絞り込み（例: 'ほのお'、'Fire'）"),
  minStat: z
    .object({
      hp: z.number().optional(),
      atk: z.number().optional(),
      def: z.number().optional(),
      spa: z.number().optional(),
      spd: z.number().optional(),
      spe: z.number().optional(),
    })
    .optional()
    .describe("種族値の下限で絞り込み"),
  limit: z
    .number()
    .optional()
    .describe(`返す件数（デフォルト: ${DEFAULT_SEARCH_LIMIT}）`),
});

export function registerPokemonInfoTools(server: McpServer): void {
  // ツール1: get_pokemon_info
  server.registerTool(
    GET_POKEMON_INFO_TOOL_NAME,
    { description: GET_POKEMON_INFO_DESCRIPTION, inputSchema: pokemonInfoInputSchema },
    async (args) => {
      try {
        const result = buildPokemonInfoResult(getPokemonEntry(resolvePokemonId(args.name)));

        return withHint({ type: "text" as const, text: JSON.stringify(result) });
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );

  // ツール2: search_pokemon
  server.registerTool(
    SEARCH_POKEMON_TOOL_NAME,
    { description: SEARCH_POKEMON_DESCRIPTION, inputSchema: searchPokemonInputSchema },
    async (args) => {
      try {
        const limit = args.limit ?? DEFAULT_SEARCH_LIMIT;

        const typeFilter = args.type === undefined ? undefined : resolveTypeId(args.type);

        const results: SearchPokemonResult[] = [];
        let total = 0;
        let isLimitReached = false;

        for (const entry of championsPokemon) {
          // タイプフィルター
          if (
            typeFilter !== undefined &&
            !entry.types.includes(typeFilter)
          ) {
            continue;
          }

          // 種族値下限フィルター
          if (args.minStat !== undefined) {
            const stats = entry.baseStats;
            if (
              (args.minStat.hp !== undefined && stats.hp < args.minStat.hp) ||
              (args.minStat.atk !== undefined &&
                stats.atk < args.minStat.atk) ||
              (args.minStat.def !== undefined &&
                stats.def < args.minStat.def) ||
              (args.minStat.spa !== undefined &&
                stats.spa < args.minStat.spa) ||
              (args.minStat.spd !== undefined &&
                stats.spd < args.minStat.spd) ||
              (args.minStat.spe !== undefined &&
                stats.spe < args.minStat.spe)
            ) {
              continue;
            }
          }

          total++;
          if (isLimitReached) continue;

          results.push({
            name: entry.name,
            nameJa: entry.nameJa,
            types: [...entry.types],
            bst: baseStatsTotal(entry.baseStats),
          });

          isLimitReached = results.length >= limit;
        }

        return withNotices(results, truncationNotices(total, results.length));
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );
}
