const SUPER_FANG = "Super Fang";
const ENDEAVOR = "Endeavor";

/**
 * 同じダメージを続けて与えても確定数どおりに倒せない技か。
 * いかりのまえばは相手の残り HP の半分、がむしゃらは自分の残り HP との差なので、
 * 2 発目のダメージは 1 発目と変わる。
 */
export function isDamageNotRepeatable(moveName: string): boolean {
  return moveName === SUPER_FANG || moveName === ENDEAVOR;
}
