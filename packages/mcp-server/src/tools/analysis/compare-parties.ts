import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  baseStatsTotal,
  collectPartyResistanceTypes,
  collectPartyWeaknessTypes,
  computeNumericStats,
  MAX_PARTY_MEMBERS,
  MAX_PARTY_NAME_LENGTH,
  MIN_PARTY_MEMBERS,
  coveragePokemonSchema,
  type NumericStats,
  type PokemonInput,
} from "@ai-rotom/shared";
import {
  championsTypes,
  getPokemonEntry,
  type PokemonEntry,
} from "../../data-store.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withNotices } from "../../tool-response-hint.js";
import { resolvePokemon } from "../../calc/damage-input.js";
import { resolvePokemonId } from "../../name-resolvers.js";
import { unadjustedAbilityNotices } from "../../calc/assumed-ability.js";
import type { AbilityRef } from "../../calc/assumed-ability.js";
import { preMegaAnalysisNotices } from "../../calc/damage-notices.js";
import {
  defensiveMatchups,
  describeDefensiveMatchups,
} from "../../calc/defensive-matchups.js";
import type { DefensiveMatchups } from "../../calc/defensive-matchups.js";
import { comparisonCoverageNotices } from "../../calc/coverage-notices.js";
import {
  createOffensiveMatchups,
  OFFENSIVE_MATCHUPS_DESCRIPTION,
} from "../../calc/offensive-matchups.js";
import {
  describeMoveSource,
  EFFECTIVE_THRESHOLD,
  resolveCoverageMembers,
  singleTypeCoverage,
  uncheckedMemberNames,
  type CoverageMember,
  type MoveSource,
} from "./party-coverage.js";

const NO_STAT_POINT = 0;

/** 特性を省いたことの注意書きで、特性の補正を入れていない結果を指す呼び名 */
const COMPARISON_LABEL = "弱点・耐性・カバレッジ";

const TOOL_NAME = "compare_parties";
const TOOL_DESCRIPTION =
  "2 つのパーティ (A / B) の統計差分を比較する。メンバー差分・タイプ分布・弱点/耐性/カバレッジ集合・素早さ分布・種族値合計の構造化データを 1 コールで返す。"
  + " パーティ改修案の比較や入れ替え検討に使用する。優劣判定は行わず、差分データのみを返す (解釈は AI 側の責務)。"
  + " カバレッジは、各メンバーの moves に指定した技だけで調べる。moves を省略するか空にすると、覚える攻撃技すべてで調べる。"
  + describeMoveSource("partyA.members と partyB.members の moveSource")
  + " 覚える技のデータがないポケモンの技を指定しないと、そのポケモンをカバレッジに含めず、どちらのパーティのポケモンかを注意書きで知らせる。"
  + ` ${describeDefensiveMatchups("partyA.members と partyB.members の ability")}`
  + OFFENSIVE_MATCHUPS_DESCRIPTION
  + "差分の resistances には無効のタイプも含める。"
  + " 素早さは性格と素早さの能力ポイントだけで出す実数値で、特性・持ち物・ランク補正は含めない。"
  + "ポケモンチャンピオンズ対応。";

const labelsSchema = z
  .object({
    partyA: z.string().max(MAX_PARTY_NAME_LENGTH).optional(),
    partyB: z.string().max(MAX_PARTY_NAME_LENGTH).optional(),
  })
  .optional()
  .describe("表示用ラベル (例: { partyA: '現行', partyB: '改修案' })");

const inputSchema = toolInput({
  partyA: z
    .array(coveragePokemonSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe("比較対象のパーティ A"),
  partyB: z
    .array(coveragePokemonSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe("比較対象のパーティ B"),
  labels: labelsSchema,
});

interface MemberRef {
  /** 英語名 (ポケモンデータの正規名) */
  name: string;
  nameJa: string;
  types: string[];
  baseStatsTotal: number;
}

interface PartyMemberSummary extends MemberRef {
  /** 弱点・耐性・カバレッジの判定に使った特性。特性の補正を入れていなければ null */
  ability: AbilityRef | null;
  moveSource: MoveSource;
}

interface PartySummary {
  label: string | null;
  members: PartyMemberSummary[];
  baseStatsTotal: number;
  speedStats: NumericStats;
}

interface TypeCountDiff {
  type: string;
  nameJa: string;
  countA: number;
  countB: number;
  /** B - A の差分 (正: B が多い / 負: A が多い) */
  diff: number;
}

interface SymmetricSetDiff {
  partyAOnly: string[];
  partyBOnly: string[];
  both: string[];
}

interface CoverageDiff extends SymmetricSetDiff {
  neither: string[];
}

interface MemberDifferences {
  partyAOnly: MemberRef[];
  partyBOnly: MemberRef[];
  shared: MemberRef[];
}

export interface PartyComparisonOutput {
  partyA: PartySummary;
  partyB: PartySummary;
  differences: {
    memberDifferences: MemberDifferences;
    typeDistribution: {
      changes: TypeCountDiff[];
    };
    weaknesses: SymmetricSetDiff;
    resistances: SymmetricSetDiff;
    coverage: CoverageDiff;
    speedDistribution: {
      partyA: NumericStats;
      partyB: NumericStats;
    };
    baseStatsTotal: {
      partyA: number;
      partyB: number;
      /** B - A の差分 (正: B の合計が大きい) */
      diff: number;
    };
  };
}

interface ResolvedMember {
  input: PokemonInput;
  entry: PokemonEntry;
  memberRef: MemberRef;
  matchups: DefensiveMatchups;
}

/**
 * 特性・持ち物・状態異常・ランク補正は、素早さに効くものも含めて渡さない。
 * 対戦中の補正を掛ける前の素早さを比べるためで、持ち物や状態異常を渡すと、比較に使わない入力の誤りでも比較全体がエラーになる。
 */
function calculateMemberSpeed(input: PokemonInput): number {
  return resolvePokemon({
    name: input.name,
    nature: input.nature,
    evs: { spe: input.evs?.spe ?? NO_STAT_POINT },
  }).pokemon.realStats.s;
}

function toMemberRef(entry: PokemonEntry): MemberRef {
  return {
    name: entry.name,
    nameJa: entry.nameJa,
    types: [...entry.types],
    baseStatsTotal: baseStatsTotal(entry.baseStats),
  };
}

function resolveMembers(party: readonly PokemonInput[]): ResolvedMember[] {
  return party.map((input) => {
    const entry = getPokemonEntry(resolvePokemonId(input.name));
    return {
      input,
      entry,
      memberRef: toMemberRef(entry),
      matchups: defensiveMatchups(entry.id, input.ability),
    };
  });
}

function partyBaseStatsTotal(members: readonly ResolvedMember[]): number {
  let total = 0;
  for (const m of members) {
    total += m.memberRef.baseStatsTotal;
  }
  return total;
}

function buildPartySummary(
  members: readonly ResolvedMember[],
  coverageMembers: readonly CoverageMember[],
  label: string | undefined,
): PartySummary {
  const speeds = members.map((m) => calculateMemberSpeed(m.input));
  return {
    label: label ?? null,
    members: members.map((m, index) => ({
      ...m.memberRef,
      ability: m.matchups.ability,
      moveSource: coverageMembers[index].moveSource,
    })),
    baseStatsTotal: partyBaseStatsTotal(members),
    speedStats: computeNumericStats(speeds),
  };
}

function computeMemberDifferences(
  membersA: readonly ResolvedMember[],
  membersB: readonly ResolvedMember[],
): MemberDifferences {
  const idsA = new Map<string, ResolvedMember>();
  for (const m of membersA) {
    idsA.set(m.entry.id, m);
  }
  const idsB = new Map<string, ResolvedMember>();
  for (const m of membersB) {
    idsB.set(m.entry.id, m);
  }

  const partyAOnly: MemberRef[] = [];
  const partyBOnly: MemberRef[] = [];
  const shared: MemberRef[] = [];

  for (const [id, member] of idsA) {
    if (idsB.has(id)) {
      shared.push(member.memberRef);
    } else {
      partyAOnly.push(member.memberRef);
    }
  }
  for (const [id, member] of idsB) {
    if (!idsA.has(id)) {
      partyBOnly.push(member.memberRef);
    }
  }

  return { partyAOnly, partyBOnly, shared };
}

function countTypes(members: readonly ResolvedMember[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const m of members) {
    for (const t of m.entry.types) {
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }
  return counts;
}

function computeTypeDistributionChanges(
  membersA: readonly ResolvedMember[],
  membersB: readonly ResolvedMember[],
): TypeCountDiff[] {
  const countsA = countTypes(membersA);
  const countsB = countTypes(membersB);
  const changes: TypeCountDiff[] = [];
  for (const t of championsTypes) {
    const countA = countsA.get(t.name) ?? 0;
    const countB = countsB.get(t.name) ?? 0;
    changes.push({
      type: t.name,
      nameJa: t.nameJa,
      countA,
      countB,
      diff: countB - countA,
    });
  }
  return changes;
}

function diffTypeSets(setA: Set<string>, setB: Set<string>): SymmetricSetDiff {
  const partyAOnly: string[] = [];
  const partyBOnly: string[] = [];
  const both: string[] = [];
  for (const type of setA) {
    if (setB.has(type)) {
      both.push(type);
    } else {
      partyAOnly.push(type);
    }
  }
  for (const type of setB) {
    if (!setA.has(type)) {
      partyBOnly.push(type);
    }
  }
  partyAOnly.sort();
  partyBOnly.sort();
  both.sort();
  return { partyAOnly, partyBOnly, both };
}

/**
 * パーティが抜群 (> 1 倍) を取れる防御タイプ集合。
 */
function collectCoveredDefenderTypes(
  members: readonly CoverageMember[],
): Set<string> {
  return new Set(
    singleTypeCoverage(members)
      .filter(({ maxMultiplier }) => maxMultiplier > EFFECTIVE_THRESHOLD)
      .map(({ defenderType }) => defenderType),
  );
}

function computeCoverageDiff(
  membersA: readonly CoverageMember[],
  membersB: readonly CoverageMember[],
): CoverageDiff {
  const coveredA = collectCoveredDefenderTypes(membersA);
  const coveredB = collectCoveredDefenderTypes(membersB);

  const symmetric = diffTypeSets(coveredA, coveredB);

  const neither: string[] = [];
  for (const t of championsTypes) {
    if (!coveredA.has(t.name) && !coveredB.has(t.name)) {
      neither.push(t.name);
    }
  }
  neither.sort();

  return { ...symmetric, neither };
}

/**
 * パーティ比較の純関数。MCP ツールハンドラとテストから共通で利用する。
 */
export function comparePartiesAnalysis(args: {
  partyA: PokemonInput[];
  partyB: PokemonInput[];
  labels?: { partyA?: string; partyB?: string };
}): PartyComparisonOutput {
  const membersA = resolveMembers(args.partyA);
  const membersB = resolveMembers(args.partyB);
  const offensiveMatchups = createOffensiveMatchups();
  const coverageMembersA = resolveCoverageMembers({ myParty: args.partyA }, offensiveMatchups);
  const coverageMembersB = resolveCoverageMembers({ myParty: args.partyB }, offensiveMatchups);

  const partyASummary = buildPartySummary(membersA, coverageMembersA, args.labels?.partyA);
  const partyBSummary = buildPartySummary(membersB, coverageMembersB, args.labels?.partyB);

  const matchupsA = membersA.map((m) => m.matchups);
  const matchupsB = membersB.map((m) => m.matchups);

  return {
    partyA: partyASummary,
    partyB: partyBSummary,
    differences: {
      memberDifferences: computeMemberDifferences(membersA, membersB),
      typeDistribution: {
        changes: computeTypeDistributionChanges(membersA, membersB),
      },
      weaknesses: diffTypeSets(
        collectPartyWeaknessTypes(matchupsA),
        collectPartyWeaknessTypes(matchupsB),
      ),
      resistances: diffTypeSets(
        collectPartyResistanceTypes(matchupsA),
        collectPartyResistanceTypes(matchupsB),
      ),
      coverage: computeCoverageDiff(coverageMembersA, coverageMembersB),
      speedDistribution: {
        partyA: partyASummary.speedStats,
        partyB: partyBSummary.speedStats,
      },
      baseStatsTotal: {
        partyA: partyASummary.baseStatsTotal,
        partyB: partyBSummary.baseStatsTotal,
        diff: partyBSummary.baseStatsTotal - partyASummary.baseStatsTotal,
      },
    },
  };
}

function membersWithoutAbility(
  key: "partyA" | "partyB",
  { members }: PartySummary,
): string[] {
  return members
    .filter(({ ability }) => ability === null)
    .map(({ nameJa }) => `${key} の${nameJa}`);
}

export function registerComparePartiesTool(server: McpServer): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      const output = comparePartiesAnalysis(args);
      return withNotices(output, [
        ...preMegaAnalysisNotices(args.partyA, "partyA"),
        ...preMegaAnalysisNotices(args.partyB, "partyB"),
        ...unadjustedAbilityNotices(
          [
            ...membersWithoutAbility("partyA", output.partyA),
            ...membersWithoutAbility("partyB", output.partyB),
          ],
          COMPARISON_LABEL,
        ),
        ...comparisonCoverageNotices("partyA", uncheckedMemberNames(output.partyA.members)),
        ...comparisonCoverageNotices("partyB", uncheckedMemberNames(output.partyB.members)),
      ]);
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
