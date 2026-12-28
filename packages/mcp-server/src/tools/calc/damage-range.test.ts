import { describe, it, expect } from "vitest";
import { calculateDamage, createBuild, pokemon } from "@nonz250/pokemon-damage-calculator";
import type { BuildInput, MoveId, StatPoints } from "@nonz250/pokemon-damage-calculator";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { MAX_STAT_POINT_PER_STAT, MAX_STAT_POINT_TOTAL, MIN_CURRENT_HP } from "@ai-rotom/shared";
import { KNOCK_OUT_SEARCH_LIMIT } from "../../calc/move-damage";
import { registerDamageCalculationTools } from "./damage-calculation";
import { registerDamageRangeTool } from "./damage-range";

type ToolHandler = (args: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>;

function captureHandler(): ToolHandler {
  let handler: ToolHandler | undefined;
  const mockServer = {
    registerTool: (_name: string, _config: unknown, h: ToolHandler) => {
      handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerDamageRangeTool(mockServer);
  return handler!;
}

function captureSingleHandler(): ToolHandler {
  const handlers = new Map<string, ToolHandler>();
  const mockServer = {
    registerTool: (name: string, _config: unknown, h: ToolHandler) => {
      handlers.set(name, h);
      return {} as never;
    },
  } as unknown as McpServer;
  registerDamageCalculationTools(mockServer);
  return handlers.get("calculate_damage_single")!;
}

function captureDescription(): string {
  let description = "";
  const mockServer = {
    registerTool: (_name: string, { description: d }: { description: string }) => {
      description = d;
      return {} as never;
    },
  } as unknown as McpServer;
  registerDamageRangeTool(mockServer);
  return description;
}

async function analyze(args: unknown) {
  const res = await captureHandler()(args);
  return { isError: res.isError, output: JSON.parse(res.content[0].text) };
}

const ROLL_COUNT = 16;
// レベル 50・個体値 31・無振りの最大 HP は種族値 + 75。
const SNORLAX_MAX_HP = 235;
const NO_CHANCE = 0;
const NO_KNOCK_OUT = 0;
const NO_FAINTED_ALLIES = 0;
const NO_STAT_POINT = 0;
const NO_STAT_POINTS: StatPoints = { h: 0, a: 0, b: 0, c: 0, d: 0, s: 0 };

/**
 * 耐久調整の答えが最小かを確かめるため、HP と防御の SP の組を総当たりして、
 * 技 1 回を確定で耐える組の合計の最小を求める。
 */
function bruteForceMinimalSurvivalTotal(
  attacker: Parameters<typeof calculateDamage>[0]["attacker"],
  defenderBuild: Omit<BuildInput, "sp" | "natureId">,
  moveId: MoveId,
  defenseKey: "b" | "d",
  options: Pick<Parameters<typeof calculateDamage>[0], "hits" | "isPowerDoubled"> = {},
): number | null {
  for (let total = 0; total <= MAX_STAT_POINT_PER_STAT * 2; total++) {
    for (let h = 0; h <= Math.min(total, MAX_STAT_POINT_PER_STAT); h++) {
      const defense = total - h;
      if (defense > MAX_STAT_POINT_PER_STAT) continue;
      const defender = pokemon(
        createBuild({
          ...defenderBuild,
          sp: { ...NO_STAT_POINTS, h, [defenseKey]: defense },
          natureId: "Serious",
        }),
      )!;
      const rolls = calculateDamage({ moveId, attacker, defender, ...options });
      if (Math.max(...rolls) < defender.realStats.h) return total;
    }
  }
  return null;
}

describe("analyze_damage_range のダメージと確定数", () => {
  it("技 1 回のダメージを乱数 16 個と最大 HP に対する割合で返す", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス", ability: "さめはだ" },
      defender: { name: "メタグロス", ability: "クリアボディ" },
      moveName: "じしん",
    });

    expect(output.damage).toEqual({ min: 116, max: 138, percentage: { min: 74.8, max: 89 } });
    expect(output.baseResult.damage).toHaveLength(ROLL_COUNT);
    expect(output.ohkoChance).toBe(0);
    expect(output.nHitKo).toBe(2);
    expect(output.baseResult.koChance).toBe("確定 2 発");
    expect(output.baseResult.moveType).toBe("Ground");
    expect(output.baseResult.typeMultiplier).toBe(2);
    expect(output.baseResult.isStab).toBe(true);
  });

  it("乱数 1 発の確率を ohkoChance と koChance に出す", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス", nature: "ようき", evs: { atk: 32, spe: 32 }, ability: "さめはだ" },
      defender: { name: "メタグロス", ability: "クリアボディ" },
      moveName: "じしん",
    });

    expect(output.damage.min).toBe(138);
    expect(output.damage.max).toBe(164);
    expect(output.ohkoChance).toBe(0.375);
    expect(output.nHitKo).toBe(2);
    expect(output.baseResult.koChance).toBe("確定 2 発 / 乱数 1 発 (37.5%)");
  });

  it("ランク補正を反映する", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス", ability: "さめはだ", boosts: { atk: -1 } },
      defender: { name: "メタグロス", ability: "クリアボディ" },
      moveName: "じしん",
    });

    expect([output.damage.min, output.damage.max]).toEqual([78, 92]);
  });

  it("メガシンカ後のポケモンと天候を反映する", async () => {
    const { output } = await analyze({
      attacker: { name: "メガリザードンY", nature: "ひかえめ", evs: { spa: 32, spe: 32 } },
      defender: { name: "メタグロス", ability: "クリアボディ" },
      moveName: "かえんほうしゃ",
      conditions: { weather: "Sun" },
    });

    expect([output.damage.min, output.damage.max]).toEqual([320, 380]);
    expect(output.nHitKo).toBe(1);
  });

  it("天候は ai-rotom のデータの日本語名でも、英語名と同じ天候として計算する", async () => {
    const damageWithWeather = async (weather?: string) =>
      (
        await analyze({
          attacker: { name: "メガリザードンY", nature: "ひかえめ", evs: { spa: 32, spe: 32 } },
          defender: { name: "メタグロス", ability: "クリアボディ" },
          moveName: "かえんほうしゃ",
          conditions: { weather },
        })
      ).output.damage;

    const withJapaneseName = await damageWithWeather("はれ");

    expect(withJapaneseName).toEqual(await damageWithWeather("Sun"));
    expect(withJapaneseName).not.toEqual(await damageWithWeather());
  });

  it("フィールドを反映する", async () => {
    const { output } = await analyze({
      attacker: { name: "ライチュウ", ability: "ひらいしん" },
      defender: { name: "ペリッパー", ability: "あめふらし" },
      moveName: "10まんボルト",
      conditions: { terrain: "Electric" },
    });

    expect([output.damage.min, output.damage.max]).toEqual([324, 384]);
  });

  it("連続技の確定数は 1 発ごとではなく技 1 回ごとに数える", async () => {
    // スケイルショットは最小の 2 回が当たる前提で 1 回 50 - 62 になり、HP 235 を倒すのに 5 回かかる。
    // 1 発ごとの 25 - 31 で数えると 10 発になる。
    const MIN_DAMAGE = 50;
    const MAX_DAMAGE = 62;
    const USES_TO_KNOCK_OUT = 5;
    const { output } = await analyze({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
      moveName: "スケイルショット",
    });

    expect(output.baseResult.damage).toHaveLength(ROLL_COUNT);
    expect([output.damage.min, output.damage.max]).toEqual([MIN_DAMAGE, MAX_DAMAGE]);
    expect(output.nHitKo).toBe(USES_TO_KNOCK_OUT);
  });

  it("おやこあいの確定数は 1 発ごとではなく、2 発を合わせた技 1 回ごとに数える", async () => {
    // 2 発を合わせた 1 回は 145 - 172 で、HP 235 を 2 回で倒す。1 発ずつ数えると、
    // 威力が 4 分の 1 の 2 発目のダメージで HP を割ることになり、確定数が実際より大きくなる。
    const MIN_DAMAGE = 145;
    const MAX_DAMAGE = 172;
    const USES_TO_KNOCK_OUT = 2;
    const { output } = await analyze({
      attacker: { name: "メガガルーラ" },
      defender: { name: "カビゴン" },
      moveName: "すてみタックル",
    });

    expect(output.baseResult.damage).toHaveLength(ROLL_COUNT);
    expect([output.damage.min, output.damage.max]).toEqual([MIN_DAMAGE, MAX_DAMAGE]);
    expect(output.nHitKo).toBe(USES_TO_KNOCK_OUT);
  });

  it("きあいのタスキを持つ満タンの防御側は 1 発では倒れない", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス", nature: "いじっぱり", evs: { atk: 32 }, item: "いのちのたま" },
      defender: { name: "メタグロス", item: "きあいのタスキ" },
      moveName: "じしん",
    });

    expect(output.damage.percentage.min).toBeGreaterThan(100);
    expect(output.ohkoChance).toBe(0);
    expect(output.nHitKo).toBe(2);
    expect(output.survivalSpConfig).toEqual({ hpSp: 0, defenseSp: 0, defenseStat: "def", naturePlus: null });
  });

  it("くろいてっきゅうを持つふゆうのポケモンにはじめん技が当たる", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス" },
      defender: { name: "ウォッシュロトム", ability: "ふゆう", item: "くろいてっきゅう" },
      moveName: "じしん",
    });

    expect(output.damage.max).toBeGreaterThan(0);
    expect(output.baseResult.hasNoEffect).toBe(false);
  });

  it("ばれたすがたのミミッキュは、ばけのかわで 1 発目を防がない", async () => {
    const earthquake = async (name: string) =>
      (
        await analyze({
          attacker: { name: "ガブリアス", nature: "いじっぱり", evs: { atk: 32 }, item: "いのちのたま" },
          defender: { name },
          moveName: "じしん",
        })
      ).output;

    const busted = await earthquake("ミミッキュ(ばれたすがた)");
    const disguised = await earthquake("ミミッキュ");

    expect(busted.damage).toEqual(disguised.damage);
    expect(busted.damage.percentage.min).toBeGreaterThan(100);
    expect(busted.ohkoChance).toBe(1);
    expect(disguised.ohkoChance).toBe(0);
  });

  it("ぜったいれいどはこおりタイプに効かない", async () => {
    const { output } = await analyze({
      attacker: { name: "マニューラ" },
      defender: { name: "ユキメノコ" },
      moveName: "ぜったいれいど",
    });

    expect(output.damage.max).toBe(0);
    expect(output.baseResult.typeMultiplier).toBe(0);
    expect(output.baseResult.hasNoEffect).toBe(true);
  });

  it("ごく小さい確率を 0.0% と出さない", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
      moveName: "じしん",
      conditions: { battleFormat: "doubles", isReflect: true },
    });

    expect(output.baseResult.koChance).toBe("確定 5 発 / 乱数 4 発 (0.1% 未満)");
  });

  it("確実ではないが 99.9% を超える確率を 100.0% と出さない", async () => {
    // こうげき -2 のガブリアスのじしんは、ぼうぎょに 26 振ったカビゴンを 6 発で倒せない組み合わせがごくわずかに残る。
    const ATTACK_RANK = -2;
    const DEFENSE_STAT_POINT = 26;
    const { output } = await analyze({
      attacker: { name: "ガブリアス", boosts: { atk: ATTACK_RANK } },
      defender: { name: "カビゴン", evs: { def: DEFENSE_STAT_POINT } },
      moveName: "じしん",
    });

    expect(output.baseResult.koChance).toBe("確定 7 発 / 乱数 6 発 (99.9% 超)");
  });
});

describe("analyze_damage_range の技の分類", () => {
  // 無振りのガラルヤドランは、こうげきと特攻がどちらも 120。
  const SPECIAL_ATTACK_RANKS_UP = 2;

  it("シェルアームズは、特殊技より物理技のほうが強い相手には Physical を返す", async () => {
    // カビゴンはぼうぎょ 85、とくぼう 130 なので、威力 90 の物理技として計算した値が大きい。
    const PHYSICAL_RANGE = [72, 85];

    const { output } = await analyze({
      attacker: { name: "ガラルヤドラン" },
      defender: { name: "カビゴン" },
      moveName: "シェルアームズ",
    });

    expect(output.moveCategory).toBe("Physical");
    expect([output.damage.min, output.damage.max]).toEqual(PHYSICAL_RANGE);
  });

  it("シェルアームズは、特攻のランクが上がって特殊技のほうが強くなれば Special を返す", async () => {
    // 特攻 +2 は 240 で、とくぼう 130 のカビゴンにも特殊技として計算した値が大きくなる。
    const SPECIAL_RANGE = [94, 112];

    const { output } = await analyze({
      attacker: { name: "ガラルヤドラン", boosts: { spa: SPECIAL_ATTACK_RANKS_UP } },
      defender: { name: "カビゴン" },
      moveName: "シェルアームズ",
    });

    expect(output.moveCategory).toBe("Special");
    expect([output.damage.min, output.damage.max]).toEqual(SPECIAL_RANGE);
  });

  it("シェルアームズは、物理技と特殊技の強さが等しければ Special を返す", async () => {
    // ドラパルトは、ぼうぎょととくぼうがどちらも 95。
    const { output } = await analyze({
      attacker: { name: "ガラルヤドラン" },
      defender: { name: "ドラパルト" },
      moveName: "シェルアームズ",
    });

    expect(output.moveCategory).toBe("Special");
  });

  it.each([
    ["じしん", "Physical"],
    ["りゅうのはどう", "Special"],
    ["いかりのまえば", "Physical"],
  ])("分類が変わらない %s は、技の分類どおり %s を返す", async (moveName, expected) => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
      moveName,
    });

    expect(output.moveCategory).toBe(expected);
  });
});

describe("analyze_damage_range の耐久調整", () => {
  it("1 発を確定で耐える HP と防御の SP の合計の最小を返す", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス", nature: "いじっぱり", evs: { atk: 32, spe: 32 }, ability: "さめはだ" },
      defender: { name: "メタグロス", nature: "わんぱく", ability: "クリアボディ" },
      moveName: "じしん",
    });

    expect(output.survivalSpConfig).toEqual({ hpSp: 4, defenseSp: 5, defenseStat: "def", naturePlus: null });
  });

  it("HP と防御の片方に寄せた組だけでなく、合計が最小の組を返す", async () => {
    const attacker = pokemon(
      createBuild({ pokemonId: "Garchomp", sp: NO_STAT_POINTS, natureId: "Serious" }),
    )!;
    const { output } = await analyze({
      attacker: { name: "ガブリアス" },
      defender: { name: "ウォッシュロトム", ability: "ふゆう", item: "くろいてっきゅう" },
      moveName: "じしん",
    });
    const config = output.survivalSpConfig;

    expect(config.hpSp + config.defenseSp).toBe(
      bruteForceMinimalSurvivalTotal(
        attacker,
        { pokemonId: "Wash-Rotom", abilityId: "Levitate", itemId: "Iron-Ball" },
        "Earthquake",
        "b",
      ) ?? Number.NaN,
    );
  });

  it("サイコショックのように相手のぼうぎょで受ける特殊技は、ぼうぎょの SP を探す", async () => {
    const latios = pokemon(
      createBuild({
        pokemonId: "Latios",
        sp: { ...NO_STAT_POINTS, c: 32 },
        natureId: "Modest",
        itemId: "Choice-Specs",
      }),
    )!;
    const { output } = await analyze({
      attacker: { name: "ラティオス", nature: "ひかえめ", evs: { spa: 32 }, item: "こだわりメガネ" },
      defender: { name: "ヌメルゴン" },
      moveName: "サイコショック",
    });
    const config = output.survivalSpConfig;

    expect(config.hpSp + config.defenseSp).toBe(
      bruteForceMinimalSurvivalTotal(latios, { pokemonId: "Goodra" }, "Psyshock", "b") ?? Number.NaN,
    );
  });

  it.each([
    {
      moveName: "サイコショック",
      attacker: { name: "ラティオス", nature: "ひかえめ", evs: { spa: MAX_STAT_POINT_PER_STAT } },
      defender: { name: "カイリキー" },
      defenseStat: "def",
      otherStat: "spd",
    },
    {
      moveName: "じしん",
      attacker: {
        name: "ガブリアス",
        nature: "いじっぱり",
        evs: { atk: MAX_STAT_POINT_PER_STAT, spe: MAX_STAT_POINT_PER_STAT },
      },
      defender: { name: "メタグロス", nature: "わんぱく", ability: "クリアボディ" },
      defenseStat: "def",
      otherStat: "spd",
    },
    {
      moveName: "シャドーボール",
      attacker: { name: "ゲンガー", nature: "ひかえめ", evs: { spa: MAX_STAT_POINT_PER_STAT } },
      defender: { name: "ドラパルト" },
      defenseStat: "spd",
      otherStat: "def",
    },
  ])(
    "$moveName は defenseSp を振る能力に $defenseStat を返し、$defenseStat に振れば耐え、$otherStat に振ると倒れることがある",
    async ({ moveName, attacker, defender, defenseStat, otherStat }) => {
      const { output } = await analyze({ attacker, defender, moveName });
      const config = output.survivalSpConfig;
      const ohkoChanceWithDefenseSpIn = async (stat: string) =>
        (
          await analyze({
            attacker,
            defender: { ...defender, evs: { hp: config.hpSp, [stat]: config.defenseSp } },
            moveName,
          })
        ).output.ohkoChance;

      expect(config.defenseStat).toBe(defenseStat);
      expect(await ohkoChanceWithDefenseSpIn(config.defenseStat)).toBe(NO_CHANCE);
      expect(await ohkoChanceWithDefenseSpIn(otherStat)).toBeGreaterThan(NO_CHANCE);
    },
  );

  it("SP を振らなくても耐えるときも、技を受ける防御の能力を返す", async () => {
    const { output } = await analyze({
      attacker: { name: "ラティオス", nature: "ひかえめ", evs: { spa: MAX_STAT_POINT_PER_STAT } },
      defender: { name: "ヌメルゴン" },
      moveName: "サイコショック",
    });

    expect(output.survivalSpConfig).toEqual({
      hpSp: NO_STAT_POINT,
      defenseSp: NO_STAT_POINT,
      defenseStat: "def",
      naturePlus: null,
    });
  });

  it.each([
    {
      label: "攻撃側のメガリザードンX",
      moveName: "アクロバット",
      argsOf: (item?: string) => ({
        attacker: { name: "メガリザードンX", nature: "いじっぱり", evs: { atk: MAX_STAT_POINT_PER_STAT }, item },
        defender: { name: "ブリガロン" },
      }),
      megaStone: "リザードナイトX",
    },
    {
      label: "防御側のメガフーディン",
      moveName: "ポルターガイスト",
      argsOf: (item?: string) => ({
        attacker: { name: "ミミッキュ" },
        defender: { name: "メガフーディン", item },
      }),
      megaStone: "フーディナイト",
    },
  ])(
    "$label の持ち物を省略すると、$moveName を耐える配分は、$megaStone を指定したときと一致する",
    async ({ moveName, argsOf, megaStone }) => {
      const omitted = await analyze({ ...argsOf(), moveName });
      const specified = await analyze({ ...argsOf(megaStone), moveName });

      expect(omitted.output.survivalSpConfig).not.toBeNull();
      expect(omitted.output.survivalSpConfig).toEqual(specified.output.survivalSpConfig);
    },
  );

  it("defenseSp をどちらの能力に振るかの読み方を、ツールの説明で案内する", () => {
    expect(captureDescription()).toContain(
      "survivalSpConfig の defenseSp は、defenseStat が def ならぼうぎょ、spd ならとくぼうに振る SP である。"
        + "サイコショックは特殊技だがぼうぎょで受けるので def になる。振る能力は moveCategory ではなく defenseStat で確かめる。",
    );
  });

  it("null の理由の見分け方を、ツールの説明で案内する", () => {
    expect(captureDescription()).toContain(
      "survivalSpConfig が null のとき、baseResult.hasNoEffect が true なら、技のダメージがなく SP を振る必要がない。"
        + "false なら、ふくろだたき・ふんどのこぶし・おはかまいり・シェルアームズは配分を決められないという意味で、ほかの技は確定で耐えられる配分がないという意味である。"
        + "配分は、HP と技を受ける防御の SP を振り直し、defender の evs に指定したほかの能力の SP を残して探す。ほかの能力の SP を減らすと、配分が見つかることがある。",
    );
  });

  it("そうだいしょうの攻撃側には倒れた味方 0 匹で探すので、倒れた味方がいると返した配分でも倒れることがある", async () => {
    const MAX_FAINTED_ALLIES = 5;
    const { output } = await analyze({
      attacker: { name: "ドドゲザン", ability: "そうだいしょう", nature: "いじっぱり", evs: { atk: MAX_STAT_POINT_PER_STAT } },
      defender: { name: "ドラパルト" },
      moveName: "アイアンヘッド",
    });
    const { hpSp, defenseSp } = output.survivalSpConfig;
    const attacker = pokemon(
      createBuild({
        pokemonId: "Kingambit",
        abilityId: "Supreme-Overlord",
        natureId: "Adamant",
        sp: { ...NO_STAT_POINTS, a: MAX_STAT_POINT_PER_STAT },
      }),
    )!;
    const defender = pokemon(
      createBuild({
        pokemonId: "Dragapult",
        natureId: "Serious",
        sp: { ...NO_STAT_POINTS, h: hpSp, b: defenseSp },
      }),
    )!;
    const maxDamageWith = (faintedAllies: number) =>
      Math.max(...calculateDamage({ moveId: "Iron-Head", attacker, defender, faintedAllies }));

    expect(maxDamageWith(NO_FAINTED_ALLIES)).toBeLessThan(defender.realStats.h);
    expect(maxDamageWith(MAX_FAINTED_ALLIES)).toBeGreaterThanOrEqual(defender.realStats.h);
    expect(captureDescription()).toContain(
      "攻撃側の特性がそうだいしょうなら、倒れた味方がいると、返した配分でも倒れることがある。",
    );
  });

  describe("防御側の SP を指定したとき", () => {
    const survivalWith = async (evs: Record<string, number>) =>
      (
        await analyze({
          attacker: { name: "ガブリアス", nature: "いじっぱり", evs: { atk: MAX_STAT_POINT_PER_STAT } },
          defender: { name: "ドドゲザン", evs },
          moveName: "じしん",
        })
      ).output;

    it("ほかの能力の SP で残りが足りずに null になるなら、その SP を減らすと配分が見つかる", async () => {
      const spentElsewhere = await survivalWith({
        atk: MAX_STAT_POINT_PER_STAT,
        spe: MAX_STAT_POINT_PER_STAT,
      });
      const spentLess = await survivalWith({ atk: MAX_STAT_POINT_PER_STAT });

      expect(spentElsewhere.survivalSpConfig).toBeNull();
      expect(spentElsewhere.baseResult.hasNoEffect).toBe(false);
      expect(spentLess.survivalSpConfig).not.toBeNull();
    });

    it("HP と技を受ける防御の SP は、残さずに振り直して探す", async () => {
      const withoutSp = await survivalWith({});
      const withSp = await survivalWith({
        hp: MAX_STAT_POINT_PER_STAT,
        def: MAX_STAT_POINT_PER_STAT,
      });

      expect(withoutSp.survivalSpConfig).not.toBeNull();
      expect(withSp.survivalSpConfig).toEqual(withoutSp.survivalSpConfig);
    });
  });

  it("ほかの能力に振った SP と合わせて合計 66 を超える配分しかなければ null を返す", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス", nature: "いじっぱり", evs: { atk: 32 } },
      defender: { name: "リザードン", evs: { spa: 32, spe: 32 } },
      moveName: "げきりん",
    });

    expect(output.damage.max).toBeGreaterThan(0);
    expect(output.survivalSpConfig).toBeNull();
  });

  it("ほかの能力に振った SP と合わせて合計 66 ちょうどに収まる配分は返す", async () => {
    // 無振りガブリアスのげきりんを無振りのドラパルトが耐える HP と防御の SP の合計の最小は 61 で、
    // すばやさに 5 振ると 66 ちょうど、6 振ると上限を超える。
    const garchomp = pokemon(
      createBuild({ pokemonId: "Garchomp", sp: NO_STAT_POINTS, natureId: "Serious" }),
    )!;
    const fits = async (speed: number) =>
      (
        await analyze({
          attacker: { name: "ガブリアス" },
          defender: { name: "ドラパルト", evs: { spe: speed } },
          moveName: "げきりん",
        })
      ).output.survivalSpConfig;
    const MINIMAL_SURVIVAL_TOTAL = 61;
    expect(bruteForceMinimalSurvivalTotal(garchomp, { pokemonId: "Dragapult" }, "Outrage", "b")).toBe(
      MINIMAL_SURVIVAL_TOTAL,
    );
    const speedWithinLimit = MAX_STAT_POINT_TOTAL - MINIMAL_SURVIVAL_TOTAL;

    const withinLimit = await fits(speedWithinLimit);
    const overLimit = await fits(speedWithinLimit + 1);

    expect(withinLimit.hpSp + withinLimit.defenseSp).toBe(MINIMAL_SURVIVAL_TOTAL);
    expect(withinLimit.hpSp + withinLimit.defenseSp + speedWithinLimit).toBeLessThanOrEqual(MAX_STAT_POINT_TOTAL);
    expect(overLimit).toBeNull();
  });

  it("当たる回数が変わる連続技は、最大の回数が当たっても耐える配分を探す", async () => {
    // スケイルショットは 2 - 5 回当たる。無振りドラパルトの HP は 163 で、2 回の最大 112 なら無振りで耐えるが、
    // 5 回の最大 280 は SP を振り切っても耐えられない。
    const MIN_HITS_MAX_DAMAGE = 112;
    const { output } = await analyze({
      attacker: { name: "ガブリアス" },
      defender: { name: "ドラパルト" },
      moveName: "スケイルショット",
    });

    expect(output.damage.max).toBe(MIN_HITS_MAX_DAMAGE);
    expect(output.survivalSpConfig).toBeNull();
  });

  // 無振りのガブリアスのスケイルショット 1 発は、HP 163 の無振りのドラパルトに 48 - 56。
  it.each([
    { hits: 2, max: 112, nHitKo: 2, canKnockOut: false, survivalTotal: 0 },
    { hits: 3, max: 168, nHitKo: 2, canKnockOut: true, survivalTotal: 3 },
    { hits: 4, max: 224, nHitKo: 1, canKnockOut: true, survivalTotal: 37 },
    { hits: 5, max: 280, nHitKo: 1, canKnockOut: true, survivalTotal: null },
  ])(
    "連続技に $hits 回を指定すると、確定数と耐える配分をその回数で出す",
    async ({ hits, max, nHitKo, canKnockOut, survivalTotal }) => {
      const garchomp = pokemon(createBuild({ pokemonId: "Garchomp", sp: NO_STAT_POINTS, natureId: "Serious" }))!;
      expect(bruteForceMinimalSurvivalTotal(garchomp, { pokemonId: "Dragapult" }, "Scale-Shot", "b", { hits })).toBe(
        survivalTotal,
      );

      const { output } = await analyze({
        attacker: { name: "ガブリアス" },
        defender: { name: "ドラパルト" },
        moveName: "スケイルショット",
        hits,
      });

      expect(output.damage.max).toBe(max);
      expect(output.nHitKo).toBe(nHitKo);
      expect(output.ohkoChance > NO_CHANCE).toBe(canKnockOut);
      const config = output.survivalSpConfig;
      expect(config === null ? null : config.hpSp + config.defenseSp).toBe(survivalTotal);
    },
  );

  // こうげき 189 のドラパルトの 1 発は、無振りのガブリアス (HP 183・ぼうぎょ 115) に最大 114。
  // ぼうぎょ 139 で 1 発が最大 92 に下がり、HP 185 なら 2 発を耐える。
  it.each([
    { label: "省略する", hits: undefined, max: 114, survival: { hpSp: 2, defenseSp: 24 } },
    { label: "2 にする", hits: 2, max: 228, survival: { hpSp: 2, defenseSp: 24 } },
    { label: "1 にする", hits: 1, max: 114, survival: { hpSp: 0, defenseSp: 0 } },
  ])("ダブルのドラゴンアローは、hits を$label と、最大 $max のダメージと $survival の配分を返す", async ({ hits, max, survival }) => {
    const { output } = await analyze({
      attacker: { name: "ドラパルト", nature: "いじっぱり", evs: { atk: MAX_STAT_POINT_PER_STAT } },
      defender: { name: "ガブリアス" },
      moveName: "ドラゴンアロー",
      hits,
      conditions: { battleFormat: "doubles" },
    });

    expect(output.damage.max).toBe(max);
    expect(output.survivalSpConfig).toMatchObject(survival);
  });

  it("耐える配分を探す回数を、hits を省略したときと指定したときに分けて説明に書く", () => {
    expect(captureDescription()).toContain(
      "survivalSpConfig は、当たる回数が変わる連続技なら、hits を省略すると最大の回数が当たる前提で探し、指定するとその回数で探す。攻撃側がスキルリンクなら、どちらも最大の回数で探す。ダブルのドラゴンアローも、hits を省略すると damage は 1 発、配分は 2 発で出すので、1 発を耐える配分は hits に 1 を指定して探す。",
    );
  });

  it.each([
    {
      label: "特攻を伸ばしたカミツオロチからガブリアスが",
      attacker: { nature: "ひかえめ", evs: { spa: MAX_STAT_POINT_PER_STAT } },
      build: { sp: { ...NO_STAT_POINTS, c: MAX_STAT_POINT_PER_STAT }, natureId: "Modest" },
      defender: { name: "ガブリアス", pokemonId: "Garchomp" },
      survivalTotals: { normal: 6, doubled: null },
    },
    {
      label: "SP のないカミツオロチからスピアーが",
      attacker: {},
      build: { sp: NO_STAT_POINTS, natureId: "Serious" },
      defender: { name: "スピアー", pokemonId: "Beedrill" },
      survivalTotals: { normal: 0, doubled: 8 },
    },
  ] as const)(
    "$label きまぐレーザーを耐える配分は、isPowerDoubled を省略すると威力 80、true にすると 2 倍の威力で探す",
    async ({ attacker, build, defender, survivalTotals }) => {
      const hydrapple = pokemon(createBuild({ pokemonId: "Hydrapple", ...build }))!;
      const cases = [
        { isPowerDoubled: undefined, survivalTotal: survivalTotals.normal },
        { isPowerDoubled: true, survivalTotal: survivalTotals.doubled },
      ];

      for (const { isPowerDoubled, survivalTotal } of cases) {
        const { output } = await analyze({
          attacker: { name: "カミツオロチ", ...attacker },
          defender: { name: defender.name },
          moveName: "きまぐレーザー",
          isPowerDoubled,
        });
        const config = output.survivalSpConfig;

        expect(config === null ? null : config.hpSp + config.defenseSp).toBe(survivalTotal);
        expect(
          bruteForceMinimalSurvivalTotal(hydrapple, { pokemonId: defender.pokemonId }, "Fickle-Beam", "d", {
            isPowerDoubled,
          }),
        ).toBe(survivalTotal);
      }
    },
  );

  it("きまぐレーザーを耐える配分をどちらの威力で探すかを、isPowerDoubled の省略と指定に分けて説明に書く", () => {
    expect(captureDescription()).toContain(
      "きまぐレーザーの survivalSpConfig は、isPowerDoubled を省略すると威力 80 の 1 回を、true にすると 2 倍の威力の 1 回を耐える配分である。",
    );
  });

  it("スキルリンクのポケモンの連続技は、少ない回数を指定しても、最大の回数で耐える配分を探す", async () => {
    const MIN_HITS = 2;
    const MAX_HITS = 5;
    const ATTACK_RANK = 2;
    // 2 回と 5 回で必要な SP が変わる攻撃力にし、回数の違いが結果に出るようにする。
    const rockBlast = {
      attacker: {
        name: "ドデカバシ",
        ability: "スキルリンク",
        nature: "いじっぱり",
        evs: { atk: MAX_STAT_POINT_PER_STAT },
        boosts: { atk: ATTACK_RANK },
      },
      defender: { name: "ドラパルト" },
      moveName: "ロックブラスト",
    };
    const survivalWith = async (args: object) => (await analyze({ ...rockBlast, ...args })).output.survivalSpConfig;

    const maxHits = await survivalWith({ hits: MAX_HITS });

    expect(await survivalWith({ hits: MIN_HITS })).toEqual(maxHits);
    expect(maxHits).not.toEqual(
      await survivalWith({ hits: MIN_HITS, attacker: { ...rockBlast.attacker, ability: "するどいめ" } }),
    );
  });

  it("ふくろだたきは、受け付ける 1 回を指定しても、耐久の SP 配分を null にする", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス" },
      defender: { name: "ドラパルト" },
      moveName: "ふくろだたき",
      hits: 1,
    });

    expect(output.damage.max).toBeGreaterThan(0);
    expect(output.survivalSpConfig).toBeNull();
  });

  it("手持ちの数で発数が決まるふくろだたきは、何発当たるか決められないので耐久の SP 配分を null にする", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス" },
      defender: { name: "ドラパルト" },
      moveName: "ふくろだたき",
    });

    expect(output.damage.max).toBeGreaterThan(0);
    expect(output.survivalSpConfig).toBeNull();
  });

  it.each(["ふんどのこぶし", "おはかまいり"])(
    "攻撃を受けた回数や倒れた味方の数で威力が決まる %s は、威力を決められないので耐久の SP 配分を null にする",
    async (moveName) => {
      // どちらも回数 0 の威力 50 で、無振りドラパルトへのダメージは 60 - 72 になる。
      const ZERO_COUNT_MIN_DAMAGE = 60;
      const ZERO_COUNT_MAX_DAMAGE = 72;
      const { output } = await analyze({
        attacker: { name: "ガブリアス" },
        defender: { name: "ドラパルト" },
        moveName,
      });

      expect([output.damage.min, output.damage.max]).toEqual([ZERO_COUNT_MIN_DAMAGE, ZERO_COUNT_MAX_DAMAGE]);
      expect(output.survivalSpConfig).toBeNull();
    },
  );

  it("シェルアームズは、SP の振り方で物理技と特殊技が入れ替わるので耐久の SP 配分を null にする", async () => {
    const { output } = await analyze({
      attacker: { name: "ガラルヤドラン" },
      defender: { name: "カビゴン" },
      moveName: "シェルアームズ",
    });

    expect(output.damage.max).toBeGreaterThan(0);
    expect(output.survivalSpConfig).toBeNull();
    expect(captureDescription()).toContain(
      "シェルアームズは SP の振り方で物理技と特殊技が入れ替わるので、耐えられる配分があっても survivalSpConfig を null にする。",
    );
  });

  it("SP を振り切っても耐えられないときは null を返す", async () => {
    const { output } = await analyze({
      attacker: { name: "ガブリアス", nature: "いじっぱり", evs: { atk: 32 } },
      defender: { name: "サザンドラ" },
      moveName: "げきりん",
    });

    expect(output.survivalSpConfig).toBeNull();
    expect(output.baseResult.hasNoEffect).toBe(false);
  });
});

describe("analyze_damage_range の計算できない技", () => {
  it("チャンピオンズに無い技は、0 ダメージ・耐えられる扱いにせずエラーを返す", async () => {
    const res = await captureHandler()({
      attacker: { name: "ガブリアス" },
      defender: { name: "サーフゴー" },
      moveName: "たいあたり",
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("技「たいあたり」が見つかりません。");
  });

  it("受けたダメージで決まる技は、0 ダメージ・効果がない扱いにせずエラーを返す", async () => {
    const res = await captureHandler()({
      attacker: { name: "カイリキー" },
      defender: { name: "カビゴン" },
      moveName: "カウンター",
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("技「カウンター」は受けたダメージやたくわえた回数で決まるため");
  });

  it("チャンピオンズにないあられはエラーを返す", async () => {
    const res = await captureHandler()({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
      moveName: "じしん",
      conditions: { weather: "Hail" },
    });

    expect(res.isError).toBe(true);
  });
});

describe("analyze_damage_range の効果がない技", () => {
  it("無効の技は、ダメージ 0 と効果がない基準結果を返し、耐久の SP 探索をしない", async () => {
    const { isError, output } = await analyze({
      attacker: { name: "カビゴン" },
      defender: { name: "ゲンガー" },
      moveName: "すてみタックル",
    });

    expect(isError).toBeUndefined();
    expect(output.damage).toEqual({ min: 0, max: 0, percentage: { min: 0, max: 0 } });
    expect(output.ohkoChance).toBe(0);
    expect(output.nHitKo).toBe(0);
    expect(output.survivalSpConfig).toBeNull();
    expect(output.baseResult.hasNoEffect).toBe(true);
    expect(output.baseResult.koChance).toBe("");
  });

  it("持ち物のない相手へのポルターガイストのように失敗する技は、相性と威力の倍率を 0 にする", async () => {
    const { output } = await analyze({
      attacker: { name: "ドラパルト" },
      defender: { name: "ガブリアス" },
      moveName: "ポルターガイスト",
    });

    expect(output.damage.max).toBe(0);
    expect(output.baseResult.hasNoEffect).toBe(true);
    expect(output.baseResult.typeMultiplier).toBe(0);
    expect(output.baseResult.effectivePowerMultiplier).toBe(0);
  });

  it("変化技は、calculate_damage_single と同じ変化技のエラーを返す", async () => {
    const args = {
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
      moveName: "つるぎのまい",
    };
    const range = await captureHandler()(args);
    const single = await captureSingleHandler()(args);

    expect(range.isError).toBe(true);
    expect(range.content[0].text).toContain(
      "技「つるぎのまい」は変化技のためダメージを計算できません。この技を除いて呼び出してください。",
    );
    expect(range.content[0].text).toBe(single.content[0].text);
  });

  it.each([
    [{ attacker: { name: "ガブリアスx" } }, "ポケモン「ガブリアスx」が見つかりません。"],
    [{ defender: { name: "カビゴン", currentHp: SNORLAX_MAX_HP + 1 } }, "残り HP (currentHp)"],
    [{ defender: { name: "カビゴン", item: "でたらめ" } }, "持ち物「でたらめ」が見つかりません。"],
    [{ conditions: { weather: "Hail" } }, "天候「Hail」は計算できません。"],
  ])("変化技でも、ポケモンとバトル条件の入力の誤りを変化技のエラーより先に返す (%o)", async (override, message) => {
    const res = await captureHandler()({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
      moveName: "つるぎのまい",
      ...override,
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(message);
  });
});

describe("analyze_damage_range の防御側の残り HP", () => {
  it("確定数は防御側の残り HP に対して出す", async () => {
    const outrage = async (currentHp?: number) =>
      (
        await analyze({
          attacker: { name: "ガブリアス" },
          defender: { name: "カビゴン", currentHp },
          moveName: "げきりん",
        })
      ).output;

    const fullHp = await outrage();
    const lastHp = await outrage(MIN_CURRENT_HP);

    const FULL_HP_N_HIT_KO = 2;
    expect(fullHp.ohkoChance).toBe(0);
    expect(fullHp.nHitKo).toBe(FULL_HP_N_HIT_KO);
    expect(lastHp.ohkoChance).toBe(1);
    expect(lastHp.nHitKo).toBe(1);
  });

  it("耐久の SP 配分は、残り HP を指定しても HP 満タンとして探索する", async () => {
    // HP に 32 振ったガブリアスの最大 HP。SP を探索して HP の SP が減ると、この残り HP は最大 HP を超える
    const HP_STAT_POINT = 32;
    const MAX_HP_WITH_STAT_POINT = 215;
    const outrage = async (currentHp?: number) =>
      analyze({
        attacker: { name: "ガブリアス" },
        defender: { name: "ガブリアス", evs: { hp: HP_STAT_POINT }, currentHp },
        moveName: "げきりん",
      });

    const withCurrentHp = await outrage(MAX_HP_WITH_STAT_POINT);
    const withoutCurrentHp = await outrage();

    expect(withCurrentHp.isError).toBeUndefined();
    expect(withoutCurrentHp.output.survivalSpConfig).not.toMatchObject({ hpSp: 0, defenseSp: 0 });
    expect(withCurrentHp.output.survivalSpConfig).toEqual(withoutCurrentHp.output.survivalSpConfig);
  });
});

describe("analyze_damage_range の 2 発目のダメージが変わる技", () => {
  it("いかりのまえばは、同じダメージを繰り返す前提の確定数を出さない", async () => {
    const { output } = await analyze({
      attacker: { name: "カビゴン" },
      defender: { name: "ガブリアス" },
      moveName: "いかりのまえば",
    });

    expect(output.ohkoChance).toBe(0);
    expect(output.nHitKo).toBe(0);
    expect(output.baseResult.koChance).toBe("");
  });

  it("いかりのまえばで残り HP 1 の相手を倒せるなら、確定 1 発を返す", async () => {
    const { output } = await analyze({
      attacker: { name: "カビゴン" },
      defender: { name: "ガブリアス", currentHp: MIN_CURRENT_HP },
      moveName: "いかりのまえば",
    });

    expect(output.ohkoChance).toBe(1);
    expect(output.nHitKo).toBe(1);
  });

  it("がむしゃらは、同じダメージを繰り返す前提の確定数を出さない", async () => {
    const { output } = await analyze({
      attacker: { name: "カビゴン", currentHp: MIN_CURRENT_HP },
      defender: { name: "ガブリアス" },
      moveName: "がむしゃら",
    });

    expect(output.nHitKo).toBe(0);
  });

  it("にぎりつぶすは、相手の残り HP が減ると威力が下がるので、同じダメージを繰り返す前提の確定数を出さない", async () => {
    const { output } = await analyze({
      attacker: { name: "レジギガス" },
      defender: { name: "カビゴン" },
      moveName: "にぎりつぶす",
    });

    expect(output.ohkoChance).toBe(0);
    expect(output.nHitKo).toBe(0);
    expect(output.baseResult.koChance).toBe("");
  });
});

describe("analyze_damage_range の確定で倒せる回数がない計算", () => {
  // きあいのハチマキは倒れる攻撃を 10% で耐える。
  const KNOCK_OUT_CHANCE_AGAINST_FOCUS_BAND = 0.9;
  const attacker = { name: "ガブリアス", ability: "さめはだ", evs: { atk: MAX_STAT_POINT_PER_STAT } };
  const dragonite = { name: "カイリュー", ability: "せいしんりょく", item: "きあいのハチマキ" };
  const sylveon = { name: "ニンフィア", ability: "メロメロボディ", item: "きあいのハチマキ" };

  it.each([
    {
      moveName: "げきりん",
      defender: dragonite,
      ohkoChance: KNOCK_OUT_CHANCE_AGAINST_FOCUS_BAND,
      koChance: "確定なし / 乱数 1 発 (90.0%)",
    },
    { moveName: "じしん", defender: sylveon, ohkoChance: NO_CHANCE, koChance: "確定なし / 乱数 2 発 (90.0%)" },
  ])(
    "$defender.name への$moveName は、nHitKo を null にし、倒せる確率は変えない",
    async ({ moveName, defender, ohkoChance, koChance }) => {
      const { output } = await analyze({ attacker, defender, moveName });

      expect(output.nHitKo).toBeNull();
      expect(output.ohkoChance).toBe(ohkoChance);
      expect(output.baseResult.koChance).toBe(koChance);
    },
  );

  it("すなあらしのダメージで必ず倒れるなら、確定数を nHitKo に返す", async () => {
    const USES_TO_KNOCK_OUT_IN_SAND = 3;
    const { output } = await analyze({
      attacker,
      defender: sylveon,
      moveName: "じしん",
      conditions: { weather: "Sand", includeResidualDamage: true },
    });

    expect(output.nHitKo).toBe(USES_TO_KNOCK_OUT_IN_SAND);
  });

  it("効かない技なら、nHitKo を 0 にする", async () => {
    const { output } = await analyze({ attacker, defender: sylveon, moveName: "げきりん" });

    expect(output.nHitKo).toBe(NO_KNOCK_OUT);
  });

  // 最小乱数 15 のでんこうせっかは、たべのこしの回復 14 を引くと 1 回ごとに 1 しか減らない。残り HP 114 は 100 回、115 は 101 回かかる。
  const HP_KNOCKED_OUT_AT_LIMIT = 114;
  const HP_KNOCKED_OUT_AFTER_LIMIT = 115;

  it.each([
    { currentHp: HP_KNOCKED_OUT_AT_LIMIT, nHitKo: KNOCK_OUT_SEARCH_LIMIT },
    { currentHp: HP_KNOCKED_OUT_AFTER_LIMIT, nHitKo: null },
  ])("残り HP $currentHp の相手を最小乱数で倒しきる回数が上限の前後なら、nHitKo は $nHitKo になる", async ({ currentHp, nHitKo }) => {
    const ATTACK_STAT_POINT_FOR_MIN_DAMAGE = 3;
    const { output } = await analyze({
      attacker: { name: "ピカチュウ", evs: { atk: ATTACK_STAT_POINT_FOR_MIN_DAMAGE } },
      defender: { name: "カビゴン", item: "たべのこし", currentHp },
      moveName: "でんこうせっか",
      conditions: { includeResidualDamage: true },
    });

    expect(output.nHitKo).toBe(nHitKo);
  });

  it("回復がダメージを上回って倒しきれないときは、null ではなく 0 にする", async () => {
    const WEAKENED_ATTACK_RANK = -1;
    const { output } = await analyze({
      attacker: { name: "ピカチュウ", boosts: { atk: WEAKENED_ATTACK_RANK } },
      defender: { name: "カビゴン", item: "たべのこし" },
      moveName: "でんこうせっか",
      conditions: { includeResidualDamage: true },
    });

    expect(output.nHitKo).toBe(NO_KNOCK_OUT);
    expect(output.baseResult.koChance).toBe("");
  });

  it("ツールの説明に、nHitKo の null が倒せないという意味ではないことを書く", () => {
    expect(captureDescription()).toContain(
      "koChance が「確定なし」のときは nHitKo を null にする。null は倒せないという意味ではなく、乱数で倒せる回数と確率を baseResult の koChance で確かめる。",
    );
  });
});

describe("analyze_damage_range のターン経過の増減", () => {
  // こうげきに 26 振ったガブリアスのじしんは、HP 235 のカビゴンに 118 - 139 で、2 回で必ず倒せる。
  // たべのこしで 1 回目のあとに 14 を回復すると、2 回では倒しきれないことがあり、3 回で必ず倒せる。
  const ATTACK_STAT_POINT = 26;
  const HITS_WITHOUT_RESIDUAL = 2;
  const HITS_WITH_LEFTOVERS = 3;
  const args = {
    attacker: { name: "ガブリアス", evs: { atk: ATTACK_STAT_POINT } },
    defender: { name: "カビゴン", item: "たべのこし" },
    moveName: "じしん",
  };

  it("含めると指定すると、たべのこしの回復で確定数が増え、ダメージと耐久の SP 配分は変わらない", async () => {
    const { output: without } = await analyze(args);
    const { output: withResidual } = await analyze({ ...args, conditions: { includeResidualDamage: true } });

    expect(without.nHitKo).toBe(HITS_WITHOUT_RESIDUAL);
    expect(withResidual.nHitKo).toBe(HITS_WITH_LEFTOVERS);
    expect(withResidual.baseResult.koChance).toBe("確定 3 発 / 乱数 2 発 (76.6%)");
    expect(withResidual.damage).toEqual(without.damage);
    expect(withResidual.survivalSpConfig).toEqual(without.survivalSpConfig);
  });

  it("ツールの説明に、ターン経過の増減を含めると確定数だけが変わり、耐久の SP 配分は変わらないと書く", () => {
    expect(captureDescription()).toContain(
      "includeResidualDamage を true にすると、nHitKo にも koChance と同じくターンの経過での HP の増減を含め、回復で倒しきれないときは nHitKo を 0 にする。survivalSpConfig は 1 回の使用を耐える配分なので変わらない。",
    );
  });

  it("ツールの説明に、ほかのダメージ計算のツールと同じ行動順・スロースタート・ターン経過の増減の前提を書く", () => {
    const description = captureDescription();

    expect(description).toContain("slowStartEnded を true にしたポケモンは半減を解いて出す。");
    expect(description).toContain("行動順は turnOrder で指定し、省略すると攻撃側が先に動く前提で威力を上げずに出す。行動順を素早さから決めない。");
    expect(description).toContain("もうどくは 1 回目の使用のあとに 1 ターン目のダメージを受け、ターンごとに増える前提で数える。");
    expect(description).toContain(
      "ステルスロック・まきびし・バインドと、いのちのたまの反動やゴツゴツメットのように防御側が攻撃したときの増減は含めない。",
    );
  });
});

describe("analyze_damage_range のギルガルドのフォルム", () => {
  const ONE_RANK_UP = 1;
  // シールドフォルムのとくこうで計算すると、SP を振らなくても耐える結果になる。
  const SURVIVAL_SP_AGAINST_BLADE = { hpSp: 0, defenseSp: 16, defenseStat: "spd", naturePlus: null };

  it.each(["ギルガルド(シールドフォルム)", "ギルガルド(ブレードフォルム)"])(
    "攻撃側の%sの技を耐える SP を、ブレードフォルムの能力で探す",
    async (name) => {
      const { output } = await analyze({
        attacker: {
          name,
          nature: "ひかえめ",
          evs: { spa: MAX_STAT_POINT_PER_STAT },
          boosts: { spa: ONE_RANK_UP },
          item: "いのちのたま",
        },
        defender: { name: "ガブリアス" },
        moveName: "シャドーボール",
      });

      expect(output.survivalSpConfig).toEqual(SURVIVAL_SP_AGAINST_BLADE);
    },
  );
});
