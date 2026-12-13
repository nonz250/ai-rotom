/**
 * ダメージ計算で使用する型定義。
 * damage-calculator.ts・各種 builder・formatter・呼び出し側から参照される。
 */

export interface StatsInput {
  hp: number;
  atk: number;
  def: number;
  spa: number;
  spd: number;
  spe: number;
}

export interface PokemonInput {
  name: string;
  nature?: string;
  evs?: Partial<StatsInput>;
  ability?: string;
  item?: string;
  boosts?: Partial<StatsInput>;
  status?: string;
  /** 残り HP の実数値。省略時は満タン */
  currentHp?: number;
  moves?: string[];
}

export interface ConditionsInput {
  weather?: string;
  terrain?: string;
  battleFormat?: "singles" | "doubles";
  isReflect?: boolean;
  isLightScreen?: boolean;
  isAuroraVeil?: boolean;
  isCriticalHit?: boolean;
}

export interface DamageCalcInput {
  attacker: PokemonInput;
  defender: PokemonInput;
  moveName: string;
  conditions?: ConditionsInput;
}

export interface AllMovesCalcInput {
  attacker: PokemonInput;
  defender: PokemonInput;
  conditions?: ConditionsInput;
}

export interface DamageCalcResult {
  attacker: string;
  defender: string;
  move: string;
  damage: number[];
  min: number;
  max: number;
  minPercent: number;
  maxPercent: number;
  koChance: string;
  description: string;
  /**
   * 技が効かないか失敗して、ダメージが 0 のときに true。
   * 無効の理由がとくせいや持ち物なら、その名前が description に入る。
   */
  hasNoEffect: boolean;
  /** 技タイプ（英名）。スカイスキン等の特性・天候による技タイプ変換を反映済みの、メカニクス適用後のタイプ */
  moveType: string;
  /**
   * 防御側複合タイプに対する相性倍率 (0/0.25/0.5/1/2/4)。
   * 新しい計算機で計算するツールでは、特性や技の仕様による無効と、技の失敗で効かないときも 0 にする。
   */
  typeMultiplier: number;
  /**
   * 技タイプと攻撃側タイプの一致フラグ（通常 STAB のみ）。
   * てきおうりょく等の特性補正は数値（damage/min/max）側に含まれる。
   * 技タイプと攻撃側タイプが一致する場合に加え、へんげんじざい / リベロ所持時も true になる。
   */
  isStab: boolean;
  /**
   * STAB × typeMultiplier の概算値。
   * 通常 STAB (1.5) 前提で、てきおうりょく・天候・状態異常等は含まない。
   */
  effectivePowerMultiplier: number;
}

/**
 * @smogon/calc の Pokemon コンストラクタが受け取る status の型。
 * pokemon.json 側は string で保持しているためキャスト用に定義している。
 */
export type StatusName = "" | "psn" | "tox" | "brn" | "par" | "slp" | "frz";

// PokemonEntryProvider は types/pokemon.ts で定義。
// ダメージ計算モジュールの外部から DI されるので、calc/types.ts から re-export して
// 呼び出し側が calc/types.ts 1 箇所でダメージ計算関連の型を拾えるようにする。
export type {
  PokemonEntryProvider,
  LearnsetProvider,
} from "../types/pokemon.js";
