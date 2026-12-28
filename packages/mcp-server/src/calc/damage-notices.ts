import { getAttackForm, getMega, getMoves } from "@nonz250/pokemon-damage-calculator";
import type {
  AbilityId,
  ItemId,
  MoveId,
  PokemonId,
  WeatherId,
} from "@nonz250/pokemon-damage-calculator";
import type { ConditionsInput, DamageCalcResult, PokemonInput } from "@ai-rotom/shared";
import {
  getAbilityEntry,
  getItemEntry,
  getMoveEntry,
  getPokemonEntry,
  megaStoneIdByPokemonId,
} from "../data-store.js";
import { findItemId, resolveMoveId, resolvePokemonId } from "../name-resolvers.js";
import { assumedAbility } from "./assumed-ability.js";
import { resolveConditions, resolvePokemon } from "./damage-input.js";
import type { ResolvedPokemon } from "./damage-input.js";
import { isOneHitKnockOutMove } from "./move-damage.js";

interface FieldChange {
  label: string;
  condition: "weather" | "terrain";
  value: string;
}

/**
 * 場に出たときに天候やフィールドを変える特性と、変えたあとの値。
 * すなはきとこぼれダネを入れないのは、攻撃を受けたあとに変わり、連続技の途中で変わる分は計算機がダメージに入れるため。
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

interface PreMegaWording {
  subject: string;
  premise: string;
  closing: string;
}

function megaEvolutionNotices(
  pokemonId: PokemonId,
  itemId: ItemId | undefined,
  { subject, premise, closing }: PreMegaWording,
): string[] {
  if (itemId === undefined) return [];
  const mega = getMega(itemId)?.find((candidate) => candidate.pokemonId === pokemonId);
  if (mega === undefined) return [];
  return [
    `${subject}は${getItemEntry(itemId).nameJa}を持っていますが、メガシンカ前の${premise}。`
      + `メガシンカ後は、name に「${getPokemonEntry(mega.megaPokemonId).nameJa}」、ability に「${getAbilityEntry(mega.abilityId).nameJa}」を指定すると${closing}。`,
  ];
}

/**
 * `resolvePokemon` で解決しないのは、結果に使わない性格や持ち物の誤りで、分析全体をエラーにしないため。
 * @param field ポケモンを渡した引数の名前。2 つのパーティを比べるツールだけが渡す。
 */
export function preMegaAnalysisNotices(
  party: readonly PokemonInput[],
  field?: "partyA" | "partyB",
): string[] {
  return party.flatMap(({ name, item }) => {
    if (item === undefined) return [];
    const pokemonId = resolvePokemonId(name);
    const { nameJa } = getPokemonEntry(pokemonId);
    return megaEvolutionNotices(pokemonId, findItemId(item), {
      subject: field === undefined ? nameJa : `${field} の${nameJa}`,
      premise: "姿で調べています",
      closing: "調べられます",
    });
  });
}

function mismatchedMegaBuildNotices({ entry, build }: ResolvedPokemon): string[] {
  const megaStoneId = megaStoneIdByPokemonId.get(build.pokemonId);
  if (megaStoneId === undefined) return [];
  const mega = getMega(megaStoneId)?.find(
    (candidate) => candidate.megaPokemonId === build.pokemonId,
  );
  if (mega === undefined) return [];
  const notices: string[] = [];
  if (build.abilityId !== mega.abilityId) {
    const specified = getAbilityEntry(build.abilityId).nameJa;
    const expected = getAbilityEntry(mega.abilityId).nameJa;
    notices.push(
      `${entry.nameJa}の特性に「${specified}」が指定されていますが、メガシンカ後の特性は「${expected}」です。`
        + `ダメージの計算には、指定された「${specified}」を使います。ability を省略すると、「${expected}」で計算します。`,
    );
  }
  if (build.itemId !== undefined && build.itemId !== megaStoneId) {
    const specified = getItemEntry(build.itemId).nameJa;
    const expected = getItemEntry(megaStoneId).nameJa;
    notices.push(
      `${entry.nameJa}の持ち物に「${specified}」が指定されていますが、対応するメガストーンは「${expected}」です。`
        + `ダメージの計算には、指定された「${specified}」を使います。item を省略すると、「${expected}」を持つものとして計算します。`,
    );
  }
  return notices;
}

function fieldChangeNotices(
  { entry, build }: ResolvedPokemon,
  { conditions, acceptsFieldConditions }: DamageNoticeContext,
): string[] {
  const change = FIELD_CHANGE_BY_ABILITY.get(build.abilityId);
  if (change === undefined) return [];
  const { label, condition, value } = change;
  const subject = `${entry.nameJa}の特性「${getAbilityEntry(build.abilityId).nameJa}」で変わる${label}は、`;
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
      + `conditions.${condition} は、1 回の呼び出しで計算するすべての対面に掛かります。`,
  ];
}

/** 天候で決まるポワルンの姿と、その天候。計算機が対応を公開していないので、ここに持つ。 */
const WEATHER_BY_CASTFORM_FORM: ReadonlyMap<PokemonId, WeatherId> = new Map<PokemonId, WeatherId>([
  ["Sunny-Castform", "Sunny"],
  ["Rainy-Castform", "Rain"],
  ["Snowy-Castform", "Snow"],
]);
const FORM_CHANGING_ABILITY_ID = "Forecast" satisfies AbilityId;
const NORMAL_CASTFORM_ID = "Castform" satisfies PokemonId;

function mismatchedWeatherFormNotices(
  { entry, build }: ResolvedPokemon,
  { conditions }: DamageNoticeContext,
): string[] {
  const formWeatherId = WEATHER_BY_CASTFORM_FORM.get(build.pokemonId);
  if (formWeatherId === undefined || build.abilityId !== FORM_CHANGING_ABILITY_ID) return [];
  const { weatherId } = resolveConditions(conditions);
  // 天候の省略は、天候がないという指定とは限らないので知らせない。
  if (weatherId === undefined || weatherId === formWeatherId) return [];
  return [
    `${entry.nameJa}は、conditions.weather の天候のときの姿ではありませんが、指定された姿のタイプで計算しています。`
      + `天候に合わせて計算するには、name に「${getPokemonEntry(NORMAL_CASTFORM_ID).nameJa}」を指定してください。`,
  ];
}

/** 変化技だけを指定されても注意書きを出すので、渡された技ではなく、どのポケモンも使える攻撃技で判定する。 */
const ANY_ATTACK_MOVE_ID = "Struggle" satisfies MoveId;

function attackingFormNotices({ entry, pokemon }: ResolvedPokemon): string[] {
  const attackForm = getAttackForm(pokemon, ANY_ATTACK_MOVE_ID);
  if (attackForm === undefined) return [];
  const { nameJa } = getPokemonEntry(attackForm.pokemonId);
  return [
    `${entry.nameJa}は攻撃技を使うと${nameJa}になるため、与えるダメージは${nameJa}の能力で計算しています。`
      + "受けるダメージを計算するときは、渡されたフォルムの能力を使います。",
  ];
}

const NO_OMITTED_ABILITIES = 0;

function omittedAbilityNotices(inputs: readonly PokemonInput[]): string[] {
  const usedAbilities = inputs.flatMap((input) => {
    const { entry, build } = resolvePokemon(input);
    if (assumedAbility(entry.id, input.ability) !== undefined) return [];
    return [`${entry.nameJa}が「${getAbilityEntry(build.abilityId).nameJa}」`];
  });
  if (usedAbilities.length === NO_OMITTED_ABILITIES) return [];
  return [
    "ability の指定がないポケモンは、ダメージの計算に 1 つ目の特性を使います。"
      + `1 つ目の特性は、${[...new Set(usedAbilities)].join("、")}です。`
      + "ability を指定すると、その特性で計算します。",
  ];
}

export interface DamageNoticeContext {
  attackers: readonly PokemonInput[];
  conditions?: ConditionsInput;
  /** 天候とフィールドを入力で受け取るツールか。 */
  acceptsFieldConditions: boolean;
}

export function damageNotices(
  inputs: readonly PokemonInput[],
  context: DamageNoticeContext,
): string[] {
  return [
    ...inputs.flatMap((input) => {
      const resolved = resolvePokemon(input);
      const { entry, build } = resolved;
      return [
        ...megaEvolutionNotices(build.pokemonId, build.itemId, {
          subject: entry.nameJa,
          premise: "能力で計算しています",
          closing: "計算できます",
        }),
        ...mismatchedMegaBuildNotices(resolved),
        ...fieldChangeNotices(resolved, context),
        ...mismatchedWeatherFormNotices(resolved, context),
      ];
    }),
    ...context.attackers.flatMap((input) => attackingFormNotices(resolvePokemon(input))),
    ...omittedAbilityNotices(inputs),
  ];
}

/**
 * `damageNotices` に入れないのは、どの技が選ばれたかを入力だけでは決められず、
 * 一撃必殺の技を比較から外さないツールにも注意書きが出てしまうため。
 * @param results 最大ダメージの技だけを返すツールが、対面ごとに選んだ技の結果。
 */
export function oneHitKnockOutNotices(results: readonly DamageCalcResult[]): string[] {
  return results.flatMap(({ attacker, move }) => {
    const moveId = resolveMoveId(move);
    if (!isOneHitKnockOutMove(getMoves(moveId))) return [];
    const attackerNameJa = getPokemonEntry(resolvePokemonId(attacker)).nameJa;
    return [
      `${attackerNameJa}の${getMoveEntry(moveId).nameJa}は一撃必殺の技です。`
        + "ダメージと確定数は技が当たる前提の値で、命中率を考えていません。命中率は get_move_info で確認できます。",
    ];
  });
}
