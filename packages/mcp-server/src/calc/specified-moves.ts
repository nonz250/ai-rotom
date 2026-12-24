import type { PokemonId } from "@nonz250/pokemon-damage-calculator";
import { resolvePokemonId } from "../name-resolvers.js";
import { resolveSpecifiedMoveIds } from "./all-moves-damage.js";

/**
 * ポケモンごとの候補技を、ポケモンの ID で引けるようにする。知らない技は先にエラーにする。
 * @param pokemonLabel ポケモンが見つからないときのエラーで、名前の前に付ける呼び名
 */
export function resolveMovesMap(
  moves: Record<string, string[]> | undefined,
  pokemonLabel?: string,
): Map<PokemonId, string[]> {
  const result = new Map<PokemonId, string[]>();
  for (const [pokemonName, moveList] of Object.entries(moves ?? {})) {
    resolveSpecifiedMoveIds(moveList);
    result.set(resolvePokemonId(pokemonName, pokemonLabel), moveList);
  }
  return result;
}

export function explicitMovesFor(
  pokemonId: PokemonId,
  movesMap: ReadonlyMap<PokemonId, string[]>,
): string[] | undefined {
  const moves = movesMap.get(pokemonId);
  return moves !== undefined && moves.length > 0 ? moves : undefined;
}
