import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getLearnset, TYPELESS } from "@nonz250/pokemon-damage-calculator";
import type { PokemonId, TypeId } from "@nonz250/pokemon-damage-calculator";
import { baseStatsTotal, nameInputSchema } from "@ai-rotom/shared";
import type { TypeMultiplier } from "@ai-rotom/shared";
import {
  getMoveEntry,
  getTypeEntry,
  type BaseStats,
  type MoveCategory,
  type PokemonEntry,
} from "../../data-store.js";
import { learnableMovesNotices } from "../../calc/coverage-notices.js";
import { realStatsOf, resolvePokemon } from "../../calc/damage-input.js";
import { unadjustedAbilityNotices } from "../../calc/assumed-ability.js";
import type { AbilityRef } from "../../calc/assumed-ability.js";
import {
  DEFENSIVE_MATCHUPS_LABEL,
  defensiveMatchups,
  describeDefensiveMatchups,
} from "../../calc/defensive-matchups.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withNotices } from "../../tool-response-hint.js";

/** Status 技の category 値 */
const STATUS_CATEGORY: MoveCategory = "Status";

const TOOL_NAME = "get_pokemon_summary";
const TOOL_DESCRIPTION =
  "ポケモンの総合プロファイル（基本情報・防御相性・覚える技の集計・実数値）を一度に取得する。"
  + "ユーザー発話にポケモン名が出てきて詳細な分析や役割評価が必要な場合は、知識ベースで即答せず、まずこのツールを呼んでデータを引くこと。"
  + "対戦での役割把握や初期分析に使用する。覚える技のデータがないポケモンは learnableMoves を 0 件で返し、データがないことを注意書きで知らせる。"
  + describeDefensiveMatchups("defenses.ability")
  + "ability の指定は defenses だけに反映し、実数値などのほかの項目は変えない。"
  + "ポケモンチャンピオンズ対応。";

const inputSchema = toolInput({
  name: nameInputSchema.describe("ポケモン名（日本語 or 英語）"),
  ability: nameInputSchema
    .optional()
    .describe("弱点と耐性の判定に使う特性名（日本語 or 英語）"),
});

interface BasicProfile {
  id: string;
  name: string;
  nameJa: string;
  types: string[];
  typesJa: string[];
  baseStats: BaseStats;
  bst: number;
  abilities: string[];
  abilitiesJa: string[];
  weightkg: number;
}

interface DefenseEntry {
  type: string;
  nameJa: string;
  multiplier: number;
}

interface ImmunityEntry {
  type: string;
  nameJa: string;
}

interface DefensesProfile {
  /** 判定に使った特性。特性の補正を入れていなければ null */
  ability: AbilityRef | null;
  weaknesses: DefenseEntry[];
  resistances: DefenseEntry[];
  immunities: ImmunityEntry[];
}

interface LearnableMoveTypeCount {
  type: string;
  nameJa: string;
  count: number;
}

interface LearnableMovesProfile {
  count: number;
  byType: LearnableMoveTypeCount[];
  byCategory: {
    physical: number;
    special: number;
    status: number;
  };
}

export interface PokemonSummaryOutput {
  basic: BasicProfile;
  defenses: DefensesProfile;
  learnableMoves: LearnableMovesProfile;
  derivedStats: BaseStats;
}

function toDefenseEntry({ type, multiplier }: TypeMultiplier<TypeId>): DefenseEntry {
  return { type, nameJa: getTypeEntry(type).nameJa, multiplier };
}

function buildDefensesProfile(
  pokemonId: PokemonId,
  abilityName: string | undefined,
): DefensesProfile {
  const matchups = defensiveMatchups(pokemonId, abilityName);
  const weaknesses = matchups.weaknesses.map(toDefenseEntry);
  const resistances = matchups.resistances.map(toDefenseEntry);
  const immunities: ImmunityEntry[] = matchups.immunities.map((type) => ({
    type,
    nameJa: getTypeEntry(type).nameJa,
  }));

  // ソート: 弱点は倍率降順 → タイプ名昇順、耐性は倍率昇順 → タイプ名昇順
  weaknesses.sort((a, b) => {
    if (a.multiplier !== b.multiplier) return b.multiplier - a.multiplier;
    return a.type.localeCompare(b.type);
  });
  resistances.sort((a, b) => {
    if (a.multiplier !== b.multiplier) return a.multiplier - b.multiplier;
    return a.type.localeCompare(b.type);
  });
  immunities.sort((a, b) => a.type.localeCompare(b.type));

  return { ability: matchups.ability, weaknesses, resistances, immunities };
}

/**
 * 覚える技の集計を行う。
 * - count: 全技の総数
 * - byType: 攻撃技（Status 以外）のタイプ別集計
 * - byCategory: 物理 / 特殊 / 変化 の内訳
 */
export function buildLearnableMovesProfile(
  pokemonId: PokemonId,
): LearnableMovesProfile {
  const learnset = getLearnset(pokemonId);
  if (learnset === undefined) {
    return {
      count: 0,
      byType: [],
      byCategory: { physical: 0, special: 0, status: 0 },
    };
  }

  let physical = 0;
  let special = 0;
  let status = 0;
  const typeCountMap = new Map<TypeId, number>();

  for (const moveId of learnset) {
    const move = getMoveEntry(moveId);

    if (move.category === "Physical") physical += 1;
    else if (move.category === "Special") special += 1;
    else status += 1;

    // byType は攻撃技のみ集計
    if (move.category !== STATUS_CATEGORY && move.type !== TYPELESS) {
      typeCountMap.set(move.type, (typeCountMap.get(move.type) ?? 0) + 1);
    }
  }

  const byType: LearnableMoveTypeCount[] = [];
  for (const [type, count] of typeCountMap) {
    byType.push({
      type,
      nameJa: getTypeEntry(type).nameJa,
      count,
    });
  }
  // count 降順 → type 名昇順
  byType.sort((a, b) => {
    if (a.count !== b.count) return b.count - a.count;
    return a.type.localeCompare(b.type);
  });

  return {
    count: learnset.length,
    byType,
    byCategory: { physical, special, status },
  };
}

/**
 * 基本プロファイルを構築する。
 */
function buildBasicProfile(entry: PokemonEntry): BasicProfile {
  return {
    id: entry.id,
    name: entry.name,
    nameJa: entry.nameJa,
    types: [...entry.types],
    typesJa: entry.types.map((type) => getTypeEntry(type).nameJa),
    baseStats: { ...entry.baseStats },
    bst: baseStatsTotal(entry.baseStats),
    abilities: [...entry.abilities],
    abilitiesJa: [...entry.abilitiesJa],
    weightkg: entry.weightkg,
  };
}

export function registerPokemonSummaryTool(server: McpServer): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      const resolved = resolvePokemon({ name: args.name });
      const basic = buildBasicProfile(resolved.entry);
      const defenses = buildDefensesProfile(resolved.entry.id, args.ability);
      const learnableMoves = buildLearnableMovesProfile(resolved.entry.id);
      const derivedStats = realStatsOf(resolved);

      const output: PokemonSummaryOutput = {
        basic,
        defenses,
        learnableMoves,
        derivedStats,
      };

      return withNotices(output, [
        ...unadjustedAbilityNotices(
          defenses.ability === null ? [basic.nameJa] : [],
          DEFENSIVE_MATCHUPS_LABEL,
        ),
        ...learnableMovesNotices(args.name),
      ]);
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
