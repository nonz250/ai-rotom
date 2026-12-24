import {
  calculateDamageFactors,
  calculateTypeEffectiveness,
  createBuild,
  pokemon,
} from "@nonz250/pokemon-damage-calculator";
import type {
  AbilityId,
  BattlePokemon,
  MoveId,
  MoveTypeId,
  NatureId,
  PokemonId,
  StatsValues,
  TypeId,
} from "@nonz250/pokemon-damage-calculator";
import { championsTypes } from "../data-store.js";
import { typeEffectiveness } from "./type-matchup.js";

/**
 * 特性の効果を入れないときに渡す特性。省略すると、計算機の createBuild が 1 つ目の特性で補い、
 * その特性の効果が倍率に入るので、相性に関わらない特性を渡す。
 */
const NEUTRAL_ABILITY_ID = "Run-Away" satisfies AbilityId;
const NEUTRAL_NATURE_ID = "Serious" satisfies NatureId;
const NO_STAT_POINTS: StatsValues = { h: 0, a: 0, b: 0, c: 0, d: 0, s: 0 };
/** 防御側は types を差し替えて使うので、どのポケモンでも倍率は変わらない。 */
const DEFENDER_ID = "Snorlax" satisfies PokemonId;
const NEUTRAL_MULTIPLIER = 1;
const NO_EFFECT_MULTIPLIER = 0;

/** 攻撃範囲を返すツールに共通する、倍率に含める効果と含めない効果の説明。 */
export const OFFENSIVE_MATCHUPS_DESCRIPTION =
  "カバレッジの倍率には、技のタイプを変える特性やきもったまのような攻撃側の特性と、フリーズドライのように相性が決まっている技の仕様を反映する。"
  + "防御側の特性、持ち物、天候、フィールド、技が失敗する条件は、カバレッジの倍率に含めない。"
  + "固定ダメージの技と一撃必殺の技も、タイプ相性の倍率で数える。";

function toBattlePokemon(pokemonId: PokemonId, abilityId: AbilityId): BattlePokemon {
  const real = pokemon(
    createBuild({ pokemonId, abilityId, natureId: NEUTRAL_NATURE_ID, sp: NO_STAT_POINTS }),
  );
  if (real === undefined) {
    throw new Error(`Unknown pokemon id: ${pokemonId}`);
  }
  return real;
}

const defenderBase = toBattlePokemon(DEFENDER_ID, NEUTRAL_ABILITY_ID);
const singleTypeDefenders = championsTypes.map(({ id }) => ({
  typeId: id,
  defender: { ...defenderBase, types: [id] },
}));

/** 技のタイプごとの、タイプ相性で無効になる防御側。 */
const immuneDefenders = new Map<MoveTypeId, typeof singleTypeDefenders>(
  championsTypes.map(({ id }) => [
    id,
    singleTypeDefenders.filter(
      ({ typeId }) => typeEffectiveness(id, [typeId]) === NO_EFFECT_MULTIPLIER,
    ),
  ]),
);

export interface OffensiveMatchups {
  /** 特性や使用者の姿で変わったあとの技のタイプ */
  moveType: MoveTypeId;
  multipliers: ReadonlyMap<TypeId, number>;
}

function multipliersOf(
  attacker: BattlePokemon,
  moveId: MoveId,
  defenders: typeof singleTypeDefenders,
): [TypeId, number][] {
  return defenders.map(({ typeId, defender }) => {
    const multiplier = calculateTypeEffectiveness({ moveId, attacker, defender });
    if (multiplier === undefined) {
      throw new Error(`No type effectiveness for move: ${moveId}`);
    }
    return [typeId, multiplier];
  });
}

/**
 * 攻撃技の倍率を、技の仕様と攻撃側の特性を含めて出す関数を作る。特性の ID が undefined なら、特性の効果を入れない。
 * 関数を作って返すのは、同じ技の倍率を 1 回のツール呼び出しの中でだけ使い回すため。
 */
export function createOffensiveMatchups(): (
  pokemonId: PokemonId,
  abilityId: AbilityId | undefined,
  moveIds: readonly MoveId[],
) => OffensiveMatchups[] {
  const cache = new Map<string, [TypeId, number][]>();

  return (pokemonId, abilityId = NEUTRAL_ABILITY_ID, moveIds) => {
    const attacker = toBattlePokemon(pokemonId, abilityId);
    return moveIds.map((moveId) => {
      const factors = calculateDamageFactors({ moveId, attacker, defender: defenderBase });
      if (factors === undefined) {
        throw new Error(`No damage factors for move: ${moveId}`);
      }
      const { moveType } = factors;
      const key = [moveId, moveType].join();
      const shared = cache.get(key) ?? multipliersOf(attacker, moveId, singleTypeDefenders);
      cache.set(key, shared);
      // 使用者と特性の違いは、変わったあとの技のタイプのほかは、きもったまのように無効を打ち消すかどうかにだけ出る。
      // 特性ごとに 18 タイプすべてを計算機に問い合わせると、リモート版の CPU 時間の上限を超える。
      const immune = multipliersOf(attacker, moveId, immuneDefenders.get(moveType) ?? []);
      return { moveType, multipliers: new Map([...shared, ...immune]) };
    });
  };
}

/**
 * 複合タイプの倍率も、2 つのタイプの倍率の積で出す。
 * 計算機に複合タイプごとに問い合わせると、リモート版の CPU 時間の上限を超えるため。
 */
export function multiplierAgainst(
  { multipliers }: OffensiveMatchups,
  defenderTypes: readonly TypeId[],
): number {
  return defenderTypes.reduce(
    (product, type) => product * (multipliers.get(type) ?? NEUTRAL_MULTIPLIER),
    NEUTRAL_MULTIPLIER,
  );
}
