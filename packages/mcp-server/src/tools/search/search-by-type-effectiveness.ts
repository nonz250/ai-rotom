import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import type { PokemonId, TypeId } from "@nonz250/pokemon-damage-calculator";
import { nameInputSchema, UserFacingError } from "@ai-rotom/shared";
import { describeMatchedAbilities, matchAbilities } from "../../calc/defensive-matchups.js";
import type { MatchedAbility, TypeMultiplierCondition } from "../../calc/defensive-matchups.js";
import {
  championsPokemon,
  getMoveEntry,
  type MoveCategory,
  type PokemonEntry,
} from "../../data-store.js";
import { resolveTypeId } from "../../name-resolvers.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

/** 半減以下（=0.5 倍以下）判定のしきい値 */
const RESIST_THRESHOLD = 0.5;

/** 抜群（=2 倍以上）判定のしきい値 */
const WEAKNESS_THRESHOLD = 2;

/** 無効（=0 倍）判定値 */
const IMMUNITY_MULTIPLIER = 0;

const NO_CONDITIONS = 0;
const NO_MATCHED_ABILITIES = 0;

/** ステータス技を示す category 値 */
const STATUS_CATEGORY: MoveCategory = "Status";

const TOOL_NAME = "search_pokemon_by_type_effectiveness";
const TOOL_DESCRIPTION =
  "タイプ相性条件でポケモンを逆引き検索する。"
  + "指定タイプを半減/無効/弱点で受けるポケモンや、指定タイプの攻撃技を覚えるポケモンを絞り込める。"
  + "複数条件の AND 指定が可能。対策ポケモン探しやパーティ構築に使用する。ポケモンチャンピオンズ対応。"
  + describeMatchedAbilities("半減・無効・弱点", "matchedAbilities")
  + "倍率は攻撃のタイプから出すので、フリーズドライのような技の仕様は反映しない。"
  + "弱点は 2 倍以上なので、ハードロックなどで 1.5 倍になる特性は条件に合わない。"
  + "弱点を調べるツールは 1 倍より大きければ弱点に数えるので、基準が違う。";

const inputSchema = toolInput({
  resistsType: nameInputSchema
    .optional()
    .describe("指定タイプの攻撃を 0.5 倍以下で受けるポケモン（半減・無効含む）"),
  immuneToType: nameInputSchema
    .optional()
    .describe("指定タイプの攻撃を無効化するポケモン（0 倍）"),
  weakToType: nameInputSchema
    .optional()
    .describe("指定タイプの攻撃で 2 倍以上のダメージを受けるポケモン（4 倍含む）"),
  hasAttackingType: nameInputSchema
    .optional()
    .describe("指定タイプの攻撃技を 1 つ以上覚えるポケモン"),
});

type MultiplierConditionName = "resistsType" | "immuneToType" | "weakToType";

export interface TypeEffectivenessSearchResultPokemon {
  id: string;
  name: string;
  nameJa: string;
  types: string[];
  baseStats: PokemonEntry["baseStats"];
  abilities: string[];
  /**
   * 指定された resistsType / immuneToType / weakToType のすべてに合う特性と、条件ごとの倍率。
   * どれも指定されていなければ付けない。
   */
  matchedAbilities?: MatchedAbility<MultiplierConditionName>[];
}

interface NormalizedConditions {
  resistsType: string | null;
  immuneToType: string | null;
  weakToType: string | null;
  hasAttackingType: string | null;
}

export interface SearchByTypeEffectivenessOutput {
  conditions: NormalizedConditions;
  pokemon: TypeEffectivenessSearchResultPokemon[];
}

function toMultiplierConditions({
  resistsType,
  immuneToType,
  weakToType,
}: Readonly<
  Record<MultiplierConditionName, TypeId | null>
>): TypeMultiplierCondition<MultiplierConditionName>[] {
  const conditions: TypeMultiplierCondition<MultiplierConditionName>[] = [];
  if (resistsType !== null) {
    conditions.push({
      name: "resistsType",
      attackType: resistsType,
      matches: (multiplier) => multiplier <= RESIST_THRESHOLD,
    });
  }
  if (immuneToType !== null) {
    conditions.push({
      name: "immuneToType",
      attackType: immuneToType,
      matches: (multiplier) => multiplier === IMMUNITY_MULTIPLIER,
    });
  }
  if (weakToType !== null) {
    conditions.push({
      name: "weakToType",
      attackType: weakToType,
      matches: (multiplier) => multiplier >= WEAKNESS_THRESHOLD,
    });
  }
  return conditions;
}

/**
 * 指定ポケモンが、指定タイプの攻撃技を覚えるかを判定する。
 * Status 技は除外する。
 */
function hasAttackingMoveOfType(
  pokemonId: PokemonId,
  attackType: TypeId,
): boolean {
  return (getLearnset(pokemonId) ?? [])
    .map(getMoveEntry)
    .some((move) => move.category !== STATUS_CATEGORY && move.type === attackType);
}

export function registerSearchByTypeEffectivenessTool(server: McpServer): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      // 少なくとも 1 つの条件必須
      const hasAnyCondition =
        args.resistsType !== undefined
        || args.immuneToType !== undefined
        || args.weakToType !== undefined
        || args.hasAttackingType !== undefined;
      if (!hasAnyCondition) {
        throw new UserFacingError(
          "少なくとも 1 つの条件 (resistsType / immuneToType / weakToType / hasAttackingType) を指定してください。",
        );
      }

      const resistsTypeEn
        = args.resistsType !== undefined
          ? resolveTypeId(args.resistsType)
          : null;
      const immuneToTypeEn
        = args.immuneToType !== undefined
          ? resolveTypeId(args.immuneToType)
          : null;
      const weakToTypeEn
        = args.weakToType !== undefined
          ? resolveTypeId(args.weakToType)
          : null;
      const hasAttackingTypeEn
        = args.hasAttackingType !== undefined
          ? resolveTypeId(args.hasAttackingType)
          : null;

      const multiplierConditions = toMultiplierConditions({
        resistsType: resistsTypeEn,
        immuneToType: immuneToTypeEn,
        weakToType: weakToTypeEn,
      });

      const matched: TypeEffectivenessSearchResultPokemon[] = [];

      for (const entry of championsPokemon) {
        if (hasAttackingTypeEn !== null && !hasAttackingMoveOfType(entry.id, hasAttackingTypeEn)) {
          continue;
        }

        const matchedAbilities =
          multiplierConditions.length > NO_CONDITIONS
            ? matchAbilities(entry.id, multiplierConditions)
            : undefined;
        if (matchedAbilities?.length === NO_MATCHED_ABILITIES) continue;

        matched.push({
          id: entry.id,
          name: entry.name,
          nameJa: entry.nameJa,
          types: [...entry.types],
          baseStats: { ...entry.baseStats },
          abilities: [...entry.abilities],
          ...(matchedAbilities !== undefined ? { matchedAbilities } : {}),
        });
      }

      // name 昇順ソート
      matched.sort((a, b) => a.name.localeCompare(b.name));

      const output: SearchByTypeEffectivenessOutput = {
        conditions: {
          resistsType: resistsTypeEn,
          immuneToType: immuneToTypeEn,
          weakToType: weakToTypeEn,
          hasAttackingType: hasAttackingTypeEn,
        },
        pokemon: matched,
      };

      return withHint({ type: "text" as const, text: JSON.stringify(output) });
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
