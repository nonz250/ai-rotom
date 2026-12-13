import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  calculateDamage,
  calculateDamageFactors,
  calculateKnockOut,
  calculateKnockOutDamage,
  calculateKnockOutProbability,
  calculateSurvivalStatPoints,
  calculateTypeEffectiveness,
  getMoves,
} from "@nonz250/pokemon-damage-calculator";
import type {
  CalculateDamageInput,
  KnockOutDamage,
  MoveId,
} from "@nonz250/pokemon-damage-calculator";
import {
  nameInputSchema,
  NON_STAB_MULTIPLIER,
  STAB_MULTIPLIER,
  conditionsSchema,
  isDamageNotRepeatable,
  pokemonSchema,
  UserFacingError,
} from "@ai-rotom/shared";
import type { DamageCalcResult } from "@ai-rotom/shared";
import type { MoveCategory } from "../../data-store.js";
import { movesById, toDataId } from "../../data-store.js";
import { moveNameResolver, pokemonNameResolver } from "../../name-resolvers.js";
import {
  assertValidPokemonInput,
  resolveConditions,
  resolveMove,
  resolveMoveName,
  resolvePokemon,
} from "../../calc/damage-input.js";
import type { ResolvedPokemon } from "../../calc/damage-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

const CERTAIN = 1;
const NEVER = 0;
const ONE_HIT = 1;
const ONE_USE = 1;
const NO_KNOCK_OUT = 0;
const NO_DAMAGE = 0;
const NO_EFFECT_MULTIPLIER = 0;
const PERCENT = 100;
const PERCENT_DECIMAL_PLACES = 1;
const PERCENT_ROUNDING = 10;

/**
 * 受けたダメージやたくわえた回数で決まる技。このツールはその値を受け取らないので、
 * 計算すると 0 ダメージの「効果がない」と区別がつかなくなる。
 */
const DAMAGE_TAKEN_FIXED_DAMAGE: ReadonlySet<string> = new Set([
  "double-damage-taken",
  "one-and-a-half-damage-taken",
]);
const STOCKPILE_HIT_POWER = "stockpile-count";
const PARTY_HIT_POWER = "party-base-attack";
const UNKNOWN_COUNT_POWER_FORMULAS: ReadonlySet<string> = new Set([
  "times-hit-total",
  "fainted-allies-total",
]);

const TOOL_NAME = "analyze_damage_range";
const TOOL_DESCRIPTION =
  "ダメージ計算を逆引きして、防御側を耐えさせるために必要な最小 SP 配分を探索する。"
  + "`damage` には min/max ダメージと % を、`nHitKo` には確定 X 発の数を、"
  + "`survivalSpConfig` には確定耐えに必要な最小 SP 配分を返す。"
  + "防御側の残り HP (currentHp) を指定すると、確定数は残り HP に対して出し、SP 配分は HP 満タンとして探索する。"
  + "当たる回数が変わる連続技は、damage・nHitKo・ohkoChance・koChance を最小の回数で、survivalSpConfig を最大の回数が当たる前提で出す。"
  + "攻撃側がスキルリンクなら、どれも最大の回数で出す。"
  + "ふくろだたきは手持ちを使用者 1 匹とみなしてダメージと確定数を出し、何発当たるか決められないので survivalSpConfig は null にする。"
  + "ふんどのこぶしは攻撃を受けた回数を、おはかまいりは倒れた味方の数を 0 とみなしてダメージと確定数を出し、"
  + "威力を決められないので survivalSpConfig は null にする。"
  + "ポケモンチャンピオンズ仕様（SP 各 0-32 / 合計 0-66）で計算。"
  + "正確な計算のため攻撃側・防御側の ability / item の指定を推奨（省略時は通常特性・持ち物なし扱い）。";

const inputSchema = {
  attacker: pokemonSchema.describe("攻撃側ポケモン"),
  defender: pokemonSchema.describe("防御側ポケモン"),
  moveName: nameInputSchema.describe("技名（日本語 or 英語）"),
  conditions: conditionsSchema.optional().describe("バトル条件"),
};

interface DamageInfo {
  min: number;
  max: number;
  percentage: { min: number; max: number };
}

interface SurvivalSpConfig {
  hpSp: number;
  defenseSp: number;
  /** SP 振り後に Plus の性格補正を適用するとさらに有利になる場合の候補 */
  naturePlus: "def" | "spd" | "hp" | null;
}

export interface DamageRangeOutput {
  damage: DamageInfo;
  ohkoChance: number;
  nHitKo: number;
  survivalSpConfig: SurvivalSpConfig | null;
  moveCategory: MoveCategory;
  /** 基準となるダメージ計算結果。変化技の場合は null */
  baseResult: DamageCalcResult | null;
}

function toPercent(value: number, maxHp: number): number {
  return Math.round((value / maxHp) * PERCENT * PERCENT_ROUNDING) / PERCENT_ROUNDING;
}

const SMALLEST_SHOWN_PERCENT = 0.1;
const LARGEST_SHOWN_PERCENT = PERCENT - SMALLEST_SHOWN_PERCENT;

function formatProbability(probability: number): string {
  const percent = probability * PERCENT;
  // 0 でも 1 でもない確率を丸めて「0.0%」「100.0%」と出すと、倒せない・確実に倒せると読み違えるため。
  if (percent < SMALLEST_SHOWN_PERCENT) return `${SMALLEST_SHOWN_PERCENT}% 未満`;
  if (percent > LARGEST_SHOWN_PERCENT) return `${LARGEST_SHOWN_PERCENT.toFixed(PERCENT_DECIMAL_PLACES)}% 超`;
  return `${percent.toFixed(PERCENT_DECIMAL_PLACES)}%`;
}

interface KnockOutSummary {
  ohkoChance: number;
  nHitKo: number;
  koChance: string;
}

function summarizeKnockOut(
  damage: KnockOutDamage,
  hp: number,
  maxDamage: number,
  moveEnglishName: string,
): KnockOutSummary {
  if (maxDamage === NO_DAMAGE) {
    return { ohkoChance: NEVER, nHitKo: NO_KNOCK_OUT, koChance: "" };
  }
  const ohkoChance = calculateKnockOutProbability(damage, hp, ONE_USE);
  // 計算エンジンの確定数は同じダメージを繰り返す前提で数えるので、2 発目のダメージが変わる技には使わない。
  if (isDamageNotRepeatable(moveEnglishName)) {
    const certain = ohkoChance === CERTAIN;
    return {
      ohkoChance,
      nHitKo: certain ? ONE_HIT : NO_KNOCK_OUT,
      koChance: certain ? `確定 ${ONE_HIT} 発` : "",
    };
  }

  const knockOut = calculateKnockOut(damage, hp);
  // 確定数は探す回数の上限で打ち切られ、そのときも上限の値が入るので、本当に倒しきれるかを確かめる。
  const isGuaranteed =
    calculateKnockOutProbability(damage, hp, knockOut.guaranteedHits) === CERTAIN;
  const nHitKo = isGuaranteed ? knockOut.guaranteedHits : NO_KNOCK_OUT;
  const guaranteedText = isGuaranteed ? `確定 ${knockOut.guaranteedHits} 発` : "";
  const hasPossibleHits =
    knockOut.possibleHitsProbability > NEVER &&
    knockOut.possibleHitsProbability < CERTAIN &&
    knockOut.possibleHits < knockOut.guaranteedHits;
  const possibleText = hasPossibleHits
    ? `乱数 ${knockOut.possibleHits} 発 (${formatProbability(knockOut.possibleHitsProbability)})`
    : "";
  return {
    ohkoChance,
    nHitKo,
    koChance: [guaranteedText, possibleText].filter((text) => text !== "").join(" / "),
  };
}

/**
 * 防御側が HP 満タンから 1 回の使用を確定で耐える HP と防御の SP のうち、合計が最小のものを返す。
 * 連続技は最大の回数が当たる前提で探す。合計が同じなら HP の少ないほうを選ぶ。
 * 手持ちで発数が決まる技は、何発当たるか決められないので null を返す。
 * 攻撃を受けた回数や倒れた味方の数で威力が決まる技も、威力を決められないので null を返す。
 */
function findMinimalSurvivalSp(
  input: CalculateDamageInput,
  defender: ResolvedPokemon,
): SurvivalSpConfig | null {
  const move = getMoves(input.moveId);
  // 手持ちを受け取らないので計算エンジンは使用者 1 匹ぶんの 1 発で探す。その配分でも、手持ちの数だけ当たると倒れることがある。
  if (move?.hitPowerFormula === PARTY_HIT_POWER) return null;
  // このツールは回数を受け取らないので計算エンジンは回数 0 の最小の威力で探す。回数が増えると威力が上がり、倒れることがある。
  if (move?.powerFormula !== undefined && UNKNOWN_COUNT_POWER_FORMULAS.has(move.powerFormula)) {
    return null;
  }
  // 計算エンジンの耐久調整は満タンから探し、残り HP を渡すと例外にする。
  const { currentHp: _currentHp, ...fullHpDefender } = defender.pokemon;
  // 計算エンジンは回数を省くと最小の回数で計算する。確定で耐えるかは最も多く当たったときで決まる。
  const hits = move?.hits?.max;
  const result = calculateSurvivalStatPoints(
    { ...input, defender: fullHpDefender, hits },
    { sp: defender.build.sp, natureId: defender.build.natureId },
    ONE_USE,
  );
  let best: SurvivalSpConfig | null = null;
  for (const sp of result.statPoints) {
    const defenseSp = sp[result.defenseStatKey];
    if (best === null || sp.h + defenseSp < best.hpSp + best.defenseSp) {
      best = { hpSp: sp.h, defenseSp, naturePlus: null };
    }
  }
  return best;
}

function assertCalculableMove(moveId: MoveId, moveName: string): void {
  const move = getMoves(moveId);
  if (
    (move?.fixedDamage !== undefined && DAMAGE_TAKEN_FIXED_DAMAGE.has(move.fixedDamage)) ||
    move?.hitPowerFormula === STOCKPILE_HIT_POWER
  ) {
    throw new UserFacingError(
      `技「${moveName}」は受けたダメージやたくわえた回数で決まるため、このツールでは計算できません。この技を除いて呼び出してください。`,
    );
  }
}

function buildBaseResult(
  input: CalculateDamageInput,
  attacker: ResolvedPokemon,
  defender: ResolvedPokemon,
  moveEnglishName: string,
  rolls: number[],
  koChance: string,
): DamageCalcResult {
  const min = Math.min(...rolls);
  const max = Math.max(...rolls);
  const maxHp = defender.pokemon.realStats.h;
  const minPercent = toPercent(min, maxHp);
  const maxPercent = toPercent(max, maxHp);
  const hasNoEffect = max === NO_DAMAGE;
  // 計算エンジンの相性は、持ち物のない相手へのポルターガイストのような技の失敗を含めないので、効かないときは 0 にそろえる。
  const typeMultiplier = hasNoEffect
    ? NO_EFFECT_MULTIPLIER
    : (calculateTypeEffectiveness(input) ?? NO_EFFECT_MULTIPLIER);
  const factors = calculateDamageFactors(input);
  const isStab = factors?.isStab ?? false;
  const toJapanese = (name: string) => pokemonNameResolver.toJapanese(name) ?? name;
  const description =
    `${toJapanese(attacker.englishName)} の ${moveNameResolver.toJapanese(moveEnglishName) ?? moveEnglishName}`
    + ` → ${toJapanese(defender.englishName)}: ${min} - ${max} (${minPercent}% - ${maxPercent}%)`
    + (koChance === "" ? "" : ` ${koChance}`);

  return {
    attacker: attacker.englishName,
    defender: defender.englishName,
    move: moveEnglishName,
    damage: rolls,
    min,
    max,
    minPercent,
    maxPercent,
    koChance,
    description,
    hasNoEffect,
    moveType: factors?.moveType ?? getMoves(input.moveId)?.type ?? "",
    typeMultiplier,
    isStab,
    effectivePowerMultiplier: (isStab ? STAB_MULTIPLIER : NON_STAB_MULTIPLIER) * typeMultiplier,
  };
}

export function registerDamageRangeTool(server: McpServer): void {
  server.tool(TOOL_NAME, TOOL_DESCRIPTION, inputSchema, async (args) => {
    try {
      const moveEnglishName = resolveMoveName(args.moveName);
      const moveEntry = movesById.get(toDataId(moveEnglishName));
      if (moveEntry === undefined) {
        throw new UserFacingError(
          `技「${args.moveName}」はチャンピオンズでは使用できません。`,
        );
      }

      // 変化技はダメージを計算しないので、計算エンジンが持たない技やフォルムでもエラーにしない。
      if (moveEntry.category === "Status") {
        assertValidPokemonInput(args.attacker);
        assertValidPokemonInput(args.defender);
        resolveConditions(args.conditions);
        const output: DamageRangeOutput = {
          damage: { min: NO_DAMAGE, max: NO_DAMAGE, percentage: { min: NO_DAMAGE, max: NO_DAMAGE } },
          ohkoChance: NEVER,
          nHitKo: NO_KNOCK_OUT,
          survivalSpConfig: null,
          moveCategory: moveEntry.category,
          baseResult: null,
        };
        return withHint({ type: "text" as const, text: JSON.stringify(output) });
      }

      const move = resolveMove(args.moveName);
      assertCalculableMove(move.id, args.moveName);
      const attacker = resolvePokemon(args.attacker);
      const defender = resolvePokemon(args.defender);

      const input: CalculateDamageInput = {
        ...resolveConditions(args.conditions),
        moveId: move.id,
        attacker: attacker.pokemon,
        defender: defender.pokemon,
        isDefenderDisguiseBroken: defender.isDisguiseBroken,
      };
      const rolls = calculateDamage(input);
      const maxDamage = Math.max(...rolls);
      const hp = defender.pokemon.currentHp ?? defender.pokemon.realStats.h;
      const { ohkoChance, nHitKo, koChance } = summarizeKnockOut(
        calculateKnockOutDamage(input),
        hp,
        maxDamage,
        move.englishName,
      );
      const baseResult = buildBaseResult(
        input,
        attacker,
        defender,
        move.englishName,
        rolls,
        koChance,
      );

      const output: DamageRangeOutput = {
        damage: {
          min: baseResult.min,
          max: baseResult.max,
          percentage: { min: baseResult.minPercent, max: baseResult.maxPercent },
        },
        ohkoChance,
        nHitKo,
        survivalSpConfig: maxDamage > NO_DAMAGE ? findMinimalSurvivalSp(input, defender) : null,
        moveCategory: moveEntry.category,
        baseResult,
      };

      return withHint({ type: "text" as const, text: JSON.stringify(output) });
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
