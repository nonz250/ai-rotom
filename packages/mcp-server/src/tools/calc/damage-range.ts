import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { calculateSurvivalStatPoints, getMoves } from "@nonz250/pokemon-damage-calculator";
import type { CalculateDamageInput, StatPoints } from "@nonz250/pokemon-damage-calculator";
import {
  nameInputSchema,
  conditionsSchema,
  damagePokemonSchema,
  hitsSchema,
  isPowerDoubledSchema,
  turnOrderSchema,
} from "@ai-rotom/shared";
import type { DamageCalcResult, StatId } from "@ai-rotom/shared";
import type { MoveCategory } from "../../data-store.js";
import { describeDamageAssumptions, NO_EFFECT_DESCRIPTION } from "../../calc/damage-assumptions.js";
import type { ResolvedPokemon } from "../../calc/damage-input.js";
import { damageNotices } from "../../calc/damage-notices.js";
import { calculateMoveDamage } from "../../calc/move-damage.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withNotices } from "../../tool-response-hint.js";

const ONE_USE = 1;
const NO_DAMAGE = 0;

const PARTY_HIT_POWER = "party-base-attack";
const UNKNOWN_COUNT_POWER_FORMULAS: ReadonlySet<string> = new Set([
  "times-hit-total",
  "fainted-allies-total",
]);

const STAT_IDS: Readonly<Record<keyof StatPoints, StatId>> = {
  h: "hp",
  a: "atk",
  b: "def",
  c: "spa",
  d: "spd",
  s: "spe",
};

const TOOL_NAME = "analyze_damage_range";
const TOOL_DESCRIPTION =
  "ダメージ計算を逆引きして、防御側を耐えさせるために必要な最小 SP 配分を探索する。"
  + "`damage` には min/max ダメージと % を、`nHitKo` には確定 X 発の数を、"
  + "`survivalSpConfig` には確定耐えに必要な最小 SP 配分を返す。"
  + "survivalSpConfig の defenseSp は、defenseStat が def ならぼうぎょ、spd ならとくぼうに振る SP である。"
  + "サイコショックは特殊技だがぼうぎょで受けるので def になる。振る能力は moveCategory ではなく defenseStat で確かめる。"
  + "防御側の残り HP (currentHp) を指定すると、確定数は残り HP に対して出し、SP 配分は HP 満タンとして探索する。"
  + "survivalSpConfig は、当たる回数が変わる連続技なら、hits を省略すると最大の回数が当たる前提で探し、指定するとその回数で探す。攻撃側がスキルリンクなら、どちらも最大の回数で探す。ダブルのドラゴンアローも、hits を省略すると damage は 1 発、配分は 2 発で出すので、1 発を耐える配分は hits に 1 を指定して探す。"
  + "きまぐレーザーの survivalSpConfig は、isPowerDoubled を省略すると威力 80 の 1 回を、true にすると 2 倍の威力の 1 回を耐える配分である。"
  + "いかりのまえば・がむしゃら・にぎりつぶす・ハードプレス・なげつけるの nHitKo は、1 発で確実に倒せるときだけ 1 にし、それ以外は 0 にする。"
  + "ふくろだたきは何発当たるか、ふんどのこぶしとおはかまいりは威力を決められないので、survivalSpConfig を null にする。"
  + "シェルアームズは SP の振り方で物理技と特殊技が入れ替わるので、耐えられる配分があっても survivalSpConfig を null にする。"
  + NO_EFFECT_DESCRIPTION
  + "技の失敗なら、技が成功する条件を入力して計算し直す。"
  + "survivalSpConfig が null のとき、baseResult.hasNoEffect が true なら、技のダメージがなく SP を振る必要がない。"
  + "false なら、ふくろだたき・ふんどのこぶし・おはかまいり・シェルアームズは配分を決められないという意味で、ほかの技は確定で耐えられる配分がないという意味である。"
  + "配分は、HP と技を受ける防御の SP を振り直し、defender の evs に指定したほかの能力の SP を残して探す。ほかの能力の SP を減らすと、配分が見つかることがある。"
  + "入力で受け取らない条件は、配分を探すときも満たしていないものとする。攻撃側の特性がそうだいしょうなら、倒れた味方がいると、返した配分でも倒れることがある。"
  + "includeResidualDamage を true にすると、nHitKo にも koChance と同じくターンの経過での HP の増減を含め、回復で倒しきれないときは nHitKo を 0 にする。survivalSpConfig は 1 回の使用を耐える配分なので変わらない。"
  + "koChance が「確定なし」のときは nHitKo を null にする。null は倒せないという意味ではなく、乱数で倒せる回数と確率を baseResult の koChance で確かめる。"
  + "ポケモンチャンピオンズ仕様（SP 各 0-32 / 合計 0-66）で計算。"
  + "正確な計算のため攻撃側・防御側の ability / item の指定を推奨。"
  + describeDamageAssumptions("damage・nHitKo・ohkoChance ");

const inputSchema = toolInput({
  attacker: damagePokemonSchema.describe("攻撃側ポケモン"),
  defender: damagePokemonSchema.describe("防御側ポケモン"),
  moveName: nameInputSchema.describe("技名（日本語 or 英語）"),
  hits: hitsSchema,
  isPowerDoubled: isPowerDoubledSchema,
  conditions: conditionsSchema.optional().describe("バトル条件"),
  turnOrder: turnOrderSchema.optional().describe("攻撃側の行動順"),
});

interface DamageInfo {
  min: number;
  max: number;
  percentage: { min: number; max: number };
}

interface SurvivalSpConfig {
  hpSp: number;
  defenseSp: number;
  defenseStat: StatId;
  /** SP 振り後に Plus の性格補正を適用するとさらに有利になる場合の候補 */
  naturePlus: "def" | "spd" | "hp" | null;
}

export interface DamageRangeOutput {
  damage: DamageInfo;
  ohkoChance: number;
  /** 乱数でしか倒せなければ null。倒しきれないときと、確定数を数えない技で 1 発で確実に倒せないときは 0。 */
  nHitKo: number | null;
  survivalSpConfig: SurvivalSpConfig | null;
  moveCategory: Exclude<MoveCategory, "Status">;
  /** 基準となるダメージ計算結果 */
  baseResult: DamageCalcResult;
}

/**
 * 防御側が HP 満タンから 1 回の使用を確定で耐える HP と防御の SP のうち、合計が最小のものを返す。
 * 連続技は、回数の指定がなければ最大の回数が当たる前提で探す。合計が同じなら HP の少ないほうを選ぶ。
 * 手持ちで発数が決まる技は、何発当たるか決められないので null を返す。
 * 攻撃を受けた回数や倒れた味方の数で威力が決まる技も、威力を決められないので null を返す。
 * SP の振り方で分類が入れ替わる技も、片方の防御の SP だけでは最小の配分を決められないので null を返す。
 */
function findMinimalSurvivalSp(
  input: CalculateDamageInput,
  defender: ResolvedPokemon,
): SurvivalSpConfig | null {
  const move = getMoves(input.moveId);
  // 手持ちを受け取らないので計算エンジンは使用者 1 匹ぶんの 1 発で探す。その配分でも、手持ちの数だけ当たると倒れることがある。
  if (move?.hitPowerFormula === PARTY_HIT_POWER) return null;
  // このツールは攻撃を受けた回数も倒れた味方の数も受け取らないので、計算エンジンはどちらも 0 の最小の威力で探す。数が増えると威力が上がり、倒れることがある。
  if (move?.powerFormula !== undefined && UNKNOWN_COUNT_POWER_FORMULAS.has(move.powerFormula)) {
    return null;
  }
  // 計算エンジンは入力の状態で決まる分類の防御だけを探す。その防御を上げるともう一方の分類に変わり、耐えられる配分があっても見つからないことがある。
  if (move?.usesStrongerCategory === true) return null;
  // 計算エンジンの耐久調整は満タンから探し、残り HP を渡すと例外にする。
  const { currentHp: _currentHp, ...fullHpDefender } = defender.pokemon;
  // 計算エンジンが回数を省いたときに使う回数は、最大とは限らない。確定で耐えるかは最も多く当たったときで決まる。
  const hits = input.hits ?? move?.hits?.max;
  const result = calculateSurvivalStatPoints(
    { ...input, defender: fullHpDefender, hits },
    { sp: defender.build.sp, natureId: defender.build.natureId },
    ONE_USE,
  );
  let best: SurvivalSpConfig | null = null;
  for (const sp of result.statPoints) {
    const defenseSp = sp[result.defenseStatKey];
    if (best === null || sp.h + defenseSp < best.hpSp + best.defenseSp) {
      best = { hpSp: sp.h, defenseSp, defenseStat: STAT_IDS[result.defenseStatKey], naturePlus: null };
    }
  }
  return best;
}

export function registerDamageRangeTool(server: McpServer): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      const { input, defender, moveCategory, ohkoChance, nHitKo, result } =
        calculateMoveDamage(args);

      const output: DamageRangeOutput = {
        damage: {
          min: result.min,
          max: result.max,
          percentage: { min: result.minPercent, max: result.maxPercent },
        },
        ohkoChance,
        nHitKo,
        survivalSpConfig: result.max > NO_DAMAGE ? findMinimalSurvivalSp(input, defender) : null,
        moveCategory,
        baseResult: result,
      };

      return withNotices(
        output,
        damageNotices([args.attacker, args.defender], {
          attackers: [args.attacker],
          conditions: args.conditions,
          acceptsFieldConditions: true,
        }),
      );
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
