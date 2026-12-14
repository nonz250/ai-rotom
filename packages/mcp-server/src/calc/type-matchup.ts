import { getType } from "@nonz250/pokemon-damage-calculator";

const NEUTRAL_MULTIPLIER = 1;

export type TypeId = Parameters<typeof getType>[0];

/** 攻撃側が自分のタイプの技で取れる、防御側のタイプへの最大の相性倍率。特性や技の仕様は見ない。 */
export function maxTypeMultiplier(
  attackerTypes: readonly TypeId[],
  defenderTypes: readonly TypeId[],
): number {
  return Math.max(
    ...attackerTypes.map((attackType) => {
      const matchups = getType(attackType)?.matchups ?? {};
      return defenderTypes.reduce(
        (product, defenseType) => product * (matchups[defenseType] ?? NEUTRAL_MULTIPLIER),
        NEUTRAL_MULTIPLIER,
      );
    }),
  );
}
