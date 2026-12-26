import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { AbilityId, PokemonId, TypeId } from "@nonz250/pokemon-damage-calculator";
import {
  MAX_PARTY_MEMBERS,
  MIN_PARTY_MEMBERS,
  movesByPokemonSchema,
  compareSpeed,
  extractPriorityMoves,
  includeResidualDamageSchema,
  turnOrderSchema,
  type TurnOrderInput,
  pokemonWithMovesSchema,
  pokemonWithPriorityMovesSchema,
  type BaseStats,
  type ConditionsInput,
  type DamageCalcResult,
  type PriorityMoveInfo,
  type SpeedComparison,
} from "@ai-rotom/shared";
import { movesById } from "../../data-store.js";
import { moveNameResolver } from "../../name-resolvers.js";
import { calculateMaxDamageMove, resolveSpecifiedMoveIds } from "../../calc/all-moves-damage.js";
import { candidateMoveIds } from "../../calc/candidate-moves.js";
import {
  CANDIDATE_MOVES_DESCRIPTION,
  describeDamageAssumptions,
  MAX_DAMAGE_MOVE_DESCRIPTION,
} from "../../calc/damage-assumptions.js";
import { resolvePokemon } from "../../calc/damage-input.js";
import {
  explicitMovesFor,
  resolveMovesMap,
  SPECIFIED_MOVES_KEY_DESCRIPTION,
} from "../../calc/specified-moves.js";
import { uncalculatedDamageNotices, priorityMovesNotices } from "../../calc/coverage-notices.js";
import { damageNotices, oneHitKnockOutNotices } from "../../calc/damage-notices.js";
import { assumedAbility, unadjustedAbilityNotices } from "../../calc/assumed-ability.js";
import {
  describeMaxDefensiveTypeMultiplier,
  maxDefensiveTypeMultiplier,
} from "../../calc/defensive-matchups.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withNotices } from "../../tool-response-hint.js";
import {
  assertMovesSpecified,
  MOVES_OPTIONAL,
  type MovesRequirement,
} from "../../moves-requirement.js";

const TOOL_NAME = "analyze_selection";
const TOOL_DESCRIPTION =
  "6v6 パーティ間の全対面（最大 36 エントリ）について、タイプ相性・素早さ比較・最大ダメージ見積もりをマトリクスで返す。選出判断は本ツールが返すデータを元に AI が総合的に行う前提で、ツール側では推奨やスコアリングは行わない。ポケモンチャンピオンズ対応。正確な計算のため各ポケモンの ability / item の指定を推奨（省略時は 1 つ目の特性・持ち物なし扱い）。"
  + "damageEstimate は、自分のポケモンの候補技のうち 1 回のダメージが最大の技の min・max・ohkoChance で、技は確定数ではなく 1 回のダメージで選ぶ。ohkoChance は 1 発で倒せるかに限らず calculate_damage_all_moves の koChance と同じ確定数を返す。ダメージを与えられる技がない対面は damageEstimate を null で返す。技ごとの結果は calculate_damage_all_moves で確認する。以下の前提で koChance と書くものは、damageEstimate の ohkoChance を指す。"
  + "actualStats と speedCompare は、持ち物・ランク・まひ・天候やフィールドで働く特性・スロースタートなど、対戦中に変わる補正を掛ける前の実数値で比べる。ダメージの計算で掛けるスロースタートの半減と slowStartEnded の指定も、素早さには含めない。"
  + "priorityMoves は、候補の技から技データの優先度だけで先制技を選んだ一覧で、じょおうのいげんのように先制技を防ぐ特性、サイコフィールド、タイプ相性で効かない技も含む。覚える技のデータがないポケモンは、技の指定がなければ一覧が空になり、そのことを注意書きで知らせる。"
  + "相手の技は opponentParty の各メンバーの moves に書く。moves を省略した相手には、覚える先制技をすべて載せる。moves に書いた先制技は、変化技でも priorityMoves に載せる。相手から自分へのダメージは計算しない。"
  + "priorityMoves にある攻撃技が相手に効くかどうかは、対面ごとに calculate_damage_all_moves に相手の特性とフィールドを指定し、結果に同じ技があるかで確かめる。damageEstimate は最大ダメージの技だけを返し、フィールドも計算に入れないので、確かめるのには使えない。"
  + "変化技は防がれなくても calculate_damage_all_moves の結果に載らないので、防がれるかどうかは相手の特性とフィールドから判断する。まもるのように相手を対象にしない変化技は、先制技を防ぐ特性にもサイコフィールドにも防がれない。"
  + "このツールは conditions を受けず、includeResidualDamage は battleFormat と同じく引数の直下で受ける。"
  + describeMaxDefensiveTypeMultiplier("typeAdvantage")
  + MAX_DAMAGE_MOVE_DESCRIPTION
  + CANDIDATE_MOVES_DESCRIPTION
  + describeDamageAssumptions("damageEstimate の min・max ");

const battleFormatValues = ["singles", "doubles"] as const;

const inputSchema = toolInput({
  myParty: z
    .array(pokemonWithMovesSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe("自分のパーティ"),
  opponentParty: z
    .array(pokemonWithPriorityMovesSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe(
      "相手のパーティ。技構成がわかっているポケモンは moves を指定する。技の一部しかわからないポケモンは、書かなかった先制技が一覧に載らなくなるので、moves を省略する。",
    ),
  battleFormat: z
    .enum(battleFormatValues)
    .describe("対戦形式（シングル: singles / ダブル: doubles）"),
  includeResidualDamage: includeResidualDamageSchema,
  turnOrder: turnOrderSchema
    .optional()
    .describe("自分のパーティのポケモンを攻撃側とした行動順。すべての対面に同じ指定を使う。"),
  moves: movesByPokemonSchema
    .optional()
    .describe(
      "ポケモン名（日本語 or 英語）ごとに候補技を指定する。"
      + SPECIFIED_MOVES_KEY_DESCRIPTION
      + "指定がなければ myParty 各メンバーの moves、それもなければ習得技すべてで計算する。"
      + "相手の技はここではなく opponentParty の各メンバーの moves に書く。",
    ),
});

interface PokemonProfile {
  name: string;
  nameJa: string;
  types: string[];
  actualStats: BaseStats;
  /**
   * 候補の技のうちの先制技の一覧（priority 降順、同 priority は英名昇順）。
   * 技単位の静的 priority のみ。特性による補正（いたずらごころ等）は含まない。
   */
  priorityMoves: PriorityMoveInfo[];
}

interface DamageEstimateMove {
  name: string;
  /** 技の日本語名。未登録技は英名をフォールバックとして返す。 */
  nameJa: string;
}

interface DamageEstimate {
  min: number;
  max: number;
  ohkoChance: string;
  /**
   * 採用された技（計算対象のうち最大ダメージを叩き出した 1 件）。
   * 一撃必殺の技は、ほかにダメージを与えられる技がないときだけ採用する。
   */
  move: DamageEstimateMove;
  /**
   * 採用技タイプの、防御側複合タイプに対する相性倍率 (0/0.25/0.5/1/2/4)。
   * `MatchupEntry.typeAdvantage`（種族のタイプと防御側の特性で決まるサマリ）と異なり、
   * 実際に採用された best 技タイプに対する精密な倍率。
   */
  typeMultiplier: number;
  /** 採用技タイプと攻撃側種族タイプの一致フラグ（通常 STAB のみ）。 */
  isStab: boolean;
  /**
   * STAB × typeMultiplier の概算値。
   * 通常 STAB (1.5) 前提で、てきおうりょく・天候・状態異常等は含まない。
   */
  effectivePowerMultiplier: number;
}

interface MatchupEntry {
  mine: string;
  opponent: string;
  typeAdvantage: { myToOpp: number; oppToMy: number };
  speedCompare: SpeedComparison;
  damageEstimate: DamageEstimate | null;
}

export interface SelectionAnalysisOutput {
  myParty: PokemonProfile[];
  opponentParty: PokemonProfile[];
  matchupMatrix: MatchupEntry[];
  battleFormat: "singles" | "doubles";
}

type PokemonInput = z.infer<typeof pokemonWithMovesSchema>;

/**
 * 最も有効な技（max ダメージ）から DamageEstimate を組み立てる。
 * 日本語名が未登録の場合は英名をそのまま nameJa に入れるフォールバック挙動。
 */
export function bestDamageEstimate(
  best: DamageCalcResult | undefined,
  moveJaResolver: (enName: string) => string | undefined,
): DamageEstimate | null {
  if (best === undefined) {
    return null;
  }
  const nameJa = moveJaResolver(best.move) ?? best.move;
  return {
    min: best.minPercent,
    max: best.maxPercent,
    ohkoChance: best.koChance,
    move: { name: best.move, nameJa },
    typeMultiplier: best.typeMultiplier,
    isStab: best.isStab,
    effectivePowerMultiplier: best.effectivePowerMultiplier,
  };
}

export function calculateDamageForMatchup(
  attacker: PokemonInput,
  defender: PokemonInput,
  attackerId: PokemonId,
  movesMap: Map<PokemonId, string[]>,
  conditions?: ConditionsInput,
  turnOrder?: TurnOrderInput,
): DamageCalcResult | undefined {
  return calculateMaxDamageMove({
    attacker: { ...attacker, moves: explicitMovesFor(attackerId, movesMap) ?? attacker.moves },
    defender,
    conditions,
    turnOrder,
  });
}

export function registerSelectionAnalysisTool(
  server: McpServer,
  movesRequirement: MovesRequirement = MOVES_OPTIONAL,
): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      const movesMap = resolveMovesMap(args.moves, args.myParty, "moves に指定したポケモン");

      // battleFormat (トップレベル) を conditions に詰め直してダメ計に伝える。
      // これがないと、全体技を 0.75 倍にするダブルの補正が効かない。
      const damageConditions: ConditionsInput = {
        battleFormat: args.battleFormat,
        includeResidualDamage: args.includeResidualDamage,
      };

      // プロフィール作成
      interface PartyMemberContext {
        input: PokemonInput;
        profile: PokemonProfile;
        entryId: PokemonId;
        types: readonly TypeId[];
        abilityId: AbilityId | undefined;
      }

      function buildMemberContext(
        input: PokemonInput,
        partyMoves: Map<PokemonId, string[]>,
      ): PartyMemberContext {
        const resolved = resolvePokemon(input);
        resolveSpecifiedMoveIds(input.moves ?? []);
        const { id: entryId, name, nameJa } = resolved.entry;
        const stats = resolved.pokemon.realStats;

        const priorityMoves = extractPriorityMoves({
          learnsetMoveIds: candidateMoveIds(
            entryId,
            explicitMovesFor(entryId, partyMoves) ?? input.moves,
          ),
          resolveMove: (id) => movesById.get(id),
          toJapanese: (enName) => moveNameResolver.toJapanese(enName),
        });

        const profile: PokemonProfile = {
          name,
          nameJa,
          types: [...resolved.pokemon.types],
          actualStats: {
            hp: stats.h,
            atk: stats.a,
            def: stats.b,
            spa: stats.c,
            spd: stats.d,
            spe: stats.s,
          },
          priorityMoves,
        };

        return {
          input,
          profile,
          entryId,
          types: resolved.pokemon.types,
          abilityId: assumedAbility(entryId, input.ability),
        };
      }

      function membersWithoutAbility(
        field: "myParty" | "opponentParty",
        members: readonly PartyMemberContext[],
      ): string[] {
        return members
          .filter(({ abilityId }) => abilityId === undefined)
          .map(({ profile }) => `${field} の${profile.nameJa}`);
      }

      const myMembers = args.myParty.map((input) => buildMemberContext(input, movesMap));
      assertMovesSpecified(
        movesRequirement,
        myMembers.map((member, index) => ({
          field: `myParty[${index}]`,
          name: member.input.name,
          moves: explicitMovesFor(member.entryId, movesMap) ?? member.input.moves,
        })),
      );
      const oppMembers = args.opponentParty.map((input) => buildMemberContext(input, new Map()));

      // マトリクス作成
      const matrix: MatchupEntry[] = [];
      const selected: DamageCalcResult[] = [];

      for (const mine of myMembers) {
        for (const opp of oppMembers) {
          const myToOpp = maxDefensiveTypeMultiplier(mine.types, opp.entryId, opp.abilityId);
          const oppToMy = maxDefensiveTypeMultiplier(opp.types, mine.entryId, mine.abilityId);

          const speedCompare = compareSpeed(
            mine.profile.actualStats.spe,
            opp.profile.actualStats.spe,
          );

          const best = calculateDamageForMatchup(
            mine.input,
            opp.input,
            mine.entryId,
            movesMap,
            damageConditions,
            args.turnOrder,
          );
          if (best !== undefined) selected.push(best);
          const damageEstimate = bestDamageEstimate(best, (enName) =>
            moveNameResolver.toJapanese(enName),
          );

          matrix.push({
            mine: mine.profile.name,
            opponent: opp.profile.name,
            typeAdvantage: { myToOpp, oppToMy },
            speedCompare,
            damageEstimate,
          });
        }
      }

      const output: SelectionAnalysisOutput = {
        myParty: myMembers.map((m) => m.profile),
        opponentParty: oppMembers.map((m) => m.profile),
        matchupMatrix: matrix,
        battleFormat: args.battleFormat,
      };

      const myPartyWithMoves = myMembers.map(({ input, entryId }) => ({
        ...input,
        moves: explicitMovesFor(entryId, movesMap) ?? input.moves,
      }));

      return withNotices(output, [
        ...damageNotices([...args.myParty, ...args.opponentParty], {
          attackers: args.myParty,
          acceptsFieldConditions: false,
        }),
        ...uncalculatedDamageNotices("myParty", myPartyWithMoves),
        ...priorityMovesNotices("myParty", myPartyWithMoves),
        ...priorityMovesNotices("opponentParty", args.opponentParty),
        ...unadjustedAbilityNotices(
          [
            ...membersWithoutAbility("myParty", myMembers),
            ...membersWithoutAbility("opponentParty", oppMembers),
          ],
          "typeAdvantage の倍率",
        ),
        ...oneHitKnockOutNotices(selected),
      ]);
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
