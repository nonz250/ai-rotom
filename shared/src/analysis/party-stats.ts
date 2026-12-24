import type { BaseStats } from "../types/pokemon.js";

/** 弱点と耐性の境目。ちょうど等倍のタイプは、どちらにも入れない。 */
const NEUTRAL_MULTIPLIER = 1;

const IMMUNE_MULTIPLIER = 0;

/** 偶奇判定に使う剰余の除数 (中央値計算で偶数長を判定するため) */
const EVEN_ODD_MODULUS = 2;

/** 中央値計算の偶数長時に合計を半分にするための除数 */
const MEDIAN_AVERAGE_DIVISOR = 2;

/** 攻撃タイプと対象ポケモンへの最終倍率。 */
export interface TypeMultiplier<Type extends string = string> {
  type: Type;
  multiplier: number;
}

/** 単体ポケモンのタイプ相性分類結果。 */
export interface PokemonTypeMatchups<Type extends string = string> {
  weaknesses: TypeMultiplier<Type>[];
  resistances: TypeMultiplier<Type>[];
  immunities: Type[];
}

/** 攻撃タイプごとの倍率を、弱点・耐性・無効に分ける。結果は渡した並びのまま返す。 */
export function classifyTypeMultipliers<Type extends string>(
  multipliers: readonly TypeMultiplier<Type>[],
): PokemonTypeMatchups<Type> {
  return {
    weaknesses: multipliers.filter(({ multiplier }) => multiplier > NEUTRAL_MULTIPLIER),
    resistances: multipliers.filter(
      ({ multiplier }) => multiplier < NEUTRAL_MULTIPLIER && multiplier !== IMMUNE_MULTIPLIER,
    ),
    immunities: multipliers
      .filter(({ multiplier }) => multiplier === IMMUNE_MULTIPLIER)
      .map(({ type }) => type),
  };
}

/** メンバーのどれか 1 匹でも弱点にするタイプを集める。 */
export function collectPartyWeaknessTypes(
  members: readonly PokemonTypeMatchups[],
): Set<string> {
  return new Set(members.flatMap(({ weaknesses }) => weaknesses.map(({ type }) => type)));
}

/** メンバーのどれか 1 匹でも、耐性を持つか無効にするタイプを集める。 */
export function collectPartyResistanceTypes(
  members: readonly PokemonTypeMatchups[],
): Set<string> {
  return new Set(
    members.flatMap(({ resistances, immunities }) => [
      ...resistances.map(({ type }) => type),
      ...immunities,
    ]),
  );
}

/** 数値配列の基本統計量。 */
export interface NumericStats {
  min: number;
  max: number;
  mean: number;
  median: number;
}

/**
 * 数値配列の min / max / mean / median を返す。
 * 空配列は全て 0 を返す (比較ツールで差分 0 として扱うためのフォールバック)。
 */
export function computeNumericStats(values: readonly number[]): NumericStats {
  if (values.length === 0) {
    return { min: 0, max: 0, mean: 0, median: 0 };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = sum / sorted.length;

  const mid = Math.floor(sorted.length / EVEN_ODD_MODULUS);
  const median =
    sorted.length % EVEN_ODD_MODULUS === 1
      ? sorted[mid]
      : (sorted[mid - 1] + sorted[mid]) / MEDIAN_AVERAGE_DIVISOR;

  return { min, max, mean, median };
}

/**
 * 種族値 6 つの合計 (BST, base stats total)。
 */
export function baseStatsTotal(stats: BaseStats): number {
  return (
    stats.hp + stats.atk + stats.def + stats.spa + stats.spd + stats.spe
  );
}
