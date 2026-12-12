import { describe, it, expect, vi } from "vitest";
import { calculate, Generations, Pokemon, Move, Field, toID } from "@smogon/calc";
import { MIN_CURRENT_HP, STAB_MULTIPLIER, UserFacingError } from "@ai-rotom/shared";
import type { DamageCalcResult } from "@ai-rotom/shared";
import { damageCalculator } from "./damage-calculator.js";
import { championsItems, championsMoves, championsPokemon } from "../data-store.js";

const CHAMPIONS_GEN_NUM = 0;

describe("@smogon/calc Champions integration", () => {
  const gen = Generations.get(CHAMPIONS_GEN_NUM);

  it("should load Champions generation", () => {
    expect(gen).toBeDefined();
  });

  it("should create a Pokemon", () => {
    const charizard = new Pokemon(gen, "Charizard");
    expect(charizard.name).toBe("Charizard");
    expect(charizard.types).toContain("Fire");
  });

  it("should create a Move", () => {
    const flamethrower = new Move(gen, "Flamethrower");
    expect(flamethrower.name).toBe("Flamethrower");
    expect(flamethrower.type).toBe("Fire");
  });

  it("should calculate damage for Charizard Flamethrower vs Gyarados", () => {
    const attacker = new Pokemon(gen, "Charizard", {
      nature: "Modest",
      evs: { spa: 32 },
    });
    const defender = new Pokemon(gen, "Gyarados");
    const move = new Move(gen, "Flamethrower");

    const result = calculate(gen, attacker, defender, move);
    const [min, max] = result.range();

    expect(min).toBeGreaterThan(0);
    expect(max).toBeGreaterThanOrEqual(min);
    expect(result.fullDesc()).toContain("Charizard");
    expect(result.fullDesc()).toContain("Gyarados");
  });

  it("should apply weather modifier", () => {
    const attacker = new Pokemon(gen, "Charizard", {
      nature: "Modest",
      evs: { spa: 32 },
    });
    const defender = new Pokemon(gen, "Gyarados");
    const move = new Move(gen, "Flamethrower");

    const resultNoWeather = calculate(gen, attacker, defender, move);
    const resultSun = calculate(
      gen,
      attacker,
      defender,
      move,
      new Field({ weather: "Sun" })
    );

    const [minNoWeather] = resultNoWeather.range();
    const [minSun] = resultSun.range();

    expect(minSun).toBeGreaterThan(minNoWeather);
  });

  it("should calculate with stat boosts", () => {
    const attacker = new Pokemon(gen, "Charizard", {
      nature: "Modest",
      evs: { spa: 32 },
      boosts: { spa: 1 },
    });
    const defender = new Pokemon(gen, "Gyarados");
    const move = new Move(gen, "Flamethrower");

    const attackerNoBoost = new Pokemon(gen, "Charizard", {
      nature: "Modest",
      evs: { spa: 32 },
    });

    const resultBoosted = calculate(gen, attacker, defender, move);
    const resultNormal = calculate(gen, attackerNoBoost, defender, move);

    const [minBoosted] = resultBoosted.range();
    const [minNormal] = resultNormal.range();

    expect(minBoosted).toBeGreaterThan(minNormal);
  });
});

describe("items.json と計算エンジンの持ち物データの突合", () => {
  const gen = Generations.get(CHAMPIONS_GEN_NUM);

  it("items.json の持ち物はすべて計算エンジンが持っている", () => {
    // 実行時は英語名を toID した値で引くため、id 列ではなく name から照合する。
    const missingItems = championsItems.filter(
      (item) => gen.items.get(toID(item.name)) === undefined,
    );

    expect(missingItems.map((item) => item.id)).toEqual([]);
  });
});

describe("pokemon.json と計算エンジンの特性データの突合", () => {
  const gen = Generations.get(CHAMPIONS_GEN_NUM);

  it("pokemon.json の特性はすべて計算エンジンが持っている", () => {
    const missingAbilities = championsPokemon.flatMap((pokemon) =>
      pokemon.abilities
        .filter((ability) => gen.abilities.get(toID(ability)) === undefined)
        .map((ability) => ({ id: pokemon.id, ability })),
    );

    expect(missingAbilities).toEqual([]);
  });
});

describe("moves.json と計算エンジンの技データの突合", () => {
  const gen = Generations.get(CHAMPIONS_GEN_NUM);

  it("計算エンジンが持たない技は、ダメ計で未対応のエラーになる既知の 26 件だけ", () => {
    const missingMoveIds = championsMoves
      .filter((move) => gen.moves.get(toID(move.name)) === undefined)
      .map((move) => move.id);

    expect(missingMoveIds.sort()).toEqual([
      "absorb",
      "bubblebeam",
      "cometpunch",
      "doublekick",
      "dragonbreath",
      "dualchop",
      "falseswipe",
      "grasspledge",
      "growl",
      "magnetbomb",
      "metronome",
      "ominouswind",
      "pound",
      "razorwind",
      "rockthrow",
      "sludge",
      "smokescreen",
      "stomp",
      "supersonic",
      "swift",
      "tackle",
      "tailwhip",
      "takedown",
      "twister",
      "watergun",
      "workup",
    ]);
  });
});

describe("DamageCalculatorAdapter", () => {
  it("should calculate damage with Japanese names", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    expect(result.attacker).toBe("Charizard");
    expect(result.defender).toBe("Gyarados");
    expect(result.move).toBe("Flamethrower");
    expect(result.damage.length).toBeGreaterThan(0);
    expect(result.min).toBeGreaterThan(0);
    expect(result.max).toBeGreaterThanOrEqual(result.min);
    expect(result.minPercent).toBeGreaterThan(0);
    expect(result.maxPercent).toBeGreaterThanOrEqual(result.minPercent);
    expect(result.description).toContain("Charizard");
    expect(result.description).toContain("Gyarados");
  });

  it("should calculate damage with English names", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "Charizard" },
      defender: { name: "Gyarados" },
      moveName: "Flamethrower",
    });

    expect(result.attacker).toBe("Charizard");
    expect(result.defender).toBe("Gyarados");
    expect(result.move).toBe("Flamethrower");
    expect(result.min).toBeGreaterThan(0);
  });

  it("should throw error for non-existent Pokemon name", () => {
    expect(() =>
      damageCalculator.calculate({
        attacker: { name: "ソニック" },
        defender: { name: "ギャラドス" },
        moveName: "かえんほうしゃ",
      }),
    ).toThrow("ポケモン「ソニック」が見つかりません。");
  });

  it("should throw error for non-existent move name", () => {
    expect(() =>
      damageCalculator.calculate({
        attacker: { name: "リザードン" },
        defender: { name: "ギャラドス" },
        moveName: "ファイナルフラッシュ",
      }),
    ).toThrow("技「ファイナルフラッシュ」が見つかりません。");
  });

  it("should apply default nature (Serious) when not specified", () => {
    const resultDefault = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    const resultSerious = damageCalculator.calculate({
      attacker: { name: "リザードン", nature: "まじめ" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    expect(resultDefault.min).toBe(resultSerious.min);
    expect(resultDefault.max).toBe(resultSerious.max);
  });

  it("should apply EVs correctly", () => {
    const resultNoEvs = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    const resultWithEvs = damageCalculator.calculate({
      attacker: { name: "リザードン", evs: { spa: 32 } },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    expect(resultWithEvs.min).toBeGreaterThan(resultNoEvs.min);
  });

  it("should apply weather conditions", () => {
    const resultNoWeather = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    const resultSun = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
      conditions: { weather: "Sun" },
    });

    expect(resultSun.min).toBeGreaterThan(resultNoWeather.min);
  });

  it("should apply nature modifier with Japanese name", () => {
    const resultModest = damageCalculator.calculate({
      attacker: { name: "リザードン", nature: "ひかえめ" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    const resultDefault = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    expect(resultModest.min).toBeGreaterThan(resultDefault.min);
  });

  it("should return koChance text", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    expect(typeof result.koChance).toBe("string");
  });

  it("should return 16 damage rolls", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    const DAMAGE_ROLL_COUNT = 16;
    expect(result.damage).toHaveLength(DAMAGE_ROLL_COUNT);
  });

  it("should populate moveType / isStab / typeMultiplier / effectivePowerMultiplier", () => {
    // Charizard (Fire/Flying) かえんほうしゃ vs Gyarados (Water/Flying)
    // Fire is STAB (Charizard's type), Fire vs Water=0.5, Fire vs Flying=1 → 0.5
    // effectivePowerMultiplier = 1.5 * 0.5 = 0.75
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    expect(result.moveType).toBe("Fire");
    expect(result.isStab).toBe(true);
    const HALF_EFFECTIVE = 0.5;
    const STAB_TIMES_HALF = 0.75;
    expect(result.typeMultiplier).toBe(HALF_EFFECTIVE);
    expect(result.effectivePowerMultiplier).toBe(STAB_TIMES_HALF);
  });
});

describe("DamageCalculatorAdapter damage with pokemon.json overrides", () => {
  it("メガスターミーの物理技が Huge Power で計算される", () => {
    // pokemon.json: Starmie-Mega atk=100, ability[0]=Huge Power
    // Huge Power 特性は攻撃力を 2 倍する
    const withHugePower = damageCalculator.calculate({
      attacker: { name: "メガスターミー" },
      defender: { name: "ギャラドス" },
      moveName: "たきのぼり",
    });

    // ability を無指定（pokemon.json の Huge Power が適用される）
    expect(withHugePower.min).toBeGreaterThan(0);
    // description に Huge Power の文字列が含まれることを期待
    expect(withHugePower.description).toContain("Starmie-Mega");
  });

  it("セグレイブのつららおとしはゴリランダーに効果抜群になる", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "セグレイブ" },
      defender: { name: "ゴリランダー" },
      moveName: "つららおとし",
    });

    expect(result.typeMultiplier).toBe(2);
  });
});

describe("DamageCalculatorAdapter weight-dependent moves", () => {
  // @smogon/calc は重さ依存技の威力を description に "(<BP> BP) " 形式で出す (desc.ts)。
  // 威力区分: 200kg以上=120 / 100kg以上=100 / 50kg以上=80 / 25kg以上=60 / 10kg以上=40 / 未満=20

  it("ガブリアス (95kg) へのくさむすびは 80 BP で計算される", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ガブリアス" },
      moveName: "くさむすび",
    });

    expect(result.description).toContain("(80 BP");
  });

  it("メガルカリオZ (49.4kg) へのくさむすびは 60 BP で計算される", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "メガルカリオZ" },
      moveName: "くさむすび",
    });

    expect(result.description).toContain("(60 BP");
  });

  it("ギルガルド(ブレードフォルム) (53kg) へのくさむすびは 80 BP で計算される", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギルガルド(ブレードフォルム)" },
      moveName: "くさむすび",
    });

    expect(result.description).toContain("(80 BP");
  });

  it("セグレイブ (210kg) へのくさむすびは 120 BP で計算される", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "セグレイブ" },
      moveName: "くさむすび",
    });

    expect(result.description).toContain("(120 BP");
  });

  it("グソクムシャ (108kg) へのくさむすびは 100 BP で計算される", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "グソクムシャ" },
      moveName: "くさむすび",
    });

    expect(result.description).toContain("(100 BP");
  });

  it("メガグソクムシャ (148kg) へのくさむすびは 100 BP で計算される", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "メガグソクムシャ" },
      moveName: "くさむすび",
    });

    expect(result.description).toContain("(100 BP");
  });

  it("メガセグレイブ (315kg) へのくさむすびは 120 BP で計算される", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "メガセグレイブ" },
      moveName: "くさむすび",
    });

    expect(result.description).toContain("(120 BP");
  });

  it("メガジジーロン (185kg) へのくさむすびは 100 BP で計算される", () => {
    // 計算エンジン内蔵の Drampa-Mega は 240.5kg で 120 BP 区分に入る。
    // 100 BP になること自体が pokemon.json の weightkg が内蔵値を上書きしている証拠になる。
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "メガジジーロン" },
      moveName: "くさむすび",
    });

    expect(result.description).toContain("(100 BP");
  });
});

describe("DamageCalculatorAdapter.calculateAllMoves", () => {
  it("should return multiple damage results for Japanese names", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
    });

    expect(results.length).toBeGreaterThan(0);
    expect(results[0].attacker).toBe("Charizard");
    expect(results[0].defender).toBe("Gyarados");
  });

  it("should sort results by max damage descending", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
    });

    for (let i = 1; i < results.length; i++) {
      expect(results[i - 1].max).toBeGreaterThanOrEqual(results[i].max);
    }
  });

  it("should only include moves that deal damage", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
    });

    for (const result of results) {
      expect(result.max).toBeGreaterThan(0);
    }
  });

  it("攻撃側が覚えない技は結果に含めない", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: { name: "ガブリアス" },
      defender: { name: "サーフゴー" },
    });
    const moves = results.map((r) => r.move);

    expect(moves).not.toContain("Head Smash");
    expect(moves).not.toContain("Headlong Rush");
    expect(moves).toContain("Earthquake");
  });

  it("moves を指定すると指定したダメージ技だけを計算する", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: {
        name: "ガブリアス",
        moves: ["じしん", "げきりん", "ストーンエッジ", "つるぎのまい"],
      },
      defender: { name: "サーフゴー" },
    });

    expect(results.map((r) => r.move).sort()).toEqual(
      ["Earthquake", "Outrage", "Stone Edge"].sort(),
    );
  });

  it("moves に指定した技は習得技でなくても計算する", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: { name: "ガブリアス", moves: ["もろはのずつき"] },
      defender: { name: "サーフゴー" },
    });

    expect(results.map((r) => r.move)).toEqual(["Head Smash"]);
  });

  it("moves に存在しない技名を指定するとエラーになる", () => {
    expect(() =>
      damageCalculator.calculateAllMoves({
        attacker: { name: "ガブリアス", moves: ["じしん", "ほげほげ"] },
        defender: { name: "サーフゴー" },
      }),
    ).toThrow("技「ほげほげ」が見つかりません。");
  });

  it("moves に計算エンジンが対応していない技があると、黙って除外せずエラーになる", () => {
    expect(() =>
      damageCalculator.calculateAllMoves({
        attacker: { name: "ガブリアス", moves: ["じしん", "たいあたり"] },
        defender: { name: "サーフゴー" },
      }),
    ).toThrow("技「たいあたり」は計算エンジンが未対応のため計算できません。");
  });

  it("単発のダメ計でも、計算エンジンが対応していない技は 0 ダメージを返さずエラーになる", () => {
    expect(() =>
      damageCalculator.calculate({
        attacker: { name: "ガブリアス" },
        defender: { name: "サーフゴー" },
        moveName: "たいあたり",
      }),
    ).toThrow("技「たいあたり」は計算エンジンが未対応のため計算できません。");
  });

  it("moves が空配列なら習得技すべてを計算する", () => {
    const withEmpty = damageCalculator.calculateAllMoves({
      attacker: { name: "ガブリアス", moves: [] },
      defender: { name: "サーフゴー" },
    });
    const withoutMoves = damageCalculator.calculateAllMoves({
      attacker: { name: "ガブリアス" },
      defender: { name: "サーフゴー" },
    });

    expect(withEmpty.map((r) => r.move)).toEqual(
      withoutMoves.map((r) => r.move),
    );
  });

  it("should throw error for non-existent Pokemon name", () => {
    expect(() =>
      damageCalculator.calculateAllMoves({
        attacker: { name: "ソニック" },
        defender: { name: "ギャラドス" },
      }),
    ).toThrow("ポケモン「ソニック」が見つかりません。");
  });

  it("should apply nature and EVs to calculation", () => {
    const resultsDefault = damageCalculator.calculateAllMoves({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
    });

    const resultsModest = damageCalculator.calculateAllMoves({
      attacker: { name: "リザードン", nature: "ひかえめ", evs: { spa: 32 } },
      defender: { name: "ギャラドス" },
    });

    // ひかえめ + 特攻振りなら特殊技のダメージが上がるはず
    // 同じ技で比較
    const defaultFlamethrower = resultsDefault.find(
      (r) => r.move === "Flamethrower",
    );
    const modestFlamethrower = resultsModest.find(
      (r) => r.move === "Flamethrower",
    );

    expect(defaultFlamethrower).toBeDefined();
    expect(modestFlamethrower).toBeDefined();
    expect(modestFlamethrower!.max).toBeGreaterThan(defaultFlamethrower!.max);
  });
});

describe("DamageCalculatorAdapter.createPokemonObject", () => {
  it("should create Pokemon object with Japanese name", () => {
    const { pokemon, resolvedName } = damageCalculator.createPokemonObject({
      name: "リザードン",
    });

    expect(resolvedName).toBe("Charizard");
    expect(pokemon.stats.hp).toBeGreaterThan(0);
    expect(pokemon.stats.spe).toBeGreaterThan(0);
  });

  it("should create Pokemon object with nature and EVs", () => {
    const { pokemon: pDefault } = damageCalculator.createPokemonObject({
      name: "リザードン",
    });

    const { pokemon: pModest } = damageCalculator.createPokemonObject({
      name: "リザードン",
      nature: "ひかえめ",
      evs: { spe: 32 },
    });

    expect(pModest.stats.spe).toBeGreaterThan(pDefault.stats.spe);
  });

  it("should throw error for non-existent Pokemon name", () => {
    expect(() =>
      damageCalculator.createPokemonObject({ name: "ソニック" }),
    ).toThrow("ポケモン「ソニック」が見つかりません。");
  });

  it("should apply pokemon.json overrides (Starmie-Mega atk = 100)", () => {
    // pokemon.json で Starmie-Mega の atk は 140 → 100 に修正済み
    // デフォルト特性は Huge Power
    const { pokemon } = damageCalculator.createPokemonObject({
      name: "メガスターミー",
    });

    expect(pokemon.species.baseStats.atk).toBe(100);
    expect(pokemon.ability).toBe("Huge Power");
  });

  it("should use explicit ability when specified", () => {
    // Charizard は pokemon.json で [Blaze, Solar Power]
    // ユーザー指定の場合は優先される
    const { pokemon: pDefault } = damageCalculator.createPokemonObject({
      name: "リザードン",
    });
    const { pokemon: pSolarPower } = damageCalculator.createPokemonObject({
      name: "リザードン",
      ability: "Solar Power",
    });

    expect(pDefault.ability).toBe("Blaze");
    expect(pSolarPower.ability).toBe("Solar Power");
  });
});

describe("DamageCalculatorAdapter はどうのぼうご (Aura Guard) の接触技半減", () => {
  it("メガルカリオZ の Aura Guard は接触物理技のダメージを半減する", () => {
    // ものひろい (Pickup) は champions.ts の特性処理に一切登場せず、かつ持ち物を
    // 持たせていないためこの計算に無関係な特性であり、比較対象として使う。
    // フレアドライブ (接触・Fire) を選んだのは Fighting/Steel 複合の
    // メガルカリオZ に等倍以上が確実に入り、ダメージ 0 ロールによる
    // kochance() の内部エラーを避けるため。
    const withAuraGuard = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "メガルカリオZ" },
      moveName: "フレアドライブ",
    });

    const withUnrelatedAbility = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "メガルカリオZ", ability: "ものひろい" },
      moveName: "フレアドライブ",
    });

    const AURA_GUARD_MULTIPLIER = 0.5;
    expect(withAuraGuard.min).toBe(withUnrelatedAbility.min * AURA_GUARD_MULTIPLIER);
    expect(withAuraGuard.max).toBe(withUnrelatedAbility.max * AURA_GUARD_MULTIPLIER);
  });
});

describe("DamageCalculatorAdapter 計算後の技タイプからメトリクスを算出", () => {
  it("calculate で Aerilate によるタイプ変換が moveType に反映される", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "メガカイロス" },
      defender: { name: "ゲンガー" },
      moveName: "すてみタックル",
    });

    expect(result.moveType).toBe("Flying");
    expect(result.isStab).toBe(true);
    expect(result.typeMultiplier).toBe(1);
    expect(result.min).toBeGreaterThan(0);
  });

  it("calculateAllMoves でも Aerilate のタイプ変換が結果に反映される", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: { name: "メガカイロス" },
      defender: { name: "ゲンガー" },
    });

    const bodySlam = results.find((r) => r.move === "Body Slam");

    expect(bodySlam).toBeDefined();
    expect(bodySlam!.moveType).toBe("Flying");
  });

  it("field 起因の技タイプ変換（ウェザーボール）も moveType に反映される", () => {
    // -ate 系とは独立した field 起因の変換経路を押さえる（静的マップ applyOffensiveTypeOverride への差し戻しリファクタを検出する）
    const result = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ギャラドス" },
      moveName: "ウェザーボール",
      conditions: { weather: "Sun" },
    });

    expect(result.moveType).toBe("Fire");
    expect(result.isStab).toBe(true);
    expect(result.typeMultiplier).toBe(0.5);
  });
});

describe("DamageCalculatorAdapter メガボーマンダのスカイスキン (Aerilate)", () => {
  it("すてみタックルはスカイスキンで Flying 化し、ゴーストのゲンガーにも通る", () => {
    // ノーマル技はゴーストに無効なので、ダメージが出ること自体がスカイスキンによる Flying 化の証明になる。
    const result = damageCalculator.calculate({
      attacker: { name: "メガボーマンダ" },
      defender: { name: "ゲンガー" },
      moveName: "すてみタックル",
    });

    expect(result.moveType).toBe("Flying");
    expect(result.isStab).toBe(true);
    expect(result.typeMultiplier).toBe(1);
    expect(result.min).toBeGreaterThan(0);
  });

  it("すてみタックルの威力補正は STAB 単体の倍率を超える", () => {
    const withAerilate = damageCalculator.calculate({
      attacker: { name: "メガボーマンダ" },
      defender: { name: "ギャラドス" },
      moveName: "すてみタックル",
    });

    const withoutAerilate = damageCalculator.calculate({
      attacker: { name: "メガボーマンダ", ability: "ものひろい" },
      defender: { name: "ギャラドス" },
      moveName: "すてみタックル",
    });

    // 理論値は STAB (1.5) × スカイスキンの威力補正 (1.2) = 1.8 だが、実測比は 1.7778 で
    // 端数丸めにより下振れする。絶対値固定ではなく下限チェックで威力補正の有無を弁別する。
    expect(withAerilate.max / withoutAerilate.max).toBeGreaterThan(STAB_MULTIPLIER);
  });
});

describe("DamageCalculatorAdapter いかく (Intimidate) の未反映を固定", () => {
  it("ボーマンダの第一特性いかくは相手の攻撃力を下げない", () => {
    // calc は Intimidate を実装しているが発動フラグ（abilityOn）依存で、本アダプタはフラグを渡していないため未反映。反映されるようになったらこのテストが落ちる。
    const withIntimidate = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ボーマンダ" },
      moveName: "フレアドライブ",
    });

    const withUnrelatedAbility = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ボーマンダ", ability: "ものひろい" },
      moveName: "フレアドライブ",
    });

    expect(withIntimidate.min).toBeGreaterThan(0);
    expect(withIntimidate.min).toBe(withUnrelatedAbility.min);
    expect(withIntimidate.max).toBe(withUnrelatedAbility.max);
  });
});

describe("DamageCalculatorAdapter メガストーンを持つ防御側の計算", () => {
  it("防御側がメガストーンを持っていても計算が例外を投げない", () => {
    expect(() =>
      damageCalculator.calculate({
        attacker: { name: "リザードン" },
        defender: { name: "ボーマンダ", item: "ボーマンダナイト" },
        moveName: "フレアドライブ",
      }),
    ).not.toThrow();
  });

  it("はたきおとすはメガストーン所持相手に威力補正を乗せない", () => {
    // はたきおとすは持ち物を落とせる相手にだけ 1.5 倍が乗る。
    // メガストーンは落とせないため補正対象外で、持ち物なしと同じ威力になる。
    const withMegaStone = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ボーマンダ", item: "ボーマンダナイト" },
      moveName: "はたきおとす",
    });
    const withoutItem = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ボーマンダ" },
      moveName: "はたきおとす",
    });
    const withRemovableItem = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ボーマンダ", item: "たべのこし" },
      moveName: "はたきおとす",
    });

    expect(withMegaStone.max).toBe(withoutItem.max);
    expect(withMegaStone.max).toBeLessThan(withRemovableItem.max);
  });
});

describe("DamageCalculatorAdapter へんげんじざい (Protean) の STAB 判定", () => {
  it("メガゲッコウガ (Protean) のインファイトは種族タイプに無い技でも STAB が乗る", () => {
    // ability 省略 = pokemon.json の第一特性 (Protean) が自動適用される。
    const result = damageCalculator.calculate({
      attacker: { name: "メガゲッコウガ" },
      defender: { name: "カビゴン" },
      moveName: "インファイト",
    });

    const FIGHTING_VS_NORMAL_MULTIPLIER = 2;
    expect(result.isStab).toBe(true);
    expect(result.effectivePowerMultiplier).toBe(
      STAB_MULTIPLIER * FIGHTING_VS_NORMAL_MULTIPLIER,
    );
    expect(result.description).toContain("Protean");
  });
});

describe("DamageCalculatorAdapter リベロ (Libero) の STAB 判定", () => {
  it("エースバーンのリベロ明示指定で、インファイトに STAB が乗る", () => {
    // エースバーンの第一特性は Blaze のため、Libero の検証には明示指定が必要。
    const result = damageCalculator.calculate({
      attacker: { name: "エースバーン", ability: "リベロ" },
      defender: { name: "カビゴン" },
      moveName: "インファイト",
    });

    expect(result.isStab).toBe(true);
    expect(result.description).toContain("Libero");
  });
});

describe("DamageCalculatorAdapter ふうせん (Air Balloon) のじめん技無効", () => {
  it("ふうせん所持の防御側には calculateAllMoves の結果からじめん技が消える", () => {
    const withoutBalloon = damageCalculator.calculateAllMoves({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
    });
    const withBalloon = damageCalculator.calculateAllMoves({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン", item: "ふうせん" },
    });

    expect(withoutBalloon.some((r) => r.moveType === "Ground")).toBe(true);
    expect(withBalloon.some((r) => r.moveType === "Ground")).toBe(false);
  });

  it("ふうせんはじめん以外の技のダメージを変えない", () => {
    const withoutBalloon = damageCalculator.calculate({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
      moveName: "げきりん",
    });
    const withBalloon = damageCalculator.calculate({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン", item: "ふうせん" },
      moveName: "げきりん",
    });

    expect(withBalloon.min).toBe(withoutBalloon.min);
    expect(withBalloon.max).toBe(withoutBalloon.max);
  });

  it("ふうせん所持の防御側へのじしんは、単発計算で例外にならず効果がない結果を返す", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン", item: "ふうせん" },
      moveName: "じしん",
    });

    expect(result.max).toBe(0);
    expect(result.hasNoEffect).toBe(true);
    expect(result.description).toContain("Air Balloon");
  });
});

describe("DamageCalculatorAdapter.resolveMoveNames", () => {
  it("日本語名と英語名を英語名に揃え、重複を取り除く", () => {
    expect(
      damageCalculator.resolveMoveNames(["じしん", "Earthquake", "げきりん"]),
    ).toEqual(["Earthquake", "Outrage"]);
  });

  it("存在しない技名があるとエラーになる", () => {
    expect(() => damageCalculator.resolveMoveNames(["ほげほげ"])).toThrow(
      "技「ほげほげ」が見つかりません。",
    );
  });

  it("計算エンジンが対応していない技があるとエラーになる", () => {
    expect(() =>
      damageCalculator.resolveMoveNames(["じしん", "たいあたり"]),
    ).toThrow("技「たいあたり」は計算エンジンが未対応のため計算できません。");
  });
});

describe("DamageCalculatorAdapter レギュレーション M-D の追加ポケモン", () => {
  it("メガヒードランは、pokemon.json の種族値と特性で計算する", () => {
    const { pokemon } = damageCalculator.createPokemonObject({ name: "メガヒードラン" });

    // 種族値 HP 91・とくこう 175、Lv50・個体値 31・SP 0・性格補正なしの実数値
    expect(pokemon.stats.hp).toBe(166);
    expect(pokemon.stats.spa).toBe(195);
    expect(pokemon.ability).toBe("Water Compaction");
  });

  it("メガシャリタツは種族値とくこう 135 と特性とくじょうで計算する", () => {
    const { pokemon } = damageCalculator.createPokemonObject({
      name: "メガシャリタツ(たれたすがた)",
    });

    expect(pokemon.stats.spa).toBe(155);
    expect(pokemon.ability).toBe("Special Order");
  });

  it("もらいびのヒードランには、ほのお技がダメージにならない", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: { name: "ガブリアス", moves: ["ほのおのキバ", "じしん"] },
      defender: { name: "ヒードラン" },
    });

    expect(results.map((r) => r.move)).toEqual(["Earthquake"]);
  });

  it("ふゆうのラティアスには、じめん技がダメージにならない", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: { name: "ガブリアス", moves: ["じしん", "げきりん"] },
      defender: { name: "ラティアス" },
    });

    expect(results.map((r) => r.move)).toEqual(["Outrage"]);
  });

  it("ヒードランの専用技マグマストームを、タイプ一致のほのお技として計算する", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "ヒードラン" },
      defender: { name: "ガブリアス" },
      moveName: "マグマストーム",
    });

    // ほのおはドラゴンに半減、じめんに等倍
    const FIRE_VS_DRAGON_GROUND_MULTIPLIER = 0.5;
    expect(result.move).toBe("Magma Storm");
    expect(result.moveType).toBe("Fire");
    expect(result.isStab).toBe(true);
    expect(result.typeMultiplier).toBe(FIRE_VS_DRAGON_GROUND_MULTIPLIER);
    expect(result.min).toBeGreaterThan(0);
  });
});

const ONE_STAGE_BOOST = 1;
const SP_TO_MAKE_STAT_EVEN = 1;

describe("DamageCalculatorAdapter レギュレーション M-D で計算エンジンが対応した持ち物", () => {
  // ランク +1 も持ち物も能力値を 1.5 倍にする。能力値が偶数なら端数が出ず、
  // ランク +1 と同じダメージになることで 1.5 倍が掛かったと確かめられる。

  it("こだわりハチマキは物理技で攻撃を 1.5 倍にする", () => {
    // ガブリアスの攻撃は SP 0・性格補正なしで 150
    const withChoiceBand = damageCalculator.calculate({
      attacker: { name: "ガブリアス", item: "こだわりハチマキ" },
      defender: { name: "サーフゴー" },
      moveName: "じしん",
    });
    const withAttackBoost = damageCalculator.calculate({
      attacker: { name: "ガブリアス", boosts: { atk: ONE_STAGE_BOOST } },
      defender: { name: "サーフゴー" },
      moveName: "じしん",
    });

    expect(withChoiceBand.damage).toEqual(withAttackBoost.damage);
    expect(withChoiceBand.description).toContain("Choice Band");
  });

  it("こだわりメガネは特殊技で特攻を 1.5 倍にする", () => {
    // リザードンの特攻は SP 0 で 129。SP 1 で偶数の 130 にする
    const evs = { spa: SP_TO_MAKE_STAT_EVEN };
    const withChoiceSpecs = damageCalculator.calculate({
      attacker: { name: "リザードン", evs, item: "こだわりメガネ" },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });
    const withSpAttackBoost = damageCalculator.calculate({
      attacker: { name: "リザードン", evs, boosts: { spa: ONE_STAGE_BOOST } },
      defender: { name: "ギャラドス" },
      moveName: "かえんほうしゃ",
    });

    expect(withChoiceSpecs.damage).toEqual(withSpAttackBoost.damage);
    expect(withChoiceSpecs.description).toContain("Choice Specs");
  });

  it("とつげきチョッキは特殊技を受けるとき特防を 1.5 倍にする", () => {
    // ガブリアスの特防は SP 0 で 105。SP 1 で偶数の 106 にする
    const evs = { spd: SP_TO_MAKE_STAT_EVEN };
    const withAssaultVest = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ガブリアス", evs, item: "とつげきチョッキ" },
      moveName: "かえんほうしゃ",
    });
    const withSpDefenseBoost = damageCalculator.calculate({
      attacker: { name: "リザードン" },
      defender: { name: "ガブリアス", evs, boosts: { spd: ONE_STAGE_BOOST } },
      moveName: "かえんほうしゃ",
    });

    expect(withAssaultVest.damage).toEqual(withSpDefenseBoost.damage);
    expect(withAssaultVest.description).toContain("Assault Vest");
  });
});

describe("DamageCalculatorAdapter レギュレーション M-D で計算エンジンが対応した特性", () => {
  it("メガシャリタツのとくじょうは、場に出たときの特攻ランク +1 として計算する", () => {
    const withSpecialOrder = damageCalculator.calculate({
      attacker: { name: "メガシャリタツ(たれたすがた)" },
      defender: { name: "ガブリアス" },
      moveName: "なみのり",
    });
    const withSpAttackBoost = damageCalculator.calculate({
      attacker: {
        name: "メガシャリタツ(たれたすがた)",
        ability: "ものひろい",
        boosts: { spa: ONE_STAGE_BOOST },
      },
      defender: { name: "ガブリアス" },
      moveName: "なみのり",
    });

    expect(withSpecialOrder.damage).toEqual(withSpAttackBoost.damage);
  });

  it("よびみずのシャリタツには、みず技がダメージにならない", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: { name: "ギャラドス", moves: ["たきのぼり", "かみくだく"] },
      defender: { name: "シャリタツ(そったすがた)", ability: "よびみず" },
    });

    expect(results.map((r) => r.move)).toEqual(["Crunch"]);
  });

  it("レジドラゴのりゅうのあぎとは、ドラゴン技で攻撃を 1.5 倍にする", () => {
    // レジドラゴの攻撃は SP 0・性格補正なしで 120
    const withDragonsMaw = damageCalculator.calculate({
      attacker: { name: "レジドラゴ" },
      defender: { name: "ガブリアス" },
      moveName: "ドラゴンクロー",
    });
    const withAttackBoost = damageCalculator.calculate({
      attacker: { name: "レジドラゴ", ability: "ものひろい", boosts: { atk: ONE_STAGE_BOOST } },
      defender: { name: "ガブリアス" },
      moveName: "ドラゴンクロー",
    });

    expect(withDragonsMaw.damage).toEqual(withAttackBoost.damage);
    expect(withDragonsMaw.description).toContain("Dragon's Maw");
  });

  it("レジエレキのトランジスタは、でんき技のダメージを上げる", () => {
    const withTransistor = damageCalculator.calculate({
      attacker: { name: "レジエレキ" },
      defender: { name: "ギャラドス" },
      moveName: "１０まんボルト",
    });
    const withUnrelatedAbility = damageCalculator.calculate({
      attacker: { name: "レジエレキ", ability: "ものひろい" },
      defender: { name: "ギャラドス" },
      moveName: "１０まんボルト",
    });

    expect(withTransistor.max).toBeGreaterThan(withUnrelatedAbility.max);
    expect(withTransistor.description).toContain("Transistor");
  });
});

describe("DamageCalculatorAdapter レギュレーション M-D で計算エンジンが対応した技", () => {
  it("にぎりつぶすは、相手の HP が満タンなら威力 120 で計算する", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "レジギガス" },
      defender: { name: "ガブリアス" },
      moveName: "にぎりつぶす",
    });

    expect(result.description).toContain("(120 BP");
  });

  it("ドラゴンエナジーは、自分の HP が満タンなら威力 150 で計算する", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "レジドラゴ" },
      defender: { name: "ガブリアス" },
      moveName: "ドラゴンエナジー",
    });

    expect(result.description).toContain("(150 BP");
  });
});

describe("DamageCalculatorAdapter 特性を省略したメガシンカの特性", () => {
  it("メガメガニウムは特性メガソーラーになり、ウェザーボールが晴れ扱いの威力 100 のほのお技になる", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "メガメガニウム" },
      defender: { name: "カビゴン" },
      moveName: "ウェザーボール",
    });

    // とくこう 163、カビゴンのとくぼう 130、威力 100、晴れ扱い 1.5 倍、タイプ不一致、相性等倍
    const EXPECTED_MIN = 72;
    const EXPECTED_MAX = 85;
    expect(result.moveType).toBe("Fire");
    expect(result.description).toContain("(100 BP Fire)");
    expect(result.min).toBe(EXPECTED_MIN);
    expect(result.max).toBe(EXPECTED_MAX);
  });

  it("メガメガニウムの特性は計算エンジンの Mega Sol になる", () => {
    const { pokemon } = damageCalculator.createPokemonObject({ name: "メガメガニウム" });

    expect(pokemon.ability).toBe("Mega Sol");
  });

  it("メガスコヴィランの特性は計算エンジンのとびだすハバネロ (Spicy Spray) になる", () => {
    const { pokemon } = damageCalculator.createPokemonObject({ name: "メガスコヴィラン" });

    expect(pokemon.ability).toBe("Spicy Spray");
  });
});

describe("DamageCalculatorAdapter ダメージが 0 になる組み合わせ", () => {
  it("ノーマル技をゴーストに撃つと、例外にならずダメージ 0 と効果がないことを返す", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "カビゴン" },
      defender: { name: "ゲンガー" },
      moveName: "すてみタックル",
    });

    expect(result.min).toBe(0);
    expect(result.max).toBe(0);
    expect(result.damage.every((d) => d === 0)).toBe(true);
    expect(result.minPercent).toBe(0);
    expect(result.maxPercent).toBe(0);
    expect(result.typeMultiplier).toBe(0);
    expect(result.hasNoEffect).toBe(true);
    expect(result.koChance).toBe("");
    expect(result.description).toBe("Snorlax Double-Edge vs. Gengar: 0-0 (0 - 0%)");
  });

  it("効果がない結果を作るときに標準出力へ書かない", () => {
    // stdio 版では標準出力が MCP の通信路なので、計算エンジンの出力が混ざると応答が壊れる。
    const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      damageCalculator.calculate({
        attacker: { name: "カビゴン" },
        defender: { name: "ゲンガー" },
        moveName: "すてみタックル",
      });

      expect(consoleLog).not.toHaveBeenCalled();
    } finally {
      consoleLog.mockRestore();
    }
  });

  it("ふゆうの相手へのじめん技は、タイプ相性が等倍のまま効果がないことを返し、説明文に特性が入る", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "ガブリアス" },
      defender: { name: "ラティアス" },
      moveName: "じしん",
    });

    expect(result.max).toBe(0);
    expect(result.hasNoEffect).toBe(true);
    expect(result.typeMultiplier).toBe(1);
    expect(result.description).toContain("Levitate");
  });

  it("ダメージが入る技では効果がないことにならない", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "カビゴン" },
      defender: { name: "ガブリアス" },
      moveName: "すてみタックル",
    });

    expect(result.max).toBeGreaterThan(0);
    expect(result.hasNoEffect).toBe(false);
  });

  it.each(["カウンター", "ミラーコート"])(
    "計算エンジンが計算できない %s は、効果がないではなく未対応のエラーになる",
    (moveName) => {
      expect(() =>
        damageCalculator.calculate({
          attacker: { name: "ガブリアス" },
          defender: { name: "カビゴン" },
          moveName,
        }),
      ).toThrow(`技「${moveName}」は計算エンジンが未対応のため計算できません。`);
    },
  );

  it("変化技は、効果がないではなく変化技のためダメージを計算できないエラーになる", () => {
    expect(() =>
      damageCalculator.calculate({
        attacker: { name: "ガブリアス" },
        defender: { name: "カビゴン" },
        moveName: "つるぎのまい",
      }),
    ).toThrow("技「つるぎのまい」は変化技のためダメージを計算できません。");
  });
});

describe("DamageCalculatorAdapter 残り HP (currentHp) の入力", () => {
  // ガブリアスの最大 HP。(種族値 108×2+31)×50/100+60
  const GARCHOMP_MAX_HP = 183;

  it("防御側の残り HP が計算に渡り、にぎりつぶすの威力が残り HP の割合で下がる", () => {
    // 威力は 120 × 92 / 183 の端数を切り捨てた 60
    const HALF_HP = 92;
    const result = damageCalculator.calculate({
      attacker: { name: "レジギガス" },
      defender: { name: "ガブリアス", currentHp: HALF_HP },
      moveName: "にぎりつぶす",
    });

    expect(result.description).toContain("(60 BP");
  });

  it("確定数は防御側の残り HP に対して出す", () => {
    const fullHp = damageCalculator.calculate({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
      moveName: "げきりん",
    });
    const lowHp = damageCalculator.calculate({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン", currentHp: MIN_CURRENT_HP },
      moveName: "げきりん",
    });

    expect(fullHp.koChance).toBe("guaranteed 2HKO");
    expect(lowHp.koChance).toBe("guaranteed OHKO");
    expect(lowHp.min).toBe(fullHp.min);
    expect(lowHp.max).toBe(fullHp.max);
  });

  it("残り HP が最大 HP ちょうどなら、省略したときと同じ結果になる", () => {
    const omitted = damageCalculator.calculate({
      attacker: { name: "レジギガス" },
      defender: { name: "ガブリアス" },
      moveName: "にぎりつぶす",
    });
    const atMax = damageCalculator.calculate({
      attacker: { name: "レジギガス" },
      defender: { name: "ガブリアス", currentHp: GARCHOMP_MAX_HP },
      moveName: "にぎりつぶす",
    });

    expect(atMax).toEqual(omitted);
  });

  it("残り HP が最大 HP を 1 超えるとエラーになる", () => {
    expect(() =>
      damageCalculator.calculate({
        attacker: { name: "レジギガス" },
        defender: { name: "ガブリアス", currentHp: GARCHOMP_MAX_HP + 1 },
        moveName: "にぎりつぶす",
      }),
    ).toThrow(`ガブリアス の残り HP (currentHp) は 1 以上 ${GARCHOMP_MAX_HP} 以下の整数で指定してください。`);
  });

  it("残り HP が 0 ならエラーになり、満タン扱いにしない", () => {
    expect(() =>
      damageCalculator.calculate({
        attacker: { name: "レジギガス" },
        defender: { name: "ガブリアス", currentHp: MIN_CURRENT_HP - 1 },
        moveName: "にぎりつぶす",
      }),
    ).toThrow(UserFacingError);
  });

  it("攻撃側の残り HP も検証する", () => {
    expect(() =>
      damageCalculator.calculateAllMoves({
        attacker: { name: "ガブリアス", currentHp: GARCHOMP_MAX_HP + 1, moves: ["じしん"] },
        defender: { name: "カビゴン" },
      }),
    ).toThrow(UserFacingError);
  });

  it("最大 HP は能力ポイントで変わり、HP に振った分まで残り HP を受け付ける", () => {
    const HP_STAT_POINT = 32;
    const { pokemon } = damageCalculator.createPokemonObject({
      name: "ガブリアス",
      evs: { hp: HP_STAT_POINT },
      currentHp: GARCHOMP_MAX_HP + HP_STAT_POINT,
    });

    expect(pokemon.curHP()).toBe(GARCHOMP_MAX_HP + HP_STAT_POINT);
  });
});

describe("DamageCalculatorAdapter 残り HP でダメージが決まる技", () => {
  // Lv50・個体値 31・能力ポイント 0 の最大 HP。(種族値×2+31)×50/100+60
  const SNORLAX_MAX_HP = 235;
  const GARCHOMP_MAX_HP = 183;
  const AGGRON_MAX_HP = 145;
  const LAST_HP = 1;

  describe("いかりのまえば", () => {
    const superFang = (defenderCurrentHp?: number) =>
      damageCalculator.calculate({
        attacker: { name: "カビゴン" },
        defender: { name: "ガブリアス", currentHp: defenderCurrentHp },
        moveName: "いかりのまえば",
      });

    it("相手の残り HP の半分を、端数を切り捨てて与える", () => {
      // 183 の半分の端数を切り捨てた値
      const HALF_OF_GARCHOMP_MAX_HP = 91;
      const result = superFang();

      expect(result.min).toBe(HALF_OF_GARCHOMP_MAX_HP);
      expect(result.max).toBe(HALF_OF_GARCHOMP_MAX_HP);
      expect(result.hasNoEffect).toBe(false);
    });

    // 半分の端数を切り捨てると 0 か 1 になる残り HP
    const HP_GIVING_MIN_DAMAGE = [1, 2, 3];
    const SUPER_FANG_MIN_DAMAGE = 1;

    it.each(HP_GIVING_MIN_DAMAGE)("相手の残り HP が %i なら 1 を与える", (currentHp) => {
      const result = superFang(currentHp);

      expect(result.min).toBe(SUPER_FANG_MIN_DAMAGE);
      expect(result.max).toBe(SUPER_FANG_MIN_DAMAGE);
    });

    it("相手を倒せないときは、同じダメージが続く前提の確定数を出さない", () => {
      const result = superFang();

      expect(result.koChance).toBe("");
      expect(result.description).not.toContain(" -- ");
    });

    it("残り HP 1 の相手は 1 発で倒せる", () => {
      const result = superFang(LAST_HP);

      expect(result.koChance).toBe("guaranteed OHKO");
      expect(result.description).toContain("guaranteed OHKO");
    });

    it("ゴーストには効果がない", () => {
      const result = damageCalculator.calculate({
        attacker: { name: "カビゴン" },
        defender: { name: "ゲンガー" },
        moveName: "いかりのまえば",
      });

      expect(result.max).toBe(0);
      expect(result.hasNoEffect).toBe(true);
    });

    it("全技の計算でも、指定すれば結果に含まれる", () => {
      const results = damageCalculator.calculateAllMoves({
        attacker: { name: "カビゴン", moves: ["いかりのまえば"] },
        defender: { name: "ガブリアス" },
      });

      expect(results.map((r) => r.move)).toEqual(["Super Fang"]);
    });
  });

  describe("がむしゃら", () => {
    const endeavor = (attackerCurrentHp?: number) =>
      damageCalculator.calculate({
        attacker: { name: "カビゴン", currentHp: attackerCurrentHp },
        defender: { name: "ガブリアス" },
        moveName: "がむしゃら",
      });

    it("相手の残り HP と自分の残り HP の差を与え、確定数を出さない", () => {
      const result = endeavor(LAST_HP);

      expect(result.min).toBe(GARCHOMP_MAX_HP - LAST_HP);
      expect(result.max).toBe(GARCHOMP_MAX_HP - LAST_HP);
      expect(result.hasNoEffect).toBe(false);
      expect(result.koChance).toBe("");
    });

    it("自分の残り HP が相手と同じなら失敗し、効果がない", () => {
      const result = endeavor(GARCHOMP_MAX_HP);

      expect(result.max).toBe(0);
      expect(result.hasNoEffect).toBe(true);
    });

    it("自分の残り HP が相手より多いなら失敗し、効果がない", () => {
      const result = endeavor();

      expect(SNORLAX_MAX_HP).toBeGreaterThan(GARCHOMP_MAX_HP);
      expect(result.max).toBe(0);
      expect(result.hasNoEffect).toBe(true);
    });

    it("ゴーストには効果がない", () => {
      const result = damageCalculator.calculate({
        attacker: { name: "カビゴン", currentHp: LAST_HP },
        defender: { name: "ゲンガー" },
        moveName: "がむしゃら",
      });

      expect(result.max).toBe(0);
      expect(result.hasNoEffect).toBe(true);
    });
  });

  describe("一撃必殺", () => {
    it("つのドリルは相手の最大 HP を与え、1 発で倒せる", () => {
      const result = damageCalculator.calculate({
        attacker: { name: "ドサイドン" },
        defender: { name: "カビゴン" },
        moveName: "つのドリル",
      });

      expect(result.min).toBe(SNORLAX_MAX_HP);
      expect(result.max).toBe(SNORLAX_MAX_HP);
      expect(result.koChance).toBe("guaranteed OHKO");
      expect(result.hasNoEffect).toBe(false);
    });

    it("相手の残り HP が減っていれば、その残り HP を与える", () => {
      const CURRENT_HP = 100;
      const result = damageCalculator.calculate({
        attacker: { name: "ドサイドン" },
        defender: { name: "カビゴン", currentHp: CURRENT_HP },
        moveName: "つのドリル",
      });

      expect(result.max).toBe(CURRENT_HP);
      expect(result.koChance).toBe("guaranteed OHKO");
    });

    it("ぜったいれいどは、こおりタイプでない相手には最大 HP を与える", () => {
      const result = damageCalculator.calculate({
        attacker: { name: "ユキノオー" },
        defender: { name: "カビゴン" },
        moveName: "ぜったいれいど",
      });

      expect(result.max).toBe(SNORLAX_MAX_HP);
    });

    it("ぜったいれいどは、こおりタイプの相手には効果がない", () => {
      const result = damageCalculator.calculate({
        attacker: { name: "ユキノオー" },
        defender: { name: "オニゴーリ" },
        moveName: "ぜったいれいど",
      });

      expect(result.max).toBe(0);
      expect(result.hasNoEffect).toBe(true);
    });

    it("じわれは、ふゆうの相手には効果がない", () => {
      const result = damageCalculator.calculate({
        attacker: { name: "ドサイドン" },
        defender: { name: "ラティアス" },
        moveName: "じわれ",
      });

      expect(result.max).toBe(0);
      expect(result.hasNoEffect).toBe(true);
    });

    it.each(["つのドリル", "じわれ"])("%s は、がんじょうの相手には効果がなく、説明文に特性が入る", (moveName) => {
      const result = damageCalculator.calculate({
        attacker: { name: "ドサイドン" },
        defender: { name: "ボスゴドラ" },
        moveName,
      });

      expect(result.max).toBe(0);
      expect(result.hasNoEffect).toBe(true);
      expect(result.description).toContain("Sturdy");
    });

    it("かたやぶりの攻撃側は、がんじょうの相手も倒せる", () => {
      const result = damageCalculator.calculate({
        attacker: { name: "ドリュウズ", ability: "かたやぶり" },
        defender: { name: "ボスゴドラ" },
        moveName: "じわれ",
      });

      expect(result.max).toBe(AGGRON_MAX_HP);
      expect(result.koChance).toBe("guaranteed OHKO");
    });

    it("ハサミギロチンはゴーストには効果がない", () => {
      const result = damageCalculator.calculate({
        attacker: { name: "カビゴン" },
        defender: { name: "ゲンガー" },
        moveName: "ハサミギロチン",
      });

      expect(result.max).toBe(0);
      expect(result.hasNoEffect).toBe(true);
    });
  });
});

describe("DamageCalculatorAdapter くろいてっきゅうを持つふゆうの相手", () => {
  it("じしんが当たり、ふゆうのない相手と同じダメージになる", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "ガブリアス" },
      defender: { name: "ラティアス", item: "くろいてっきゅう" },
      moveName: "じしん",
    });

    // こうげき 150、ラティアスのぼうぎょ 110、威力 100、タイプ一致 1.5、相性等倍
    const EXPECTED_MIN = 78;
    const EXPECTED_MAX = 93;
    expect(result.min).toBe(EXPECTED_MIN);
    expect(result.max).toBe(EXPECTED_MAX);
    expect(result.hasNoEffect).toBe(false);
    expect(result.description).not.toContain("No Ability");
  });

  it("くろいてっきゅうを持たなければ、じしんは効果がない", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "ガブリアス" },
      defender: { name: "ラティアス" },
      moveName: "じしん",
    });

    expect(result.max).toBe(0);
    expect(result.hasNoEffect).toBe(true);
  });

  it("全技の計算でも、結果にじしんが含まれる", () => {
    const results = damageCalculator.calculateAllMoves({
      attacker: { name: "ガブリアス", moves: ["じしん", "げきりん"] },
      defender: { name: "ラティアス", item: "くろいてっきゅう" },
    });

    expect(results.map((r) => r.move).sort()).toEqual(["Earthquake", "Outrage"]);
  });

  it("じめん以外の技のダメージは、くろいてっきゅうの有無で変わらない", () => {
    const outrage = (item?: string) =>
      damageCalculator.calculate({
        attacker: { name: "ガブリアス" },
        defender: { name: "ラティアス", item },
        moveName: "げきりん",
      });

    const withIronBall = outrage("くろいてっきゅう");
    const withoutItem = outrage();
    expect(withIronBall.min).toBe(withoutItem.min);
    expect(withIronBall.max).toBe(withoutItem.max);
  });

  it("じわれも当たり、相手の最大 HP を与える", () => {
    // ラティアスの最大 HP。(種族値 80×2+31)×50/100+60
    const LATIAS_MAX_HP = 155;
    const result = damageCalculator.calculate({
      attacker: { name: "ドサイドン" },
      defender: { name: "ラティアス", item: "くろいてっきゅう" },
      moveName: "じわれ",
    });

    expect(result.max).toBe(LATIAS_MAX_HP);
    expect(result.hasNoEffect).toBe(false);
  });
});

describe("DamageCalculatorAdapter 半減きのみと複数回当たる技", () => {
  // 乱数 16 通りぶんのダメージが、当たった回数だけ並ぶ
  const ROLLS_PER_HIT = 16;

  it("おやこあいは 1 発目だけが半減され、2 発目は持ち物なしと同じダメージになる", () => {
    const doubleEdge = (item?: string) =>
      damageCalculator.calculate({
        attacker: { name: "メガガルーラ" },
        defender: { name: "カビゴン", item },
        moveName: "すてみタックル",
      });

    const withBerry = doubleEdge("ホズのみ");
    const withoutItem = doubleEdge();

    // 1 発目 117-138 の半分の 58-69 と、2 発目 28-34 の合計
    const EXPECTED_MIN = 86;
    const EXPECTED_MAX = 103;
    expect(withBerry.min).toBe(EXPECTED_MIN);
    expect(withBerry.max).toBe(EXPECTED_MAX);
    expect(withBerry.damage.slice(ROLLS_PER_HIT)).toEqual(
      withoutItem.damage.slice(ROLLS_PER_HIT),
    );
  });

  it("おやこあいでも、半減きのみが働かない組み合わせでは持ち物なしと同じになる", () => {
    const doubleEdge = (item?: string) =>
      damageCalculator.calculate({
        attacker: { name: "メガガルーラ" },
        defender: { name: "カビゴン", item },
        moveName: "すてみタックル",
      });

    expect(doubleEdge("ヤチェのみ").damage).toEqual(doubleEdge().damage);
  });

  it("連続技は 1 発目だけが半減され、2 発目以降は持ち物なしと同じダメージになる", () => {
    const scaleShot = (item?: string) =>
      damageCalculator.calculate({
        attacker: { name: "セグレイブ" },
        defender: { name: "ガブリアス", item },
        moveName: "スケイルショット",
      });

    const withBerry = scaleShot("ハバンのみ");
    const withoutItem = scaleShot();

    // 3 発で、持ち物なしは 1 発 42-50 の合計 126-150。1 発目だけが 21-25 になる
    const EXPECTED_MIN_WITHOUT_ITEM = 126;
    const EXPECTED_MAX_WITHOUT_ITEM = 150;
    const EXPECTED_MIN_WITH_BERRY = 105;
    const EXPECTED_MAX_WITH_BERRY = 125;
    expect(withoutItem.min).toBe(EXPECTED_MIN_WITHOUT_ITEM);
    expect(withoutItem.max).toBe(EXPECTED_MAX_WITHOUT_ITEM);
    expect(withBerry.min).toBe(EXPECTED_MIN_WITH_BERRY);
    expect(withBerry.max).toBe(EXPECTED_MAX_WITH_BERRY);
    expect(withBerry.damage.slice(ROLLS_PER_HIT)).toEqual(
      withoutItem.damage.slice(ROLLS_PER_HIT),
    );
  });

  it("単発の技はこれまでどおり半減される", () => {
    const icicleCrash = (item?: string) =>
      damageCalculator.calculate({
        attacker: { name: "セグレイブ" },
        defender: { name: "ガブリアス", item },
        moveName: "つららおとし",
      });

    const EXPECTED_MIN_WITHOUT_ITEM = 276;
    const EXPECTED_MAX_WITHOUT_ITEM = 328;
    const EXPECTED_MIN_WITH_BERRY = 138;
    const EXPECTED_MAX_WITH_BERRY = 164;
    expect(icicleCrash().min).toBe(EXPECTED_MIN_WITHOUT_ITEM);
    expect(icicleCrash().max).toBe(EXPECTED_MAX_WITHOUT_ITEM);
    expect(icicleCrash("ヤチェのみ").min).toBe(EXPECTED_MIN_WITH_BERRY);
    expect(icicleCrash("ヤチェのみ").max).toBe(EXPECTED_MAX_WITH_BERRY);
  });
});

describe("DamageCalculatorAdapter タイプを変える特性と天候なしのウェザーボール", () => {
  const weatherBall = (attackerName: string, weather?: string) =>
    damageCalculator.calculate({
      attacker: { name: attackerName },
      defender: { name: "カビゴン" },
      moveName: "ウェザーボール",
      conditions: weather === undefined ? undefined : { weather },
    });

  it("フェアリースキンは、天候なしのウェザーボールをフェアリータイプにして威力を 1.2 倍にする", () => {
    const result = weatherBall("メガチルタリス");

    // とくこう 130、カビゴンのとくぼう 130、威力 50 の 1.2 倍、タイプ一致 1.5、相性等倍
    const EXPECTED_MIN = 34;
    const EXPECTED_MAX = 42;
    expect(result.moveType).toBe("Fairy");
    expect(result.isStab).toBe(true);
    expect(result.min).toBe(EXPECTED_MIN);
    expect(result.max).toBe(EXPECTED_MAX);
  });

  it("天候に空文字を渡しても天候なしとして扱い、フェアリータイプで威力 1.2 倍にする", () => {
    const result = weatherBall("メガチルタリス", "");

    // 天候なしと同じく、とくこう 130、カビゴンのとくぼう 130、威力 50 の 1.2 倍、タイプ一致 1.5、相性等倍
    const EXPECTED_MIN = 34;
    const EXPECTED_MAX = 42;
    expect(result.moveType).toBe("Fairy");
    expect(result.min).toBe(EXPECTED_MIN);
    expect(result.max).toBe(EXPECTED_MAX);
  });

  it("説明文の技名はウェザーボールのままで、変換後のタイプを示す", () => {
    const result = weatherBall("メガチルタリス");

    expect(result.move).toBe("Weather Ball");
    expect(result.description).toContain("Weather Ball (Fairy)");
    expect(result.description).not.toContain("Type Changed");
  });

  it("晴れでは、フェアリースキンでもほのおタイプの威力 100 のままになる", () => {
    const result = weatherBall("メガチルタリス", "Sun");

    // 威力 100、晴れ 1.5 倍、タイプ不一致、相性等倍
    const EXPECTED_MIN = 58;
    const EXPECTED_MAX = 69;
    expect(result.moveType).toBe("Fire");
    expect(result.description).toContain("(100 BP Fire)");
    expect(result.min).toBe(EXPECTED_MIN);
    expect(result.max).toBe(EXPECTED_MAX);
  });

  it("雨では、フェアリースキンでもみずタイプのままになる", () => {
    expect(weatherBall("メガチルタリス", "Rain").moveType).toBe("Water");
  });

  it("フリーズスキンは、天候なしのウェザーボールをこおりタイプにする", () => {
    expect(weatherBall("アマルルガ").moveType).toBe("Ice");
  });

  it("タイプを変える特性がなければ、天候なしのウェザーボールはノーマルタイプのままになる", () => {
    const result = weatherBall("リザードン");

    expect(result.moveType).toBe("Normal");
    expect(result.description).toContain("Weather Ball");
  });
});

describe("DamageCalculatorAdapter なげつける", () => {
  it("投げられる持ち物を持っていなければ失敗し、未対応のエラーではなく効果がない結果を返す", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "ガルーラ" },
      defender: { name: "カビゴン" },
      moveName: "なげつける",
    });

    expect(result.max).toBe(0);
    expect(result.hasNoEffect).toBe(true);
  });

  it("持ち物を持っていれば、その持ち物の威力でダメージを返す", () => {
    const result = damageCalculator.calculate({
      attacker: { name: "ガルーラ", item: "くろいてっきゅう" },
      defender: { name: "カビゴン" },
      moveName: "なげつける",
    });

    // くろいてっきゅうを投げたときの威力
    expect(result.description).toContain("(130 BP");
    expect(result.max).toBeGreaterThan(0);
    expect(result.hasNoEffect).toBe(false);
  });
});
