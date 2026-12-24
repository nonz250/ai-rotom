import {
  createBuild,
  getCatalog,
  isAbilityId,
  isItemId,
  isMoveId,
  isNatureId,
  isPokemonId,
  isTerrainId,
  isWeatherId,
  pokemon,
} from "@nonz250/pokemon-damage-calculator";
import type {
  BattlePokemon,
  Build,
  CalculateDamageInput,
  CatalogKind,
  MoveId,
  PokemonId,
  Ranks,
  StatPoints,
  StatusCondition,
  TerrainId,
  WeatherId,
} from "@nonz250/pokemon-damage-calculator";
import { calculateStatValue, MIN_CURRENT_HP, UserFacingError } from "@ai-rotom/shared";
import type { ConditionsInput, NameResolver, PokemonInput } from "@ai-rotom/shared";
import {
  abilityNameResolver,
  itemNameResolver,
  moveNameResolver,
  natureNameResolver,
  pokemonNameResolver,
} from "../name-resolvers.js";
import { championsConditions, pokemonById, toDataId, type BaseStats } from "../data-store.js";

const DEFAULT_NATURE = "Serious";
const NO_STAT_POINT = 0;
const NO_RANK_CHANGE = 0;

interface CatalogIndex {
  byJapanese: ReadonlyMap<string, string>;
  byEnglish: ReadonlyMap<string, string>;
}

function normalizeJapanese(name: string): string {
  return name.normalize("NFKC");
}

function normalizeEnglish(name: string): string {
  return name.toLowerCase();
}

const catalogIndexes = new Map<CatalogKind, CatalogIndex>();

function catalogIndex(kind: CatalogKind): CatalogIndex {
  const cached = catalogIndexes.get(kind);
  if (cached !== undefined) return cached;
  const entries = getCatalog(kind);
  const index: CatalogIndex = {
    byJapanese: new Map(entries.map((e) => [normalizeJapanese(e.name.ja), e.id])),
    byEnglish: new Map(
      entries.flatMap((e) => [
        [normalizeEnglish(e.name.en), e.id],
        [normalizeEnglish(e.id), e.id],
      ]),
    ),
  };
  catalogIndexes.set(kind, index);
  return index;
}

function findCatalogId(kind: CatalogKind, names: readonly (string | undefined)[]): string | undefined {
  const index = catalogIndex(kind);
  for (const name of names) {
    if (name === undefined) continue;
    const id =
      index.byJapanese.get(normalizeJapanese(name)) ??
      index.byEnglish.get(normalizeEnglish(name));
    if (id !== undefined) return id;
  }
  return undefined;
}

const MOVE_LABEL = "技";
const POKEMON_LABEL = "ポケモン";
const NATURE_LABEL = "性格";
const ABILITY_LABEL = "特性";
const ITEM_LABEL = "持ち物";

function unsupportedError(label: string, name: string): UserFacingError {
  const retryMessage = label === MOVE_LABEL ? "この技を除いて呼び出してください。" : "";
  return new UserFacingError(
    `${label}「${name}」は計算エンジンが未対応のため計算できません。${retryMessage}`,
  );
}

function resolveEnglishName(resolver: NameResolver, name: string, label: string): string {
  const englishName =
    resolver.toEnglish(name) ?? (resolver.hasEnglishName(name) ? name : undefined);
  if (englishName === undefined) {
    const suggestions = resolver.suggestSimilar(name);
    const suggestionMessage =
      suggestions.length > 0 ? ` もしかして: ${suggestions.join(", ")}` : "";
    throw new UserFacingError(`${label}「${name}」が見つかりません。${suggestionMessage}`);
  }
  return englishName;
}

/** ai-rotom のデータの英語名から、計算エンジンの ID を引く。計算エンジンが持たなければ undefined。 */
function findEngineId<T extends string>(
  resolver: NameResolver,
  kind: CatalogKind,
  isId: (value: string) => value is T,
  englishName: string,
  aliases: ReadonlyMap<string, string>,
): T | undefined {
  // 日本語名だけで引かないのは、データの日本語名に全角英数字が混ざり、計算エンジンの表記と合わないものがあるため。
  const id = findCatalogId(kind, [
    aliases.get(englishName),
    resolver.toJapanese(englishName),
    englishName,
  ]);
  return id !== undefined && isId(id) ? id : undefined;
}

/**
 * ai-rotom のデータで名前を英語名に解決してから、計算エンジンの ID を引く。
 * データにない名前は類似候補を添えて、計算エンジンが持たない名前は未対応として例外にする。
 */
function resolveName<T extends string>(
  resolver: NameResolver,
  kind: CatalogKind,
  isId: (value: string) => value is T,
  name: string,
  label: string,
  aliases: ReadonlyMap<string, string> = new Map(),
): { englishName: string; id: T } {
  const englishName = resolveEnglishName(resolver, name, label);
  const id = findEngineId(resolver, kind, isId, englishName, aliases);
  if (id === undefined) {
    throw unsupportedError(label, name);
  }
  return { englishName, id };
}

/** ポケモン名を ai-rotom のデータの英語名に解決する。計算エンジンが持つかは見ない。 */
export function resolvePokemonName(name: string): string {
  return resolveEnglishName(pokemonNameResolver, name, POKEMON_LABEL);
}

/** 技名を ai-rotom のデータの英語名に解決する。計算エンジンが持つかは見ない。 */
export function resolveMoveName(name: string): string {
  return resolveEnglishName(moveNameResolver, name, MOVE_LABEL);
}

export function resolveMove(name: string): { englishName: string; id: MoveId } {
  return resolveName(moveNameResolver, "move", isMoveId, name, MOVE_LABEL);
}

/**
 * 計算エンジンが見た目だけのフォルムを分けずに持つポケモン。種族値・タイプ・特性・重さが同じものだけを対応させる。
 * イッカネズミ(4ひきかぞく)は重さが違うので対応させない。
 */
const POKEMON_FORM_ALIASES: ReadonlyMap<string, string> = new Map([
  ["Mimikyu-Busted", "Mimikyu"],
  ["Polteageist-Antique", "Polteageist"],
  ["Sinistcha-Masterpiece", "Sinistcha"],
  ["Vivillon-Fancy", "Vivillon"],
  ["Vivillon-Pokeball", "Vivillon"],
  ["Pyroar", "Pyroar-Male"],
  ["Tatsugiri-Curly-Mega", "Mega-Tatsugiri"],
  ["Tatsugiri-Droopy-Mega", "Mega-Tatsugiri"],
  ["Tatsugiri-Stretchy-Mega", "Mega-Tatsugiri"],
]);

/** 見た目だけのフォルムは、対応するフォルムの ID になる。 */
export function findEnginePokemonId(englishName: string): PokemonId | undefined {
  return findEngineId(
    pokemonNameResolver,
    "pokemon",
    isPokemonId,
    englishName,
    POKEMON_FORM_ALIASES,
  );
}

/** ai-rotom のデータのポケモンを計算エンジンが持つか。見た目だけのフォルムは対応するフォルムで見る。 */
export function hasEnginePokemon(englishName: string): boolean {
  return findEnginePokemonId(englishName) !== undefined;
}

/** 計算エンジンはばれたすがたを分けず、ばけのかわが剥がれた状態として持つ。 */
const DISGUISE_BROKEN_FORM = "Mimikyu-Busted";

const STATUS_ALIASES: ReadonlyMap<string, StatusCondition> = new Map([
  ["brn", "burn"],
  ["psn", "poison"],
  ["tox", "badly-poisoned"],
  ["par", "paralysis"],
  ["slp", "sleep"],
  ["frz", "freeze"],
  ["burn", "burn"],
  ["poison", "poison"],
  ["badly-poisoned", "badly-poisoned"],
  ["paralysis", "paralysis"],
  ["sleep", "sleep"],
  ["freeze", "freeze"],
  ["やけど", "burn"],
  ["どく", "poison"],
  ["もうどく", "badly-poisoned"],
  ["まひ", "paralysis"],
  ["ねむり", "sleep"],
  ["こおり", "freeze"],
]);

function resolveStatus(status: string | undefined): StatusCondition | undefined {
  if (status === undefined || status === "") return undefined;
  const resolved = STATUS_ALIASES.get(status.toLowerCase());
  if (resolved === undefined) {
    throw new UserFacingError(
      `状態異常「${status}」が見つかりません。brn, psn, tox, par, slp, frz のどれかで指定してください。`,
    );
  }
  return resolved;
}

function assertCurrentHpInRange(input: PokemonInput, maxHp: number): void {
  if (
    input.currentHp !== undefined &&
    (input.currentHp < MIN_CURRENT_HP || input.currentHp > maxHp)
  ) {
    throw new UserFacingError(
      `${input.name} の残り HP (currentHp) は ${MIN_CURRENT_HP} 以上 ${maxHp} 以下の整数で指定してください。`,
    );
  }
}

/**
 * ポケモンの入力の名前・状態異常・残り HP を、ai-rotom のデータだけで確かめる。計算エンジンが持つかは見ない。
 */
export function assertValidPokemonInput(input: PokemonInput): void {
  const englishName = resolveEnglishName(pokemonNameResolver, input.name, POKEMON_LABEL);
  resolveEnglishName(natureNameResolver, input.nature ?? DEFAULT_NATURE, NATURE_LABEL);
  if (input.ability !== undefined) {
    resolveEnglishName(abilityNameResolver, input.ability, ABILITY_LABEL);
  }
  if (input.item !== undefined) {
    resolveEnglishName(itemNameResolver, input.item, ITEM_LABEL);
  }
  resolveStatus(input.status);
  const entry = pokemonById.get(toDataId(englishName));
  if (entry !== undefined) {
    const maxHp = calculateStatValue("hp", entry.baseStats.hp, input.evs?.hp ?? NO_STAT_POINT, null, null);
    assertCurrentHpInRange(input, maxHp);
  }
}

function toStatPoints(evs: PokemonInput["evs"]): StatPoints {
  return {
    h: evs?.hp ?? NO_STAT_POINT,
    a: evs?.atk ?? NO_STAT_POINT,
    b: evs?.def ?? NO_STAT_POINT,
    c: evs?.spa ?? NO_STAT_POINT,
    d: evs?.spd ?? NO_STAT_POINT,
    s: evs?.spe ?? NO_STAT_POINT,
  };
}

function toRanks(boosts: PokemonInput["boosts"]): Ranks {
  return {
    a: boosts?.atk ?? NO_RANK_CHANGE,
    b: boosts?.def ?? NO_RANK_CHANGE,
    c: boosts?.spa ?? NO_RANK_CHANGE,
    d: boosts?.spd ?? NO_RANK_CHANGE,
    s: boosts?.spe ?? NO_RANK_CHANGE,
  };
}

export interface ResolvedPokemon {
  /** ai-rotom のデータでの英語名。 */
  englishName: string;
  /** ai-rotom のデータでの性格の英語名。 */
  natureEnglishName: string;
  build: Build;
  pokemon: BattlePokemon;
  isDisguiseBroken: boolean;
}

export function resolvePokemon(input: PokemonInput): ResolvedPokemon {
  const species = resolveName(
    pokemonNameResolver,
    "pokemon",
    isPokemonId,
    input.name,
    POKEMON_LABEL,
    POKEMON_FORM_ALIASES,
  );
  const nature = resolveName(
    natureNameResolver,
    "nature",
    isNatureId,
    input.nature ?? DEFAULT_NATURE,
    NATURE_LABEL,
  );
  const ability =
    input.ability === undefined
      ? undefined
      : resolveName(abilityNameResolver, "ability", isAbilityId, input.ability, ABILITY_LABEL);
  const item =
    input.item === undefined
      ? undefined
      : resolveName(itemNameResolver, "item", isItemId, input.item, ITEM_LABEL);

  const build = createBuild({
    pokemonId: species.id,
    sp: toStatPoints(input.evs),
    natureId: nature.id,
    abilityId: ability?.id,
    itemId: item?.id,
  });
  const real = pokemon(build);
  if (real === undefined) {
    throw unsupportedError(POKEMON_LABEL, input.name);
  }
  assertCurrentHpInRange(input, real.realStats.h);

  return {
    englishName: species.englishName,
    natureEnglishName: nature.englishName,
    build,
    pokemon: {
      ...real,
      currentHp: input.currentHp,
      status: resolveStatus(input.status),
      ranks: toRanks(input.boosts),
      slowStartEnded: input.slowStartEnded,
    },
    isDisguiseBroken: species.englishName === DISGUISE_BROKEN_FORM,
  };
}

/** 計算エンジンの実数値を、ai-rotom のデータと同じステータス名で返す。 */
export function realStatsOf(resolved: ResolvedPokemon): BaseStats {
  const { h, a, b, c, d, s } = resolved.pokemon.realStats;
  return { hp: h, atk: a, def: b, spa: c, spd: d, spe: s };
}

/** conditions の説明に並べている天候の名前のうち、計算エンジンの英語名と違うもの。 */
const WEATHER_ALIASES: ReadonlyMap<string, string> = new Map([
  ["sun", "Sunny"],
  ["sand", "Sandstorm"],
]);

/**
 * ai-rotom のデータの天候の日本語名から英語名を引く。get_condition_info が返す名前には、
 * 計算エンジンの日本語名と違うものがある。はれ は計算エンジンでは にほんばれ になる。
 */
const WEATHER_ENGLISH_BY_JAPANESE: ReadonlyMap<string, string> = new Map(
  championsConditions.weather.map((entry) => [normalizeJapanese(entry.nameJa), entry.name]),
);

function resolveWeather(weather: string | undefined): WeatherId | undefined {
  if (weather === undefined || weather === "") return undefined;
  const englishName = WEATHER_ENGLISH_BY_JAPANESE.get(normalizeJapanese(weather)) ?? weather;
  const id = findCatalogId("weather", [
    WEATHER_ALIASES.get(normalizeEnglish(englishName)),
    englishName,
  ]);
  if (id === undefined || !isWeatherId(id)) {
    throw new UserFacingError(
      `天候「${weather}」は計算できません。Sun, Rain, Sand, Snow か、はれ, あめ, すなあらし, ゆき のどれかで指定してください。`,
    );
  }
  return id;
}

const TERRAIN_SUFFIX = " Terrain";

function resolveTerrain(terrain: string | undefined): TerrainId | undefined {
  if (terrain === undefined || terrain === "") return undefined;
  const id = findCatalogId("terrain", [terrain, `${terrain}${TERRAIN_SUFFIX}`]);
  if (id === undefined || !isTerrainId(id)) {
    throw new UserFacingError(
      `フィールド「${terrain}」は計算できません。Electric, Grassy, Misty, Psychic のどれかで指定してください。`,
    );
  }
  return id;
}

export function resolveConditions(
  conditions: ConditionsInput | undefined,
): Omit<CalculateDamageInput, "moveId" | "attacker" | "defender"> {
  return {
    weatherId: resolveWeather(conditions?.weather),
    terrainId: resolveTerrain(conditions?.terrain),
    battleFormat: conditions?.battleFormat ?? "singles",
    screens: {
      isReflect: conditions?.isReflect ?? false,
      isLightScreen: conditions?.isLightScreen ?? false,
      isAuroraVeil: conditions?.isAuroraVeil ?? false,
    },
    isCritical: conditions?.isCriticalHit ?? false,
    // 計算機は residualDamage を渡したときだけ天候や持ち物などの増減も確定数に入れるので、含めないときは項目ごと渡さない。
    ...(conditions?.includeResidualDamage === true ? { residualDamage: {} } : {}),
  };
}
