import type { PokemonId } from "@nonz250/pokemon-damage-calculator";
import { UserFacingError } from "@ai-rotom/shared";
import { resolvePokemonId } from "../name-resolvers.js";
import { resolveSpecifiedMoveIds } from "./all-moves-damage.js";

/** 引数の moves を受け取るツールに共通する、キーの書き方の説明。 */
export const SPECIFIED_MOVES_KEY_DESCRIPTION =
  "キーは myParty の name と同じポケモンにし、name をメガシンカ後の名前に変えたらキーも変える。"
  + "myParty にいないポケモンをキーに書くとエラーになる。"
  + "フォルムが違うポケモンも、myParty にいないものとして扱う。";

/**
 * ポケモンごとの候補技を、ポケモンの ID で引けるようにする。
 * 知らない技と、パーティにいないポケモンは先にエラーにする。
 * @param pokemonLabel ポケモンが見つからないときのエラーで、名前の前に付ける呼び名
 */
export function resolveMovesMap(
  moves: Record<string, string[]> | undefined,
  party: readonly { name: string }[],
  pokemonLabel?: string,
): Map<PokemonId, string[]> {
  const result = new Map<PokemonId, string[]>();
  const pokemonIdsByKey = new Map<string, PokemonId>();
  for (const [pokemonName, moveList] of Object.entries(moves ?? {})) {
    resolveSpecifiedMoveIds(moveList);
    const pokemonId = resolvePokemonId(pokemonName, pokemonLabel);
    result.set(pokemonId, moveList);
    pokemonIdsByKey.set(pokemonName, pokemonId);
  }
  if (pokemonIdsByKey.size > 0) {
    assertPokemonInParty(pokemonIdsByKey, party);
  }
  return result;
}

function assertPokemonInParty(
  pokemonIdsByKey: ReadonlyMap<string, PokemonId>,
  party: readonly { name: string }[],
): void {
  const partyIds = new Set(party.map(({ name }) => resolvePokemonId(name)));
  const absentKeys = [...pokemonIdsByKey]
    .filter(([, pokemonId]) => !partyIds.has(pokemonId))
    .map(([key]) => `「${key}」`);
  if (absentKeys.length === 0) {
    return;
  }
  const partyNames = [...new Set(party.map(({ name }) => name))];
  throw new UserFacingError(
    `moves に指定したポケモン${absentKeys.join("")}は myParty にいません。`
    + "moves のキーには myParty にいるポケモンの名前を指定してください。"
    + `myParty にいるポケモン: ${partyNames.join(", ")}`,
  );
}

export function explicitMovesFor(
  pokemonId: PokemonId,
  movesMap: ReadonlyMap<PokemonId, string[]>,
): string[] | undefined {
  const moves = movesMap.get(pokemonId);
  return moves !== undefined && moves.length > 0 ? moves : undefined;
}
