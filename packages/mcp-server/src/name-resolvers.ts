import { NameResolver, UserFacingError } from "@ai-rotom/shared";
import type { NameEntry } from "@ai-rotom/shared";
import pokemonData from "@data/pokemon.json";
import naturesData from "@data/natures.json";
import abilitiesData from "@data/abilities.json";
import itemsData from "@data/items.json";
import movesData from "@data/moves.json";
import { championsTypes } from "./data-store.js";

/**
 * champions 配下の JSON エントリから {ja, en} ペアの配列を組み立てる。
 * nameJa が null のエントリーはスキップする。
 */
function toNameEntries(
  data: readonly { readonly name: string; readonly nameJa: string | null }[],
): NameEntry[] {
  const entries: NameEntry[] = [];
  for (const entry of data) {
    if (entry.nameJa === null) continue;
    entries.push({ ja: entry.nameJa, en: entry.name });
  }
  return entries;
}

export const pokemonNameResolver = new NameResolver(toNameEntries(pokemonData));
export const natureNameResolver = new NameResolver(toNameEntries(naturesData));
export const abilityNameResolver = new NameResolver(toNameEntries(abilitiesData));
export const itemNameResolver = new NameResolver(toNameEntries(itemsData));
export const moveNameResolver = new NameResolver(toNameEntries(movesData));

export const POKEMON_LABEL = "ポケモン";
export const MOVE_LABEL = "技";
export const ABILITY_LABEL = "特性";
export const ITEM_LABEL = "持ち物";
export const NATURE_LABEL = "性格";

function findEnglishName(resolver: NameResolver, name: string): string | undefined {
  return resolver.toEnglish(name) ?? (resolver.hasEnglishName(name) ? name : undefined);
}

/**
 * 日本語名か英語名を、データの英語名に解決する。見つからなければ、似た名前を添えてエラーにする。
 * @param formatSuggestion 似た名前を、呼び出し側が受け付ける書き方に変える
 */
export function resolveEnglishName(
  resolver: NameResolver,
  name: string,
  label: string,
  formatSuggestion: (name: string) => string = (suggestion) => suggestion,
): string {
  const englishName = findEnglishName(resolver, name);
  if (englishName === undefined) {
    const suggestions = resolver.suggestSimilar(name).map(formatSuggestion);
    const suggestionMessage =
      suggestions.length > 0 ? ` もしかして: ${suggestions.join(", ")}` : "";
    throw new UserFacingError(`${label}「${name}」が見つかりません。${suggestionMessage}`);
  }
  return englishName;
}

/** analyze_selection の moves のキーでだけ使う。前からのエラーの文言を保つため、似た名前の候補を出さない。 */
export function findPokemonName(name: string): string | undefined {
  return findEnglishName(pokemonNameResolver, name);
}

export function resolvePokemonName(name: string, label: string = POKEMON_LABEL): string {
  return resolveEnglishName(pokemonNameResolver, name, label);
}

export function resolveMoveName(
  name: string,
  label: string = MOVE_LABEL,
  formatSuggestion?: (name: string) => string,
): string {
  return resolveEnglishName(moveNameResolver, name, label, formatSuggestion);
}

/** 知らない特性を無視して分析を続けるツールで使う。 */
export function findAbilityName(name: string): string | undefined {
  return findEnglishName(abilityNameResolver, name);
}

export function resolveAbilityName(name: string, label: string = ABILITY_LABEL): string {
  return resolveEnglishName(abilityNameResolver, name, label);
}

export function resolveItemName(name: string, label: string = ITEM_LABEL): string {
  return resolveEnglishName(itemNameResolver, name, label);
}

export function resolveNatureName(name: string, label: string = NATURE_LABEL): string {
  return resolveEnglishName(natureNameResolver, name, label);
}

/** タイプの英語名は、ほかの名前と違って大文字と小文字を区別しない。 */
export function resolveTypeName(name: string): string {
  const entry = championsTypes.find(
    (type) => type.nameJa === name || type.name.toLowerCase() === name.toLowerCase(),
  );
  if (entry === undefined) {
    throw new UserFacingError(`タイプ「${name}」が見つかりません。`);
  }
  return entry.name;
}
