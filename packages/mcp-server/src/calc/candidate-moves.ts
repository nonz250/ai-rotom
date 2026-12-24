import { learnsetProvider, toDataId } from "../data-store.js";
import { resolveMoveName } from "../name-resolvers.js";

/**
 * ポケモンが使う候補技の ID 一覧を返す。
 * 技構成の指定があればその技、なければ習得技すべて。
 */
export function candidateMoveIds(
  resolvedName: string,
  moves: readonly string[] | undefined,
): string[] {
  if (moves !== undefined && moves.length > 0) {
    return [...new Set(moves.map((move) => toDataId(resolveMoveName(move))))];
  }
  return [...learnsetProvider.getMoveIds(resolvedName)];
}
