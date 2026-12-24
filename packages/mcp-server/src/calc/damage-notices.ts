import { getCatalog, getMega } from "@nonz250/pokemon-damage-calculator";
import type { AbilityId, CatalogKind, PokemonId } from "@nonz250/pokemon-damage-calculator";
import type { ConditionsInput, PokemonInput } from "@ai-rotom/shared";
import { championsPokemon } from "../data-store.js";
import { pokemonNameResolver } from "../name-resolvers.js";
import { findEnginePokemonId, resolvePokemon } from "./damage-input.js";
import type { ResolvedPokemon } from "./damage-input.js";

interface FieldChange {
  label: string;
  condition: "weather" | "terrain";
  value: string;
}

/**
 * 場に出たときに天候やフィールドを変える特性と、変えたあとの値。
 * すなはきとこぼれダネを入れないのは、攻撃を受けたあとに変わり、その攻撃のダメージには関わらないため。
 */
const FIELD_CHANGE_BY_ABILITY: ReadonlyMap<AbilityId, FieldChange> = new Map<
  AbilityId,
  FieldChange
>([
  ["Drought", { label: "天候", condition: "weather", value: "Sun" }],
  ["Drizzle", { label: "天候", condition: "weather", value: "Rain" }],
  ["Sand-Stream", { label: "天候", condition: "weather", value: "Sand" }],
  ["Snow-Warning", { label: "天候", condition: "weather", value: "Snow" }],
  ["Electric-Surge", { label: "フィールド", condition: "terrain", value: "Electric" }],
  ["Grassy-Surge", { label: "フィールド", condition: "terrain", value: "Grassy" }],
  ["Psychic-Surge", { label: "フィールド", condition: "terrain", value: "Psychic" }],
]);

let namesByEngineId: ReadonlyMap<PokemonId, readonly string[]> | undefined;

/** 計算エンジンの日本語名を使わないのは、メガシャリタツのように ai-rotom が受け付けない名前があるため。 */
function pokemonNamesOf(engineId: PokemonId): readonly string[] {
  if (namesByEngineId === undefined) {
    const names = new Map<PokemonId, string[]>();
    for (const entry of championsPokemon) {
      const id = findEnginePokemonId(entry.name);
      if (id === undefined) continue;
      names.set(id, [...(names.get(id) ?? []), entry.nameJa ?? entry.name]);
    }
    namesByEngineId = names;
  }
  return namesByEngineId.get(engineId) ?? [];
}

function engineNameJa(kind: CatalogKind, id: string): string {
  return getCatalog(kind).find((entry) => entry.id === id)?.name.ja ?? id;
}

function megaEvolutionNotices(nameJa: string, { build }: ResolvedPokemon): string[] {
  if (build.itemId === undefined) return [];
  const mega = getMega(build.itemId)?.find(({ pokemonId }) => pokemonId === build.pokemonId);
  if (mega === undefined) return [];
  const megaNames = pokemonNamesOf(mega.megaPokemonId).map((name) => `「${name}」`);
  return [
    `${nameJa}は${engineNameJa("item", build.itemId)}を持っていますが、メガシンカ前の能力で計算しています。`
      + `メガシンカ後は、name に${megaNames.join("か")}、ability に「${engineNameJa("ability", mega.abilityId)}」を指定すると計算できます。`,
  ];
}

function fieldChangeNotices(
  nameJa: string,
  { build }: ResolvedPokemon,
  { conditions, acceptsFieldConditions }: DamageNoticeContext,
): string[] {
  const change = FIELD_CHANGE_BY_ABILITY.get(build.abilityId);
  if (change === undefined) return [];
  const { label, condition, value } = change;
  const subject = `${nameJa}の特性「${engineNameJa("ability", build.abilityId)}」で変わる${label}は、`;
  if (!acceptsFieldConditions) {
    return [
      `${subject}このツールでは反映できません。`
        + `calculate_damage_all_moves などで conditions.${condition} に ${value} を指定すると、${label}を入れたダメージを計算できます。`
        + "ダブルでは conditions.battleFormat に doubles も指定します。",
    ];
  }
  const specified = conditions?.[condition];
  if (specified !== undefined && specified !== "") return [];
  return [
    `${subject}結果に入っていません。conditions.${condition} に ${value} を指定すると計算に入ります。`
      + "conditions は、1 回の呼び出しで計算するすべての対面に掛かります。",
  ];
}

export interface DamageNoticeContext {
  conditions?: ConditionsInput;
  /** 天候とフィールドを入力で受け取るツールか。 */
  acceptsFieldConditions: boolean;
}

export function damageNotices(
  inputs: readonly PokemonInput[],
  context: DamageNoticeContext,
): string[] {
  return inputs.flatMap((input) => {
    const resolved = resolvePokemon(input);
    const nameJa = pokemonNameResolver.toJapanese(resolved.englishName) ?? resolved.englishName;
    return [
      ...megaEvolutionNotices(nameJa, resolved),
      ...fieldChangeNotices(nameJa, resolved, context),
    ];
  });
}
