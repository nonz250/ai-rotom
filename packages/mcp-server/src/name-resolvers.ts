import { NameResolver, UserFacingError } from "@ai-rotom/shared";
import type { NameEntry } from "@ai-rotom/shared";
import pokemonData from "@data/pokemon.json";
import naturesData from "@data/natures.json";
import abilitiesData from "@data/abilities.json";
import itemsData from "@data/items.json";
import movesData from "@data/moves.json";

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

function findEnglishName(resolver: NameResolver, name: string): string | undefined {
  return resolver.toEnglish(name) ?? (resolver.hasEnglishName(name) ? name : undefined);
}

/** 日本語名か英語名を、データの英語名に解決する。見つからなければ、似た名前を添えてエラーにする。 */
export function resolveEnglishName(resolver: NameResolver, name: string, label: string): string {
  const englishName = findEnglishName(resolver, name);
  if (englishName === undefined) {
    const suggestions = resolver.suggestSimilar(name);
    const suggestionMessage =
      suggestions.length > 0 ? ` もしかして: ${suggestions.join(", ")}` : "";
    throw new UserFacingError(`${label}「${name}」が見つかりません。${suggestionMessage}`);
  }
  return englishName;
}

/** 見つからないときの文面をツールが決める場合に使う。 */
export function findPokemonName(name: string): string | undefined {
  return findEnglishName(pokemonNameResolver, name);
}

export function resolvePokemonName(name: string, label: string = POKEMON_LABEL): string {
  return resolveEnglishName(pokemonNameResolver, name, label);
}

export function resolveMoveName(name: string, label: string = MOVE_LABEL): string {
  return resolveEnglishName(moveNameResolver, name, label);
}
