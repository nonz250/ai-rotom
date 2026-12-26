import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { PokemonId } from "@nonz250/pokemon-damage-calculator";
import {
  compareSpeed,
  extractPriorityMoves,
  fieldConditionFields,
  includeResidualDamageSchema,
  pokemonWithMovesSchema,
  summarizeMoveDamages,
} from "@ai-rotom/shared";
import type {
  ConditionsInput,
  TurnOrderInput,
  MoveDamageSummary,
  MoveInfoForPriority,
  PriorityMoveInfo,
} from "@ai-rotom/shared";
import { movesById } from "../../data-store.js";
import { moveNameResolver } from "../../name-resolvers.js";
import { calculateAllMoveDamages } from "../../calc/all-moves-damage.js";
import {
  CANDIDATE_MOVES_DESCRIPTION,
  describeDamageAssumptions,
} from "../../calc/damage-assumptions.js";
import { candidateMoveIds } from "../../calc/candidate-moves.js";
import { resolvePokemon } from "../../calc/damage-input.js";
import { uncalculatedDamageNotices, priorityMovesNotices } from "../../calc/coverage-notices.js";
import { damageNotices } from "../../calc/damage-notices.js";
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

const TOOL_NAME = "analyze_matchup";
const TOOL_DESCRIPTION =
  "ポケモン2体の対面を分析する。双方向のダメージ計算と素早さ比較を行い、どちらが有利かを判断するためのデータを提供する。ポケモン対戦の対面判断に使用する。技ごとの結果はタイプ・相性・ダメージ割合・確定数の要約で、乱数の内訳は含まない。計算条件の説明文は最大打点の技にだけ付く。1 技の詳しい結果は calculate_damage_single で確認する。speed と pokemon1Faster は、持ち物・ランク・まひ・天候やフィールドで働く特性・スロースタートなど、対戦中に変わる補正を掛ける前の素早さの実数値で比べる。ダメージの計算で掛けるスロースタートの半減と slowStartEnded の指定も、素早さには含めない。素早さ負けでも先制技で逆転できる判断は pokemon{1,2}PriorityMoves を併用すること。正確な計算のため双方の ability / item の指定を推奨（省略時は 1 つ目の特性・持ち物なし扱い）。"
  + "PriorityMoves は、候補の技から技データの優先度だけで先制技を選んだ一覧で、じょおうのいげんのように先制技を防ぐ特性、サイコフィールド、タイプ相性で効かない技も含む。覚える技のデータがないポケモンは、技の指定がなければ一覧が空になり、そのことを注意書きで知らせる。"
  + "PriorityMoves にある攻撃技が相手に効くかどうかは、同じポケモンの Attacks に同じ技があるかで確かめる。PriorityMoves にあって Attacks に無い攻撃技はその対面でダメージを与えられず、先制技として防がれる場合のほかに、タイプ相性などで効かない場合もある。"
  + "変化技は防がれなくても Attacks に載らないので、防がれるかどうかは相手の特性とフィールドから判断する。まもるのように相手を対象にしない変化技は、先制技を防ぐ特性にもサイコフィールドにも防がれない。"
  + "pokemon1Faster は pokemon1 のほうが速いときだけ true で、同速でも false になる。同速かどうかは、pokemon1 と pokemon2 の speed が同じ値かで確かめる。"
  + "turnOrder の laterPokemon に後に動くほうを指定すると、そのポケモンの技は相手より後に動く前提で、もう一方の技は先に動く前提で出す。"
  + "壁は conditions の reflectSides・lightScreenSides・auroraVeilSides に張っている側を指定し、その側が受ける技だけを弱める。急所は criticalHitAttackers に当てる側を指定し、その側の技だけを急所で計算する。両方なら 2 匹とも書く。"
  + describeMaxDefensiveTypeMultiplier("typeSummary")
  + CANDIDATE_MOVES_DESCRIPTION
  + describeDamageAssumptions("ダメージ割合");

const MATCHUP_POKEMON_KEYS = ["pokemon1", "pokemon2"] as const;
type MatchupPokemonKey = (typeof MATCHUP_POKEMON_KEYS)[number];

const matchupTurnOrderSchema = z.object({
  laterPokemon: z
    .enum(MATCHUP_POKEMON_KEYS)
    .describe("相手より後に動くポケモン。もう一方は先に動く前提にする。"),
  isLaterPokemonMovingLast: z
    .boolean()
    .optional()
    .describe(
      "シングルでは、後に動くほうが場で最後に動くので true にする。後に動くポケモンが、そのターンに場の全員の中で最後に動くか。true でアナライズの威力が 1.3 倍になる。ダブルでほかのポケモンがさらに後に動くなら false にする。省略時は false。",
    ),
});

type MatchupTurnOrderInput = z.infer<typeof matchupTurnOrderSchema>;

const LEGACY_CONDITION_REPLACEMENTS = [
  { legacy: "isReflect", replacement: "reflectSides にリフレクターを張っている側" },
  { legacy: "isLightScreen", replacement: "lightScreenSides にひかりのかべを張っている側" },
  { legacy: "isAuroraVeil", replacement: "auroraVeilSides にオーロラベールを張っている側" },
  { legacy: "isCriticalHit", replacement: "criticalHitAttackers に攻撃を急所に当てる側" },
] as const;

function legacyConditionsMessage(unknownKeys: readonly string[]): string | undefined {
  const replacements = LEGACY_CONDITION_REPLACEMENTS.filter(({ legacy }) =>
    unknownKeys.includes(legacy),
  );
  if (replacements.length === 0) return undefined;
  return (
    `${TOOL_NAME} では ${unknownKeys.join("、")} を使えません。壁と急所は、conditions の中で、どちらのポケモンかを指定します。`
    + replacements
      .map(
        ({ legacy, replacement }) =>
          `${legacy} の代わりに、${replacement}を ["pokemon1"] のような配列で指定してください。`,
      )
      .join("")
    + '両方なら ["pokemon1", "pokemon2"] と書きます。壁や急所がないなら、項目を書かずに省略してください。'
  );
}

const matchupSidesSchema = z
  .array(z.enum(MATCHUP_POKEMON_KEYS))
  .max(MATCHUP_POKEMON_KEYS.length)
  .optional();

// 共通の conditionsSchema を使わないのは、壁と急所が両方の攻撃に掛かるため。
const matchupConditionsSchema = z.object(
  {
    ...fieldConditionFields,
    reflectSides: matchupSidesSchema.describe(
      "リフレクターを張っている側。指定したポケモンが受ける物理技だけを弱める。省略時はどちらも張っていない。",
    ),
    lightScreenSides: matchupSidesSchema.describe(
      "ひかりのかべを張っている側。指定したポケモンが受ける特殊技だけを弱める。省略時はどちらも張っていない。",
    ),
    auroraVeilSides: matchupSidesSchema.describe(
      "オーロラベールを張っている側。指定したポケモンが受ける物理技と特殊技の両方を弱める。省略時はどちらも張っていない。",
    ),
    criticalHitAttackers: matchupSidesSchema.describe(
      "攻撃を急所に当てるポケモン。指定したポケモンの技だけを急所で計算する。必ず急所に当たる技は、指定しなくても急所で計算する。",
    ),
    includeResidualDamage: includeResidualDamageSchema,
  },
  {
    error: (issue) =>
      issue.code === "unrecognized_keys" ? legacyConditionsMessage(issue.keys) : undefined,
  },
);

type MatchupConditionsInput = z.infer<typeof matchupConditionsSchema>;

const matchupInputSchema = toolInput({
  pokemon1: pokemonWithMovesSchema.describe("ポケモン1"),
  pokemon2: pokemonWithMovesSchema.describe("ポケモン2"),
  conditions: matchupConditionsSchema
    .optional()
    .describe(
      "バトル条件。天候・フィールド・対戦形式・includeResidualDamage は両方の攻撃に掛かる。壁と急所は、どちらのポケモンかを指定する。",
    ),
  turnOrder: matchupTurnOrderSchema
    .optional()
    .describe("行動順。省略すると、双方とも先に動く前提で出す。"),
});

function turnOrderOf(
  attacker: MatchupPokemonKey,
  turnOrder: MatchupTurnOrderInput | undefined,
): TurnOrderInput | undefined {
  if (turnOrder === undefined) return undefined;
  const isLater = turnOrder.laterPokemon === attacker;
  return {
    isAttackerMovingAfterDefender: isLater,
    isAttackerMovingLast: isLater && turnOrder.isLaterPokemonMovingLast === true,
  };
}

function conditionsOf(
  attacker: MatchupPokemonKey,
  conditions: MatchupConditionsInput | undefined,
): ConditionsInput | undefined {
  if (conditions === undefined) return undefined;
  const defender: MatchupPokemonKey = attacker === "pokemon1" ? "pokemon2" : "pokemon1";
  const {
    reflectSides = [],
    lightScreenSides = [],
    auroraVeilSides = [],
    criticalHitAttackers = [],
    ...bothSidesConditions
  } = conditions;
  return {
    ...bothSidesConditions,
    isReflect: reflectSides.includes(defender),
    isLightScreen: lightScreenSides.includes(defender),
    isAuroraVeil: auroraVeilSides.includes(defender),
    isCriticalHit: criticalHitAttackers.includes(attacker),
  };
}

interface MatchupPokemonInfo {
  name: string;
  nameJa: string;
  speed: number;
}

interface MatchupTypeSummary {
  /** pokemon1 の種族のタイプで pokemon2 に取れる最大の倍率。pokemon2 の特性を反映する。 */
  p1ToP2MaxByPokemonType: number;
  /** pokemon2 の種族のタイプで pokemon1 に取れる最大の倍率。pokemon1 の特性を反映する。 */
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
  pokemonId: PokemonId,
  moves: readonly string[] | undefined,
): PriorityMoveInfo[] {
  return extractPriorityMoves({
    learnsetMoveIds: candidateMoveIds(pokemonId, moves),
    resolveMove: resolveMoveForPriority,
    toJapanese: moveToJapanese,
  });
}

export function registerMatchupTool(
  server: McpServer,
  movesRequirement: MovesRequirement = MOVES_OPTIONAL,
): void {
  server.registerTool(
    TOOL_NAME,
    { description: TOOL_DESCRIPTION, inputSchema: matchupInputSchema },
    async (args) => {
      try {
        // pokemon2 は相手側として使われることが多く、技構成がわからないまま AI に作らせないよう求めない。
        assertMovesSpecified(movesRequirement, [
          { field: "pokemon1", name: args.pokemon1.name, moves: args.pokemon1.moves },
        ]);
        const p1 = resolvePokemon(args.pokemon1);
        const p2 = resolvePokemon(args.pokemon2);
        const speed1 = p1.pokemon.realStats.s;
        const speed2 = p2.pokemon.realStats.s;

        const pokemon1Attacks = calculateAllMoveDamages({
          attacker: args.pokemon1,
          defender: args.pokemon2,
          conditions: conditionsOf("pokemon1", args.conditions),
          turnOrder: turnOrderOf("pokemon1", args.turnOrder),
        });

        const pokemon2Attacks = calculateAllMoveDamages({
          attacker: args.pokemon2,
          defender: args.pokemon1,
          conditions: conditionsOf("pokemon2", args.conditions),
          turnOrder: turnOrderOf("pokemon2", args.turnOrder),
        });

        const pokemon1AbilityId = assumedAbility(p1.entry.id, args.pokemon1.ability);
        const pokemon2AbilityId = assumedAbility(p2.entry.id, args.pokemon2.ability);
        const typeSummary: MatchupTypeSummary = {
          p1ToP2MaxByPokemonType: maxDefensiveTypeMultiplier(
            p1.pokemon.types,
            p2.entry.id,
            pokemon2AbilityId,
          ),
          p2ToP1MaxByPokemonType: maxDefensiveTypeMultiplier(
            p2.pokemon.types,
            p1.entry.id,
            pokemon1AbilityId,
          ),
        };

        const output: MatchupOutput = {
          pokemon1: {
            name: p1.entry.name,
            nameJa: p1.entry.nameJa,
            speed: speed1,
          },
          pokemon2: {
            name: p2.entry.name,
            nameJa: p2.entry.nameJa,
            speed: speed2,
          },
          pokemon1Faster: compareSpeed(speed1, speed2) === "faster",
          pokemon1Attacks: summarizeMoveDamages(pokemon1Attacks, moveToJapanese),
          pokemon2Attacks: summarizeMoveDamages(pokemon2Attacks, moveToJapanese),
          pokemon1PriorityMoves: priorityMovesFor(p1.entry.id, args.pokemon1.moves),
          pokemon2PriorityMoves: priorityMovesFor(p2.entry.id, args.pokemon2.moves),
          typeSummary,
        };

        return withNotices(
          output,
          [
            ...damageNotices([args.pokemon1, args.pokemon2], {
              attackers: [args.pokemon1, args.pokemon2],
              conditions: args.conditions,
              acceptsFieldConditions: true,
            }),
            ...MATCHUP_POKEMON_KEYS.flatMap((key) => [
              ...uncalculatedDamageNotices(key, [args[key]]),
              ...priorityMovesNotices(key, [args[key]]),
            ]),
            ...unadjustedAbilityNotices(
              [
                ...(pokemon1AbilityId === undefined ? [`pokemon1 の${p1.entry.nameJa}`] : []),
                ...(pokemon2AbilityId === undefined ? [`pokemon2 の${p2.entry.nameJa}`] : []),
              ],
              "typeSummary の倍率",
            ),
          ],
        );
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );
}
