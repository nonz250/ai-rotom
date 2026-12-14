import { UserFacingError } from "@ai-rotom/shared";
import type { AllMovesCalcInput, DamageCalcResult } from "@ai-rotom/shared";
import { learnsetProvider, movesById, toDataId } from "../data-store.js";
import type { MoveEntry } from "../data-store.js";
import { resolveConditions, resolveMove, resolveMoveName, resolvePokemon } from "./damage-input.js";
import { calculateMoveDamage } from "./move-damage.js";

const NO_DAMAGE = 0;

/** 技構成の指定にある技を英語名にそろえる。データにない名前と、計算機が持たない攻撃技はエラーにする。 */
function resolveSpecifiedMoveNames(moves: readonly string[]): string[] {
  const names = moves.map((name) => {
    const englishName = resolveMoveName(name);
    if (movesById.get(toDataId(englishName))?.category !== "Status") {
      resolveMove(name);
    }
    return englishName;
  });
  return [...new Set(names)];
}

function isDamagingMove(move: MoveEntry | undefined): move is MoveEntry {
  // 威力 0 の技は、固定ダメージや一撃必殺など威力で比べられない技なので、技構成の指定がなければ候補にしない。
  return move !== undefined && move.category !== "Status" && move.basePower > NO_DAMAGE;
}

function learnableMoveNames(attackerName: string): string[] {
  const learnableIds = learnsetProvider.getMoveIds(attackerName);
  // learnset が未整備のフォルムは技プールが分からないので、絞らずにすべての技を候補にする。
  const entries =
    learnableIds.size > 0
      ? [...learnableIds].map((id) => movesById.get(id))
      : [...movesById.values()];
  return entries.filter(isDamagingMove).map((move) => move.name);
}

/**
 * 攻撃側の技それぞれのダメージを新しい計算機で計算し、最大ダメージの大きい順に返す。
 * 変化技、計算機が計算できない技、ダメージを与えられない技は結果に含めない。
 */
export function calculateAllMoveDamages(args: AllMovesCalcInput): DamageCalcResult[] {
  const attacker = resolvePokemon(args.attacker);
  resolvePokemon(args.defender);
  resolveConditions(args.conditions);

  const moveNames =
    args.attacker.moves !== undefined && args.attacker.moves.length > 0
      ? resolveSpecifiedMoveNames(args.attacker.moves)
      : learnableMoveNames(attacker.englishName);

  const results: DamageCalcResult[] = [];
  for (const moveName of moveNames) {
    try {
      const { result } = calculateMoveDamage({ ...args, moveName });
      if (result.max > NO_DAMAGE) {
        results.push(result);
      }
    } catch (error: unknown) {
      // ポケモンとバトル条件は先に確かめたので、ここで出るのは技を計算できない理由だけになる。
      if (!(error instanceof UserFacingError)) throw error;
    }
  }
  return results.sort((a, b) => b.max - a.max);
}
