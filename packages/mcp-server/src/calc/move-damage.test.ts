import {
  calculateDamage,
  calculateKnockOut,
  calculateKnockOutDamage,
  calculateKnockOutProbability,
} from "@nonz250/pokemon-damage-calculator";
import type { DamageCalcInput } from "@ai-rotom/shared";
import { MAX_STAT_POINT_PER_STAT } from "@ai-rotom/shared";
import { describe, expect, it } from "vitest";
import { calculateMoveDamage, KNOCK_OUT_SEARCH_LIMIT, toPercent } from "./move-damage";

const GARCHOMP = { name: "ガブリアス" };
const DRAGAPULT = { name: "ドラパルト" };

const POPULATION_BOMB: DamageCalcInput = {
  attacker: { name: "イッカネズミ" },
  defender: GARCHOMP,
  moveName: "ネズミざん",
};
const SCALE_SHOT: DamageCalcInput = { attacker: GARCHOMP, defender: DRAGAPULT, moveName: "スケイルショット" };
const EARTHQUAKE: DamageCalcInput = { attacker: GARCHOMP, defender: DRAGAPULT, moveName: "じしん" };

const TRIPLE_AXEL: DamageCalcInput = {
  attacker: { name: "マニューラ", nature: "いじっぱり", evs: { atk: MAX_STAT_POINT_PER_STAT } },
  defender: { name: "ニンフィア" },
  moveName: "トリプルアクセル",
};

const SINGLE_HIT = 1;
const VARIABLE_HITS_MIN = 2;
const VARIABLE_HITS_MAX = 5;
const VARIABLE_HITS_LIST = "2、3、4、5";
const TRIPLE_AXEL_MAX_HITS = 3;
const TRIPLE_AXEL_HITS_LIST = "1、2、3";
const DRAGON_DARTS_HITS = 2;
const NO_HIT = 0;
const NEGATIVE_HITS = -1;
const FRACTIONAL_HITS = 2.5;
const POPULATION_BOMB_MAX_HITS = 10;
// 無振りのイッカネズミのネズミざん 1 発は、無振りのガブリアスに 10 - 13。
const POPULATION_BOMB_HIT_MIN = 10;
const POPULATION_BOMB_HIT_MAX = 13;

describe("連続技の当たる回数の指定", () => {
  it("ネズミざんに 10 回を指定すると、計算機に 10 回を直接渡した結果と一致する", () => {
    const { hits: _hits, ...inputWithoutHits } = calculateMoveDamage(POPULATION_BOMB).input;
    const { result } = calculateMoveDamage({ ...POPULATION_BOMB, hits: POPULATION_BOMB_MAX_HITS });

    expect(result.damage).toEqual(calculateDamage({ ...inputWithoutHits, hits: POPULATION_BOMB_MAX_HITS }));
    expect([result.min, result.max]).toEqual([
      POPULATION_BOMB_HIT_MIN * POPULATION_BOMB_MAX_HITS,
      POPULATION_BOMB_HIT_MAX * POPULATION_BOMB_MAX_HITS,
    ]);
  });

  it.each([
    { label: "1 回を指定する", hits: SINGLE_HIT, min: 25, max: 31 },
    { label: "2 回を指定する", hits: SINGLE_HIT + 1, min: 76, max: 92 },
    { label: "3 回を指定する", hits: TRIPLE_AXEL_MAX_HITS, min: 152, max: 182 },
    { label: "回数を省略する", hits: undefined, min: 152, max: 182 },
  ])("トリプルアクセルに $label と、$min - $max のダメージになる", ({ hits, min, max }) => {
    expect(calculateMoveDamage({ ...TRIPLE_AXEL, hits }).result).toMatchObject({ min, max });
  });

  it("連続技でない技に 1 回を指定すると、省略したときと同じ結果になる", () => {
    expect(calculateMoveDamage({ ...EARTHQUAKE, hits: SINGLE_HIT }).result).toEqual(
      calculateMoveDamage(EARTHQUAKE).result,
    );
  });

  it("おやこあいの 2 発目は回数に数えず、1 回を指定しても 2 発目を足して計算する", () => {
    const parentalBond: DamageCalcInput = {
      ...EARTHQUAKE,
      attacker: { name: "メガガルーラ", ability: "おやこあい" },
    };
    const withoutSecondStrike: DamageCalcInput = {
      ...EARTHQUAKE,
      attacker: { name: "メガガルーラ", ability: "きもったま" },
    };

    const oneHit = calculateMoveDamage({ ...parentalBond, hits: SINGLE_HIT }).result;

    expect(oneHit).toEqual(calculateMoveDamage(parentalBond).result);
    expect(oneHit.min).toBeGreaterThan(calculateMoveDamage({ ...withoutSecondStrike, hits: SINGLE_HIT }).result.max);
  });

  it("スキルリンクのポケモンは、最大より少ない回数を指定しても最大の 5 回で計算する", () => {
    const rockBlast: DamageCalcInput = {
      attacker: { name: "ドデカバシ", ability: "スキルリンク" },
      defender: DRAGAPULT,
      moveName: "ロックブラスト",
    };

    const twoHits = calculateMoveDamage({ ...rockBlast, hits: VARIABLE_HITS_MIN }).result;

    expect(twoHits).toEqual(calculateMoveDamage({ ...rockBlast, hits: VARIABLE_HITS_MAX }).result);
    expect(twoHits).toEqual(calculateMoveDamage(rockBlast).result);
  });

  it.each([
    { label: "2 - 5 回の技", input: SCALE_SHOT, hits: VARIABLE_HITS_MIN - 1, accepted: VARIABLE_HITS_LIST },
    { label: "2 - 5 回の技", input: SCALE_SHOT, hits: VARIABLE_HITS_MAX + 1, accepted: VARIABLE_HITS_LIST },
    { label: "2 - 5 回の技", input: SCALE_SHOT, hits: NO_HIT, accepted: VARIABLE_HITS_LIST },
    { label: "2 - 5 回の技", input: SCALE_SHOT, hits: NEGATIVE_HITS, accepted: VARIABLE_HITS_LIST },
    { label: "2 - 5 回の技", input: SCALE_SHOT, hits: FRACTIONAL_HITS, accepted: VARIABLE_HITS_LIST },
    {
      label: "1 - 10 回の技",
      input: POPULATION_BOMB,
      hits: POPULATION_BOMB_MAX_HITS + 1,
      accepted: "1、2、3、4、5、6、7、8、9、10",
    },
    { label: "1 - 3 回の技", input: TRIPLE_AXEL, hits: NO_HIT, accepted: TRIPLE_AXEL_HITS_LIST },
    { label: "1 - 3 回の技", input: TRIPLE_AXEL, hits: TRIPLE_AXEL_MAX_HITS + 1, accepted: TRIPLE_AXEL_HITS_LIST },
    {
      label: "ダブルのドラゴンアロー",
      input: { ...SCALE_SHOT, moveName: "ドラゴンアロー", conditions: { battleFormat: "doubles" as const } },
      hits: DRAGON_DARTS_HITS + 1,
      accepted: `${SINGLE_HIT}、${DRAGON_DARTS_HITS}`,
    },
    {
      label: "シングルのドラゴンアロー",
      input: { ...SCALE_SHOT, moveName: "ドラゴンアロー" },
      hits: SINGLE_HIT,
      accepted: String(DRAGON_DARTS_HITS),
    },
    { label: "連続技でない技", input: EARTHQUAKE, hits: SINGLE_HIT + 1, accepted: String(SINGLE_HIT) },
    {
      label: "おやこあいで 2 発当たる技",
      input: { ...EARTHQUAKE, attacker: { name: "メガガルーラ", ability: "おやこあい" } },
      hits: SINGLE_HIT + 1,
      accepted: String(SINGLE_HIT),
    },
    {
      label: "相手に効かない連続技",
      input: { ...SCALE_SHOT, defender: { name: "ニンフィア" } },
      hits: VARIABLE_HITS_MAX + 1,
      accepted: VARIABLE_HITS_LIST,
    },
  ])("$label に $hits 回を指定すると、指定できる回数を伝えるエラーにする", ({ input, hits, accepted }) => {
    expect(() => calculateMoveDamage({ ...input, hits })).toThrow(
      expect.objectContaining({
        name: "UserFacingError",
        message: `技「${input.moveName}」の当たる回数 (hits) に ${hits} は指定できません。指定できる回数は ${accepted} です。`,
      }),
    );
  });

  it.each([
    ["つるぎのまい", "技「つるぎのまい」は変化技のためダメージを計算できません。"],
    ["カウンター", "技「カウンター」は受けたダメージやたくわえた回数で決まるため"],
  ])("計算できない技の %s は、回数を指定しても、計算できない理由を伝える", (moveName, message) => {
    expect(() => calculateMoveDamage({ ...SCALE_SHOT, moveName, hits: VARIABLE_HITS_MIN })).toThrow(message);
  });
});

describe("技の失敗と特性の補正", () => {
  const SNORE: DamageCalcInput = {
    attacker: { name: "カビゴン" },
    defender: { name: "ピクシー" },
    moveName: "いびき",
  };
  const NO_DAMAGE = 0;
  const NO_EFFECT_MULTIPLIER = 0;

  it("ねむり状態のポケモンのいびきは、24 - 28 のダメージになる", () => {
    const { result } = calculateMoveDamage({ ...SNORE, attacker: { ...SNORE.attacker, status: "slp" } });

    expect(result).toMatchObject({ min: 24, max: 28, hasNoEffect: false });
  });

  it.each([
    { label: "状態異常を省略した", status: undefined },
    { label: "まひ状態の", status: "par" as const },
  ])("$label ポケモンのいびきは失敗し、ダメージも相性の倍率も 0 になる", ({ status }) => {
    const { result } = calculateMoveDamage({ ...SNORE, attacker: { ...SNORE.attacker, status } });

    expect(result).toMatchObject({
      min: NO_DAMAGE,
      max: NO_DAMAGE,
      hasNoEffect: true,
      typeMultiplier: NO_EFFECT_MULTIPLIER,
    });
  });

  it.each<{ label: string; input: DamageCalcInput; min: number; max: number }>([
    {
      label: "おやこあいのはたきおとすは、たべのこしを持つ相手に",
      input: {
        attacker: { name: "サーナイト", ability: "おやこあい" },
        defender: { name: "メタグロス", item: "たべのこし" },
        moveName: "はたきおとす",
      },
      min: 54,
      max: 64,
    },
    {
      label: "ほのおのたてがみのだいもんじは、ほのおが等倍の相手に",
      input: {
        attacker: {
          name: "メガカエンジシ",
          nature: "ひかえめ",
          evs: { spa: MAX_STAT_POINT_PER_STAT, spe: MAX_STAT_POINT_PER_STAT },
        },
        defender: { name: "ガラルヤドキング" },
        moveName: "だいもんじ",
      },
      min: 142,
      max: 168,
    },
  ])("$label $min - $max のダメージになる", ({ input, min, max }) => {
    expect(calculateMoveDamage(input).result).toMatchObject({ min, max });
  });
});

describe("確定数を探す回数の上限", () => {
  it("計算機が受け付ける回数の上限と、倒しきれないときに計算機が返す回数に一致する", () => {
    const focusBandHolder: DamageCalcInput = {
      ...EARTHQUAKE,
      defender: { ...DRAGAPULT, item: "きあいのハチマキ" },
    };
    const { input, defender } = calculateMoveDamage(focusBandHolder);
    const damage = calculateKnockOutDamage(input);
    const hp = defender.pokemon.realStats.h;

    expect(() => calculateKnockOutProbability(damage, hp, KNOCK_OUT_SEARCH_LIMIT)).not.toThrow();
    expect(() => calculateKnockOutProbability(damage, hp, KNOCK_OUT_SEARCH_LIMIT + 1)).toThrow();
    expect(calculateKnockOut(damage, hp).guaranteedHits).toBe(KNOCK_OUT_SEARCH_LIMIT);
  });
});

describe("最大 HP に対する割合", () => {
  const LARGEST_MAX_HP = 330;
  const LARGEST_DAMAGE_RATIO = 6;
  /** 小数第 1 位までの割合を整数で表すと、100% は 1000 になる。 */
  const FULL_HP_TENTHS = 1000;
  const TENTHS_PER_PERCENT = 10;
  const HALF = 2;

  function roundedPercentByIntegers(damage: number, maxHp: number): number {
    const dividend = HALF * FULL_HP_TENTHS * damage + maxHp;
    const divisor = HALF * maxHp;
    return (dividend - (dividend % divisor)) / divisor / TENTHS_PER_PERCENT;
  }

  it("最大 HP 160 の相手への 46 ダメージは、28.75% を四捨五入して 28.8% になる", () => {
    const damage = 46;
    const maxHp = 160;
    const roundedPercent = 28.8;

    expect(toPercent(damage, maxHp)).toBe(roundedPercent);
  });

  it("最大 HP 1 - 330 で、最大 HP の 6 倍までのすべてのダメージが、整数だけで求めた四捨五入の値と一致する", () => {
    const mismatches: { damage: number; maxHp: number }[] = [];
    for (let maxHp = 1; maxHp <= LARGEST_MAX_HP; maxHp++) {
      for (let damage = 0; damage <= maxHp * LARGEST_DAMAGE_RATIO; damage++) {
        if (toPercent(damage, maxHp) !== roundedPercentByIntegers(damage, maxHp)) {
          mismatches.push({ damage, maxHp });
        }
      }
    }

    expect(mismatches).toEqual([]);
  });
});
