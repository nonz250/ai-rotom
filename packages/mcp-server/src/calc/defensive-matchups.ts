import { calculateDefensiveTypeMultiplier, getPokemonAbilities } from "@nonz250/pokemon-damage-calculator";
import type { AbilityId, PokemonId, TypeId } from "@nonz250/pokemon-damage-calculator";
import { classifyTypeMultipliers } from "@ai-rotom/shared";
import type { PokemonTypeMatchups, TypeMultiplier } from "@ai-rotom/shared";
import { championsTypes, getAbilityEntry } from "../data-store.js";
import { assumedAbility, toAbilityRef } from "./assumed-ability.js";
import type { AbilityRef } from "./assumed-ability.js";

const MULTIPLIER_DECIMAL_PLACES = 3;
const MULTIPLIER_ROUNDING = 10 ** MULTIPLIER_DECIMAL_PLACES;

export function roundMultiplier(multiplier: number): number {
  return Math.round(multiplier * MULTIPLIER_ROUNDING) / MULTIPLIER_ROUNDING;
}

function withRoundedMultiplier(typeMultiplier: TypeMultiplier<TypeId>): TypeMultiplier<TypeId> {
  return { ...typeMultiplier, multiplier: roundMultiplier(typeMultiplier.multiplier) };
}

export const DEFENSIVE_MATCHUPS_LABEL = "弱点と耐性";

/** @param target 倍率を返す結果の呼び名 */
function describeMultiplierScope(target: string): string {
  return (
    `${target}の倍率には、持ち物・天候・フィールド・攻撃側の特性と、マルチスケイルのように攻撃のタイプ以外の条件で決まる特性の効果を含めない。`
    + "フェアリーオーラは場の全員のフェアリー技を強めるので、この特性のポケモンが受けるフェアリーの倍率にも含める。"
  );
}

/**
 * 弱点を返すツールに共通する、特性の扱いと、倍率に含める効果と含めない効果の説明。
 * @param abilityField 判定に使った特性を返す項目
 */
export function describeDefensiveMatchups(abilityField: string): string {
  return (
    `弱点・耐性・無効は特性を反映して判定し、使った特性を ${abilityField} に返す。`
    + "ability を省略すると、特性が 1 つしかないポケモンはその特性で判定する。"
    + `特性が 2 つ以上あるポケモンは特性の補正を入れず、タイプ相性だけで判定し、${abilityField} を null にして注意書きで知らせる。`
    + "1 倍より大きい倍率を弱点に、1 倍より小さい倍率を耐性に入れる。"
    + describeMultiplierScope(DEFENSIVE_MATCHUPS_LABEL)
  );
}

/**
 * 対面ごとの最大の倍率を返すツールに共通する、特性の扱いと、ダメージの結果と食い違う場合の説明。
 * @param multiplierField 倍率を返す項目
 */
export function describeMaxDefensiveTypeMultiplier(multiplierField: string): string {
  return (
    `${multiplierField} は、攻撃側のタイプごとに防御側が受ける倍率のうち、最大の値を返す。倍率には防御側の特性を反映する。`
    + `ability を省略すると、${multiplierField} は、特性が 1 つしかないポケモンをその特性で判定する。`
    + "特性が 2 つ以上あるポケモンは特性の補正を入れず、注意書きで知らせる。"
    + `ダメージの計算は、省略された特性を 1 つ目の特性で補う。そのため、特性が 2 つ以上あるポケモンの ability を省略すると、${multiplierField} とダメージが食い違うことがある。`
    + describeMultiplierScope(`${multiplierField} `)
    + "攻撃側がフェアリーオーラを持つときの補正は含めない。"
    + "かたやぶりのように相手の特性を無視する攻撃側の特性も反映しないので、技が効くかどうかはダメージの計算結果で確かめる。"
    + `技の typeMultiplier は、あついしぼうのようにダメージを増減する特性の効果を含まない。${multiplierField} は含むので、値が違うことがある。`
  );
}

/**
 * 持てる特性ごとに倍率の条件を判定するツールに共通する、判定の仕方と、倍率に含める効果と含めない効果の説明。
 * @param conditionLabel 倍率の条件の呼び名
 * @param matchedAbilitiesField 条件に合った特性を返す項目
 */
export function describeMatchedAbilities(
  conditionLabel: string,
  matchedAbilitiesField: string,
): string {
  return (
    `${conditionLabel}は、ポケモンが持てる特性ごとに判定し、どれか 1 つの特性で条件に合えば結果に出す。`
    + `条件に合った特性と、条件ごとの倍率を ${matchedAbilitiesField} に返す。${matchedAbilitiesField} にない特性では条件に合わない。`
    + `${conditionLabel}の条件を 2 つ以上指定すると、同じ 1 つの特性ですべての条件に合うポケモンだけを出す。`
    + describeMultiplierScope(conditionLabel)
  );
}

export interface DefensiveMatchups extends PokemonTypeMatchups<TypeId> {
  /** 判定に使った特性。特性の補正を入れていなければ null */
  ability: AbilityRef | null;
}

export function defensiveMatchups(
  pokemonId: PokemonId,
  abilityName: string | undefined,
): DefensiveMatchups {
  const abilityId = assumedAbility(pokemonId, abilityName);
  const multipliers = championsTypes.map(({ id }) => ({
    type: id,
    multiplier: calculateDefensiveTypeMultiplier(pokemonId, id, abilityId),
  }));
  const { weaknesses, resistances, immunities } = classifyTypeMultipliers(multipliers);
  return {
    ability: toAbilityRef(abilityId),
    weaknesses: weaknesses.map(withRoundedMultiplier),
    resistances: resistances.map(withRoundedMultiplier),
    immunities,
  };
}

export function maxDefensiveTypeMultiplier(
  attackerTypes: readonly TypeId[],
  defenderId: PokemonId,
  defenderAbilityId: AbilityId | undefined,
): number {
  return roundMultiplier(
    Math.max(
      ...attackerTypes.map((attackType) =>
        calculateDefensiveTypeMultiplier(defenderId, attackType, defenderAbilityId),
      ),
    ),
  );
}

export interface TypeMultiplierCondition<Name extends string> {
  name: Name;
  attackType: TypeId;
  matches: (multiplier: number) => boolean;
}

export interface MatchedAbility<Name extends string> extends AbilityRef {
  multipliers: Partial<Record<Name, number>>;
}

function multipliersIfAllMatch<Name extends string>(
  pokemonId: PokemonId,
  abilityId: AbilityId,
  conditions: readonly TypeMultiplierCondition<Name>[],
): Partial<Record<Name, number>> | null {
  const multipliers: Partial<Record<Name, number>> = {};
  for (const { name, attackType, matches } of conditions) {
    const multiplier = calculateDefensiveTypeMultiplier(pokemonId, attackType, abilityId);
    if (!matches(multiplier)) return null;
    // 条件の判定より先に丸めると、しきい値に近い倍率で検索の結果が変わりうる。
    multipliers[name] = roundMultiplier(multiplier);
  }
  return multipliers;
}

export function matchAbilities<Name extends string>(
  pokemonId: PokemonId,
  conditions: readonly TypeMultiplierCondition<Name>[],
): MatchedAbility<Name>[] {
  return (getPokemonAbilities(pokemonId) ?? []).flatMap((abilityId) => {
    const multipliers = multipliersIfAllMatch(pokemonId, abilityId, conditions);
    if (multipliers === null) return [];
    const { name, nameJa } = getAbilityEntry(abilityId);
    return [{ name, nameJa, multipliers }];
  });
}
