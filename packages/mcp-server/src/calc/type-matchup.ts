import { getType, isTypeId } from "@nonz250/pokemon-damage-calculator";

const NEUTRAL_MULTIPLIER = 1;

export type TypeId = Parameters<typeof getType>[0];

/** ai-rotom のデータのタイプの英語名を、新しい計算機のタイプに変える。 */
export function toTypeId(typeName: string): TypeId {
  if (!isTypeId(typeName)) {
    throw new Error(`Unknown type: ${typeName}`);
  }
  return typeName;
}

/** 攻撃タイプが防御側のタイプ（1 つか 2 つ）に与える相性倍率。特性や技の仕様は見ない。 */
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
