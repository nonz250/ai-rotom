import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  MAX_PARTY_MEMBERS,
  MIN_PARTY_MEMBERS,
  nameInputSchema,
  conditionsSchema,
  pokemonSchema,
  pokemonWithMovesSchema,
  summarizeMoveDamages,
} from "@ai-rotom/shared";
import type { DamageCalcResult } from "@ai-rotom/shared";
import { damageCalculator } from "../../calc/damage-calculator.js";
import { calculateMoveDamage } from "../../calc/move-damage.js";
import { calculateAllMoveDamages } from "../../calc/all-moves-damage.js";
import { resolvePokemonName } from "../../calc/damage-input.js";
import {
  pokemonNameResolver,
  moveNameResolver,
} from "../../name-resolvers.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";
import {
  assertMovesSpecified,
  MOVES_OPTIONAL,
  type MovesRequirement,
} from "../../moves-requirement.js";

const damageCalcInputSchema = {
  attacker: pokemonSchema.describe("攻撃側ポケモン"),
  defender: pokemonSchema.describe("防御側ポケモン"),
  moveName: nameInputSchema.describe("技名（日本語 or 英語）"),
  conditions: conditionsSchema.optional().describe("バトル条件"),
};

const SINGLE_TOOL_NAME = "calculate_damage_single";
const SINGLE_TOOL_DESCRIPTION =
  "ポケモンのダメージ計算を行うツール。攻撃側ポケモンの指定した1技が防御側ポケモンに与えるダメージを計算する。ポケモンチャンピオンズ (Pokemon Champions) の対戦仕様に対応。重要: 能力ポイント(evs) は各ステ 0-32・合計 0-66 で指定すること (従来の努力値 252/510 上限ではない)。レベル 50・個体値 31 固定。育成データは省略可能で、省略時はデフォルト値で計算される。正確な計算のため攻撃側・防御側の ability / item の指定を推奨（省略時は通常特性・持ち物なし扱い）。"
  + "damage は技 1 回で与えるダメージの乱数 16 個。当たる回数が変わる連続技は、damage と koChance を最小の回数が当たる前提で出し、攻撃側がスキルリンクなら最大の回数で出す。"
  + "ふくろだたきは手持ちを使用者 1 匹とみなし、ふんどのこぶしは攻撃を受けた回数を、おはかまいりは倒れた味方の数を 0 とみなして出す。"
  + "シェルアームズはいつも特殊技として、スロースタートは攻撃と素早さが半分の前提で出す。"
  + "メテオビーム・エレクトロビームのためで上がる特攻と、とくじょう・ダウンロードで場に出たときに上がるランクは足さないので、見込むなら boosts で指定する。"
  + "しっぺがえしとアナライズは、攻撃側が先に動く前提で威力を上げずに出す。しっぺがえしは相手より後に動くと威力が 2 倍に、アナライズはそのターンに場で最後に動くと威力が 1.3 倍になるが、damage と koChance には含まない。"
  + "koChance は技を使う回数で数えた確定数で、天候やたべのこしなどターンの経過による増減は含めない。"
  + "いかりのまえば・がむしゃら・にぎりつぶす・ハードプレスは 2 発目のダメージが変わり、なげつけるは使うと持ち物がなくなるので、koChance は 1 発で倒せるときの確定 1 発か乱数 1 発だけを出し、1 発で倒せなければ空にする。";

const ALL_MOVES_TOOL_NAME = "calculate_damage_all_moves";
const ALL_MOVES_TOOL_DESCRIPTION =
  "ポケモン対戦で攻撃側ポケモンの全攻撃技のダメージを一括計算する。どの技が最も有効かを比較するときに使用する。技ごとの結果はタイプ・相性・ダメージ割合・確定数の要約で、乱数の内訳は含まない。ダメージと確定数を要約した説明文は最大打点の技にだけ付き、特性や持ち物は含まない。1 技の詳しい結果は calculate_damage_single で確認する。ポケモンチャンピオンズ対応。正確な計算のため攻撃側・防御側の ability / item の指定を推奨（省略時は通常特性・持ち物なし扱い）。"
  + "moves を省略すると覚える攻撃技すべてを計算し、固定ダメージと一撃必殺の技と、計算エンジンが持たない技は含めない。計算エンジンが持たない技を moves に指定するとエラーになる。覚える技のデータがないフォルムは、すべての攻撃技を計算する。"
  + "変化技、受けたダメージやたくわえた回数で決まる技、ダメージを与えられない技は、moves に指定しても結果に含めない。受けたダメージやたくわえた回数で決まる技は、カウンター・ミラーコート・メタルバースト・ほうふく・はきだす。"
  + "当たる回数が変わる連続技は、ダメージ割合と koChance を最小の回数が当たる前提で出し、攻撃側がスキルリンクなら最大の回数で出す。"
  + "ふくろだたきは手持ちを使用者 1 匹とみなし、ふんどのこぶしは攻撃を受けた回数を、おはかまいりは倒れた味方の数を 0 とみなして出す。"
  + "シェルアームズはいつも特殊技として、スロースタートは攻撃と素早さが半分の前提で出す。"
  + "メテオビーム・エレクトロビームのためで上がる特攻と、とくじょう・ダウンロードで場に出たときに上がるランクは足さないので、見込むなら boosts で指定する。"
  + "しっぺがえしとアナライズは、攻撃側が先に動く前提で威力を上げずに出す。しっぺがえしは相手より後に動くと威力が 2 倍に、アナライズはそのターンに場で最後に動くと威力が 1.3 倍になるが、ダメージ割合と koChance には含まない。"
  + "koChance は技を使う回数で数えた確定数で、天候やたべのこしなどターンの経過による増減は含めない。"
  + "いかりのまえば・がむしゃら・にぎりつぶす・ハードプレスは 2 発目のダメージが変わり、なげつけるは使うと持ち物がなくなるので、koChance は 1 発で倒せるときの確定 1 発か乱数 1 発だけを出し、1 発で倒せなければ空にする。";

const allMovesInputSchema = {
  attacker: pokemonWithMovesSchema.describe("攻撃側ポケモン"),
  defender: pokemonSchema.describe("防御側ポケモン"),
  conditions: conditionsSchema.optional().describe("バトル条件"),
};

const PARTY_MATCHUP_TOOL_NAME = "calculate_damage_party_matchup";
const PARTY_MATCHUP_TOOL_DESCRIPTION =
  "パーティ対パーティの全組み合わせダメージ計算を行う。6vs6の全対面での火力関係を一覧する。ポケモン対戦の選出判断やパーティ構築の検討に使用する。正確な計算のため各ポケモンの ability / item の指定を推奨（省略時は通常特性・持ち物なし扱い）。";

const partyMatchupInputSchema = {
  myParty: z
    .array(pokemonWithMovesSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe("自分のパーティ"),
  opponentParty: z
    .array(pokemonSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe("相手のパーティ"),
  conditions: conditionsSchema.optional().describe("バトル条件"),
};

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
  results: DamageCalcResult[],
  defenderNameEn: string,
  moveResolver: typeof moveNameResolver,
): PartyMatchupBestMove {
  const defenderNameJa =
    pokemonNameResolver.toJapanese(defenderNameEn) ?? defenderNameEn;
  if (results.length === 0) {
    return {
      defender: defenderNameEn,
      defenderNameJa,
      bestMove: null,
      bestMoveJa: null,
      maxDamagePercent: NO_DAMAGE_PERCENT,
      koChance: null,
    };
  }
  const best = results[0];
  const bestMoveJa =
    moveResolver.toJapanese(best.move) ?? best.move;

  return {
    defender: defenderNameEn,
    defenderNameJa,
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
  server.tool(
    SINGLE_TOOL_NAME,
    SINGLE_TOOL_DESCRIPTION,
    damageCalcInputSchema,
    async (args) => {
      try {
        const { result } = calculateMoveDamage(args);

        return withHint({ type: "text" as const, text: JSON.stringify(result) });
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );

  // ツール2: calculate_damage_all_moves
  server.tool(
    ALL_MOVES_TOOL_NAME,
    ALL_MOVES_TOOL_DESCRIPTION,
    allMovesInputSchema,
    async (args) => {
      try {
        assertMovesSpecified(movesRequirement, [
          { field: "attacker", name: args.attacker.name, moves: args.attacker.moves },
        ]);
        const results = calculateAllMoveDamages(args);
        const attackerNameEn = resolvePokemonName(args.attacker.name);
        const defenderNameEn = resolvePokemonName(args.defender.name);

        const output = {
          attacker: attackerNameEn,
          defender: defenderNameEn,
          results: summarizeMoveDamages(results, (en) =>
            moveNameResolver.toJapanese(en),
          ),
        };

        return withHint({ type: "text" as const, text: JSON.stringify(output) });
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );

  // ツール3: calculate_damage_party_matchup
  server.tool(
    PARTY_MATCHUP_TOOL_NAME,
    PARTY_MATCHUP_TOOL_DESCRIPTION,
    partyMatchupInputSchema,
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

        // パーティ名の解決
        for (const member of args.opponentParty) {
          const nameEn =
            pokemonNameResolver.toEnglish(member.name) ??
            (pokemonNameResolver.hasEnglishName(member.name)
              ? member.name
              : member.name);
          const nameJa =
            pokemonNameResolver.toJapanese(nameEn) ?? nameEn;
          output.opponentParty.push(nameJa);
        }

        // 全 attacker x defender の組み合わせ
        for (const attacker of args.myParty) {
          const { resolvedName: attackerNameEn } =
            damageCalculator.createPokemonObject(attacker);
          const attackerNameJa =
            pokemonNameResolver.toJapanese(attackerNameEn) ?? attackerNameEn;

          output.myParty.push(attackerNameJa);

          const attackerEntry: PartyMatchupAttacker = {
            attacker: attackerNameEn,
            attackerNameJa,
            results: [],
          };

          for (const defender of args.opponentParty) {
            const results = damageCalculator.calculateAllMoves({
              attacker,
              defender,
              conditions: args.conditions,
            });

            const { resolvedName: defenderNameEn } =
              damageCalculator.createPokemonObject(defender);
            attackerEntry.results.push(
              extractBestMove(results, defenderNameEn, moveNameResolver),
            );
          }

          output.matchups.push(attackerEntry);
        }

        return withHint({ type: "text" as const, text: JSON.stringify(output) });
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );
}
