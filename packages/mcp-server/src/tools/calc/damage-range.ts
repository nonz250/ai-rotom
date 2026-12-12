import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  nameInputSchema,
  DamageCalculatorAdapter,
  MAX_STAT_POINT_PER_STAT,
  MAX_STAT_POINT_TOTAL,
  conditionsSchema,
  isDamageNotRepeatable,
  pokemonSchema,
  UserFacingError,
} from "@ai-rotom/shared";
import type {
  ConditionsInput,
  DamageCalcResult,
  PokemonInput,
} from "@ai-rotom/shared";
import type { MoveCategory } from "../../data-store.js";
import { movesById, toDataId } from "../../data-store.js";
import { moveNameResolver } from "../../name-resolvers.js";
import { damageCalculator } from "../../calc/damage-calculator.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

/** 探索に使う SP 候補ステップ（細かさ）。4 きざみで枝刈り → hit したら 1 きざみで微調整 */
const SP_COARSE_STEP = 4;
const SP_FINE_STEP = 1;
const CERTAIN = 1;
const ONE_HIT = 1;

const TOOL_NAME = "analyze_damage_range";
const TOOL_DESCRIPTION =
  "ダメージ計算を逆引きして、防御側を耐えさせるために必要な最小 SP 配分を探索する。"
  + "`damage` には min/max ダメージと % を、`nHitKo` には確定 X 発の数を、"
  + "`survivalSpConfig` には確定耐えに必要な最小 SP 配分を返す。"
  + "防御側の残り HP (currentHp) を指定すると、確定数は残り HP に対して出し、SP 配分は HP 満タンとして探索する。"
  + "ポケモンチャンピオンズ仕様（SP 各 0-32 / 合計 0-66）で計算。"
  + "正確な計算のため攻撃側・防御側の ability / item の指定を推奨（省略時は通常特性・持ち物なし扱い）。";

const inputSchema = {
  attacker: pokemonSchema.describe("攻撃側ポケモン"),
  defender: pokemonSchema.describe("防御側ポケモン"),
  moveName: nameInputSchema.describe("技名（日本語 or 英語）"),
  conditions: conditionsSchema.optional().describe("バトル条件"),
};

interface DamageInfo {
  min: number;
  max: number;
  percentage: { min: number; max: number };
}

interface SurvivalSpConfig {
  hpSp: number;
  defenseSp: number;
  /** SP 振り後に Plus の性格補正を適用するとさらに有利になる場合の候補 */
  naturePlus: "def" | "spd" | "hp" | null;
}

export interface DamageRangeOutput {
  damage: DamageInfo;
  ohkoChance: number;
  nHitKo: number;
  survivalSpConfig: SurvivalSpConfig | null;
  moveCategory: MoveCategory;
  /** 基準となるダメージ計算結果。変化技の場合は null */
  baseResult: DamageCalcResult | null;
}

export type DefenseStatKey = "def" | "spd";

/**
 * 単発 OHKO 確率（0-1）を計算する。
 * 16 本のダメージ乱数のうち、HP 以上のダメージが何本あるかで確率を出す。
 */
function calculateOhkoChance(damages: number[], maxHp: number): number {
  if (damages.length === 0) return 0;
  const ohkoHits = damages.filter((d) => d >= maxHp).length;
  return ohkoHits / damages.length;
}

/**
 * 確定 N 発を算出する。
 * 「minDamage で倒しきる最少発数」= ceil(HP / minDamage) を返す。
 * minDamage === 0 の場合は Infinity（倒せない）。
 */
function calculateNHitKo(damages: number[], maxHp: number): number {
  if (damages.length === 0) return Number.POSITIVE_INFINITY;
  const minDamage = Math.min(...damages);
  if (minDamage <= 0) return Number.POSITIVE_INFINITY;
  return Math.ceil(maxHp / minDamage);
}

/**
 * 2 発目のダメージが 1 発目と変わる技の確定数を出す。
 * 同じダメージを繰り返す前提では数えられないので、1 発で確実に倒せるときだけ 1 を返す。
 */
function calculateNotRepeatableNHitKo(ohkoChance: number): number {
  return ohkoChance === CERTAIN ? ONE_HIT : Number.POSITIVE_INFINITY;
}

/**
 * 単発で耐えられるかを判定する。
 * maxDamage < 現在 HP ならば確定耐え。
 */
function survivesSingleHit(
  maxDamage: number,
  currentHp: number,
): boolean {
  return maxDamage < currentHp;
}

/**
 * ある SP 配分で単発耐えが成立するか試す。
 */
function trySurvive(
  damageCalculator: DamageCalculatorAdapter,
  attacker: PokemonInput,
  defender: PokemonInput,
  moveName: string,
  conditions: ConditionsInput | undefined,
  hpSp: number,
  defenseSp: number,
  defenseKey: DefenseStatKey,
): { survived: boolean; result: DamageCalcResult } {
  // 残り HP は HP の SP で変わる最大 HP を超えうるので、探索では満タンとして扱う。
  const { currentHp: _currentHp, ...fullHpDefender } = defender;
  const testDefender: PokemonInput = {
    ...fullHpDefender,
    evs: {
      ...defender.evs,
      hp: hpSp,
      [defenseKey]: defenseSp,
    },
  };

  const result = damageCalculator.calculate({
    attacker,
    defender: testDefender,
    moveName,
    conditions,
  });

  // damageCalculator から maxHp を再取得するために createPokemonObject を使う
  const { pokemon: defObj } = damageCalculator.createPokemonObject(testDefender);
  const survived = survivesSingleHit(result.max, defObj.maxHP());
  return { survived, result };
}

/**
 * 技カテゴリから、防御側に振るべきステを決定する。
 */
function defenseKeyForMove(category: MoveCategory): DefenseStatKey {
  return category === "Special" ? "spd" : "def";
}

/**
 * 最小 SP 配分を探索する。
 * 合計 ≤ MAX_STAT_POINT_TOTAL、各 ≤ MAX_STAT_POINT_PER_STAT の範囲で
 * 「hpSp + defenseSp」の合計が最小になる組み合わせを返す。
 * 見つからない場合は null。
 *
 * 実装方針:
 *   damageCalculator 呼び出しは重いので coarse (STEP=4) → fine (STEP=1) で段階的に絞る。
 *   Phase 1 (coarse): 粗いステップで全組を試し、hpSp + defSp が最小の耐えた組を記録。
 *     早期 break せず全探索することで、HP 側に偏った (hpSp 小, defSp 大) 候補に
 *     固定されるのを避け、(hpSp 大, defSp 小) の合計最小候補も正しく拾う。
 *     coarse は 9x9=81 通り程度なので全探索しても計算コストは軽い。
 *   Phase 2 (fine): coarse で見つかった組の周辺を fine ステップで微調整。
 */
export function findMinimalSurvivalSp(
  damageCalculator: DamageCalculatorAdapter,
  attacker: PokemonInput,
  defender: PokemonInput,
  moveName: string,
  conditions: ConditionsInput | undefined,
  defenseKey: DefenseStatKey,
): SurvivalSpConfig | null {
  // Phase 1: coarse 探索で「耐えられる合計値」の目安を探す
  const coarseSpValues: number[] = [];
  for (let sp = 0; sp <= MAX_STAT_POINT_PER_STAT; sp += SP_COARSE_STEP) {
    coarseSpValues.push(sp);
  }
  if (coarseSpValues[coarseSpValues.length - 1] !== MAX_STAT_POINT_PER_STAT) {
    coarseSpValues.push(MAX_STAT_POINT_PER_STAT);
  }

  let coarseBest: { hpSp: number; defenseSp: number } | null = null;
  let coarseBestTotal = Number.POSITIVE_INFINITY;

  // coarse 段階でも全探索し、hpSp + defSp の合計が最小の候補を記録する。
  // 途中で break すると (0, 12) のような HP 偏り候補で固定され、
  // (16, 0) 等の合計最小候補が拾えなくなるため、最後まで評価する。
  for (const hpSp of coarseSpValues) {
    for (const defSp of coarseSpValues) {
      if (hpSp + defSp > MAX_STAT_POINT_TOTAL) continue;
      // 既知の最小合計を超える候補は評価不要（枝刈り）
      if (hpSp + defSp >= coarseBestTotal) continue;
      const { survived } = trySurvive(
        damageCalculator,
        attacker,
        defender,
        moveName,
        conditions,
        hpSp,
        defSp,
        defenseKey,
      );
      if (survived) {
        coarseBest = { hpSp, defenseSp: defSp };
        coarseBestTotal = hpSp + defSp;
      }
    }
  }

  if (coarseBest === null) {
    // coarse で耐えられる候補が見つからない場合、最大振りで試す
    const { survived } = trySurvive(
      damageCalculator,
      attacker,
      defender,
      moveName,
      conditions,
      MAX_STAT_POINT_PER_STAT,
      MAX_STAT_POINT_PER_STAT,
      defenseKey,
    );
    if (!survived) {
      return null;
    }
    coarseBest = {
      hpSp: MAX_STAT_POINT_PER_STAT,
      defenseSp: MAX_STAT_POINT_PER_STAT,
    };
  }

  // Phase 2: coarse で見つかった上限内で fine 探索
  const maxHpTry = Math.min(
    coarseBest.hpSp + SP_COARSE_STEP,
    MAX_STAT_POINT_PER_STAT,
  );
  const maxDefTry = Math.min(
    coarseBest.defenseSp + SP_COARSE_STEP,
    MAX_STAT_POINT_PER_STAT,
  );

  let best: { hpSp: number; defenseSp: number } = coarseBest;
  let bestTotal = coarseBest.hpSp + coarseBest.defenseSp;

  for (let hpSp = 0; hpSp <= maxHpTry; hpSp += SP_FINE_STEP) {
    for (let defSp = 0; defSp <= maxDefTry; defSp += SP_FINE_STEP) {
      if (hpSp + defSp > MAX_STAT_POINT_TOTAL) continue;
      if (hpSp + defSp >= bestTotal) continue;

      const { survived } = trySurvive(
        damageCalculator,
        attacker,
        defender,
        moveName,
        conditions,
        hpSp,
        defSp,
        defenseKey,
      );
      if (survived) {
        best = { hpSp, defenseSp: defSp };
        bestTotal = hpSp + defSp;
      }
    }
  }

  return {
    hpSp: best.hpSp,
    defenseSp: best.defenseSp,
    naturePlus: null,
  };
}

export function registerDamageRangeTool(server: McpServer): void {
  server.tool(TOOL_NAME, TOOL_DESCRIPTION, inputSchema, async (args) => {
    try {
      // 技カテゴリを取得
      const moveEn =
        moveNameResolver.toEnglish(args.moveName) ??
        (moveNameResolver.hasEnglishName(args.moveName)
          ? args.moveName
          : null);
      if (moveEn === null) {
        const suggestions = moveNameResolver.suggestSimilar(args.moveName);
        const suggestionMessage =
          suggestions.length > 0
            ? ` もしかして: ${suggestions.join(", ")}`
            : "";
        throw new UserFacingError(
          `技「${args.moveName}」が見つかりません。${suggestionMessage}`,
        );
      }
      const moveEntry = movesById.get(toDataId(moveEn));
      if (moveEntry === undefined) {
        throw new UserFacingError(
          `技「${args.moveName}」はチャンピオンズでは使用できません。`,
        );
      }
      // 変化技は下で計算しないので、計算エンジンが持たない技をここで弾く。
      damageCalculator.resolveMoveNames([args.moveName]);

      // 防御側 HP を取得
      const { pokemon: defObj } = damageCalculator.createPokemonObject(args.defender);
      const defenderCurrentHp = defObj.curHP();

      const baseResult: DamageCalcResult | null =
        moveEntry.category === "Status"
          ? null
          : damageCalculator.calculate({
              attacker: args.attacker,
              defender: args.defender,
              moveName: args.moveName,
              conditions: args.conditions,
            });

      const ohkoChance =
        baseResult !== null
          ? calculateOhkoChance(baseResult.damage, defenderCurrentHp)
          : 0;
      const nHitKoRaw =
        baseResult === null
          ? Number.POSITIVE_INFINITY
          : isDamageNotRepeatable(moveEn)
            ? calculateNotRepeatableNHitKo(ohkoChance)
            : calculateNHitKo(baseResult.damage, defenderCurrentHp);
      const nHitKo = Number.isFinite(nHitKoRaw) ? nHitKoRaw : 0;

      // 変化技は survivalSpConfig 計算しない。0 ダメ技も計算不要（常に耐える）。
      let survivalSpConfig: SurvivalSpConfig | null = null;
      if (baseResult !== null && baseResult.max > 0) {
        const defenseKey = defenseKeyForMove(moveEntry.category);
        survivalSpConfig = findMinimalSurvivalSp(
          damageCalculator,
          args.attacker,
          args.defender,
          args.moveName,
          args.conditions,
          defenseKey,
        );
      }

      const output: DamageRangeOutput = {
        damage:
          baseResult !== null
            ? {
                min: baseResult.min,
                max: baseResult.max,
                percentage: {
                  min: baseResult.minPercent,
                  max: baseResult.maxPercent,
                },
              }
            : { min: 0, max: 0, percentage: { min: 0, max: 0 } },
        ohkoChance,
        nHitKo,
        survivalSpConfig,
        moveCategory: moveEntry.category,
        baseResult,
      };

      return withHint({ type: "text" as const, text: JSON.stringify(output) });
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
