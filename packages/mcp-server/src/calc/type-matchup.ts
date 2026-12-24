import { getType, isTypeId, TYPELESS } from "@nonz250/pokemon-damage-calculator";
import type { MoveTypeId, TypeId } from "@nonz250/pokemon-damage-calculator";
import type { TypeChart } from "@ai-rotom/shared";
import { championsTypes } from "../data-store.js";

const NEUTRAL_MULTIPLIER = 1;

function toTypeId(typeName: string): TypeId {
  if (!isTypeId(typeName)) {
    throw new Error(`Unknown type: ${typeName}`);
  }
  return typeName;
}

/** 攻撃タイプが防御側の 1 つか 2 つのタイプに与える相性倍率。特性や技の仕様は見ない。 */
export function typeEffectiveness(
  attackType: MoveTypeId,
  defenderTypes: readonly TypeId[],
): number {
  // タイプのない技は相性表に載っていないので、表を引かずに等倍にする。
  if (attackType === TYPELESS) return NEUTRAL_MULTIPLIER;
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

export const typeChart: TypeChart = {
  attackTypes: championsTypes.map((type) => type.name),
  effectiveness: (attackType, defenderTypes) =>
    typeEffectiveness(toTypeId(attackType), defenderTypes.map(toTypeId)),
};
