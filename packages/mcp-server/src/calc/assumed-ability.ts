import { getPokemonAbilities } from "@nonz250/pokemon-damage-calculator";
import type { AbilityId, PokemonId } from "@nonz250/pokemon-damage-calculator";
import { getAbilityEntry } from "../data-store.js";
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

export interface AbilityRef {
  name: string;
  nameJa: string;
}

export function toAbilityRef(abilityId: AbilityId | undefined): AbilityRef | null {
  if (abilityId === undefined) return null;
  const { name, nameJa } = getAbilityEntry(abilityId);
  return { name, nameJa };
}

const NO_SUBJECTS = 0;

/**
 * @param subjects 特性の補正を入れていないポケモンの呼び名
 * @param target 特性の補正を入れていない結果の呼び名
 */
export function unadjustedAbilityNotices(subjects: readonly string[], target: string): string[] {
  if (subjects.length === NO_SUBJECTS) return [];
  return [
    `${[...new Set(subjects)].join("、")}は特性が 2 つ以上あり、指定がないため、${target}に特性の補正を入れていません。`
      + "ability を指定すると反映します。",
  ];
}
