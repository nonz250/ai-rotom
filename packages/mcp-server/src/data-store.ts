import {
  createBuild,
  getCatalog,
  getMega,
  getMoves,
  getNatureModifiers,
  getPokemonAbilities,
  isAbilityId,
  isItemId,
  isMoveId,
  isNatureId,
  isPokemonId,
  isTypeId,
  pokemon,
} from "@nonz250/pokemon-damage-calculator";
import type {
  AbilityId,
  CatalogKind,
  ItemId,
  Mega,
  Move,
  MoveId,
  MoveTypeId,
  NatureId,
  PokemonId,
  StatsValues,
  TypeId,
} from "@nonz250/pokemon-damage-calculator";
import {
  calculateBaseStat,
  NATURE_MINUS_MULTIPLIER,
  NATURE_PLUS_MULTIPLIER,
} from "@ai-rotom/shared";
import type { BaseStats, StatId } from "@ai-rotom/shared";

export type { BaseStats } from "@ai-rotom/shared";

export type MoveCategory = "Physical" | "Special" | "Status";

/** 名前は計算エンジンの表記のまま持つ。 */
export interface NamedEntry<Id extends string> {
  id: Id;
  name: string;
  nameJa: string;
}

export type AbilityEntry = NamedEntry<AbilityId>;
export type ItemEntry = NamedEntry<ItemId>;
export type TypeEntry = NamedEntry<TypeId>;

export interface PokemonEntry extends NamedEntry<PokemonId> {
  types: readonly TypeId[];
  baseStats: BaseStats;
  /** 特性の英語名。隠れ特性があれば最後に並ぶ。 */
  abilities: readonly string[];
  /** 特性の日本語名。abilities と同じ並び。 */
  abilitiesJa: readonly string[];
  weightkg: number;
}

export interface MoveEntry extends NamedEntry<MoveId> {
  type: MoveTypeId;
  category: MoveCategory;
  /** 威力。変化技は 0 */
  basePower: number;
  /** 命中率。必中技は true */
  accuracy: number | true;
  priority: number;
  /** 複数に当たる範囲。相手 1 体に当たる技と、範囲を持たない変化技は null */
  range: NonNullable<Move["range"]> | null;
  flags: readonly NonNullable<Move["flags"]>[number][];
}

export interface NatureEntry extends NamedEntry<NatureId> {
  /** 1.1 倍になる能力。無補正の性格は null */
  plus: StatId | null;
  /** 0.9 倍になる能力。無補正の性格は null */
  minus: StatId | null;
}

function namedEntries<Id extends string>(
  kind: CatalogKind,
  isId: (value: string) => value is Id,
): NamedEntry<Id>[] {
  return getCatalog(kind).map(({ id, name }) => {
    if (!isId(id)) {
      throw new Error(`Unknown ${kind} id: ${id}`);
    }
    return { id, name: name.en, nameJa: name.ja };
  });
}

function indexById<Entry extends { id: string }>(
  entries: readonly Entry[],
): (id: Entry["id"]) => Entry {
  const byId = new Map<string, Entry>(entries.map((entry) => [entry.id, entry]));
  return (id) => {
    const entry = byId.get(id);
    if (entry === undefined) {
      throw new Error(`Unknown id: ${id}`);
    }
    return entry;
  };
}

export const championsAbilities: readonly AbilityEntry[] = namedEntries("ability", isAbilityId);
export const championsItems: readonly ItemEntry[] = namedEntries("item", isItemId);
export const championsTypes: readonly TypeEntry[] = namedEntries("type", isTypeId);

export const getAbilityEntry = indexById(championsAbilities);
export const getItemEntry = indexById(championsItems);
export const getTypeEntry = indexById(championsTypes);

const NEUTRAL_NATURE_ID = "Serious" satisfies NatureId;
const NO_STAT_POINTS: StatsValues = { h: 0, a: 0, b: 0, c: 0, d: 0, s: 0 };
const HECTOGRAMS_PER_KILOGRAM = 10;

function toPokemonEntry(named: NamedEntry<PokemonId>): PokemonEntry {
  const real = pokemon(
    createBuild({ pokemonId: named.id, natureId: NEUTRAL_NATURE_ID, sp: NO_STAT_POINTS }),
  );
  if (real === undefined) {
    throw new Error(`Unknown pokemon id: ${named.id}`);
  }
  const { h, a, b, c, d, s } = real.realStats;
  const abilities = (getPokemonAbilities(named.id) ?? []).map(getAbilityEntry);
  return {
    ...named,
    types: real.types,
    baseStats: {
      hp: calculateBaseStat("hp", h),
      atk: calculateBaseStat("atk", a),
      def: calculateBaseStat("def", b),
      spa: calculateBaseStat("spa", c),
      spd: calculateBaseStat("spd", d),
      spe: calculateBaseStat("spe", s),
    },
    abilities: abilities.map((ability) => ability.name),
    abilitiesJa: abilities.map((ability) => ability.nameJa),
    weightkg: real.weightHg / HECTOGRAMS_PER_KILOGRAM,
  };
}

const MOVE_CATEGORIES: Readonly<Record<Move["category"], MoveCategory>> = {
  physical: "Physical",
  special: "Special",
  status: "Status",
};
const NORMAL_PRIORITY = 0;

function toMoveEntry(named: NamedEntry<MoveId>): MoveEntry {
  const move = getMoves(named.id);
  if (move === undefined) {
    throw new Error(`Unknown move id: ${named.id}`);
  }
  return {
    ...named,
    type: move.type,
    category: MOVE_CATEGORIES[move.category],
    basePower: move.power,
    accuracy: move.accuracy ?? true,
    priority: move.priority ?? NORMAL_PRIORITY,
    range: move.range ?? null,
    flags: move.flags ?? [],
  };
}

const NATURE_STATS = [
  ["a", "atk"],
  ["b", "def"],
  ["c", "spa"],
  ["d", "spd"],
  ["s", "spe"],
] as const;

function toNatureEntry(named: NamedEntry<NatureId>): NatureEntry {
  const modifiers = getNatureModifiers(named.id);
  const statWith = (multiplier: number): StatId | null =>
    NATURE_STATS.find(([key]) => modifiers?.[key] === multiplier)?.[1] ?? null;
  return {
    ...named,
    plus: statWith(NATURE_PLUS_MULTIPLIER),
    minus: statWith(NATURE_MINUS_MULTIPLIER),
  };
}

export const championsPokemon: readonly PokemonEntry[] = namedEntries(
  "pokemon",
  isPokemonId,
).map(toPokemonEntry);
export const championsMoves: readonly MoveEntry[] = namedEntries("move", isMoveId).map(toMoveEntry);
export const championsNatures: readonly NatureEntry[] = namedEntries("nature", isNatureId).map(
  toNatureEntry,
);

/** ID の一覧を文字列で受け取る shared の分析に渡す。 */
export const movesById: ReadonlyMap<string, MoveEntry> = new Map(
  championsMoves.map((move) => [move.id, move]),
);

export const getPokemonEntry = indexById(championsPokemon);
export const getMoveEntry = indexById(championsMoves);
export const getNatureEntry = indexById(championsNatures);

export const megaEvolutions: readonly Mega[] = championsItems.flatMap(
  (item) => getMega(item.id) ?? [],
);

export const megaPokemonIds: ReadonlySet<PokemonId> = new Set(
  megaEvolutions.map((mega) => mega.megaPokemonId),
);

export const megaStoneIdByPokemonId: ReadonlyMap<PokemonId, ItemId> = new Map(
  championsItems.flatMap(({ id }) =>
    (getMega(id) ?? []).map((mega) => [mega.megaPokemonId, id] as const),
  ),
);
