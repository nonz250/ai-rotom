import { calculate, Generations, Pokemon, Move, toID } from "@smogon/calc";
import type { Field, Result } from "@smogon/calc";
import { getBerryResistType } from "@smogon/calc/dist/items";
import type { MoveName, TypeName } from "@smogon/calc/dist/data/interface";
import { NameResolver } from "../utils/name-resolver.js";
import type {
  LearnsetProvider,
  PokemonEntryProvider,
} from "../types/pokemon.js";
import { calculateTypeEffectiveness } from "../analysis/type-matchup.js";
import {
  NON_STAB_MULTIPLIER,
  STAB_MULTIPLIER,
} from "../constants/champions.js";
import {
  resolveNameWithFallback,
  resolveOptionalName,
} from "./resolvers/resolve-name.js";
import { buildPokemonOptions } from "./builders/pokemon-builder.js";
import { buildField } from "./builders/field-builder.js";
import { flattenDamage, toPercent } from "./formatters/result-formatter.js";
import type {
  AllMovesCalcInput,
  ConditionsInput,
  DamageCalcInput,
  DamageCalcResult,
  PokemonInput,
} from "./types.js";
import { UserFacingError } from "../errors/user-facing-error.js";
import { MIN_CURRENT_HP } from "../schemas/pokemon-input.js";
import {
  calculateHpBasedDamage,
  isDamageNotRepeatable,
  isHpBasedDamageMove,
} from "./hp-based-damage.js";

const CHAMPIONS_GEN_NUM = 0;
const DEFAULT_NATURE_EN = "Serious";
const LEVITATING_ABILITIES: ReadonlySet<string> = new Set(["Levitate", "Eelevate"]);
const IRON_BALL = "Iron Ball";
const PARENTAL_BOND = "Parental Bond";
const WEATHER_BALL = "Weather Ball";
const WEATHER_BALL_TYPE_CHANGING_ABILITIES = [
  "Aerilate",
  "Dragonize",
  "Pixilate",
  "Refrigerate",
] as const;
// 計算エンジンは名前が Weather Ball の技にタイプ変換の特性を掛けない。チャンピオンズでは
// 天候なしのときに掛かるので、名前だけを変えて計算する。天候があるときは威力 2 倍が
// 掛からなくなるので使わない。
const WEATHER_BALL_ALIAS = "Weather Ball (Type Changed)" as MoveName;
// 計算エンジンは空文字の特性を種族の特性に戻すので、どの判定にも当たらない名前で特性なしを表す。
const NO_ABILITY = "No Ability";
const ONE_HIT = 1;
const FLING = "Fling";

function isGroundedByIronBall(result: Result): boolean {
  return (
    result.range()[1] === 0 &&
    result.rawDesc.defenderAbility !== undefined &&
    LEVITATING_ABILITIES.has(result.rawDesc.defenderAbility) &&
    result.defender.hasItem(IRON_BALL) &&
    result.move.hasType("Ground")
  );
}

function isWeatherlessWeatherBallWithTypeChange(
  moveName: string,
  attacker: Pokemon,
  field: Field,
): boolean {
  return (
    moveName === WEATHER_BALL &&
    field.weather === undefined &&
    attacker.hasAbility(...WEATHER_BALL_TYPE_CHANGING_ABILITIES)
  );
}

function isResistBerryAppliedToParentalBondHits(result: Result): boolean {
  return (
    result.attacker.hasAbility(PARENTAL_BOND) &&
    Array.isArray(result.damage) &&
    Array.isArray(result.damage[0]) &&
    getBerryResistType(result.defender.item) !== undefined &&
    result.rawDesc.defenderItem === result.defender.item
  );
}

// 計算エンジンの説明文は確定数を末尾に付けるが、変化技には付けない。確定数を出せないときや
// 出してはいけないときは、変化技として扱って説明文を作る。
function describeWithoutKoChance(result: Result): string {
  result.move.category = "Status";
  return result.fullDesc();
}

function describeKoChance(
  result: Result,
  moveName: string,
): { koChance: string; description: string } {
  // 計算エンジンは乱数がすべて 0 だと、確定数を作るところで例外を投げるか、例外を止めると
  // 標準出力に書く。標準出力は stdio 版の MCP の通信路なので、確定数を作らない。
  if (result.range()[1] === 0) {
    return { koChance: "", description: describeWithoutKoChance(result) };
  }
  const koResult = result.kochance();
  if (isDamageNotRepeatable(moveName) && koResult.n !== ONE_HIT) {
    return { koChance: "", description: describeWithoutKoChance(result) };
  }
  return { koChance: koResult.text, description: result.fullDesc() };
}

function unsupportedMoveError(moveName: string): UserFacingError {
  return new UserFacingError(
    `技「${moveName}」は計算エンジンが未対応のため計算できません。この技を除いて呼び出してください。`,
  );
}

interface TypeMetrics {
  moveType: string;
  typeMultiplier: number;
  isStab: boolean;
  effectivePowerMultiplier: number;
}

function buildTypeMetrics(
  gen: ReturnType<typeof Generations.get>,
  move: Move,
  attacker: Pokemon,
  defender: Pokemon,
): TypeMetrics {
  const moveType = move.type as TypeName;
  const typeMultiplier = calculateTypeEffectiveness(
    gen,
    moveType,
    defender.types as readonly TypeName[],
  );
  // calc の Protean / Libero はポケモンのタイプを書き換えず STAB 補正だけを足すため、types だけ見ると取りこぼす。
  const isStab =
    (attacker.types as readonly TypeName[]).includes(moveType) ||
    attacker.hasAbility("Protean", "Libero");
  const stabMultiplier = isStab ? STAB_MULTIPLIER : NON_STAB_MULTIPLIER;
  return {
    moveType,
    typeMultiplier,
    isStab,
    effectivePowerMultiplier: stabMultiplier * typeMultiplier,
  };
}

interface ResolvedPokemon {
  name: string;
  pokemon: Pokemon;
}

export interface NameResolvers {
  pokemon: NameResolver;
  move: NameResolver;
  ability: NameResolver;
  item: NameResolver;
  nature: NameResolver;
}

/**
 * @smogon/calc のラッパー。日本語名入力を受け付け、
 * 名前解決・Pokemon/Move/Field 組み立て・結果整形をまとめて担う Facade。
 *
 * 実装の詳細は下記モジュールに分離している:
 *   - resolvers/resolve-name: 日本語→英語の名前解決
 *   - builders/pokemon-builder: @smogon/calc の Pokemon options 構築
 *   - builders/field-builder: @smogon/calc の Field 構築
 *   - formatters/result-formatter: ダメージ結果の整形（flatten・%変換）
 *
 * このクラスは data-store 等の具体実装に直接依存せず、
 * 必要なデータは resolvers・entryProvider を通じて注入される。
 */
export class DamageCalculatorAdapter {
  private readonly resolvers: NameResolvers;
  private readonly entryProvider: PokemonEntryProvider;
  private readonly learnsetProvider: LearnsetProvider;

  constructor(
    resolvers: NameResolvers,
    entryProvider: PokemonEntryProvider,
    learnsetProvider: LearnsetProvider,
  ) {
    this.resolvers = resolvers;
    this.entryProvider = entryProvider;
    this.learnsetProvider = learnsetProvider;
  }

  calculate(input: DamageCalcInput): DamageCalcResult {
    const gen = this.getGen();

    const attackerName = resolveNameWithFallback(
      this.resolvers.pokemon,
      input.attacker.name,
      "ポケモン",
    );
    const defenderName = resolveNameWithFallback(
      this.resolvers.pokemon,
      input.defender.name,
      "ポケモン",
    );
    const moveName = this.resolveSupportedMoveName(gen, input.moveName);

    const attackerNature = this.resolveNature(input.attacker.nature);
    const defenderNature = this.resolveNature(input.defender.nature);

    const attackerAbility = resolveOptionalName(
      this.resolvers.ability,
      input.attacker.ability,
      "特性",
    );
    const defenderAbility = resolveOptionalName(
      this.resolvers.ability,
      input.defender.ability,
      "特性",
    );

    const attackerItem = resolveOptionalName(
      this.resolvers.item,
      input.attacker.item,
      "持ち物",
    );
    const defenderItem = resolveOptionalName(
      this.resolvers.item,
      input.defender.item,
      "持ち物",
    );

    const attacker = this.buildPokemon(
      gen,
      attackerName,
      input.attacker,
      attackerNature,
      attackerAbility,
      attackerItem,
    );

    const defender = this.buildPokemon(
      gen,
      defenderName,
      input.defender,
      defenderNature,
      defenderAbility,
      defenderItem,
    );

    const field = buildField(input.conditions);

    return this.runCalculation(
      gen,
      { name: attackerName, pokemon: attacker },
      { name: defenderName, pokemon: defender },
      moveName,
      input.conditions,
      field,
    );
  }

  calculateAllMoves(input: AllMovesCalcInput): DamageCalcResult[] {
    const gen = this.getGen();

    const attackerName = resolveNameWithFallback(
      this.resolvers.pokemon,
      input.attacker.name,
      "ポケモン",
    );
    const defenderName = resolveNameWithFallback(
      this.resolvers.pokemon,
      input.defender.name,
      "ポケモン",
    );

    const attackerNature = this.resolveNature(input.attacker.nature);
    const defenderNature = this.resolveNature(input.defender.nature);

    const attackerAbility = resolveOptionalName(
      this.resolvers.ability,
      input.attacker.ability,
      "特性",
    );
    const defenderAbility = resolveOptionalName(
      this.resolvers.ability,
      input.defender.ability,
      "特性",
    );

    const attackerItem = resolveOptionalName(
      this.resolvers.item,
      input.attacker.item,
      "持ち物",
    );
    const defenderItem = resolveOptionalName(
      this.resolvers.item,
      input.defender.item,
      "持ち物",
    );

    const attacker = this.buildPokemon(
      gen,
      attackerName,
      input.attacker,
      attackerNature,
      attackerAbility,
      attackerItem,
    );

    const defender = this.buildPokemon(
      gen,
      defenderName,
      input.defender,
      defenderNature,
      defenderAbility,
      defenderItem,
    );

    const field = buildField(input.conditions);
    const candidateMoveNames = this.resolveCandidateMoveNames(
      gen,
      attackerName,
      input.attacker.moves,
    );

    const results: DamageCalcResult[] = [];

    for (const moveName of candidateMoveNames) {
      try {
        const result = this.runCalculation(
          gen,
          { name: attackerName, pokemon: attacker },
          { name: defenderName, pokemon: defender },
          moveName,
          input.conditions,
          field,
        );

        if (result.max <= 0) {
          continue;
        }

        results.push(result);
      } catch {
        // 計算不可能な技はスキップする
      }
    }

    results.sort((a, b) => b.max - a.max);

    return results;
  }

  createPokemonObject(input: PokemonInput): {
    pokemon: Pokemon;
    resolvedName: string;
  } {
    const gen = this.getGen();

    const resolvedName = resolveNameWithFallback(
      this.resolvers.pokemon,
      input.name,
      "ポケモン",
    );

    const nature = this.resolveNature(input.nature);
    const ability = resolveOptionalName(
      this.resolvers.ability,
      input.ability,
      "特性",
    );
    const item = resolveOptionalName(
      this.resolvers.item,
      input.item,
      "持ち物",
    );

    const pokemon = this.buildPokemon(
      gen,
      resolvedName,
      input,
      nature,
      ability,
      item,
    );

    return { pokemon, resolvedName };
  }

  /**
   * 技名 (日本語 or 英語) を英語名に解決し、重複を取り除く。
   * 解決できない技名があれば類似候補を添えて例外を投げる。
   * マスターデータにはあっても計算エンジンが持たない技は、計算すると結果から
   * 黙って消えてしまうため、ここで例外にする。
   */
  resolveMoveNames(moves: readonly string[]): string[] {
    const gen = this.getGen();
    const resolved = moves.map((name) => this.resolveSupportedMoveName(gen, name));
    return [...new Set(resolved)];
  }

  private resolveSupportedMoveName(
    gen: ReturnType<typeof Generations.get>,
    name: string,
  ): string {
    const englishName = resolveNameWithFallback(this.resolvers.move, name, "技");
    if (gen.moves.get(toID(englishName)) === undefined) {
      throw unsupportedMoveError(name);
    }
    return englishName;
  }

  getGen(): ReturnType<typeof Generations.get> {
    return Generations.get(CHAMPIONS_GEN_NUM);
  }

  get pokemonResolver(): NameResolver {
    return this.resolvers.pokemon;
  }

  get moveResolver(): NameResolver {
    return this.resolvers.move;
  }

  get natureResolver(): NameResolver {
    return this.resolvers.nature;
  }

  private buildPokemon(
    gen: ReturnType<typeof Generations.get>,
    name: string,
    input: PokemonInput,
    natureEn: string,
    abilityEn: string | undefined,
    itemEn: string | undefined,
  ): Pokemon {
    const pokemon = new Pokemon(
      gen,
      name,
      buildPokemonOptions(
        input,
        natureEn,
        abilityEn,
        itemEn,
        this.entryProvider.getByName(name),
      ),
    );
    // 計算エンジンは最大 HP を超える残り HP を黙って満タンに、0 を満タン扱いにするので、ここで弾く。
    if (
      input.currentHp !== undefined &&
      (!Number.isInteger(input.currentHp) ||
        input.currentHp < MIN_CURRENT_HP ||
        input.currentHp > pokemon.maxHP())
    ) {
      throw new UserFacingError(
        `${input.name} の残り HP (currentHp) は ${MIN_CURRENT_HP} 以上 ${pokemon.maxHP()} 以下の整数で指定してください。`,
      );
    }
    return pokemon;
  }

  private runCalculation(
    gen: ReturnType<typeof Generations.get>,
    attacker: ResolvedPokemon,
    defender: ResolvedPokemon,
    moveName: string,
    conditions: ConditionsInput | undefined,
    field: Field,
  ): DamageCalcResult {
    const usesWeatherBallAlias = isWeatherlessWeatherBallWithTypeChange(
      moveName,
      attacker.pokemon,
      field,
    );
    const move = new Move(gen, moveName, {
      isCrit: conditions?.isCriticalHit,
      overrides: usesWeatherBallAlias ? { name: WEATHER_BALL_ALIAS } : undefined,
    });
    const moveNameForMessage = this.resolvers.move.toJapanese(moveName) ?? moveName;
    if (move.category === "Status") {
      throw new UserFacingError(
        `技「${moveNameForMessage}」は変化技のためダメージを計算できません。この技を除いて呼び出してください。`,
      );
    }

    let calcDefender = defender.pokemon;
    let result = calculate(gen, attacker.pokemon, calcDefender, move, field);
    // 計算エンジンのふゆうの判定はくろいてっきゅうを見ずにじめん技を無効にする。ふゆうが
    // ダメージに効くのはこの無効だけなので、特性を外して計算し直す。
    if (isGroundedByIronBall(result)) {
      calcDefender = calcDefender.clone();
      calcDefender.ability = NO_ABILITY as typeof calcDefender.ability;
      result = calculate(gen, attacker.pokemon, calcDefender, move, field);
    }
    // 計算エンジンはおやこあいの 2 発目を再帰で計算するので、2 発目にも半減きのみが掛かる。
    // 半減きのみは 1 発目で消費されるので、2 発目は持ち物なしで計算し直す。
    if (isResistBerryAppliedToParentalBondHits(result)) {
      const berryConsumedDefender = calcDefender.clone();
      berryConsumedDefender.item = undefined;
      const afterBerry = calculate(gen, attacker.pokemon, berryConsumedDefender, move, field);
      const [firstHit] = result.damage as number[][];
      const [, secondHit] = afterBerry.damage as number[][];
      result.damage = [firstHit, secondHit];
    }
    if (usesWeatherBallAlias) {
      result.rawDesc.moveName = WEATHER_BALL;
      result.rawDesc.moveType = result.move.type;
    }

    // 計算エンジンは無効の判定をすべて通ったあとにだけ HPEVs を入れる。ダメージ 0 が
    // 無効によるものか、計算エンジンが対応していない技によるものかを、ほかに見分ける手段がない。
    const [, engineMax] = result.range();
    if (engineMax === 0 && result.rawDesc.HPEVs !== undefined) {
      // なげつけるは投げられる持ち物がないと威力 0 で失敗するだけで、計算エンジンが未対応なのではない。
      const isFlingWithoutPower = moveName === FLING;
      if (isHpBasedDamageMove(moveName)) {
        result.damage = calculateHpBasedDamage(moveName, result.attacker, result.defender);
      } else if (!isFlingWithoutPower) {
        throw unsupportedMoveError(moveNameForMessage);
      }
    }

    const [min, max] = result.range();
    const hasNoEffect = max === 0;

    const defenderMaxHP = defender.pokemon.maxHP();
    const minPercent = toPercent(min, defenderMaxHP);
    const maxPercent = toPercent(max, defenderMaxHP);

    const damageArray = flattenDamage(result.damage);
    // @smogon/calc の calculate() は move/attacker/defender を clone してから計算し、
    // スカイスキン等のタイプ変換はクローン側にだけ反映される。入力側の move を読むと
    // 変換前タイプでメトリクスを計算してしまうため、Result が保持する計算後のクローンを読む。
    const typeMetrics = buildTypeMetrics(
      gen,
      result.move,
      result.attacker,
      result.defender,
    );
    const { koChance, description } = describeKoChance(result, moveName);

    return {
      attacker: attacker.name,
      defender: defender.name,
      move: moveName,
      damage: damageArray,
      min,
      max,
      minPercent,
      maxPercent,
      koChance,
      description,
      hasNoEffect,
      ...typeMetrics,
    };
  }

  private resolveCandidateMoveNames(
    gen: ReturnType<typeof Generations.get>,
    attackerName: string,
    moves: readonly string[] | undefined,
  ): string[] {
    if (moves !== undefined && moves.length > 0) {
      return this.resolveMoveNames(moves);
    }

    const learnableMoveIds = this.learnsetProvider.getMoveIds(attackerName);
    const names: string[] = [];
    for (const moveData of gen.moves) {
      if (!moveData.basePower || moveData.basePower <= 0) {
        continue;
      }
      // learnset 未整備のフォルム (メガシンカ等) は技プールが不明なので、絞らずに全技を候補に残す。
      if (learnableMoveIds.size > 0 && !learnableMoveIds.has(moveData.id)) {
        continue;
      }
      names.push(moveData.name);
    }
    return names;
  }

  private resolveNature(nature: string | undefined): string {
    if (nature === undefined) {
      return DEFAULT_NATURE_EN;
    }
    return resolveNameWithFallback(this.resolvers.nature, nature, "性格");
  }
}

// 既存呼び出し側の import パス互換性維持のため、型を types.ts から re-export する。
export type {
  AllMovesCalcInput,
  ConditionsInput,
  DamageCalcInput,
  DamageCalcResult,
  PokemonInput,
  StatsInput,
  PokemonEntryProvider,
  LearnsetProvider,
} from "./types.js";
