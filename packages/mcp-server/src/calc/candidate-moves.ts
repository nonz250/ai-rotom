import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import type { MoveId, PokemonId } from "@nonz250/pokemon-damage-calculator";
import { resolveSpecifiedMoveIds } from "./all-moves-damage.js";

/**
 * ポケモンが使う候補技の ID 一覧を返す。
 * 技構成の指定があればその技、なければ習得技すべて。
 */
export function candidateMoveIds(
  pokemonId: PokemonId,
  moves: readonly string[] | undefined,
): readonly MoveId[] {
  if (moves !== undefined && moves.length > 0) {
    return resolveSpecifiedMoveIds(moves);
  }
  return getLearnset(pokemonId) ?? [];
}
