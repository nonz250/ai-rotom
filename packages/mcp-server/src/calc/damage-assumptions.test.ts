import {
  calculateDamage,
  calculateDamageFactors,
  calculateKnockOut,
  calculateKnockOutDamage,
  calculateKnockOutProbability,
} from "@nonz250/pokemon-damage-calculator";
import type { CalculateDamageInput } from "@nonz250/pokemon-damage-calculator";
import type { ConditionsInput, PokemonInput, TurnOrderInput } from "@ai-rotom/shared";
import { MAX_STAT_POINT_PER_STAT } from "@ai-rotom/shared";
import { describe, expect, it } from "vitest";
import { describeDamageAssumptions } from "./damage-assumptions";
import { calculateMoveDamage } from "./move-damage";

const GARCHOMP: PokemonInput = { name: "ガブリアス", ability: "さめはだ" };
const HIPPOWDON: PokemonInput = { name: "カバルドン" };
const SNORLAX: PokemonInput = { name: "カビゴン", ability: "あついしぼう" };

const NO_FAINTED_ALLIES = 0;
const ONE_FAINTED_ALLY = 1;
const DOUBLED = 2;
const ONE_AND_A_HALF = 1.5;
const TEN_PERCENT_UP = 1.1;
const ONE_RANK_UP = 1;
const ONE_RANK_DOWN = -1;

const assumptions = describeDamageAssumptions("damage");

interface Attack {
  attacker: PokemonInput;
  defender: PokemonInput;
  moveName: string;
  conditions?: ConditionsInput;
  turnOrder?: TurnOrderInput;
}

function damageOf(attack: Attack): number[] {
  return calculateMoveDamage(attack).result.damage;
}

function damageWithState(attack: Attack, state: Partial<CalculateDamageInput>): number[] {
  return calculateDamage({ ...calculateMoveDamage(attack).input, ...state });
}

/** 威力と攻撃の補正を掛け合わせた値。技によって威力に掛かるか攻撃に掛かるかが違うので、まとめて比べる。 */
function offensePowerOf(input: CalculateDamageInput): number {
  const formula = calculateDamageFactors(input)!.formula!;
  const [hit] = formula.hits;
  return formula.attack * hit!.power * hit!.powerModifier;
}

describe("連続技の当たる回数", () => {
  it("回数を受け取る 2 つのツールを案内する", () => {
    expect(assumptions).toContain(
      "回数を変えるには calculate_damage_single か analyze_damage_range の hits で指定する。",
    );
  });
});

describe("入力で受け取らない条件", () => {
  it.each<{
    label: string;
    attack: Attack;
    state: Partial<CalculateDamageInput>;
    multiplier: number;
    effect: string;
  }>([
    {
      label: "ゆきなだれ",
      attack: { attacker: GARCHOMP, defender: HIPPOWDON, moveName: "ゆきなだれ" },
      state: { isAttackerDamagedThisTurn: true },
      multiplier: DOUBLED,
      effect: "ゆきなだれは相手の技でダメージを受けたターン",
    },
    {
      label: "ダメおし",
      attack: { attacker: GARCHOMP, defender: HIPPOWDON, moveName: "ダメおし" },
      state: { isDefenderDamagedThisTurn: true },
      multiplier: DOUBLED,
      effect: "ダメおしは相手がすでにダメージを受けたターン",
    },
    {
      label: "じだんだ",
      attack: { attacker: GARCHOMP, defender: HIPPOWDON, moveName: "じだんだ" },
      state: { isAttackerMoveFailedLastTurn: true },
      multiplier: DOUBLED,
      effect: "じだんだ・やけっぱちは技が失敗した次のターンに、威力が 2 倍になる。",
    },
    {
      label: "やけっぱち",
      attack: { attacker: GARCHOMP, defender: HIPPOWDON, moveName: "やけっぱち" },
      state: { isAttackerMoveFailedLastTurn: true },
      multiplier: DOUBLED,
      effect: "じだんだ・やけっぱちは技が失敗した次のターンに、威力が 2 倍になる。",
    },
    {
      label: "りんしょう",
      attack: { attacker: GARCHOMP, defender: HIPPOWDON, moveName: "りんしょう" },
      state: { isMoveAlreadyUsedThisTurn: true },
      multiplier: DOUBLED,
      effect: "りんしょうはほかのポケモンが先に使ったターン",
    },
    {
      label: "うっぷんばらし",
      attack: { attacker: GARCHOMP, defender: HIPPOWDON, moveName: "うっぷんばらし" },
      state: { isAttackerRanksLoweredThisTurn: true },
      multiplier: DOUBLED,
      effect: "うっぷんばらしは能力を下げられたターン",
    },
    {
      label: "はりこみ",
      attack: {
        attacker: { name: "マフィティフ", ability: "はりこみ" },
        defender: HIPPOWDON,
        moveName: "かみくだく",
      },
      state: { isDefenderSwitchedIn: true },
      multiplier: DOUBLED,
      effect: "はりこみは交代で出てきた相手に攻撃と特攻が 2 倍",
    },
    {
      label: "もらいびの発動後",
      attack: {
        attacker: { name: "ウインディ", ability: "もらいび" },
        defender: GARCHOMP,
        moveName: "かえんほうしゃ",
      },
      state: { isAttackerFireBoosted: true },
      multiplier: ONE_AND_A_HALF,
      effect: "もらいびは発動後のほのお技で攻撃と特攻が 1.5 倍",
    },
    {
      label: "じゅうでん状態",
      attack: { attacker: { name: "サンダース" }, defender: SNORLAX, moveName: "10まんボルト" },
      state: { isAttackerCharged: true },
      multiplier: DOUBLED,
      effect: "じゅうでん状態はでんき技の威力が 2 倍",
    },
    {
      label: "てだすけ",
      attack: {
        attacker: GARCHOMP,
        defender: HIPPOWDON,
        moveName: "じしん",
        conditions: { battleFormat: "doubles" },
      },
      state: { isHelpingHand: true },
      multiplier: ONE_AND_A_HALF,
      effect: "てだすけは威力が 1.5 倍",
    },
    {
      label: "そうだいしょうの倒れた味方",
      attack: {
        attacker: { name: "ドドゲザン", ability: "そうだいしょう" },
        defender: HIPPOWDON,
        moveName: "ドゲザン",
      },
      state: { faintedAllies: ONE_FAINTED_ALLY },
      multiplier: TEN_PERCENT_UP,
      effect: "そうだいしょうは倒れた味方の数を 0 とみなして出す",
    },
  ])("$labelは満たしていないものとして計算し、説明に書く", ({ attack, state, multiplier, effect }) => {
    const { input } = calculateMoveDamage(attack);

    expect(Math.max(...damageOf(attack))).toBeLessThan(Math.max(...damageWithState(attack, state)));
    expect(offensePowerOf({ ...input, ...state }) / offensePowerOf(input)).toBeCloseTo(multiplier);
    expect(assumptions).toContain(effect);
  });

  it("そうだいしょうは、倒れた味方が 0 匹のときと同じダメージになる", () => {
    const attack: Attack = {
      attacker: { name: "ドドゲザン", ability: "そうだいしょう" },
      defender: HIPPOWDON,
      moveName: "ドゲザン",
    };

    expect(damageOf(attack)).toEqual(damageWithState(attack, { faintedAllies: NO_FAINTED_ALLIES }));
    expect(damageOf(attack)).toEqual(
      damageOf({ ...attack, attacker: { name: "ドドゲザン", ability: "まけんき" } }),
    );
  });

  it.each(["ゆきなだれ", "ダメおし", "じだんだ", "やけっぱち", "りんしょう", "うっぷんばらし"])(
    "%sは、相手より後に動く指定をしても威力が上がらない",
    (moveName) => {
      const attack: Attack = { attacker: GARCHOMP, defender: HIPPOWDON, moveName };
      const turnOrder = { isAttackerMovingAfterDefender: true, isAttackerMovingLast: true };

      expect(damageOf({ ...attack, turnOrder })).toEqual(damageOf(attack));
    },
  );

  it("とうそうしんは、威力に関わらない特性と同じダメージになる", () => {
    const attack: Attack = {
      attacker: { name: "レントラー", ability: "とうそうしん" },
      defender: SNORLAX,
      moveName: "かみくだく",
    };

    expect(damageOf(attack)).toEqual(
      damageOf({ ...attack, attacker: { name: "レントラー", ability: "いかく" } }),
    );
    expect(assumptions).toContain("とうそうしんは性別を考えず、威力を変えずに出す。");
  });
});

describe("サーバーの案内に書く、入力で受け取らない条件", () => {
  const CORVIKNIGHT: PokemonInput = { name: "アーマーガア", ability: "プレッシャー" };
  const METAGROSS: PokemonInput = { name: "メタグロス", ability: "クリアボディ" };
  const SNORLAX_EARTHQUAKE: Attack = {
    attacker: SNORLAX,
    defender: METAGROSS,
    moveName: "じしん",
  };
  const GARCHOMP_EARTHQUAKE_IN_DOUBLES: Attack = {
    ...SNORLAX_EARTHQUAKE,
    attacker: GARCHOMP,
    conditions: { battleFormat: "doubles" },
  };
  const NO_DAMAGE = 0;
  const ONE_USE = 1;
  const NEVER = 0;
  const THIRD_USE = 3;
  const TWO_RANKS_UP = 2;
  const NO_CRITICAL_STAGE = 0;
  const ONE_CRITICAL_STAGE = 1;
  const CRITICAL_CHANCE = 1 / 24;
  const CRITICAL_CHANCE_AT_ONE_STAGE = 1 / 8;
  /** ダブルのガブリアスのじしんは、急所でなければ 84〜102、急所なら 126 以上なので、急所のときだけ 1 回で倒せる。 */
  const HP_ONLY_CRITICAL_HIT_CAN_KNOCK_OUT = 110;

  function rangeOf(damage: number[]): { min: number; max: number } {
    return { min: Math.min(...damage), max: Math.max(...damage) };
  }

  it.each<{
    label: string;
    attack: Attack;
    state: Partial<CalculateDamageInput>;
    without: { min: number; max: number };
    withState: { min: number; max: number };
  }>([
    {
      label: "じゅうりょく",
      attack: { attacker: GARCHOMP, defender: CORVIKNIGHT, moveName: "じしん" },
      state: { isGravity: true },
      without: { min: 0, max: 0 },
      withState: { min: 134, max: 162 },
    },
    {
      label: "攻撃側のおいかぜ",
      attack: {
        attacker: { name: "ライチュウ", ability: "せいでんき" },
        defender: CORVIKNIGHT,
        moveName: "エレキボール",
      },
      state: { isAttackerTailwind: true },
      without: { min: 72, max: 86 },
      withState: { min: 96, max: 114 },
    },
    {
      label: "防御側のおいかぜ",
      attack: { attacker: METAGROSS, defender: GARCHOMP, moveName: "ジャイロボール" },
      state: { isDefenderTailwind: true },
      without: { min: 27, max: 33 },
      withState: { min: 52, max: 63 },
    },
    {
      label: "フレンドガード",
      attack: GARCHOMP_EARTHQUAKE_IN_DOUBLES,
      state: { isFriendGuarded: true },
      without: { min: 84, max: 102 },
      withState: { min: 63, max: 76 },
    },
    {
      label: "味方のはがねのせいしん",
      attack: { attacker: METAGROSS, defender: SNORLAX, moveName: "アイアンヘッド" },
      state: { hasSteelySpiritAlly: true },
      without: { min: 84, max: 99 },
      withState: { min: 124, max: 147 },
    },
    {
      label: "味方のプラス・マイナス",
      attack: {
        attacker: { name: "デデンネ", ability: "プラス" },
        defender: CORVIKNIGHT,
        moveName: "10まんボルト",
      },
      state: { hasPlusMinusAlly: true },
      without: { min: 102, max: 120 },
      withState: { min: 146, max: 174 },
    },
    {
      label: "防御側のちいさくなる",
      attack: { ...SNORLAX_EARTHQUAKE, moveName: "のしかかり" },
      state: { defenderState: { minimized: true } },
      without: { min: 21, max: 25 },
      withState: { min: 42, max: 50 },
    },
    {
      label: "防御側のまもる",
      attack: SNORLAX_EARTHQUAKE,
      state: { defenderState: { protected: true } },
      without: { min: 68, max: 80 },
      withState: { min: 0, max: 0 },
    },
    {
      label: "防御側がきょけんとつげきを使った直後の状態",
      attack: SNORLAX_EARTHQUAKE,
      state: { defenderState: { defenseless: true } },
      without: { min: 68, max: 80 },
      withState: { min: 136, max: 160 },
    },
    {
      label: "持ち物のメトロノームで計算の前に同じ技を続けて使った回数",
      attack: { ...SNORLAX_EARTHQUAKE, attacker: { ...GARCHOMP, item: "メトロノーム" } },
      state: { consecutiveUses: THIRD_USE },
      without: { min: 116, max: 138 },
      withState: { min: 162, max: 193 },
    },
    {
      label: "ダブルで技の対象になるポケモンが場に 1 匹しかいない状況",
      attack: GARCHOMP_EARTHQUAKE_IN_DOUBLES,
      state: { isLoneTarget: true },
      without: { min: 84, max: 102 },
      withState: { min: 116, max: 138 },
    },
  ])("$label は、ないときのダメージになる", ({ attack, state, without, withState }) => {
    expect(rangeOf(damageOf(attack))).toEqual(without);
    expect(rangeOf(damageWithState(attack, state))).toEqual(withState);
  });

  it.each<{
    label: string;
    attack: Attack;
    defenderState: Partial<CalculateDamageInput["defender"]>;
    hasNoEffect: boolean;
  }>([
    {
      label: "ねをはる",
      attack: { attacker: GARCHOMP, defender: CORVIKNIGHT, moveName: "じしん" },
      defenderState: { ingrained: true },
      hasNoEffect: true,
    },
    {
      label: "でんじふゆう",
      attack: SNORLAX_EARTHQUAKE,
      defenderState: { magnetRisen: true },
      hasNoEffect: false,
    },
    {
      label: "みずびたしによるタイプの変化",
      attack: { attacker: METAGROSS, defender: GARCHOMP, moveName: "かみなりパンチ" },
      defenderState: { types: ["Water"] },
      hasNoEffect: true,
    },
  ])("$label は、ないときの相性で計算し、あるときと技の有効・無効が逆になる", ({ attack, defenderState, hasNoEffect }) => {
    const { input, result } = calculateMoveDamage(attack);
    const changed = calculateDamage({ ...input, defender: { ...input.defender, ...defenderState } });

    expect(result.hasNoEffect).toBe(hasNoEffect);
    expect(Math.max(...changed) === NO_DAMAGE).toBe(!hasNoEffect);
  });

  it.each<{
    label: string;
    attack: Attack;
    defenderState: CalculateDamageInput["defenderState"];
    without: number;
    withState: number;
  }>([
    {
      label: "防御側のみがわり",
      attack: SNORLAX_EARTHQUAKE,
      defenderState: { substitute: true },
      without: 3,
      withState: 4,
    },
    {
      label: "防御側のこらえる",
      attack: {
        ...SNORLAX_EARTHQUAKE,
        attacker: {
          ...GARCHOMP,
          evs: { atk: MAX_STAT_POINT_PER_STAT },
          boosts: { atk: TWO_RANKS_UP },
        },
      },
      defenderState: { endured: true },
      without: 1,
      withState: 2,
    },
  ])("$label は、ないときの確定数になる", ({ attack, defenderState, without, withState }) => {
    const { input, result } = calculateMoveDamage(attack);

    const { guaranteedHits } = calculateKnockOut(
      calculateKnockOutDamage({ ...input, defenderState }),
      input.defender.realStats.h,
    );

    expect(result.koChance).toMatch(new RegExp(`^確定 ${without} 発`));
    expect(guaranteedHits).toBe(withState);
  });

  it("item を省略したポケモンのかるわざは、発動して素早さが 2 倍になる前のダメージになる", () => {
    const hawlucha: PokemonInput = { name: "ルチャブル", ability: "かるわざ" };
    const attack: Attack = { attacker: METAGROSS, defender: hawlucha, moveName: "ジャイロボール" };
    const { input } = calculateMoveDamage(attack);

    const withUnburden = damageWithState(attack, {
      defender: { ...input.defender, consumedItem: true },
    });
    const withDoubledSpeed = damageOf({
      ...attack,
      defender: { ...hawlucha, boosts: { spe: TWO_RANKS_UP } },
    });

    expect(withUnburden).toEqual(withDoubledSpeed);
    expect(damageOf(attack)).not.toEqual(withUnburden);
  });

  it.each([
    { label: "急所に当たる確率", criticalStage: NO_CRITICAL_STAGE, criticalChance: CRITICAL_CHANCE },
    { label: "急所ランク", criticalStage: ONE_CRITICAL_STAGE, criticalChance: CRITICAL_CHANCE_AT_ONE_STAGE },
  ])("$label は確定数に含めず、急所でしか倒せない相手は 1 回では倒せない", ({ criticalStage, criticalChance }) => {
    const { input, ohkoChance } = calculateMoveDamage({
      ...GARCHOMP_EARTHQUAKE_IN_DOUBLES,
      defender: { ...METAGROSS, currentHp: HP_ONLY_CRITICAL_HIT_CAN_KNOCK_OUT },
    });

    const withCriticalHits = calculateKnockOutProbability(
      calculateKnockOutDamage({ ...input, isCriticalByChance: true, criticalStage }),
      HP_ONLY_CRITICAL_HIT_CAN_KNOCK_OUT,
      ONE_USE,
    );

    expect(ohkoChance).toBe(NEVER);
    expect(withCriticalHits).toBeCloseTo(criticalChance);
  });
});

describe("技を受けると次のダメージが変わる特性の相手への確定数", () => {
  /** おやこあいが 2 回目も続くときだけ、メガガルーラのかみくだくが HP 165 の相手を 2 回で倒せる SP。 */
  const ATK_SP_TO_KNOCK_OUT_IN_TWO = 16;

  it.each([
    {
      label: "ぼうぎょが上がるじきゅうりょく",
      attacker: { ...GARCHOMP, evs: { atk: MAX_STAT_POINT_PER_STAT } },
      defender: { name: "バンバドロ", ability: "じきゅうりょく" },
      moveName: "じしん",
      damage: { min: 85, max: 102 },
      koChance: "確定 3 発",
    },
    {
      label: "ぼうぎょが下がるくだけるよろい",
      attacker: GARCHOMP,
      defender: { name: "エアームド", ability: "くだけるよろい" },
      moveName: "げきりん",
      damage: { min: 32, max: 38 },
      koChance: "確定 6 発 / 乱数 5 発 (62.2%)",
    },
    {
      label: "技のタイプに変わるへんしょく",
      attacker: GARCHOMP,
      defender: { name: "カクレオン", ability: "へんしょく" },
      moveName: "ドラゴンクロー",
      damage: { min: 76, max: 90 },
      koChance: "確定 3 発 / 乱数 2 発 (37.9%)",
    },
    {
      label: "攻撃側のおやこあいをなくすミイラ",
      attacker: { name: "メガガルーラ", evs: { atk: ATK_SP_TO_KNOCK_OUT_IN_TWO } },
      defender: { name: "デスカーン", ability: "ミイラ" },
      moveName: "かみくだく",
      damage: { min: 74, max: 90 },
      koChance: "確定 3 発 / 乱数 2 発 (32.1%)",
    },
    {
      label: "攻撃側のおやこあいと入れ替わるさまようたましい",
      attacker: { name: "メガガルーラ", evs: { atk: ATK_SP_TO_KNOCK_OUT_IN_TWO } },
      defender: { name: "デスバーン", ability: "さまようたましい" },
      moveName: "かみくだく",
      damage: { min: 74, max: 90 },
      koChance: "確定 3 発 / 乱数 2 発 (32.1%)",
    },
    {
      label: "グラスフィールドにするこぼれダネ",
      attacker: GARCHOMP,
      defender: { name: "オリーヴァ", ability: "こぼれダネ" },
      moveName: "じしん",
      damage: { min: 39, max: 46 },
      koChance: "確定 5 発",
    },
    {
      label: "砂嵐にするすなはき",
      attacker: { name: "ポワルン" },
      defender: { name: "サダイジャ", ability: "すなはき" },
      moveName: "ウェザーボール",
      damage: { min: 30, max: 36 },
      koChance: "確定 6 発 / 乱数 5 発 (0.1% 未満)",
    },
  ])(
    "$label の相手も、1 回目のダメージが続くものとして「$koChance」と数える",
    ({ attacker, defender, moveName, damage, koChance }) => {
      const { result } = calculateMoveDamage({
        attacker,
        defender: { ...defender, evs: { hp: MAX_STAT_POINT_PER_STAT } },
        moveName,
      });

      expect(result).toMatchObject({ ...damage, koChance });
    },
  );

  it("1 回目のダメージが続くものとして数える技、持ち物、特性を説明に書く", () => {
    expect(assumptions).toContain(
      "確定数は、1 回目のダメージが 2 回目以降も続くものとして数える。はたきおとすなどの技、ノーマルジュエル、相手のとびだすハバネロ・じきゅうりょく・くだけるよろい・へんしょく・ミイラ・さまようたましい・こぼれダネ・すなはきなどでダメージが変わる場合も、同様に数える。持ち物のメトロノームの倍率は、固定ダメージの技を除き、確定数でだけ使うたびに上げる。",
    );
  });
});

describe("へんげんじざいとリベロ", () => {
  it.each([
    { name: "ゲッコウガ", ability: "へんげんじざい", otherAbility: "げきりゅう", moveName: "れいとうビーム" },
    { name: "エースバーン", ability: "リベロ", otherAbility: "もうか", moveName: "とびひざげり" },
  ])(
    "$abilityは、元のタイプと違う技でもタイプ一致で計算する",
    ({ name, ability, otherAbility, moveName }) => {
      const isStabWith = (abilityName: string) =>
        calculateMoveDamage({
          attacker: { name, ability: abilityName },
          defender: GARCHOMP,
          moveName,
        }).result.isStab;

      expect(isStabWith(otherAbility)).toBe(false);
      expect(isStabWith(ability)).toBe(true);
      expect(assumptions).toContain(
        "へんげんじざい・リベロは発動前の前提で、使う技をタイプ一致で出す。",
      );
    },
  );
});

describe("2 回目のダメージが変わる技の確定数", () => {
  it("確定 1 発でも乱数 1 発でもなければ koChance を空にすることを説明に書く", () => {
    expect(assumptions).toContain(
      "いかりのまえば・がむしゃら・にぎりつぶす・ハードプレスは 2 回目のダメージが変わり、なげつけるは持ち物がなくなるので、確定 1 発か乱数 1 発以外では koChance を空にする。",
    );
  });
});

describe("使うとタイプを失う技", () => {
  it.each([
    { name: "ゲッコウガ", ability: "へんげんじざい", moveName: "もえつきる", hasNoEffect: true },
    { name: "エースバーン", ability: "リベロ", moveName: "でんこうそうげき", hasNoEffect: true },
    { name: "エースバーン", ability: "リベロ", moveName: "もえつきる", hasNoEffect: false },
  ])(
    "$ability の$name の$moveName は、元のタイプに技のタイプがなければ失敗し、その前提を説明に書く",
    ({ name, ability, moveName, hasNoEffect }) => {
      const { result } = calculateMoveDamage({ attacker: { name, ability }, defender: SNORLAX, moveName });

      expect(result.hasNoEffect).toBe(hasNoEffect);
      expect(assumptions).toContain(
        "もえつきる・でんこうそうげきは、元のタイプに技のタイプがなければ失敗して 0 ダメージになる。",
      );
    },
  );
});

describe("メトロノームの倍率", () => {
  it("1 回のダメージは変わらず、確定数でだけ使うたびに上がり、その前提を説明に書く", () => {
    const earthquake = (item?: string) =>
      calculateMoveDamage({
        attacker: { ...GARCHOMP, item },
        defender: { ...SNORLAX, evs: { hp: MAX_STAT_POINT_PER_STAT, def: MAX_STAT_POINT_PER_STAT } },
        moveName: "じしん",
      }).result;

    expect(earthquake("メトロノーム").damage).toEqual(earthquake().damage);
    expect(earthquake().koChance).toBe("確定 4 発");
    expect(earthquake("メトロノーム").koChance).toBe("確定 4 発 / 乱数 3 発 (99.1%)");
    expect(assumptions).toContain("持ち物のメトロノームの倍率は、固定ダメージの技を除き、確定数でだけ使うたびに上げる。");
  });
});

describe("固定ダメージの技とメトロノーム", () => {
  it.each([
    { name: "ゲンガー", moveName: "ナイトヘッド" },
    { name: "カイリキー", moveName: "ちきゅうなげ" },
  ])("$name の$moveName は、倍率が掛かれば 3 回で倒せる相手にも、メトロノームの有無によらず確定 4 発になる", ({ name, moveName }) => {
    // HP 155 のメタグロスには、50 ダメージが続けば 4 回、1.2 倍と 1.4 倍に上がれば 50 + 60 + 70 で 3 回かかる。
    const fixedDamage = (item?: string) =>
      calculateMoveDamage({ attacker: { name, item }, defender: { name: "メタグロス" }, moveName }).result;
    const expected = { min: 50, max: 50, koChance: "確定 4 発" };

    expect(fixedDamage()).toMatchObject(expected);
    expect(fixedDamage("メトロノーム")).toMatchObject(expected);
  });
});

describe("アクロバットの持ち物", () => {
  const acrobaticsWith = (item?: string) =>
    damageOf({ attacker: { ...GARCHOMP, item }, defender: HIPPOWDON, moveName: "アクロバット" });

  it("item を省略すると、威力に関わらない持ち物を持つときよりダメージが大きい", () => {
    expect(Math.min(...acrobaticsWith())).toBeGreaterThan(Math.max(...acrobaticsWith("オボンのみ")));
  });

  it("item を省略したときの持ち物と、アクロバットでの item の指定の仕方を説明に書く", () => {
    expect(assumptions).toContain(
      "item を省略すると持ち物なし、メガシンカ後の名前なら対応するメガストーンを持つ前提で出す。アクロバットは持ち物がないと威力を 2 倍にするので、使ったあとは省略し、持つ間は指定する。",
    );
  });
});

describe("フィールドで能力が上がるシード", () => {
  const SEEDS = [
    { item: "エレキシード", terrain: "Electric", stat: "def", moveName: "じしん" },
    { item: "グラスシード", terrain: "Grassy", stat: "def", moveName: "アイアンヘッド" },
    { item: "サイコシード", terrain: "Psychic", stat: "spd", moveName: "りゅうせいぐん" },
    { item: "ミストシード", terrain: "Misty", stat: "spd", moveName: "ハイドロポンプ" },
  ] as const;

  it.each(SEEDS)(
    "$itemは、対応するフィールドを指定すると $stat のランク +1 と同じ計算になり、boosts に足すと 2 回数える",
    ({ item, terrain, stat, moveName }) => {
      const damageTo = (defender: Partial<PokemonInput>) =>
        damageOf({
          attacker: GARCHOMP,
          defender: { ...SNORLAX, ...defender },
          moveName,
          conditions: { terrain },
        });
      const boosts = { [stat]: ONE_RANK_UP };

      expect(damageTo({ item })).toEqual(damageTo({ boosts }));
      expect(Math.max(...damageTo({ item }))).toBeLessThan(Math.max(...damageTo({})));
      expect(Math.max(...damageTo({ item, boosts }))).toBeLessThan(Math.max(...damageTo({ item })));
    },
  );

  it.each(SEEDS)("$itemは、フィールドを指定しなければ能力を上げない", ({ item, moveName }) => {
    const damageTo = (defender: PokemonInput) =>
      damageOf({ attacker: GARCHOMP, defender, moveName });

    expect(damageTo({ ...SNORLAX, item })).toEqual(damageTo(SNORLAX));
  });

  it("特性があまのじゃくなら、ランクが 1 段階下がった計算になる", () => {
    const damageTo = (defender: Partial<PokemonInput>) =>
      damageOf({
        attacker: GARCHOMP,
        defender: { name: "カラマネロ", ability: "あまのじゃく", ...defender },
        moveName: "じしん",
        conditions: { terrain: "Electric" },
      });

    expect(damageTo({ item: "エレキシード" })).toEqual(damageTo({ boosts: { def: ONE_RANK_DOWN } }));
    expect(assumptions).toContain("自動で 1 段階上げ、あまのじゃくなら下げるので、boosts に足さない。");
  });

  it("boosts に足さないことと、使ったあとの指定の仕方を説明に書く", () => {
    expect(assumptions).toContain(
      "エレキシードなど 4 種のシードは、対応するフィールドも指定すると、ぼうぎょかとくぼうのランクを自動で",
    );
    expect(assumptions).toContain("使ったあとは item を省略して boosts で指定する。");
  });
});

describe("トリプルアクセルの当たる回数", () => {
  const TRIPLE_AXEL_MAX_HITS = 3;

  it("回数を省略すると 3 回とも当たる計算になり、その前提を説明に書く", () => {
    const tripleAxel = {
      attacker: { name: "マニューラ" },
      defender: { name: "ニンフィア" },
      moveName: "トリプルアクセル",
    };

    expect(calculateMoveDamage(tripleAxel).result).toEqual(
      calculateMoveDamage({ ...tripleAxel, hits: TRIPLE_AXEL_MAX_HITS }).result,
    );
    expect(assumptions).toContain("トリプルアクセルは 3 回とも当たる前提で出す。");
  });
});

describe("使う条件がある技", () => {
  const NO_DAMAGE = 0;
  const attackOnClefable = (moveName: string): Attack => ({
    attacker: SNORLAX,
    defender: { name: "ピクシー" },
    moveName,
  });

  it("いびきは、攻撃側の状態異常を省略すると失敗して 0 ダメージになり、その理由を説明に書く", () => {
    expect(Math.max(...damageOf(attackOnClefable("いびき")))).toBe(NO_DAMAGE);
    expect(assumptions).toContain(
      "いびきは攻撃側の status が slp でなければ、タイプ相性に関係なく失敗して 0 ダメージになる。",
    );
  });

  it.each(["ゲップ", "とっておき"])(
    "%sは、条件を満たしたかどうかを受け取らずにダメージを出し、その前提を説明に書く",
    (moveName) => {
      expect(Math.min(...damageOf(attackOnClefable(moveName)))).toBeGreaterThan(NO_DAMAGE);
      expect(assumptions).toContain(
        "ゲップはきのみを食べたあと、とっておきはほかの技を使ったあととみなして出す。",
      );
    },
  );
});

describe("ばけのかわが働く相手", () => {
  // 皮で 1 回防ぐと、最大 HP 130 の 8 分の 1 の 16 が減って残り 114 になり、最大 108 の 1 回では倒せない。
  it.each([
    { label: "皮がある", name: "ミミッキュ", koChance: "確定 3 発" },
    { label: "皮が剥がれた", name: "ミミッキュ(ばれたすがた)", koChance: "確定 2 発" },
  ])("$label 姿への 1 回のダメージは 90 - 108、確定数は「$koChance」になる", ({ name, koChance }) => {
    const { result } = calculateMoveDamage({
      attacker: GARCHOMP,
      defender: { name },
      moveName: "アイアンヘッド",
    });

    expect(result).toMatchObject({ min: 90, max: 108, koChance });
  });

  it("かたやぶりの攻撃には皮が働かず、確定数は「確定 2 発」になる", () => {
    const { result } = calculateMoveDamage({
      attacker: { ...GARCHOMP, ability: "かたやぶり" },
      defender: { name: "ミミッキュ" },
      moveName: "アイアンヘッド",
    });

    expect(result.koChance).toBe("確定 2 発");
  });

  it("ダメージと確定数で皮の扱いが違うことを説明に書く", () => {
    expect(assumptions).toContain(
      "ばけのかわが働く相手へのダメージは皮が剥がれたあとの値、確定数は皮がある前提の値を出す。",
    );
  });
});

describe("includeResidualDamage を省略しても確定数に含める効果", () => {
  const koChanceOf = (attack: Attack) => calculateMoveDamage(attack).result.koChance;

  // じしんは HP 235 のカビゴンに 100 - 118。オボンのみとオレンのみは、1 回目が 118 で残り 117 になったときに回復して 2 回目を耐えさせる。
  // きあいのハチマキは、2 回目で倒れる確率 1.2% を、10% の確率で耐える分だけ下げる。
  it.each([
    { label: "持ち物がない", item: undefined, koChance: "確定 3 発 / 乱数 2 発 (1.2%)" },
    { label: "オボンのみを持つ", item: "オボンのみ", koChance: "確定 3 発 / 乱数 2 発 (0.4%)" },
    { label: "オレンのみを持つ", item: "オレンのみ", koChance: "確定 3 発 / 乱数 2 発 (0.4%)" },
    { label: "きあいのハチマキを持つ", item: "きあいのハチマキ", koChance: "確定なし / 乱数 2 発 (1.1%)" },
  ])("$label 相手への確定数は「$koChance」になる", ({ item, koChance }) => {
    expect(
      koChanceOf({ attacker: GARCHOMP, defender: { ...SNORLAX, item }, moveName: "じしん" }),
    ).toBe(koChance);
  });

  it.each([
    { label: "きあいのタスキを持つ", defender: { name: "サンダース", item: "きあいのタスキ" } },
    { label: "がんじょうの", defender: { name: "トリデプス", ability: "がんじょう" } },
  ])("$label 相手は、最大 HP を超えるダメージを 1 回耐える", ({ defender }) => {
    const attack: Attack = { attacker: GARCHOMP, defender, moveName: "じしん" };
    const { input, result } = calculateMoveDamage(attack);

    expect(result.min).toBeGreaterThanOrEqual(input.defender.realStats.h);
    expect(result.koChance).toBe("確定 2 発");
  });

  it("確定数に含めることを説明に書く", () => {
    expect(assumptions).toContain(
      "きあいのタスキ・きあいのハチマキ・がんじょう・オボンのみ・オレンのみは、includeResidualDamage を省略しても含める。",
    );
  });
});

describe("最後の攻撃のあとの増減", () => {
  // どくは 1 回 29。2 回目の攻撃のあとも数えると、最小の 100 が 2 回続いても 100 + 29 + 100 + 29 で HP 235 を超え、確定 2 発になる。
  it("2 回目の攻撃のあとのどくを数えず、その前提を説明に書く", () => {
    const { result } = calculateMoveDamage({
      attacker: GARCHOMP,
      defender: { ...SNORLAX, status: "psn" },
      moveName: "じしん",
      conditions: { includeResidualDamage: true },
    });

    expect(result.koChance).toBe("確定 3 発 / 乱数 2 発 (92.6%)");
    expect(assumptions).toContain(
      "次の攻撃までの増減だけを数え、最後の攻撃のあとにどくなどで倒れることは数えない。",
    );
  });
});
