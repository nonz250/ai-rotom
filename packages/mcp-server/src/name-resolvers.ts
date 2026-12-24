import type {
  AbilityId,
  ItemId,
  MoveId,
  NatureId,
  PokemonId,
  TypeId,
} from "@nonz250/pokemon-damage-calculator";
import { isEnglishName, NameResolver, normalizeName, UserFacingError } from "@ai-rotom/shared";
import {
  championsAbilities,
  championsItems,
  championsMoves,
  championsNatures,
  championsPokemon,
  championsTypes,
  type NamedEntry,
} from "./data-store.js";
import { DISGUISE_BROKEN_NAMES, LEGACY_POKEMON_IDS } from "./legacy-pokemon-names.js";

function createResolver<Id extends string>(entries: readonly NamedEntry<Id>[]): NameResolver<Id> {
  return new NameResolver(entries.map(({ id, name, nameJa }) => ({ id, ja: nameJa, en: name })));
}

const legacyEnglishNames = Map.groupBy(
  [...LEGACY_POKEMON_IDS.keys()].filter(isEnglishName),
  (name) => LEGACY_POKEMON_IDS.get(name),
);

const pokemonNameResolver = new NameResolver(
  championsPokemon.map(({ id, name, nameJa }) => ({
    id,
    ja: nameJa,
    en: name,
    otherEn: legacyEnglishNames.get(id),
  })),
);
const natureNameResolver = createResolver(championsNatures);
const abilityNameResolver = createResolver(championsAbilities);
const itemNameResolver = createResolver(championsItems);
export const moveNameResolver = createResolver(championsMoves);

export const POKEMON_LABEL = "ポケモン";
export const MOVE_LABEL = "技";
export const ABILITY_LABEL = "特性";
export const ITEM_LABEL = "持ち物";
export const NATURE_LABEL = "性格";

/** @param formatSuggestion 似た名前を、呼び出し側が受け付ける書き方に変える */
function notFoundError(
  resolver: NameResolver,
  name: string,
  label: string,
  formatSuggestion: (name: string) => string = (suggestion) => suggestion,
): UserFacingError {
  const suggestions = resolver.suggestSimilar(name).map(formatSuggestion);
  const suggestionMessage =
    suggestions.length > 0 ? ` もしかして: ${suggestions.join(", ")}` : "";
  return new UserFacingError(`${label}「${name}」が見つかりません。${suggestionMessage}`);
}

/** フォルムを省いた名前から、フォルムまで書いた名前を並べる。 */
function formNamesOf(name: string): string[] {
  const normalizedName = normalizeName(name).trim();
  if (normalizedName === "") return [];
  return championsPokemon.flatMap((entry) => {
    if (normalizeName(entry.nameJa).startsWith(`${normalizedName}(`)) return [entry.nameJa];
    if (normalizeName(entry.name).startsWith(`${normalizedName} (`)) return [entry.name];
    return [];
  });
}

export interface PokemonReference {
  id: PokemonId;
  /** ばけのかわが剥がれた状態を指す名前だったか。 */
  isDisguiseBroken: boolean;
}

/** 日本語名、英語名、以前のバージョンの名前から、ポケモンと、名前が指す状態を引く。 */
export function resolvePokemonReference(
  name: string,
  label: string = POKEMON_LABEL,
): PokemonReference {
  const normalizedName = normalizeName(name);
  const id = pokemonNameResolver.findId(name) ?? LEGACY_POKEMON_IDS.get(normalizedName);
  if (id === undefined) {
    const formNames = formNamesOf(name);
    if (formNames.length > 0) {
      throw new UserFacingError(
        `${label}「${name}」はフォルムを省いた名前です。次の名前で指定してください: ${formNames.join(", ")}`,
      );
    }
    throw notFoundError(pokemonNameResolver, name, label);
  }
  return { id, isDisguiseBroken: DISGUISE_BROKEN_NAMES.has(normalizedName) };
}

export function resolvePokemonId(name: string, label?: string): PokemonId {
  return resolvePokemonReference(name, label).id;
}

export function resolveMoveId(
  name: string,
  label: string = MOVE_LABEL,
  formatSuggestion?: (name: string) => string,
): MoveId {
  const id = moveNameResolver.findId(name);
  if (id === undefined) {
    throw notFoundError(moveNameResolver, name, label, formatSuggestion);
  }
  return id;
}

/** 知らない特性を無視して分析を続けるツールで使う。 */
export function findAbilityId(name: string): AbilityId | undefined {
  return abilityNameResolver.findId(name);
}

export function resolveAbilityId(name: string, label: string = ABILITY_LABEL): AbilityId {
  const id = findAbilityId(name);
  if (id === undefined) {
    throw notFoundError(abilityNameResolver, name, label);
  }
  return id;
}

export function resolveItemId(name: string, label: string = ITEM_LABEL): ItemId {
  const id = itemNameResolver.findId(name);
  if (id === undefined) {
    throw notFoundError(itemNameResolver, name, label);
  }
  return id;
}

export function resolveNatureId(name: string, label: string = NATURE_LABEL): NatureId {
  const id = natureNameResolver.findId(name);
  if (id === undefined) {
    throw notFoundError(natureNameResolver, name, label);
  }
  return id;
}

/** タイプの英語名は、ほかの名前と違って大文字と小文字を区別しない。 */
export function resolveTypeId(name: string): TypeId {
  const normalizedName = normalizeName(name).toLowerCase();
  const entry = championsTypes.find(
    (type) => type.nameJa === normalizedName || type.name.toLowerCase() === normalizedName,
  );
  if (entry === undefined) {
    throw new UserFacingError(`タイプ「${name}」が見つかりません。`);
  }
  return entry.id;
}
