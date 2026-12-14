import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getType } from "@nonz250/pokemon-damage-calculator";
import {
  compareSpeed,
  conditionsSchema,
  extractPriorityMoves,
  pokemonWithMovesSchema,
  summarizeMoveDamages,
} from "@ai-rotom/shared";
import type {
  MoveDamageSummary,
  MoveInfoForPriority,
  PriorityMoveInfo,
} from "@ai-rotom/shared";
import { learnsetProvider, movesById, toDataId } from "../../data-store.js";
import { pokemonNameResolver, moveNameResolver } from "../../name-resolvers.js";
import { calculateAllMoveDamages } from "../../calc/all-moves-damage.js";
import {
  CANDIDATE_MOVES_DESCRIPTION,
  describeDamageAssumptions,
} from "../../calc/damage-assumptions.js";
import { resolveMoveName, resolvePokemon } from "../../calc/damage-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";
import {
  assertMovesSpecified,
  MOVES_OPTIONAL,
  type MovesRequirement,
} from "../../moves-requirement.js";

const TOOL_NAME = "analyze_matchup";
const TOOL_DESCRIPTION =
  "ポケモン2体の対面を分析する。双方向のダメージ計算と素早さ比較を行い、どちらが有利かを判断するためのデータを提供する。ポケモン対戦の対面判断に使用する。技ごとの結果はタイプ・相性・ダメージ割合・確定数の要約で、乱数の内訳は含まない。計算条件の説明文は最大打点の技にだけ付く。1 技の詳しい結果は calculate_damage_single で確認する。speed と pokemon1Faster は、持ち物・ランク・まひ・天候やフィールドで働く特性・スロースタートなど、対戦中に変わる補正を掛ける前の素早さの実数値で比べる。ダメージの前提のスロースタートの半減も素早さには含めない。素早さ負けでも先制技で逆転できる判断は pokemon{1,2}PriorityMoves を併用すること。正確な計算のため双方の ability / item の指定を推奨（省略時は通常特性・持ち物なし扱い）。"
  + CANDIDATE_MOVES_DESCRIPTION
  + describeDamageAssumptions("ダメージ割合");

const matchupInputSchema = {
  pokemon1: pokemonWithMovesSchema.describe("ポケモン1"),
  pokemon2: pokemonWithMovesSchema.describe("ポケモン2"),
  conditions: conditionsSchema.optional().describe("バトル条件"),
};

interface MatchupPokemonInfo {
  name: string;
  nameJa: string;
  speed: number;
}

interface MatchupTypeSummary {
  /** pokemon1 のタイプ（種族タイプ）で取れる最大相性倍率 */
  p1ToP2MaxByPokemonType: number;
  /** pokemon2 のタイプ（種族タイプ）で取れる最大相性倍率 */
  p2ToP1MaxByPokemonType: number;
}

interface MatchupOutput {
  pokemon1: MatchupPokemonInfo;
  pokemon2: MatchupPokemonInfo;
  pokemon1Faster: boolean;
  pokemon1Attacks: MoveDamageSummary[];
  pokemon2Attacks: MoveDamageSummary[];
  /**
   * pokemon1 が覚える先制技の一覧（priority 降順）。
   * 技単位の静的 priority のみ。特性補正（いたずらごころ等）は含まない。
   */
  pokemon1PriorityMoves: PriorityMoveInfo[];
  /**
   * pokemon2 が覚える先制技の一覧（priority 降順）。
   * 技単位の静的 priority のみ。特性補正（いたずらごころ等）は含まない。
   */
  pokemon2PriorityMoves: PriorityMoveInfo[];
  typeSummary: MatchupTypeSummary;
}

function resolveMoveForPriority(id: string): MoveInfoForPriority | undefined {
  return movesById.get(id);
}

function moveToJapanese(en: string): string | undefined {
  return moveNameResolver.toJapanese(en);
}

function priorityMovesFor(
  resolvedName: string,
  moves: readonly string[] | undefined,
): PriorityMoveInfo[] {
  return extractPriorityMoves({
    learnsetMoveIds:
      moves !== undefined && moves.length > 0
        ? [...new Set(moves.map((move) => toDataId(resolveMoveName(move))))]
        : [...learnsetProvider.getMoveIds(resolvedName)],
    resolveMove: resolveMoveForPriority,
    toJapanese: moveToJapanese,
  });
}

const NEUTRAL_MULTIPLIER = 1;

type TypeId = Parameters<typeof getType>[0];

function maxTypeMultiplier(
  attackerTypes: readonly TypeId[],
  defenderTypes: readonly TypeId[],
): number {
  return Math.max(
    ...attackerTypes.map((attackType) => {
      const matchups = getType(attackType)?.matchups ?? {};
      return defenderTypes.reduce(
        (product, defenseType) => product * (matchups[defenseType] ?? NEUTRAL_MULTIPLIER),
        NEUTRAL_MULTIPLIER,
      );
    }),
  );
}

export function registerMatchupTool(
  server: McpServer,
  movesRequirement: MovesRequirement = MOVES_OPTIONAL,
): void {
  server.tool(
    TOOL_NAME,
    TOOL_DESCRIPTION,
    matchupInputSchema,
    async (args) => {
      try {
        // pokemon2 は相手側として使われることが多く、技構成がわからないまま AI に作らせないよう求めない。
        assertMovesSpecified(movesRequirement, [
          { field: "pokemon1", name: args.pokemon1.name, moves: args.pokemon1.moves },
        ]);
        const p1 = resolvePokemon(args.pokemon1);
        const p2 = resolvePokemon(args.pokemon2);
        const name1 = p1.englishName;
        const name2 = p2.englishName;
        const speed1 = p1.pokemon.realStats.s;
        const speed2 = p2.pokemon.realStats.s;

        const pokemon1Attacks = calculateAllMoveDamages({
          attacker: args.pokemon1,
          defender: args.pokemon2,
          conditions: args.conditions,
        });

        const pokemon2Attacks = calculateAllMoveDamages({
          attacker: args.pokemon2,
          defender: args.pokemon1,
          conditions: args.conditions,
        });

        const typeSummary: MatchupTypeSummary = {
          p1ToP2MaxByPokemonType: maxTypeMultiplier(p1.pokemon.types, p2.pokemon.types),
          p2ToP1MaxByPokemonType: maxTypeMultiplier(p2.pokemon.types, p1.pokemon.types),
        };

        const output: MatchupOutput = {
          pokemon1: {
            name: name1,
            nameJa: pokemonNameResolver.toJapanese(name1) ?? name1,
            speed: speed1,
          },
          pokemon2: {
            name: name2,
            nameJa: pokemonNameResolver.toJapanese(name2) ?? name2,
            speed: speed2,
          },
          pokemon1Faster: compareSpeed(speed1, speed2) === "faster",
          pokemon1Attacks: summarizeMoveDamages(pokemon1Attacks, moveToJapanese),
          pokemon2Attacks: summarizeMoveDamages(pokemon2Attacks, moveToJapanese),
          pokemon1PriorityMoves: priorityMovesFor(name1, args.pokemon1.moves),
          pokemon2PriorityMoves: priorityMovesFor(name2, args.pokemon2.moves),
          typeSummary,
        };

        return withHint({ type: "text" as const, text: JSON.stringify(output) });
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );
}
