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
