import { getType, TYPELESS } from "@nonz250/pokemon-damage-calculator";
import type { MoveTypeId, TypeId } from "@nonz250/pokemon-damage-calculator";

const NEUTRAL_MULTIPLIER = 1;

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
