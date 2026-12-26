import { getLearnset, getMoves } from "@nonz250/pokemon-damage-calculator";
import type { MoveId, PokemonId } from "@nonz250/pokemon-damage-calculator";
import { UserFacingError } from "@ai-rotom/shared";
import type { AllMovesCalcInput, DamageCalcResult } from "@ai-rotom/shared";
import { getMoveEntry } from "../data-store.js";
import { resolveMoveId } from "../name-resolvers.js";
import { resolveConditions, resolvePokemon } from "./damage-input.js";
import {
  calculateMoveRolls,
  completeMoveDamage,
  isDamageTakenOrStockpileMove,
  isOneHitKnockOutMove,
  type MoveRolls,
} from "./move-damage.js";

const NO_DAMAGE = 0;

export function resolveSpecifiedMoveIds(moves: readonly string[]): MoveId[] {
  return [...new Set(moves.map((name) => resolveMoveId(name)))];
}

/**
 * 技構成の指定がないときに候補にする技か。固定ダメージ・一撃必殺・受けたダメージで決まる技と、
 * たくわえた回数で決まる技は、威力で比べられないか計算できないので外す。
 */
function isComparableMove(moveId: MoveId): boolean {
  const move = getMoves(moveId);
  return (
    move !== undefined &&
    move.category !== "status" &&
    move.fixedDamage === undefined &&
    !isDamageTakenOrStockpileMove(move)
  );
}

function comparableMoveIds(pokemonId: PokemonId): MoveId[] {
  // 覚える技のデータがないポケモンの候補を全技にすると、覚えない技が最大ダメージの技に選ばれ、CPU 時間も数倍かかる。
  return (getLearnset(pokemonId) ?? []).filter(isComparableMove);
}

function rankMovesByMaxDamage(args: AllMovesCalcInput): MoveRolls[] {
  const attacker = resolvePokemon(args.attacker);
  resolvePokemon(args.defender);
  resolveConditions(args.conditions);

  const moveIds =
    args.attacker.moves !== undefined && args.attacker.moves.length > 0
      ? resolveSpecifiedMoveIds(args.attacker.moves)
      : comparableMoveIds(attacker.entry.id);

  const ranked: MoveRolls[] = [];
  for (const moveId of moveIds) {
    try {
      const moveRolls = calculateMoveRolls({ ...args, moveName: getMoveEntry(moveId).name });
      if (moveRolls.max > NO_DAMAGE) {
        ranked.push(moveRolls);
      }
    } catch (error: unknown) {
      // ポケモンとバトル条件は先に確かめたので、ここで出るのは技を計算できない理由だけになる。
      if (!(error instanceof UserFacingError)) throw error;
    }
  }
  return ranked.sort((a, b) => b.max - a.max);
}

/**
 * 攻撃側の技それぞれのダメージを新しい計算機で計算し、最大ダメージの大きい順に返す。
 * 変化技、受けたダメージやたくわえた回数で決まる技、ダメージを与えられない技は結果に含めない。
 */
export function calculateAllMoveDamages(args: AllMovesCalcInput): DamageCalcResult[] {
  return rankMovesByMaxDamage(args).map((moveRolls) => completeMoveDamage(moveRolls).result);
}

export function calculateMaxDamageMove(args: AllMovesCalcInput): DamageCalcResult | undefined {
  const ranked = rankMovesByMaxDamage(args);
  // rankMovesByMaxDamage の中で外すと、技をすべて並べるツールの結果からも一撃必殺の技が消える。
  const best = ranked.find(({ move }) => !isOneHitKnockOutMove(getMoves(move.id))) ?? ranked.at(0);
  return best === undefined ? undefined : completeMoveDamage(best).result;
}
