import { getType, isTypeId } from "@nonz250/pokemon-damage-calculator";
import type { TypeChart } from "@ai-rotom/shared";
import { championsTypes } from "../data-store.js";

const NEUTRAL_MULTIPLIER = 1;

export type TypeId = Parameters<typeof getType>[0];

/** ai-rotom のデータのタイプの英語名を、新しい計算機のタイプに変える。 */
export function toTypeId(typeName: string): TypeId {
  if (!isTypeId(typeName)) {
    throw new Error(`Unknown type: ${typeName}`);
  }
  return typeName;
}

/** 攻撃タイプが防御側の 1 つか 2 つのタイプに与える相性倍率。特性や技の仕様は見ない。 */
export function typeEffectiveness(
  attackType: TypeId,
  defenderTypes: readonly TypeId[],
): number {
  const matchups = getType(attackType)?.matchups ?? {};
  return defenderTypes.reduce(
    (product, defenseType) => product * (matchups[defenseType] ?? NEUTRAL_MULTIPLIER),
    NEUTRAL_MULTIPLIER,
  );
}

/** 攻撃側が自分のタイプの技で取れる、防御側のタイプへの最大の相性倍率。特性や技の仕様は見ない。 */
export function maxTypeMultiplier(
  attackerTypes: readonly TypeId[],
  defenderTypes: readonly TypeId[],
): number {
  return Math.max(
    ...attackerTypes.map((attackType) => typeEffectiveness(attackType, defenderTypes)),
  );
}

/** shared の分析に渡す、新しい計算機の相性の表。攻撃タイプは types.json の並びで回す。 */
export const typeChart: TypeChart = {
  attackTypes: championsTypes.map((type) => type.name),
  effectiveness: (attackType, defenderTypes) =>
    typeEffectiveness(toTypeId(attackType), defenderTypes.map(toTypeId)),
};
