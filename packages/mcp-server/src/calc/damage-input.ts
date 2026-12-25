import {
  createBuild,
  getCatalog,
  isTerrainId,
  isWeatherId,
  pokemon,
} from "@nonz250/pokemon-damage-calculator";
import type {
  AbilityId,
  BattlePokemon,
  Build,
  CalculateDamageInput,
  PokemonId,
  Ranks,
  StatPoints,
  StatusCondition,
  TerrainId,
  WeatherId,
} from "@nonz250/pokemon-damage-calculator";
import { MIN_CURRENT_HP, normalizeName, UserFacingError } from "@ai-rotom/shared";
import type { ConditionsInput, PokemonInput } from "@ai-rotom/shared";
import {
  resolveAbilityId,
  resolveItemId,
  resolveNatureId,
  resolvePokemonReference,
} from "../name-resolvers.js";
import { getPokemonEntry, type BaseStats, type PokemonEntry } from "../data-store.js";

const DEFAULT_NATURE = "Serious";
const NO_STAT_POINT = 0;
const NO_RANK_CHANGE = 0;

const STANCE_CHANGE_ABILITY_ID: AbilityId = "Stance-Change";
const SHIELD_FORME_ID: PokemonId = "Aegislash-Shield-Forme";
const BLADE_FORME_ID: PokemonId = "Blade-Aegislash";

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
  entry: PokemonEntry;
  build: Build;
  pokemon: BattlePokemon;
  isDisguiseBroken: boolean;
}

export function resolvePokemon(input: PokemonInput): ResolvedPokemon {
  const { id: pokemonId, isDisguiseBroken } = resolvePokemonReference(input.name);
  const build = createBuild({
    pokemonId,
    sp: toStatPoints(input.evs),
    natureId: resolveNatureId(input.nature ?? DEFAULT_NATURE),
    abilityId: input.ability === undefined ? undefined : resolveAbilityId(input.ability),
    itemId: input.item === undefined ? undefined : resolveItemId(input.item),
  });
  const real = pokemon(build);
  if (real === undefined) {
    throw new Error(`Unknown pokemon id: ${pokemonId}`);
  }
  assertCurrentHpInRange(input, real.realStats.h);

  return {
    entry: getPokemonEntry(pokemonId),
    build,
    pokemon: {
      ...real,
      currentHp: input.currentHp,
      status: resolveStatus(input.status),
      ranks: toRanks(input.boosts),
      slowStartEnded: input.slowStartEnded,
    },
    isDisguiseBroken,
  };
}

export function attackingFormIdOf({ pokemonId, abilityId }: Build): PokemonId | undefined {
  return pokemonId === SHIELD_FORME_ID && abilityId === STANCE_CHANGE_ABILITY_ID
    ? BLADE_FORME_ID
    : undefined;
}

/** 実数値だけを差し替えないのは、ふくろだたきの威力を計算エンジンがポケモンの ID から決めるため。 */
export function attackingPokemonOf({ build, pokemon: battlePokemon }: ResolvedPokemon): BattlePokemon {
  const attackingFormId = attackingFormIdOf(build);
  if (attackingFormId === undefined) return battlePokemon;
  const real = pokemon({ ...build, pokemonId: attackingFormId });
  if (real === undefined) {
    throw new Error(`Unknown pokemon id: ${attackingFormId}`);
  }
  return { ...battlePokemon, ...real };
}

/** 計算エンジンの実数値を、ツールの出力のステータス名で返す。 */
export function realStatsOf(resolved: ResolvedPokemon): BaseStats {
  const { h, a, b, c, d, s } = resolved.pokemon.realStats;
  return { hp: h, atk: a, def: b, spa: c, spd: d, spe: s };
}

/** ID と英語名は、conditions の説明に並べた書き方に合わせて、大文字と小文字を区別しない。 */
function findFieldId(kind: "weather" | "terrain", name: string): string | undefined {
  const normalizedName = normalizeName(name).toLowerCase();
  return getCatalog(kind).find((entry) =>
    [entry.name.ja, entry.name.en, entry.id].some(
      (candidate) => candidate.toLowerCase() === normalizedName,
    ),
  )?.id;
}

/** ツールで受け付ける天候の名前のうち、計算エンジンの名前と違うもの。 */
const WEATHER_ALIASES: ReadonlyMap<string, WeatherId> = new Map<string, WeatherId>([
  ["sun", "Sunny"],
  ["sand", "Sandstorm"],
  ["はれ", "Sunny"],
]);

function resolveWeather(weather: string | undefined): WeatherId | undefined {
  if (weather === undefined || weather === "") return undefined;
  const id =
    WEATHER_ALIASES.get(normalizeName(weather).toLowerCase()) ?? findFieldId("weather", weather);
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
  const id = findFieldId("terrain", terrain) ?? findFieldId("terrain", `${terrain}${TERRAIN_SUFFIX}`);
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
