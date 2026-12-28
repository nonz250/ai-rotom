import {
  calculateDamage,
  calculateDamageFactors,
  calculateKnockOut,
  calculateKnockOutDamage,
  calculateKnockOutProbability,
  calculateTypeEffectiveness,
  getMoves,
  hasChanceToDoublePower,
} from "@nonz250/pokemon-damage-calculator";
import type {
  CalculateDamageInput,
  DamageDistribution,
  DamageFactors,
  KnockOutDamage,
  Move,
  MoveId,
  SingleUseDamage,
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
import { resolveConditions, resolvePokemon } from "./damage-input.js";
import type { ResolvedPokemon } from "./damage-input.js";

const CERTAIN = 1;
const NEVER = 0;
const ONE_HIT = 1;
const ONE_USE = 1;
const MIN_HITS = 1;
const NO_KNOCK_OUT = 0;
/** 計算機が確定数を探す回数の上限。計算機は公開していない。 */
export const KNOCK_OUT_SEARCH_LIMIT = 100;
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

export function toPercent(value: number, maxHp: number): number {
  // 先に割ると小数の誤差が残り、28.75% のようにちょうど半分の値が切り捨てられることがある。
  return Math.round((value * PERCENT * PERCENT_ROUNDING) / maxHp) / PERCENT_ROUNDING;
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

const NO_GUARANTEED_TEXT = "確定なし";

interface KnockOutSummary {
  ohkoChance: number;
  nHitKo: number | null;
  koChance: string;
}

type HitDistributions = Omit<SingleUseDamage, "usesBySubstituteHits">;

function leastDamageOnly({ outcomes, total }: DamageDistribution): DamageDistribution {
  const damage = Math.min(...outcomes.map((outcome) => outcome.damage));
  return { outcomes: [{ damage, count: total }], total };
}

function leastDamageHits(use: HitDistributions): HitDistributions {
  return {
    hits: use.hits.map(leastDamageOnly),
    firstBodyHits: use.firstBodyHits?.map(leastDamageOnly),
    itemHits: use.itemHits?.map(leastDamageOnly),
    fullHpHits: use.fullHpHits?.map(leastDamageOnly),
    fullHpItemHits: use.fullHpItemHits?.map(leastDamageOnly),
  };
}

function hardestToKnockOutItem(item: KnockOutDamage["item"]): KnockOutDamage["item"] {
  if (item?.kind === "survive-by-chance") return { ...item, survivals: item.outOf };
  if (item?.kind === "reduce-hit") return { ...item, hits: item.hits.map(leastDamageOnly) };
  return item;
}

/** ツールはみがわりを受け取らないので、みがわりが受けた発の数で変わる分布は置き換えない。 */
function hardestToKnockOut(damage: KnockOutDamage): KnockOutDamage {
  const { firstUse, laterUses } = damage;
  return {
    ...damage,
    ...leastDamageHits(damage),
    item: hardestToKnockOutItem(damage.item),
    firstUse: firstUse && { ...firstUse, ...leastDamageHits(firstUse) },
    laterUses: laterUses?.map((use) => ({ ...use, ...leastDamageHits(use) })),
  };
}

function isKnockOutGuaranteedAtLimit(damage: KnockOutDamage, hp: number): boolean {
  // もとの分布の確率で確かめると、1 に近い確率が丸めで 1 になり、必ず倒せる場合と区別できない。
  // いちばん倒しにくい場合だけを残すと起こりうる結果が 1 通りになり、確率は 0 か 1 にしかならない。
  return (
    calculateKnockOutProbability(hardestToKnockOut(damage), hp, KNOCK_OUT_SEARCH_LIMIT) === CERTAIN
  );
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
    // 1 回の使用では起こりうる結果が少なく、確率が丸めで 1 になることはないので、isKnockOutGuaranteedAtLimit のようには確かめない。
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

  const { guaranteedHits, possibleHits, possibleHitsProbability } = calculateKnockOut(damage, hp);
  // 確定数の回数で倒せる組み合わせが 1 つもなければ、倒しきれないと決まっている。
  // 回復がダメージを上回ると確定数は探す回数の上限まで回るので、同じ回数を数え直さない。
  if (possibleHits === guaranteedHits && possibleHitsProbability === NEVER) {
    return { ohkoChance, nHitKo: NO_KNOCK_OUT, koChance: "" };
  }

  const possibleText = `乱数 ${possibleHits} 発 (${formatProbability(possibleHitsProbability)})`;
  // 確定数は探す回数の上限で打ち切られ、そのときも上限の値が入るので、本当に倒しきれるかを確かめる。
  const isGuaranteed =
    guaranteedHits < KNOCK_OUT_SEARCH_LIMIT || isKnockOutGuaranteedAtLimit(damage, hp);
  if (!isGuaranteed) {
    return possibleHitsProbability === NEVER
      ? { ohkoChance, nHitKo: NO_KNOCK_OUT, koChance: "" }
      : { ohkoChance, nHitKo: null, koChance: `${NO_GUARANTEED_TEXT} / ${possibleText}` };
  }

  const guaranteedText = `確定 ${guaranteedHits} 発`;
  // 必ず倒せるとは限らない回数でも、確率は丸めで 1 になることがあるので、確率では決めない。
  const hasPossibleHits = possibleHits < guaranteedHits;
  return {
    ohkoChance,
    nHitKo: guaranteedHits,
    koChance: hasPossibleHits ? `${guaranteedText} / ${possibleText}` : guaranteedText,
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

function assertPowerDoublable({ id, nameJa }: MoveEntry): void {
  const move = getMoves(id);
  if (move === undefined || !hasChanceToDoublePower(move)) {
    throw new UserFacingError(
      `技「${nameJa}」は、確率で威力が 2 倍になる技ではないので、isPowerDoubled に true を指定できません。isPowerDoubled を省略して呼び直してください。`,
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
  /** 確定で倒せる技の回数。乱数でしか倒せなければ null、倒しきれないか、確定数を数えない技で 1 発で確実に倒せなければ 0。 */
  nHitKo: number | null;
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
  // 技データの範囲をそのまま返さないのは、受け付ける回数を計算機が対戦形式も見て決めるため。ダブルのドラゴンアローは、範囲が 2 回だけでも 1 回を受け付ける。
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
  if (args.isPowerDoubled === true) assertPowerDoublable(move);

  const input: CalculateDamageInput = {
    ...conditions,
    moveId: move.id,
    attacker: attacker.pokemon,
    defender: defender.pokemon,
    isDefenderDisguiseBroken: defender.isDisguiseBroken,
    isAttackerMovingAfterDefender: args.turnOrder?.isAttackerMovingAfterDefender,
    isAttackerMovingLast: args.turnOrder?.isAttackerMovingLast,
    hits: args.hits,
    isPowerDoubled: args.isPowerDoubled,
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
 * 当たる回数が変わる連続技は、回数の指定がなければ計算機の省略時の回数で出す。
 */
export function calculateMoveDamage(args: DamageCalcInput): MoveDamage {
  return completeMoveDamage(calculateMoveRolls(args));
}
