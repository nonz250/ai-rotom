import { calculateDefensiveTypeMultiplier } from "@nonz250/pokemon-damage-calculator";
import type { AbilityId, PokemonId, TypeId } from "@nonz250/pokemon-damage-calculator";
import { classifyTypeMultipliers } from "@ai-rotom/shared";
import type { PokemonTypeMatchups } from "@ai-rotom/shared";
import { championsTypes } from "../data-store.js";
import { assumedAbility, toAbilityRef } from "./assumed-ability.js";
import type { AbilityRef } from "./assumed-ability.js";

export const DEFENSIVE_MATCHUPS_LABEL = "弱点と耐性";

/**
 * 弱点を返すツールに共通する、特性の扱いと、倍率に含める効果と含めない効果の説明。
 * @param abilityField 判定に使った特性を返す項目
 */
export function describeDefensiveMatchups(abilityField: string): string {
  return (
    `弱点・耐性・無効は特性を反映して判定し、使った特性を ${abilityField} に返す。`
    + "ability を省略すると、特性が 1 つしかないポケモンはその特性で判定する。"
    + `特性が 2 つ以上あるポケモンは特性の補正を入れず、タイプ相性だけで判定し、${abilityField} を null にして注意書きで知らせる。`
    + "1 倍より大きい倍率を弱点に、1 倍より小さい倍率を耐性に入れる。"
    + "弱点と耐性の倍率には、持ち物・天候・フィールド・攻撃側の特性と、マルチスケイルのように攻撃のタイプ以外の条件で決まる特性の効果を含めない。"
    + "フェアリーオーラは場の全員のフェアリー技を強めるので、この特性のポケモンが受けるフェアリーの倍率にも含める。"
  );
}

export interface DefensiveMatchups extends PokemonTypeMatchups<TypeId> {
  /** 判定に使った特性。特性の補正を入れていなければ null */
  ability: AbilityRef | null;
}

export function defensiveMatchups(
  pokemonId: PokemonId,
  abilityName: string | undefined,
): DefensiveMatchups {
  const abilityId = assumedAbility(pokemonId, abilityName);
  const multipliers = championsTypes.map(({ id }) => ({
    type: id,
    multiplier: calculateDefensiveTypeMultiplier(pokemonId, id, abilityId),
  }));
  return { ability: toAbilityRef(abilityId), ...classifyTypeMultipliers(multipliers) };
}

export function maxDefensiveTypeMultiplier(
  attackerTypes: readonly TypeId[],
  defenderId: PokemonId,
  defenderAbilityId: AbilityId | undefined,
): number {
  return Math.max(
    ...attackerTypes.map((attackType) =>
      calculateDefensiveTypeMultiplier(defenderId, attackType, defenderAbilityId),
    ),
  );
}
