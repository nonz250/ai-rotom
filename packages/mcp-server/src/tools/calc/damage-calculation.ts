import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  MAX_PARTY_MEMBERS,
  MIN_PARTY_MEMBERS,
  nameInputSchema,
  conditionsSchema,
  damagePokemonSchema,
  hitsSchema,
  pokemonWithMovesSchema,
  summarizeMoveDamages,
  turnOrderSchema,
} from "@ai-rotom/shared";
import type { DamageCalcResult } from "@ai-rotom/shared";
import { calculateMoveDamage } from "../../calc/move-damage.js";
import { calculateAllMoveDamages, calculateMaxDamageMove } from "../../calc/all-moves-damage.js";
import { uncalculatedDamageNotices } from "../../calc/coverage-notices.js";
import { damageNotices, oneHitKnockOutNotices } from "../../calc/damage-notices.js";
import {
  CANDIDATE_MOVES_DESCRIPTION,
  describeDamageAssumptions,
  MAX_DAMAGE_MOVE_DESCRIPTION,
  NO_EFFECT_DESCRIPTION,
} from "../../calc/damage-assumptions.js";
import { getPokemonEntry, type PokemonEntry } from "../../data-store.js";
import { moveNameResolver, resolvePokemonId } from "../../name-resolvers.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withNotices } from "../../tool-response-hint.js";
import {
  assertMovesSpecified,
  MOVES_OPTIONAL,
  type MovesRequirement,
} from "../../moves-requirement.js";

const damageCalcInputSchema = toolInput({
  attacker: damagePokemonSchema.describe("攻撃側ポケモン"),
  defender: damagePokemonSchema.describe("防御側ポケモン"),
  moveName: nameInputSchema.describe("技名（日本語 or 英語）"),
  hits: hitsSchema,
  conditions: conditionsSchema.optional().describe("バトル条件"),
  turnOrder: turnOrderSchema.optional().describe("攻撃側の行動順"),
});

const SINGLE_TOOL_NAME = "calculate_damage_single";
const SINGLE_TOOL_DESCRIPTION =
  "ポケモンのダメージ計算を行うツール。攻撃側ポケモンの指定した1技が防御側ポケモンに与えるダメージを計算する。ポケモンチャンピオンズ (Pokemon Champions) の対戦仕様に対応。重要: 能力ポイント(evs) は各ステ 0-32・合計 0-66 で指定すること (従来の努力値 252/510 上限ではない)。レベル 50・個体値 31 固定。育成データは省略可能で、省略時はデフォルト値で計算される。正確な計算のため攻撃側・防御側の ability / item の指定を推奨（省略時は 1 つ目の特性・持ち物なし扱い）。"
  + "damage は技 1 回で与えるダメージの乱数 16 個。"
  + NO_EFFECT_DESCRIPTION
  + describeDamageAssumptions("damage ");

const ALL_MOVES_TOOL_NAME = "calculate_damage_all_moves";
const ALL_MOVES_TOOL_DESCRIPTION =
  "ポケモン対戦で攻撃側ポケモンの全攻撃技のダメージを一括計算する。どの技が最も有効かを比較するときに使用する。技ごとの結果はタイプ・相性・ダメージ割合・確定数の要約で、乱数の内訳は含まない。ダメージと確定数を要約した説明文は最大打点の技にだけ付き、特性や持ち物は含まない。1 技の詳しい結果は calculate_damage_single で確認する。ポケモンチャンピオンズ対応。正確な計算のため攻撃側・防御側の ability / item の指定を推奨（省略時は 1 つ目の特性・持ち物なし扱い）。"
  + CANDIDATE_MOVES_DESCRIPTION
  + describeDamageAssumptions("ダメージ割合");

const allMovesInputSchema = toolInput({
  attacker: pokemonWithMovesSchema.describe("攻撃側ポケモン"),
  defender: damagePokemonSchema.describe("防御側ポケモン"),
  conditions: conditionsSchema.optional().describe("バトル条件"),
  turnOrder: turnOrderSchema.optional().describe("攻撃側の行動順"),
});

const PARTY_MATCHUP_TOOL_NAME = "calculate_damage_party_matchup";
const PARTY_MATCHUP_TOOL_DESCRIPTION =
  "パーティ対パーティの全組み合わせダメージ計算を行う。6vs6の全対面での火力関係を一覧する。ポケモン対戦の選出判断やパーティ構築の検討に使用する。正確な計算のため各ポケモンの ability / item の指定を推奨（省略時は 1 つ目の特性・持ち物なし扱い）。"
  + "対面ごとに、1 回のダメージが最大の技の maxDamagePercent と koChance を返す。技は確定数ではなく 1 回のダメージで選ぶので、選ばれた技の koChance が空でも、ほかの技で倒せることがある。ダメージを与えられる技がない対面は、bestMove・bestMoveJa・koChance を null、maxDamagePercent を 0 で返す。技ごとの結果は calculate_damage_all_moves、1 技の詳しい結果は calculate_damage_single で確認する。"
  + MAX_DAMAGE_MOVE_DESCRIPTION
  + CANDIDATE_MOVES_DESCRIPTION
  + describeDamageAssumptions("maxDamagePercent ");

const partyMatchupInputSchema = toolInput({
  myParty: z
    .array(pokemonWithMovesSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe("自分のパーティ"),
  opponentParty: z
    .array(damagePokemonSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe("相手のパーティ"),
  conditions: conditionsSchema.optional().describe("バトル条件。すべての対面に同じ指定を使う。"),
  turnOrder: turnOrderSchema
    .optional()
    .describe("自分のパーティのポケモンを攻撃側とした行動順。すべての対面に同じ指定を使う。"),
});

/** ダメージを与えられる技がない対面の最大ダメージ割合。 */
const NO_DAMAGE_PERCENT = 0;

interface PartyMatchupBestMove {
  defender: string;
  defenderNameJa: string;
  /** ダメージを与えられる技がない対面では null */
  bestMove: string | null;
  bestMoveJa: string | null;
  maxDamagePercent: number;
  koChance: string | null;
}

interface PartyMatchupAttacker {
  attacker: string;
  attackerNameJa: string;
  results: PartyMatchupBestMove[];
}

interface PartyMatchupOutput {
  myParty: string[];
  opponentParty: string[];
  matchups: PartyMatchupAttacker[];
}

function extractBestMove(
  best: DamageCalcResult | undefined,
  defender: PokemonEntry,
): PartyMatchupBestMove {
  if (best === undefined) {
    return {
      defender: defender.name,
      defenderNameJa: defender.nameJa,
      bestMove: null,
      bestMoveJa: null,
      maxDamagePercent: NO_DAMAGE_PERCENT,
      koChance: null,
    };
  }
  const bestMoveJa =
    moveNameResolver.toJapanese(best.move) ?? best.move;

  return {
    defender: defender.name,
    defenderNameJa: defender.nameJa,
    bestMove: best.move,
    bestMoveJa,
    maxDamagePercent: best.maxPercent,
    koChance: best.koChance,
  };
}

export function registerDamageCalculationTools(
  server: McpServer,
  movesRequirement: MovesRequirement = MOVES_OPTIONAL,
): void {
  // ツール1: calculate_damage_single
  server.registerTool(
    SINGLE_TOOL_NAME,
    { description: SINGLE_TOOL_DESCRIPTION, inputSchema: damageCalcInputSchema },
    async (args) => {
      try {
        const { result } = calculateMoveDamage(args);

        return withNotices(
          result,
          damageNotices([args.attacker, args.defender], {
            attackers: [args.attacker],
            conditions: args.conditions,
            acceptsFieldConditions: true,
          }),
        );
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );

  // ツール2: calculate_damage_all_moves
  server.registerTool(
    ALL_MOVES_TOOL_NAME,
    { description: ALL_MOVES_TOOL_DESCRIPTION, inputSchema: allMovesInputSchema },
    async (args) => {
      try {
        assertMovesSpecified(movesRequirement, [
          { field: "attacker", name: args.attacker.name, moves: args.attacker.moves },
        ]);
        const results = calculateAllMoveDamages(args);
        const output = {
          attacker: getPokemonEntry(resolvePokemonId(args.attacker.name)).name,
          defender: getPokemonEntry(resolvePokemonId(args.defender.name)).name,
          results: summarizeMoveDamages(results, (en) =>
            moveNameResolver.toJapanese(en),
          ),
        };

        return withNotices(
          output,
          [
            ...damageNotices([args.attacker, args.defender], {
              attackers: [args.attacker],
              conditions: args.conditions,
              acceptsFieldConditions: true,
            }),
            ...uncalculatedDamageNotices("attacker", [args.attacker]),
          ],
        );
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );

  // ツール3: calculate_damage_party_matchup
  server.registerTool(
    PARTY_MATCHUP_TOOL_NAME,
    { description: PARTY_MATCHUP_TOOL_DESCRIPTION, inputSchema: partyMatchupInputSchema },
    async (args) => {
      try {
        assertMovesSpecified(
          movesRequirement,
          args.myParty.map((member, index) => ({
            field: `myParty[${index}]`,
            name: member.name,
            moves: member.moves,
          })),
        );
        const output: PartyMatchupOutput = {
          myParty: [],
          opponentParty: [],
          matchups: [],
        };

        const opponents = args.opponentParty.map((member) =>
          getPokemonEntry(resolvePokemonId(member.name)),
        );
        const selected: DamageCalcResult[] = [];
        output.opponentParty.push(...opponents.map((opponent) => opponent.nameJa));

        for (const attacker of args.myParty) {
          const { name, nameJa } = getPokemonEntry(resolvePokemonId(attacker.name));
          output.myParty.push(nameJa);

          const attackerEntry: PartyMatchupAttacker = {
            attacker: name,
            attackerNameJa: nameJa,
            results: [],
          };

          args.opponentParty.forEach((defender, index) => {
            const best = calculateMaxDamageMove({
              attacker,
              defender,
              conditions: args.conditions,
              turnOrder: args.turnOrder,
            });
            if (best !== undefined) selected.push(best);
            attackerEntry.results.push(
              extractBestMove(best, opponents[index]),
            );
          });

          output.matchups.push(attackerEntry);
        }

        return withNotices(
          output,
          [
            ...damageNotices([...args.myParty, ...args.opponentParty], {
              attackers: args.myParty,
              conditions: args.conditions,
              acceptsFieldConditions: true,
            }),
            ...uncalculatedDamageNotices("myParty", args.myParty),
            ...oneHitKnockOutNotices(selected),
          ],
        );
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );
}
