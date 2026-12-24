import { getPokemonAbilities } from "@nonz250/pokemon-damage-calculator";
import type { AbilityId, PokemonId } from "@nonz250/pokemon-damage-calculator";
import { resolveAbilityId } from "../name-resolvers.js";

const SINGLE_ABILITY_COUNT = 1;

/**
 * 計算に使う特性。省略されていて 1 つに決まらなければ undefined を返す。
 * 計算機の createBuild のように 1 つ目の特性で補わないのは、ほかの特性のポケモンに、持っていない無効や半減を返してしまうため。
 */
export function assumedAbility(
  pokemonId: PokemonId,
  abilityName: string | undefined,
): AbilityId | undefined {
  if (abilityName !== undefined) return resolveAbilityId(abilityName);
  const abilities = getPokemonAbilities(pokemonId) ?? [];
  return abilities.length === SINGLE_ABILITY_COUNT ? abilities[0] : undefined;
}
