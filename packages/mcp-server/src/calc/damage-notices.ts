import { getCatalog, getMega } from "@nonz250/pokemon-damage-calculator";
import type { CatalogKind, PokemonId } from "@nonz250/pokemon-damage-calculator";
import type { PokemonInput } from "@ai-rotom/shared";
import { championsPokemon } from "../data-store.js";
import { pokemonNameResolver } from "../name-resolvers.js";
import { findEnginePokemonId, resolvePokemon } from "./damage-input.js";
import type { ResolvedPokemon } from "./damage-input.js";

let namesByEngineId: ReadonlyMap<PokemonId, readonly string[]> | undefined;

/**
 * 計算エンジンの ID に当たるポケモンの日本語名を、すべて返す。
 * 計算エンジンの日本語名を使わないのは、メガシャリタツのように ai-rotom が受け付けない名前があるため。
 */
function pokemonNamesOf(engineId: PokemonId): readonly string[] {
  if (namesByEngineId === undefined) {
    const names = new Map<PokemonId, string[]>();
    for (const entry of championsPokemon) {
      const id = findEnginePokemonId(entry.name);
      if (id === undefined) continue;
      names.set(id, [...(names.get(id) ?? []), entry.nameJa ?? entry.name]);
    }
    namesByEngineId = names;
  }
  return namesByEngineId.get(engineId) ?? [];
}

function engineNameJa(kind: CatalogKind, id: string): string {
  return getCatalog(kind).find((entry) => entry.id === id)?.name.ja ?? id;
}

function megaEvolutionNotices(nameJa: string, { build }: ResolvedPokemon): string[] {
  if (build.itemId === undefined) return [];
  const mega = getMega(build.itemId)?.find(({ pokemonId }) => pokemonId === build.pokemonId);
  if (mega === undefined) return [];
  const megaNames = pokemonNamesOf(mega.megaPokemonId).map((name) => `「${name}」`);
  return [
    `${nameJa}は${engineNameJa("item", build.itemId)}を持っていますが、メガシンカ前の能力で計算しています。`
      + `メガシンカ後は、name に${megaNames.join("か")}を指定すると計算できます。`,
  ];
}

/** ダメージの計算に使ったポケモンについて、結果に入っていない前提を知らせる文を返す。 */
export function damageNotices(inputs: readonly PokemonInput[]): string[] {
  return inputs.flatMap((input) => {
    const resolved = resolvePokemon(input);
    const nameJa = pokemonNameResolver.toJapanese(resolved.englishName) ?? resolved.englishName;
    return megaEvolutionNotices(nameJa, resolved);
  });
}
