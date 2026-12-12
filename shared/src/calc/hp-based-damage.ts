import type { Pokemon } from "@smogon/calc";

const SUPER_FANG = "Super Fang";
const ENDEAVOR = "Endeavor";
const SHEER_COLD = "Sheer Cold";
const ONE_HIT_KO_MOVES: ReadonlySet<string> = new Set([
  "Fissure",
  "Horn Drill",
  SHEER_COLD,
  "Guillotine",
]);

const NO_DAMAGE = 0;
const SUPER_FANG_HP_DIVISOR = 2;
const SUPER_FANG_MIN_DAMAGE = 1;

/**
 * 相手や自分の残り HP でダメージが決まる技か。
 */
export function isHpBasedDamageMove(moveName: string): boolean {
  return (
    moveName === SUPER_FANG || moveName === ENDEAVOR || ONE_HIT_KO_MOVES.has(moveName)
  );
}

/**
 * 同じダメージを続けて与えても確定数どおりに倒せない技か。
 * いかりのまえばは相手の残り HP の半分、がむしゃらは自分の残り HP との差なので、
 * 2 発目のダメージは 1 発目と変わる。
 */
export function isDamageNotRepeatable(moveName: string): boolean {
  return moveName === SUPER_FANG || moveName === ENDEAVOR;
}

/**
 * 残り HP で決まる技のダメージを返す。技が失敗するときは 0 を返す。
 * タイプ相性やとくせいによる無効は、計算エンジンが判定したあとに呼ぶ前提で見ない。
 */
export function calculateHpBasedDamage(
  moveName: string,
  attacker: Pokemon,
  defender: Pokemon,
): number {
  if (moveName === SUPER_FANG) {
    return Math.max(
      SUPER_FANG_MIN_DAMAGE,
      Math.floor(defender.curHP() / SUPER_FANG_HP_DIVISOR),
    );
  }
  if (moveName === ENDEAVOR) {
    return Math.max(NO_DAMAGE, defender.curHP() - attacker.curHP());
  }
  const isBlockedBySturdy =
    defender.hasAbility("Sturdy") && !attacker.hasAbility("Mold Breaker");
  const isSheerColdOnIceType = moveName === SHEER_COLD && defender.hasType("Ice");
  if (isBlockedBySturdy || isSheerColdOnIceType) {
    return NO_DAMAGE;
  }
  return defender.curHP();
}
