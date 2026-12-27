import { calculateDamage, calculateDamageFactors } from "@nonz250/pokemon-damage-calculator";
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

describe("受けるたびに能力が変わる特性の相手への確定数", () => {
  it.each([
    {
      label: "ぼうぎょが上がるじきゅうりょく",
      attacker: { ...GARCHOMP, evs: { atk: MAX_STAT_POINT_PER_STAT } },
      defender: { name: "バンバドロ", ability: "じきゅうりょく" },
      moveName: "じしん",
      koChance: "確定 3 発",
    },
    {
      label: "ぼうぎょが下がるくだけるよろい",
      attacker: GARCHOMP,
      defender: { name: "エアームド", ability: "くだけるよろい" },
      moveName: "げきりん",
      koChance: "確定 6 発 / 乱数 5 発 (62.2%)",
    },
  ])(
    "$label の相手も、1 回目の能力が続くものとして数え、その前提を説明に書く",
    ({ attacker, defender, moveName, koChance }) => {
      const { result } = calculateMoveDamage({
        attacker,
        defender: { ...defender, evs: { hp: MAX_STAT_POINT_PER_STAT } },
        moveName,
      });

      expect(result.koChance).toBe(koChance);
      expect(assumptions).toContain(
        "じきゅうりょく・くだけるよろいのように受けるたびに能力が変わる特性の相手も、1 回目の能力が続くものとして数える。",
      );
    },
  );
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

describe("アクロバットの持ち物", () => {
  const acrobaticsWith = (item?: string) =>
    damageOf({ attacker: { ...GARCHOMP, item }, defender: HIPPOWDON, moveName: "アクロバット" });

  it("item を省略すると、威力に関わらない持ち物を持つときよりダメージが大きい", () => {
    expect(Math.min(...acrobaticsWith())).toBeGreaterThan(Math.max(...acrobaticsWith("オボンのみ")));
  });

  it("持ち物を使ったあとは item を省略するよう説明に書く", () => {
    expect(assumptions).toContain(
      "アクロバットは、item を省略すると威力を 2 倍にする。持ち物を使ったあとは省略し、持っている間は指定する。",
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
    expect(assumptions).toContain("自動で 1 段階上げ、特性があまのじゃくなら 1 段階下げるので、boosts に足さない。");
  });

  it("boosts に足さないことと、使ったあとの指定の仕方を説明に書く", () => {
    expect(assumptions).toContain(
      "エレキシードなど 4 種のシードは、item と対応するフィールドを指定すると、ぼうぎょかとくぼうのランクを自動で",
    );
    expect(assumptions).toContain("使ったあとは item を省略して boosts で指定する。");
  });
});
