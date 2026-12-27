import type * as DamageCalculator from "@nonz250/pokemon-damage-calculator";
import type { PokemonId } from "@nonz250/pokemon-damage-calculator";

/** 計算機のデータでは、すべてのポケモンに覚える技のデータがあるので、データがない場合は隠して作る。 */
export function hideLearnsets(
  calculator: typeof DamageCalculator,
  hiddenIds: readonly PokemonId[],
): typeof DamageCalculator {
  return {
    ...calculator,
    getLearnset: (id) => (hiddenIds.includes(id) ? undefined : calculator.getLearnset(id)),
  };
}
