import {
  calculateDamage,
  calculateDamageFactors,
  calculateKnockOut,
  calculateKnockOutDamage,
  calculateKnockOutProbability,
  calculateTypeEffectiveness,
  getMoves,
} from "@nonz250/pokemon-damage-calculator";
import type {
  CalculateDamageInput,
  DamageFactors,
  KnockOutDamage,
  Move,
  MoveId,
} from "@nonz250/pokemon-damage-calculator";
import {
  NON_STAB_MULTIPLIER,
  STAB_MULTIPLIER,
  isDamageNotRepeatable,
  UserFacingError,
} from "@ai-rotom/shared";
import type { DamageCalcInput, DamageCalcResult } from "@ai-rotom/shared";
import type { MoveCategory } from "../data-store.js";
import { getMoveEntry, type MoveEntry } from "../data-store.js";
import { resolveMoveId } from "../name-resolvers.js";
import { attackingPokemonOf, resolveConditions, resolvePokemon } from "./damage-input.js";
import type { ResolvedPokemon } from "./damage-input.js";

const CERTAIN = 1;
const NEVER = 0;
const ONE_HIT = 1;
const ONE_USE = 1;
const MIN_HITS = 1;
const NO_KNOCK_OUT = 0;
const NO_DAMAGE = 0;
const NO_EFFECT_MULTIPLIER = 0;
const PERCENT = 100;
const PERCENT_DECIMAL_PLACES = 1;
const PERCENT_ROUNDING = 10;

/**
 * 受けたダメージやたくわえた回数で決まる技。ツールはその値を受け取らないので、
 * 計算すると 0 ダメージの「効果がない」と区別がつかなくなる。
 */
const DAMAGE_TAKEN_FIXED_DAMAGE: ReadonlySet<string> = new Set([
  "double-damage-taken",
  "one-and-a-half-damage-taken",
]);
const STOCKPILE_HIT_POWER = "stockpile-count";

/** 相手の残り HP と同じダメージを与える技。計算機のデータでは一撃必殺の技だけが持つ。 */
const ONE_HIT_KNOCK_OUT_FIXED_DAMAGE = "target-remaining-hp";

/**
 * 相手の残り HP で威力が決まる技。1 発目で相手の HP が減ると 2 発目の威力が下がるので、
 * 同じダメージを繰り返す前提の確定数は使えない。
 */
const TARGET_REMAINING_HP_POWER: ReadonlySet<string> = new Set([
  "target-remaining-hp-ratio",
  "target-remaining-hp-ratio-120",
]);

/** 持ち物で威力が決まる技。使うと持ち物がなくなるので、2 回目は使えない。 */
const HELD_ITEM_HIT_POWER = "held-item";

/** 2 発目のダメージが 1 発目と変わり、同じダメージを繰り返す前提で確定数を数えられない技か。 */
function isDamageChangingOnRepeat({ id, name }: MoveEntry): boolean {
  const move = getMoves(id);
  return (
    isDamageNotRepeatable(name) ||
    (move?.powerFormula !== undefined && TARGET_REMAINING_HP_POWER.has(move.powerFormula)) ||
    move?.hitPowerFormula === HELD_ITEM_HIT_POWER
  );
}

type AttackCategory = Exclude<MoveCategory, "Status">;

const ATTACK_CATEGORIES: Readonly<Record<DamageFactors["moveCategory"], AttackCategory>> = {
  physical: "Physical",
  special: "Special",
};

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
  isRepeatable: boolean,
): KnockOutSummary {
  if (maxDamage === NO_DAMAGE) {
    return { ohkoChance: NEVER, nHitKo: NO_KNOCK_OUT, koChance: "" };
  }
  const ohkoChance = calculateKnockOutProbability(damage, hp, ONE_USE);
  // 計算エンジンの確定数は同じダメージを繰り返す前提で数えるので、2 発目のダメージが変わる技には使わない。
  if (!isRepeatable) {
    const certain = ohkoChance === CERTAIN;
    // 2 発目のダメージは変わっても、1 回目の使用で倒れる確率は撃破判定で正しく出る。
    const possible = ohkoChance > NEVER && !certain;
    const koChance = certain
      ? `確定 ${ONE_HIT} 発`
      : possible
        ? `乱数 ${ONE_HIT} 発 (${formatProbability(ohkoChance)})`
        : "";
    return {
      ohkoChance,
      nHitKo: certain ? ONE_HIT : NO_KNOCK_OUT,
      koChance,
    };
  }

  const knockOut = calculateKnockOut(damage, hp);
  // 確定数の回数で倒せる組み合わせが 1 つもなければ、倒しきれないと決まっている。
  // 回復がダメージを上回ると確定数は探す回数の上限まで回るので、同じ回数を数え直さない。
  const cannotKnockOut =
    knockOut.possibleHits === knockOut.guaranteedHits && knockOut.possibleHitsProbability === NEVER;
  // 確定数は探す回数の上限で打ち切られ、そのときも上限の値が入るので、本当に倒しきれるかを確かめる。
  const isGuaranteed =
    !cannotKnockOut &&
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

/** 受けたダメージやたくわえた回数で決まり、このツールでは計算できない技か。 */
export function isDamageTakenOrStockpileMove(move: Move | undefined): boolean {
  return (
    (move?.fixedDamage !== undefined && DAMAGE_TAKEN_FIXED_DAMAGE.has(move.fixedDamage)) ||
    move?.hitPowerFormula === STOCKPILE_HIT_POWER
  );
}

export function isOneHitKnockOutMove(move: Move | undefined): boolean {
  return move?.fixedDamage === ONE_HIT_KNOCK_OUT_FIXED_DAMAGE;
}

function assertCalculableMove(moveId: MoveId, moveName: string): void {
  if (isDamageTakenOrStockpileMove(getMoves(moveId))) {
    throw new UserFacingError(
      `技「${moveName}」は受けたダメージやたくわえた回数で決まるため、このツールでは計算できません。この技を除いて呼び出してください。`,
    );
  }
}

function buildResult(
  input: CalculateDamageInput,
  attacker: ResolvedPokemon,
  defender: ResolvedPokemon,
  move: MoveEntry,
  factors: DamageFactors | undefined,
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
  const isStab = factors?.isStab ?? false;
  const description =
    `${attacker.entry.nameJa} の ${move.nameJa}`
    + ` → ${defender.entry.nameJa}: ${min} - ${max} (${minPercent}% - ${maxPercent}%)`
    + (koChance === "" ? "" : ` ${koChance}`);

  return {
    attacker: attacker.entry.name,
    defender: defender.entry.name,
    move: move.name,
    damage: rolls,
    min,
    max,
    minPercent,
    maxPercent,
    koChance,
    description,
    hasNoEffect,
    moveType: factors?.moveType ?? move.type,
    typeMultiplier,
    isStab,
    effectivePowerMultiplier: (isStab ? STAB_MULTIPLIER : NON_STAB_MULTIPLIER) * typeMultiplier,
  };
}

export interface MoveDamage {
  input: CalculateDamageInput;
  defender: ResolvedPokemon;
  /** 計算に使った分類。シェルアームズは相手や能力のランクによって物理技にも特殊技にもなる。 */
  moveCategory: AttackCategory;
  /** 技 1 回で防御側を倒す確率。 */
  ohkoChance: number;
  /** 確定で倒せる技の回数。倒しきれなければ 0。 */
  nHitKo: number;
  result: DamageCalcResult;
}

export interface MoveRolls {
  input: CalculateDamageInput;
  attacker: ResolvedPokemon;
  defender: ResolvedPokemon;
  move: MoveEntry;
  moveCategory: AttackCategory;
  rolls: number[];
  max: number;
}

function isInvalidHitsError(error: unknown, hits: number): boolean {
  return error instanceof Error && error.message === `Invalid hits: ${hits}`;
}

function acceptsHits(input: CalculateDamageInput, hits: number): boolean {
  try {
    calculateDamage({ ...input, hits });
    return true;
  } catch (error: unknown) {
    if (isInvalidHitsError(error, hits)) return false;
    throw error;
  }
}

function acceptedHitsOf(input: CalculateDamageInput): number[] {
  const maxHits = getMoves(input.moveId)?.hits?.max ?? MIN_HITS;
  // 技データの範囲をそのまま返さないのは、受け付ける回数を計算機が決めるため。計算機が対戦形式などの条件も見るようになると、範囲と食い違う。
  return Array.from({ length: maxHits }, (_, index) => MIN_HITS + index).filter((hits) =>
    acceptsHits(input, hits),
  );
}

function calculateRolls(input: CalculateDamageInput, move: MoveEntry): number[] {
  try {
    return calculateDamage(input);
  } catch (error: unknown) {
    if (input.hits === undefined || !isInvalidHitsError(error, input.hits)) throw error;
    throw new UserFacingError(
      `技「${move.nameJa}」の当たる回数 (hits) に ${input.hits} は指定できません。指定できる回数は ${acceptedHitsOf(input).join("、")} です。`,
    );
  }
}

export function calculateMoveRolls(args: DamageCalcInput): MoveRolls {
  const move = getMoveEntry(resolveMoveId(args.moveName));
  const attacker = resolvePokemon(args.attacker);
  const defender = resolvePokemon(args.defender);
  const conditions = resolveConditions(args.conditions);
  if (move.category === "Status") {
    throw new UserFacingError(
      `技「${move.nameJa}」は変化技のためダメージを計算できません。この技を除いて呼び出してください。`,
    );
  }
  assertCalculableMove(move.id, args.moveName);

  const input: CalculateDamageInput = {
    ...conditions,
    moveId: move.id,
    attacker: attackingPokemonOf(attacker),
    defender: defender.pokemon,
    isDefenderDisguiseBroken: defender.isDisguiseBroken,
    isAttackerMovingAfterDefender: args.turnOrder?.isAttackerMovingAfterDefender,
    isAttackerMovingLast: args.turnOrder?.isAttackerMovingLast,
    hits: args.hits,
  };
  const rolls = calculateRolls(input, move);

  return {
    input,
    attacker,
    defender,
    move,
    moveCategory: move.category,
    rolls,
    max: Math.max(...rolls),
  };
}

export function completeMoveDamage({
  input,
  attacker,
  defender,
  move,
  moveCategory,
  rolls,
  max,
}: MoveRolls): MoveDamage {
  const factors = calculateDamageFactors(input);
  const hp = defender.pokemon.currentHp ?? defender.pokemon.realStats.h;
  const { ohkoChance, nHitKo, koChance } = summarizeKnockOut(
    calculateKnockOutDamage(input),
    hp,
    max,
    !isDamageChangingOnRepeat(move),
  );

  return {
    input,
    defender,
    moveCategory: factors === undefined ? moveCategory : ATTACK_CATEGORIES[factors.moveCategory],
    ohkoChance,
    nHitKo,
    result: buildResult(input, attacker, defender, move, factors, rolls, koChance),
  };
}

/**
 * 1 つの技のダメージと確定数を新しい計算機で計算する。
 * 当たる回数が変わる連続技は、回数の指定がなければ最小の回数が当たる前提で出す。
 */
export function calculateMoveDamage(args: DamageCalcInput): MoveDamage {
  return completeMoveDamage(calculateMoveRolls(args));
}
