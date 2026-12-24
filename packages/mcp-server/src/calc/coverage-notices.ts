import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import type { PokemonInput } from "@ai-rotom/shared";
import { getPokemonEntry } from "../data-store.js";
import { resolvePokemonId } from "../name-resolvers.js";

function namesWithoutLearnset(party: readonly PokemonInput[]): string[] {
  return party
    .map(({ name }) => resolvePokemonId(name))
    .filter((id) => getLearnset(id) === undefined)
    .map((id) => getPokemonEntry(id).nameJa);
}

function withoutSpecifiedMoves(party: readonly PokemonInput[]): PokemonInput[] {
  return party.filter(({ moves = [] }) => moves.length === 0);
}

/**
 * 候補の技が決まらず、ダメージを計算していないことを知らせる。
 * @param field ポケモンを渡した引数の名前。同じポケモンが攻撃側と防御側にいても、どちらのことか分かるようにする。
 */
export function uncalculatedDamageNotices(field: string, attackers: readonly PokemonInput[]): string[] {
  return namesWithoutLearnset(withoutSpecifiedMoves(attackers)).map(
    (nameJa) =>
      `${field} の${nameJa}は覚える技のデータがないため、${nameJa}が与えるダメージを計算していません。`
      + "ダメージを与えられないという意味ではありません。moves に技を指定すると計算できます。",
  );
}

/** @param field ポケモンを渡した引数の名前 */
export function priorityMovesNotices(field: string, party: readonly PokemonInput[]): string[] {
  return namesWithoutLearnset(withoutSpecifiedMoves(party)).map(
    (nameJa) =>
      `${field} の${nameJa}は覚える技のデータがないため、先制技の一覧を空にしています。先制技を覚えないという意味ではありません。`,
  );
}

export function learnableMovesNotices(name: string): string[] {
  return namesWithoutLearnset([{ name }]).map(
    (nameJa) =>
      `${nameJa}は覚える技のデータがないため、learnableMoves を 0 件にしています。技を覚えないという意味ではありません。`,
  );
}

export function partyCoverageNotices({
  myParty,
  moves = {},
}: {
  myParty: readonly PokemonInput[];
  moves?: Record<string, string[]>;
}): string[] {
  const idsWithMoves = new Set(Object.keys(moves).map((name) => resolvePokemonId(name)));
  const membersWithoutMoves = myParty.filter(({ name }) => !idsWithMoves.has(resolvePokemonId(name)));
  return namesWithoutLearnset(membersWithoutMoves).map(
    (nameJa) =>
      `${nameJa}は覚える技のデータがないため、攻撃範囲に含めていません。技を覚えないという意味ではありません。`
      + `moves に${nameJa}の技を指定すると、攻撃範囲に含められます。`,
  );
}

export function comparisonCoverageNotices(
  parties: Record<"partyA" | "partyB", readonly PokemonInput[]>,
): string[] {
  return (["partyA", "partyB"] as const).flatMap((key) =>
    namesWithoutLearnset(parties[key]).map(
      (nameJa) =>
        `${key} の${nameJa}は覚える技のデータがないため、カバレッジに含めていません。技を覚えないという意味ではありません。`
        + `analyze_party_coverage に ${key} のパーティを渡し、moves に${nameJa}の技を指定すると、技を含めた攻撃範囲を調べられます。`,
    ),
  );
}
