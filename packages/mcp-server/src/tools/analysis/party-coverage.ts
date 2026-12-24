import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getLearnset, TYPELESS } from "@nonz250/pokemon-damage-calculator";
import type { PokemonId, TypeId } from "@nonz250/pokemon-damage-calculator";
import {
  MAX_PARTY_MEMBERS,
  MIN_PARTY_MEMBERS,
  movesByPokemonSchema,
  pokemonSchema,
  type PokemonInput,
} from "@ai-rotom/shared";
import {
  championsPokemon,
  championsTypes,
  getMoveEntry,
  getPokemonEntry,
  getTypeEntry,
  megaPokemonIds,
  type MoveCategory,
  type MoveEntry,
  type PokemonEntry,
} from "../../data-store.js";
import {
  assumedAbility,
  toAbilityRef,
  unadjustedAbilityNotices,
} from "../../calc/assumed-ability.js";
import type { AbilityRef } from "../../calc/assumed-ability.js";
import {
  createOffensiveMatchups,
  multiplierAgainst,
  OFFENSIVE_MATCHUPS_DESCRIPTION,
} from "../../calc/offensive-matchups.js";
import type { OffensiveMatchups } from "../../calc/offensive-matchups.js";
import { resolveMoveId, resolvePokemonId } from "../../name-resolvers.js";
import { toErrorResponse, withNotices } from "../../tool-response-hint.js";
import { partyCoverageNotices } from "../../calc/coverage-notices.js";

/** 複合タイプを構成するタイプ数 */
const DUAL_TYPE_COUNT = 2;

/** 複合タイプ集合キーのセパレータ（タイプ名に現れない文字） */
const DUAL_TYPE_KEY_SEPARATOR = "/";

/** `dualTypeCoverage` の `examplePokemon` に収める最大件数 */
const MAX_EXAMPLE_POKEMON = 3;

/** 日本語名で、ポケモンの名前とフォルムの名前を区切る文字 */
const FORM_NAME_OPENING = "(";

/**
 * 抜群ラインのしきい値。
 * この値「ちょうど」までは uncovered 扱い、「これを超える」と covered 扱い。
 * 具体的には maxMultiplier <= 1 なら uncovered（等倍以下）、maxMultiplier > 1 なら covered（2倍以上）。
 */
export const EFFECTIVE_THRESHOLD = 1;

/** ステータス技（攻撃タイプから除外するため） */
const STATUS_CATEGORY: MoveCategory = "Status";

/** 特性を省いたことの注意書きで、特性の補正を入れていない結果を指す呼び名 */
const COVERAGE_LABEL = "攻撃範囲";

const TOOL_NAME = "analyze_party_coverage";
const TOOL_DESCRIPTION =
  "パーティの攻撃カバレッジを分析する。各防御タイプ（18種）に対して、パーティのどの技が最も効果的かを算出し、抜群を取れないタイプを洗い出す。"
  + " `uncoveredTypes` は『抜群（>1 倍）を取れる技が 1 つも無い防御タイプ』を列挙する（等倍 1 倍も含む）。抜群倍率の内訳は `coverage[].maxMultiplier` を参照。"
  + " 実在する複合タイプ（データ内に 1 匹以上存在する 2 タイプ組合せ）に対するカバレッジは `dualTypeCoverage` を参照。抜群を取れない複合タイプ数は `dualTypeUncoveredCount`。"
  + ` ${OFFENSIVE_MATCHUPS_DESCRIPTION}`
  + "判定に使った特性を members の ability に返す。"
  + "ability を省略すると、特性が 1 つしかないポケモンはその特性で判定する。"
  + "特性が 2 つ以上あるポケモンは特性の補正を入れずに判定し、members の ability を null にして注意書きで知らせる。"
  + " 覚える技のデータがないポケモンの技を指定しないと、そのポケモンを攻撃範囲に含めず、注意書きで知らせる。"
  + " ポケモンチャンピオンズ対応。";

const inputSchema = {
  myParty: z
    .array(pokemonSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe("自分のパーティ（moves 未指定時は learnset 内の全攻撃技を候補にする）"),
  moves: movesByPokemonSchema
    .optional()
    .describe(
      "ポケモン名（日本語 or 英語）をキーに技名配列を値とする map。"
      + "省略時は learnset から全攻撃技を候補にする。",
    ),
};

interface AttackingTypeEntry {
  type: string;
  nameJa: string;
}

interface BestAttackerEntry {
  pokemon: string;
  move: string;
  multiplier: number;
  /**
   * 特性や使用者の姿で技のタイプが変わった場合の実効タイプ。
   * 元タイプと同じ場合は省略する（例: Pixilate + Hyper Beam → "Fairy"）。
   */
  effectiveType?: string;
}

interface CoverageEntry {
  defenderType: string;
  defenderTypeJa: string;
  /**
   * パーティ内の全攻撃技がこの防御タイプに与える最大倍率。
   * 0 (無効) / 0.25 / 0.5 / 1 (等倍) / 2 / 4 のいずれか。
   */
  maxMultiplier: number;
  bestAttackers: BestAttackerEntry[];
}

/**
 * 実在する複合タイプ（データ内に 1 匹以上存在する 2 タイプ組合せ）に対する
 * パーティのカバレッジエントリ。
 */
interface DualTypeCoverageEntry {
  /** 防御側の複合タイプ（英名、英名辞書順でソート済み） */
  defenderTypes: [string, string];
  /** 防御側の複合タイプ（日本語名、`defenderTypes` と同じ順序） */
  defenderTypesJa: [string, string];
  /**
   * パーティ内の全攻撃技がこの複合タイプに与える最大倍率。
   * 0 (無効) / 0.25 / 0.5 / 1 (等倍) / 2 / 4 のいずれか。
   */
  maxMultiplier: number;
  bestAttackers: BestAttackerEntry[];
  /**
   * この複合タイプを持つ代表的なポケモン名（日本語名優先、上位 `MAX_EXAMPLE_POKEMON` 件）。
   * AI が「このタイプ組合せ = あのポケモン」と結び付けるための補助情報。
   */
  examplePokemon: string[];
}

interface CoverageMemberSummary {
  name: string;
  nameJa: string;
  /** 判定に使った特性。特性の補正を入れていなければ null */
  ability: AbilityRef | null;
}

export interface PartyCoverageOutput {
  /** 渡した順のメンバー */
  members: CoverageMemberSummary[];
  attackingTypes: AttackingTypeEntry[];
  coverage: CoverageEntry[];
  /**
   * パーティ内の誰も抜群（>1 倍）を取れない防御タイプ一覧。
   * `coverage[].maxMultiplier <= 1` (無効・半減・等倍) となるタイプが該当する。
   */
  uncoveredTypes: AttackingTypeEntry[];
  /**
   * 実在する複合タイプに対するカバレッジ。
   * `maxMultiplier` 昇順（抜群を取れないものが先頭）で安定ソート済み。
   */
  dualTypeCoverage: DualTypeCoverageEntry[];
  /**
   * 抜群を取れない複合タイプ数。
   * `dualTypeCoverage[].maxMultiplier <= EFFECTIVE_THRESHOLD` の件数と一致する。
   */
  dualTypeUncoveredCount: number;
}

/**
 * 1 メンバー分の攻撃技を取得する。
 * moves 指定があればそれを使い、未指定時は覚える技から変化技を除いて全て拾う。
 */
function resolveAttackingMoves(
  pokemonId: PokemonId,
  explicitMoves: readonly string[] | undefined,
): MoveEntry[] {
  // 知らない技を黙って外すと、技の指定が 0 件になり、すべてのタイプに抜群を取れないと誤って返す。
  const moveIds =
    explicitMoves?.map((name) => resolveMoveId(name)) ?? getLearnset(pokemonId) ?? [];
  return moveIds.map(getMoveEntry).filter((move) => move.category !== STATUS_CATEGORY);
}

/**
 * moves マップのキー（日本語 or 英語ポケモン名）をポケモンの ID にそろえる。
 */
function normalizeMovesMap(
  moves: Record<string, string[]> | undefined,
): Map<PokemonId, string[]> {
  const result = new Map<PokemonId, string[]>();
  if (moves === undefined) {
    return result;
  }
  for (const [pokemonName, moveList] of Object.entries(moves)) {
    result.set(resolvePokemonId(pokemonName), moveList);
  }
  return result;
}

function moveRepeatedFormsToEnd(pokemon: readonly PokemonEntry[]): PokemonEntry[] {
  const seenNames = new Set<string>();
  const firstForms: PokemonEntry[] = [];
  const repeatedForms: PokemonEntry[] = [];
  for (const entry of pokemon) {
    const [nameWithoutForm] = entry.nameJa.split(FORM_NAME_OPENING);
    (seenNames.has(nameWithoutForm) ? repeatedForms : firstForms).push(entry);
    seenNames.add(nameWithoutForm);
  }
  return [...firstForms, ...repeatedForms];
}

/**
 * 実在する複合タイプ（データ内に 1 匹以上存在するタイプ組合せ）の集合を構築する。
 * 対称性解消のため、キーは英名辞書順の 2 タイプを `/` で連結した文字列とする。
 *
 * `examplePokemon` 用の代表ポケモンも同時に収集する:
 * - メガシンカ後の姿は後置する（メガシンカ前と並べて代表を 2 件使わないため）
 * - 同じポケモンのフォルム違いの 2 匹目からは、別のポケモンを代表から漏らさないように、さらに後ろに置く
 * - 同一優先度内では英名の辞書順で安定化
 * - 先頭 `MAX_EXAMPLE_POKEMON` 件を採用
 */
function buildRealDualTypeMap(
  pokemon: readonly PokemonEntry[],
): Map<string, { types: [TypeId, TypeId]; examplePokemon: string[] }> {
  const accumulator = new Map<string, { types: [TypeId, TypeId]; entries: PokemonEntry[] }>();

  for (const entry of pokemon) {
    if (entry.types.length !== DUAL_TYPE_COUNT) {
      continue;
    }
    const sortedTypes = [...entry.types].sort((a, b) => a.localeCompare(b)) as [TypeId, TypeId];
    const key = `${sortedTypes[0]}${DUAL_TYPE_KEY_SEPARATOR}${sortedTypes[1]}`;

    const existing = accumulator.get(key);
    if (existing === undefined) {
      accumulator.set(key, { types: sortedTypes, entries: [entry] });
    } else {
      existing.entries.push(entry);
    }
  }

  const result = new Map<string, { types: [TypeId, TypeId]; examplePokemon: string[] }>();
  for (const [key, { types, entries }] of accumulator) {
    const sorted = [...entries].sort((a, b) => {
      const aIsMega = megaPokemonIds.has(a.id);
      if (aIsMega !== megaPokemonIds.has(b.id)) {
        return aIsMega ? 1 : -1;
      }
      return a.name.localeCompare(b.name);
    });
    const examplePokemon = moveRepeatedFormsToEnd(sorted)
      .slice(0, MAX_EXAMPLE_POKEMON)
      .map((entry) => entry.nameJa);
    result.set(key, { types, examplePokemon });
  }
  return result;
}

export interface AnalyzePartyCoverageInput {
  myParty: PokemonInput[];
  moves?: Record<string, string[]>;
}

interface AttackingMove {
  move: MoveEntry;
  matchups: OffensiveMatchups;
}

export interface CoverageMember {
  entry: PokemonEntry;
  ability: AbilityRef | null;
  attackingMoves: AttackingMove[];
}

/**
 * 候補の attacker で `bestAttackers` を更新する共通ロジック。
 *
 * - `candidate.multiplier > currentMax` の場合は bestAttackers をクリアして入れ替え、新しい max を返す
 * - タイの場合は同一ポケモンが未登録であれば追加する（multiplier > 0 のときのみ、0 倍無効は列挙しない）
 * - それ以外は現状維持
 *
 * bestAttackers は in-place で更新する。maxMultiplier は戻り値として返す。
 */
function updateBestAttackers(
  currentMax: number,
  bestAttackers: BestAttackerEntry[],
  candidate: BestAttackerEntry,
): number {
  if (candidate.multiplier > currentMax) {
    bestAttackers.length = 0;
    bestAttackers.push(candidate);
    return candidate.multiplier;
  }
  if (candidate.multiplier === currentMax && candidate.multiplier > 0) {
    const alreadyHasSamePokemon = bestAttackers.some(
      (ba) => ba.pokemon === candidate.pokemon,
    );
    if (!alreadyHasSamePokemon) {
      bestAttackers.push(candidate);
    }
  }
  return currentMax;
}

/**
 * メンバーごとに、攻撃範囲を調べる技と倍率を決める。
 * @param offensiveMatchups 2 つのパーティを比べるときは、同じものを渡して倍率を使い回す
 */
export function resolveCoverageMembers(
  { myParty, moves }: AnalyzePartyCoverageInput,
  offensiveMatchups = createOffensiveMatchups(),
): CoverageMember[] {
  const movesMap = normalizeMovesMap(moves);
  return myParty.map((member) => {
    const entry = getPokemonEntry(resolvePokemonId(member.name));
    const abilityId = assumedAbility(entry.id, member.ability);
    const attackingMoves = resolveAttackingMoves(entry.id, movesMap.get(entry.id));
    const matchups = offensiveMatchups(entry.id, abilityId, attackingMoves.map(({ id }) => id));
    return {
      entry,
      ability: toAbilityRef(abilityId),
      attackingMoves: attackingMoves.map((move, index) => ({ move, matchups: matchups[index] })),
    };
  });
}

function bestAttackersAgainst(
  members: readonly CoverageMember[],
  defenderTypes: readonly TypeId[],
): Pick<CoverageEntry, "maxMultiplier" | "bestAttackers"> {
  let maxMultiplier = 0;
  const bestAttackers: BestAttackerEntry[] = [];
  for (const { entry, attackingMoves } of members) {
    for (const { move, matchups } of attackingMoves) {
      const attacker: BestAttackerEntry = {
        pokemon: entry.name,
        move: move.name,
        multiplier: multiplierAgainst(matchups, defenderTypes),
      };
      if (matchups.moveType !== move.type) {
        attacker.effectiveType = matchups.moveType;
      }
      maxMultiplier = updateBestAttackers(maxMultiplier, bestAttackers, attacker);
    }
  }
  return { maxMultiplier, bestAttackers };
}

export function singleTypeCoverage(members: readonly CoverageMember[]): CoverageEntry[] {
  return championsTypes.map(({ id, name, nameJa }) => ({
    defenderType: name,
    defenderTypeJa: nameJa,
    ...bestAttackersAgainst(members, [id]),
  }));
}

function collectAttackingTypes(members: readonly CoverageMember[]): AttackingTypeEntry[] {
  const types = new Set<TypeId>();
  for (const { attackingMoves } of members) {
    for (const { matchups } of attackingMoves) {
      // わるあがきはタイプを持たないので、攻撃のタイプに数えない。
      if (matchups.moveType !== TYPELESS) {
        types.add(matchups.moveType);
      }
    }
  }
  return [...types]
    .map((type) => ({ type, nameJa: getTypeEntry(type).nameJa }))
    .sort((a, b) => a.type.localeCompare(b.type));
}

/**
 * パーティの攻撃カバレッジを計算する純関数。
 * MCP tool handler からも直接テストからも呼び出せる。
 */
export function analyzePartyCoverage(
  args: AnalyzePartyCoverageInput,
): PartyCoverageOutput {
  const members = resolveCoverageMembers(args);
  const coverage = singleTypeCoverage(members);
  const uncoveredTypes = coverage
    .filter(({ maxMultiplier }) => maxMultiplier <= EFFECTIVE_THRESHOLD)
    .map(({ defenderType, defenderTypeJa }) => ({ type: defenderType, nameJa: defenderTypeJa }));

  const dualTypeMap = buildRealDualTypeMap(championsPokemon);
  const dualTypeCoverage: DualTypeCoverageEntry[] = [];
  let dualTypeUncoveredCount = 0;

  for (const { types, examplePokemon } of dualTypeMap.values()) {
    const { maxMultiplier, bestAttackers } = bestAttackersAgainst(members, types);

    dualTypeCoverage.push({
      defenderTypes: types,
      defenderTypesJa: [
        getTypeEntry(types[0]).nameJa,
        getTypeEntry(types[1]).nameJa,
      ],
      maxMultiplier,
      bestAttackers,
      examplePokemon,
    });

    if (maxMultiplier <= EFFECTIVE_THRESHOLD) {
      dualTypeUncoveredCount += 1;
    }
  }

  dualTypeCoverage.sort((a, b) => {
    if (a.maxMultiplier !== b.maxMultiplier) {
      return a.maxMultiplier - b.maxMultiplier;
    }
    if (a.defenderTypes[0] !== b.defenderTypes[0]) {
      return a.defenderTypes[0].localeCompare(b.defenderTypes[0]);
    }
    return a.defenderTypes[1].localeCompare(b.defenderTypes[1]);
  });

  return {
    members: members.map(({ entry: { name, nameJa }, ability }) => ({ name, nameJa, ability })),
    attackingTypes: collectAttackingTypes(members),
    coverage,
    uncoveredTypes,
    dualTypeCoverage,
    dualTypeUncoveredCount,
  };
}

export function registerPartyCoverageTool(server: McpServer): void {
  server.tool(TOOL_NAME, TOOL_DESCRIPTION, inputSchema, async (args) => {
    try {
      const output = analyzePartyCoverage(args);

      const membersWithoutAbility = output.members.filter(({ ability }) => ability === null);

      return withNotices(output, [
        ...unadjustedAbilityNotices(
          membersWithoutAbility.map(({ nameJa }) => nameJa),
          COVERAGE_LABEL,
        ),
        ...partyCoverageNotices(args),
      ]);
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
