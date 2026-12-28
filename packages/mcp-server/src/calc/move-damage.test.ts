import {
  calculateDamage,
  calculateKnockOut,
  calculateKnockOutDamage,
  calculateKnockOutProbability,
} from "@nonz250/pokemon-damage-calculator";
import type { DamageCalcInput } from "@ai-rotom/shared";
import { MAX_STAT_POINT_PER_STAT, MAX_STAT_POINT_TOTAL } from "@ai-rotom/shared";
import { describe, expect, it } from "vitest";
import { getItemEntry, getPokemonEntry, megaStoneIdByPokemonId } from "../data-store";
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

describe("使うたびに変わる倍率、技の失敗、体重の反映", () => {
  const REMAINING_STAT_POINT = MAX_STAT_POINT_TOTAL - MAX_STAT_POINT_PER_STAT * 2;

  it.each<{ label: string; input: DamageCalcInput; min: number; max: number; koChance: string; hasNoEffect: boolean }>([
    {
      label: "メトロノームを持つガブリアスのじしんは、カビゴンに",
      input: {
        attacker: { ...GARCHOMP, ability: "さめはだ", item: "メトロノーム" },
        defender: {
          name: "カビゴン",
          ability: "めんえき",
          evs: { hp: MAX_STAT_POINT_PER_STAT, def: MAX_STAT_POINT_PER_STAT },
        },
        moveName: "じしん",
      },
      min: 73,
      max: 87,
      koChance: "確定 4 発 / 乱数 3 発 (99.1%)",
      hasNoEffect: false,
    },
    {
      label: "メトロノームを持つミミロップのトリプルアクセルは、デスカーンに",
      input: {
        attacker: {
          name: "ミミロップ",
          ability: "ぶきよう",
          item: "メトロノーム",
          evs: { atk: MAX_STAT_POINT_PER_STAT },
        },
        defender: {
          name: "デスカーン",
          ability: "ミイラ",
          evs: { hp: MAX_STAT_POINT_PER_STAT, def: MAX_STAT_POINT_PER_STAT },
        },
        moveName: "トリプルアクセル",
      },
      min: 32,
      max: 39,
      koChance: "確定 5 発 / 乱数 4 発 (99.9%)",
      hasNoEffect: false,
    },
    {
      label: "ほのおタイプを持たないへんげんじざいのゲッコウガのもえつきるは失敗し、メタグロスに",
      input: {
        attacker: {
          name: "ゲッコウガ",
          ability: "へんげんじざい",
          nature: "がんばりや",
          evs: { spa: MAX_STAT_POINT_PER_STAT },
        },
        defender: { name: "メタグロス" },
        moveName: "もえつきる",
      },
      min: 0,
      max: 0,
      koChance: "",
      hasNoEffect: true,
    },
    {
      label: "オオニューラのけたぐりは、ぼうぎょに SP 2 を振った重いメガジジーロンに",
      input: {
        attacker: {
          name: "オオニューラ",
          nature: "ようき",
          evs: { atk: MAX_STAT_POINT_PER_STAT, spe: MAX_STAT_POINT_PER_STAT },
        },
        defender: {
          name: "メガジジーロン",
          nature: "ひかえめ",
          evs: { hp: MAX_STAT_POINT_PER_STAT, def: REMAINING_STAT_POINT, spa: MAX_STAT_POINT_PER_STAT },
        },
        moveName: "けたぐり",
      },
      min: 186,
      max: 222,
      koChance: "確定 1 発",
      hasNoEffect: false,
    },
  ])("$label $min - $max のダメージで、確定数は「$koChance」になる", ({ input, min, max, koChance, hasNoEffect }) => {
    expect(calculateMoveDamage(input).result).toMatchObject({ min, max, koChance, hasNoEffect });
  });

  it.each([
    { label: "持ち物がなければ、確定 4 発", item: undefined, koChance: "確定 4 発" },
    { label: "メトロノームを持てば、乱数 3 発を添えた確定数", item: "メトロノーム", koChance: "確定 4 発 / 乱数 3 発 (25.1%)" },
  ])("特攻が下がるりゅうせいぐんの 1 回のダメージは変わらず、$label になる", ({ item, koChance }) => {
    const { result } = calculateMoveDamage({
      attacker: { name: "ブリジュラス", item },
      defender: { name: "カビゴン", evs: { hp: MAX_STAT_POINT_PER_STAT, spd: MAX_STAT_POINT_PER_STAT } },
      moveName: "りゅうせいぐん",
    });

    expect(result).toMatchObject({ min: 67, max: 79, koChance });
  });
});

describe("うるおいボディの相手の状態異常のダメージ", () => {
  // じしんは最大 HP 237 のシャワーズに 76 - 90。3 回の最小の合計は 228 で 9 足りず、状態異常のダメージが入ると必ず 3 回で倒せる。
  const KO_CHANCE_WITHOUT_RESIDUAL_DAMAGE = "確定 4 発 / 乱数 3 発 (92.6%)";
  const KO_CHANCE_WITH_RESIDUAL_DAMAGE = "確定 3 発";
  const koChanceAgainst = (
    ability: string,
    status: "psn" | "tox" | "brn",
    conditions: DamageCalcInput["conditions"],
  ) =>
    calculateMoveDamage({
      attacker: { ...GARCHOMP, ability: "さめはだ" },
      defender: {
        name: "シャワーズ",
        ability,
        status,
        evs: { hp: MAX_STAT_POINT_PER_STAT, def: MAX_STAT_POINT_PER_STAT },
      },
      moveName: "じしん",
      conditions,
    }).result.koChance;

  it.each(["psn", "tox", "brn"] as const)(
    "雨のうるおいボディの相手が %s でも、includeResidualDamage を true にした確定数は省略したときと変わらない",
    (status) => {
      expect(koChanceAgainst("うるおいボディ", status, { weather: "Rain", includeResidualDamage: true })).toBe(
        KO_CHANCE_WITHOUT_RESIDUAL_DAMAGE,
      );
      expect(koChanceAgainst("うるおいボディ", status, { weather: "Rain" })).toBe(KO_CHANCE_WITHOUT_RESIDUAL_DAMAGE);
    },
  );

  it.each([
    { label: "雨でもちょすい", ability: "ちょすい", weather: "Rain" },
    { label: "雨でないうるおいボディ", ability: "うるおいボディ", weather: undefined },
  ])("$label の相手なら、どく・もうどく・やけどを確定数に含める", ({ ability, weather }) => {
    for (const status of ["psn", "tox", "brn"] as const) {
      expect(koChanceAgainst(ability, status, { weather, includeResidualDamage: true })).toBe(
        KO_CHANCE_WITH_RESIDUAL_DAMAGE,
      );
    }
  });
});

describe("確率で威力が 2 倍になる技の指定", () => {
  const FICKLE_BEAM: DamageCalcInput = {
    attacker: {
      name: "カミツオロチ",
      nature: "ひかえめ",
      evs: { hp: MAX_STAT_POINT_PER_STAT, spa: MAX_STAT_POINT_PER_STAT },
    },
    defender: { ...GARCHOMP, evs: { atk: MAX_STAT_POINT_PER_STAT, spe: MAX_STAT_POINT_PER_STAT } },
    moveName: "きまぐレーザー",
  };

  it.each([
    { label: "省略すると威力 80", isPowerDoubled: undefined, min: 164, max: 194, koChance: "確定 2 発 / 乱数 1 発 (31.3%)" },
    { label: "false にすると威力 80", isPowerDoubled: false, min: 164, max: 194, koChance: "確定 2 発 / 乱数 1 発 (31.3%)" },
    { label: "true にすると 2 倍の威力", isPowerDoubled: true, min: 324, max: 384, koChance: "確定 1 発" },
  ])("きまぐレーザーの isPowerDoubled を$label で計算し、「$koChance」になる", ({ isPowerDoubled, min, max, koChance }) => {
    expect(calculateMoveDamage({ ...FICKLE_BEAM, isPowerDoubled }).result).toMatchObject({ min, max, koChance });
  });

  it("true にした確定数は、2 回目以降の使用も 2 倍の威力で数える", () => {
    // HP 235 のカビゴンには、2 倍で 97 - 115、威力 80 で 49 - 58。2 回目以降が威力 80 に戻るなら、3 回の合計は最大 231 で倒せない。
    const { result } = calculateMoveDamage({
      attacker: { name: "カミツオロチ" },
      defender: { name: "カビゴン" },
      moveName: "きまぐレーザー",
      isPowerDoubled: true,
    });

    expect(result).toMatchObject({ min: 97, max: 115, koChance: "確定 3 発" });
  });

  it.each(["じしん", "しっぺがえし"])(
    "確率で威力が 2 倍になる技でない %s に true を指定すると、省略して呼び直すよう伝えるエラーにする",
    (moveName) => {
      expect(() => calculateMoveDamage({ ...EARTHQUAKE, moveName, isPowerDoubled: true })).toThrow(
        `技「${moveName}」は、確率で威力が 2 倍になる技ではないので、isPowerDoubled に true を指定できません。isPowerDoubled を省略して呼び直してください。`,
      );
    },
  );

  it("変化技に true を指定すると、変化技のため計算できないことを伝える", () => {
    expect(() => calculateMoveDamage({ ...EARTHQUAKE, moveName: "つるぎのまい", isPowerDoubled: true })).toThrow(
      "技「つるぎのまい」は変化技のためダメージを計算できません。",
    );
  });

  it("じしんに false を指定すると、省略したときと同じ結果になる", () => {
    expect(calculateMoveDamage({ ...EARTHQUAKE, isPowerDoubled: false }).result).toEqual(
      calculateMoveDamage(EARTHQUAKE).result,
    );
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

describe("必ず倒せる回数と、倒せることがある回数の境界", () => {
  // メガヘラクロスのロックブラスト 5 発は、能力ポイントのないテラキオンに 55 - 70。
  const ROCK_BLAST: DamageCalcInput = {
    attacker: {
      name: "メガヘラクロス",
      ability: "スキルリンク",
      nature: "いじっぱり",
      evs: { atk: MAX_STAT_POINT_PER_STAT },
    },
    defender: { name: "テラキオン" },
    moveName: "ロックブラスト",
  };
  const ROCK_BLAST_MIN = 55;
  const ROCK_BLAST_MAX = 70;
  const THREE_USES = 3;
  const HP_REACHED_BY_THREE_LEAST_ROCK_BLASTS = ROCK_BLAST_MIN * THREE_USES;

  it("最小のダメージ 3 回でちょうど倒せる残り HP なら、確定 3 発だけを返す", () => {
    const { nHitKo, result } = calculateMoveDamage({
      ...ROCK_BLAST,
      defender: { ...ROCK_BLAST.defender, currentHp: HP_REACHED_BY_THREE_LEAST_ROCK_BLASTS },
    });

    expect(result).toMatchObject({ min: ROCK_BLAST_MIN, max: ROCK_BLAST_MAX, koChance: "確定 3 発" });
    expect(nHitKo).toBe(THREE_USES);
  });

  it("最小のダメージ 3 回では 1 足りない残り HP なら、確定 4 発に 99.9% 超の乱数 3 発を添える", () => {
    const { nHitKo, defender, result } = calculateMoveDamage(ROCK_BLAST);

    expect(defender.pokemon.realStats.h).toBe(HP_REACHED_BY_THREE_LEAST_ROCK_BLASTS + 1);
    expect(result).toMatchObject({
      min: ROCK_BLAST_MIN,
      max: ROCK_BLAST_MAX,
      koChance: "確定 4 発 / 乱数 3 発 (99.9% 超)",
    });
    expect(nHitKo).toBe(THREE_USES + 1);
  });
});

describe("2 回目のダメージが変わる技の確定数", () => {
  // メガガルーラがくろいてっきゅうを投げると、能力ポイントのないカビゴンに 84 - 99。
  const FLING: DamageCalcInput = {
    attacker: { name: "メガガルーラ", item: "くろいてっきゅう" },
    defender: { name: "カビゴン" },
    moveName: "なげつける",
  };
  const FLING_MIN = 84;
  const FLING_MAX = 99;
  const ONE_USE = 1;
  const NOT_GUARANTEED = 0;

  it.each([
    {
      label: "最小のダメージと同じ残り HP なら、確定 1 発を返す",
      currentHp: FLING_MIN,
      koChance: "確定 1 発",
      nHitKo: ONE_USE,
    },
    {
      label: "最小のダメージが 1 足りない残り HP なら、確定とせず乱数 1 発を返す",
      currentHp: FLING_MIN + 1,
      koChance: "乱数 1 発 (93.8%)",
      nHitKo: NOT_GUARANTEED,
    },
  ])("$label", ({ currentHp, koChance, nHitKo }) => {
    const damage = calculateMoveDamage({ ...FLING, defender: { ...FLING.defender, currentHp } });

    expect(damage.result).toMatchObject({ min: FLING_MIN, max: FLING_MAX, koChance });
    expect(damage.nHitKo).toBe(nHitKo);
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

describe("メガシンカ後の名前で省略した持ち物", () => {
  it("メガリザードンX のアクロバットは、メガストーンを持つので威力が 2 倍にならない", () => {
    const { result } = calculateMoveDamage({
      attacker: { name: "メガリザードンX" },
      defender: { name: "フシギバナ", ability: "しんりょく" },
      moveName: "アクロバット",
    });

    expect(result).toMatchObject({
      min: 80,
      max: 96,
      minPercent: 51.6,
      maxPercent: 61.9,
      koChance: "確定 2 発",
    });
  });

  it("メガフーディンへのポルターガイストは、相手がメガストーンを持つので失敗しない", () => {
    const { result } = calculateMoveDamage({
      attacker: { name: "ミミッキュ" },
      defender: { name: "メガフーディン" },
      moveName: "ポルターガイスト",
    });

    expect(result).toMatchObject({
      min: 162,
      max: 192,
      minPercent: 124.6,
      maxPercent: 147.7,
      hasNoEffect: false,
      koChance: "確定 1 発",
    });
  });

  it("メガシンカ前の名前なら持ち物なしで計算し、アクロバットの威力が 2 倍になり、ポルターガイストは失敗する", () => {
    const acrobaticsWith = (item?: string) =>
      calculateMoveDamage({
        attacker: { name: "リザードン", item },
        defender: GARCHOMP,
        moveName: "アクロバット",
      }).result;
    const { result: poltergeist } = calculateMoveDamage({
      attacker: { name: "ミミッキュ" },
      defender: { name: "フーディン" },
      moveName: "ポルターガイスト",
    });

    expect(acrobaticsWith().min).toBeGreaterThan(acrobaticsWith("リザードナイトX").max);
    expect(poltergeist.hasNoEffect).toBe(true);
  });

  const megaPokemon = [...megaStoneIdByPokemonId].map(([pokemonId, itemId]) => ({
    name: getPokemonEntry(pokemonId).nameJa,
    item: getItemEntry(itemId).nameJa,
  }));

  it.each(["アクロバット", "ポルターガイスト", "はたきおとす", "なげつける", "じしん"])(
    "メガシンカ後のすべてのポケモンで、%sを使うときも受けるときも、メガストーンを指定した結果と一致する",
    (moveName) => {
      expect(megaPokemon).not.toEqual([]);
      for (const { name, item } of megaPokemon) {
        const attackWith = (attacker: DamageCalcInput["attacker"]) =>
          calculateMoveDamage({ attacker, defender: GARCHOMP, moveName }).result;
        const damageTo = (defender: DamageCalcInput["defender"]) =>
          calculateMoveDamage({ attacker: GARCHOMP, defender, moveName }).result;

        expect(attackWith({ name }), name).toEqual(attackWith({ name, item }));
        expect(damageTo({ name }), name).toEqual(damageTo({ name, item }));
      }
    },
  );
});
