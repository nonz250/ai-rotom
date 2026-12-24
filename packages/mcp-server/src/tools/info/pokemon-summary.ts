import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getLearnset, TYPELESS } from "@nonz250/pokemon-damage-calculator";
import type { PokemonId, TypeId } from "@nonz250/pokemon-damage-calculator";
import { baseStatsTotal, nameInputSchema } from "@ai-rotom/shared";
import {
  championsTypes,
  getMoveEntry,
  getTypeEntry,
  type BaseStats,
  type MoveCategory,
  type PokemonEntry,
} from "../../data-store.js";
import { learnableMovesNotices } from "../../calc/coverage-notices.js";
import { realStatsOf, resolvePokemon } from "../../calc/damage-input.js";
import { typeEffectiveness } from "../../calc/type-matchup.js";
import { toErrorResponse, withNotices } from "../../tool-response-hint.js";

/** 4 倍超ダメージ扱いになるしきい値 (弱点) */
const WEAKNESS_MIN = 1;

/** 無効化倍率 */
const IMMUNITY_MULTIPLIER = 0;

/** Status 技の category 値 */
const STATUS_CATEGORY: MoveCategory = "Status";

const TOOL_NAME = "get_pokemon_summary";
const TOOL_DESCRIPTION =
  "ポケモンの総合プロファイル（基本情報・防御相性・覚える技の集計・実数値）を一度に取得する。"
  + "ユーザー発話にポケモン名が出てきて詳細な分析や役割評価が必要な場合は、知識ベースで即答せず、まずこのツールを呼んでデータを引くこと。"
  + "対戦での役割把握や初期分析に使用する。覚える技のデータがないポケモンは learnableMoves を 0 件で返し、データがないことを注意書きで知らせる。ポケモンチャンピオンズ対応。";

const inputSchema = {
  name: nameInputSchema.describe("ポケモン名（日本語 or 英語）"),
};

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

/**
 * 防御相性を算出する。
 * 18 タイプそれぞれからの被ダメージ倍率（2 タイプ複合は掛け合わせ）を返し、
 * 弱点 / 半減 / 無効 に分類する。1.0 は省略する。
 */
function buildDefensesProfile(defenderTypes: readonly TypeId[]): DefensesProfile {
  const weaknesses: DefenseEntry[] = [];
  const resistances: DefenseEntry[] = [];
  const immunities: ImmunityEntry[] = [];

  for (const attackerType of championsTypes) {
    const multiplier = typeEffectiveness(attackerType.id, defenderTypes);

    if (multiplier === IMMUNITY_MULTIPLIER) {
      immunities.push({
        type: attackerType.name,
        nameJa: attackerType.nameJa,
      });
    } else if (multiplier > WEAKNESS_MIN) {
      weaknesses.push({
        type: attackerType.name,
        nameJa: attackerType.nameJa,
        multiplier,
      });
    } else if (multiplier < WEAKNESS_MIN) {
      resistances.push({
        type: attackerType.name,
        nameJa: attackerType.nameJa,
        multiplier,
      });
    }
    // multiplier === 1 は省略
  }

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

  return { weaknesses, resistances, immunities };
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
  server.tool(TOOL_NAME, TOOL_DESCRIPTION, inputSchema, async (args) => {
    try {
      const resolved = resolvePokemon({ name: args.name });
      const basic = buildBasicProfile(resolved.entry);
      const defenses = buildDefensesProfile(resolved.entry.types);
      const learnableMoves = buildLearnableMovesProfile(resolved.entry.id);
      const derivedStats = realStatsOf(resolved);

      const output: PokemonSummaryOutput = {
        basic,
        defenses,
        learnableMoves,
        derivedStats,
      };

      return withNotices(output, learnableMovesNotices(args.name));
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
