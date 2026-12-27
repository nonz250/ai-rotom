import { describe, it, expect, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  calculateDefensiveTypeMultiplier,
  getLearnset,
} from "@nonz250/pokemon-damage-calculator";
import { TOOL_RESPONSE_HINT_TEXT } from "../../tool-response-hint";
import { registerDamageCalculationTools } from "../calc/damage-calculation";
import { registerMatchupTool } from "./matchup";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const { hideLearnsets } = await import("../../learnset.fixture");
  return hideLearnsets(await importOriginal(), ["Espeon"]);
});

type ToolHandler = (
  args: unknown,
) => Promise<{ isError?: boolean; content: { text: string }[] }>;

function captureHandler(): ToolHandler {
  let handler: ToolHandler | undefined;
  const mockServer = {
    registerTool: (_name: string, _config: unknown, h: ToolHandler) => {
      handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerMatchupTool(mockServer);
  return handler!;
}

function captureDescription(): string {
  let description = "";
  const mockServer = {
    registerTool: (_name: string, { description: d }: { description: string }) => {
      description = d;
      return {} as never;
    },
  } as unknown as McpServer;
  registerMatchupTool(mockServer);
  return description;
}

async function analyzeMatchup(args: unknown) {
  const res = await captureHandler()(args);
  return { isError: res.isError, text: res.content[0].text };
}

async function analyzeMatchupOutput(args: unknown) {
  const { text } = await analyzeMatchup(args);
  return JSON.parse(text);
}

async function analyzeMatchupNotices(args: unknown): Promise<string[]> {
  const [, ...notices] = (await captureHandler()(args)).content;
  return notices.map(({ text }) => text).filter((text) => text !== TOOL_RESPONSE_HINT_TEXT);
}

async function callDamageTool(toolName: string, args: unknown) {
  let handler: ToolHandler | undefined;
  const mockServer = {
    registerTool: (name: string, _config: unknown, h: ToolHandler) => {
      if (name === toolName) handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerDamageCalculationTools(mockServer);
  const res = await handler!(args);
  return JSON.parse(res.content[0].text);
}

async function calculateAllMovesResults(args: unknown) {
  return (await callDamageTool("calculate_damage_all_moves", args)).results;
}

function withoutDescription(attacks: { description?: string }[]) {
  return attacks.map(({ description: _description, ...rest }) => rest);
}

function moveNames(attacks: { move: string }[]): string[] {
  return attacks.map((attack) => attack.move);
}

describe("analyze_matchup の素早さ", () => {
  // レベル 50・個体値 31・無振り・補正なしの素早さは、種族値 100 のリザードンが 120、81 のギャラドスが 101。
  const CHARIZARD_SPEED = 120;
  const GYARADOS_SPEED = 101;
  // ようきで素早さに 32 振ったギャラドスは (101 + 32) × 1.1 の切り捨てで 146。
  const GYARADOS_JOLLY_MAX_SPEED = 146;
  const MAX_STAT_POINT = 32;
  // 種族値 100 のレジギガスの、スロースタートで半分にしない実数値。
  const REGIGIGAS_SPEED = 120;
  const ONE_RANK_UP = 1;

  it("日本語名で呼べて、双方の名前と素早さの実数値と、pokemon1 が速いかを返す", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "リザードン" },
      pokemon2: { name: "ギャラドス" },
    });

    expect(output.pokemon1).toEqual({ name: "Charizard", nameJa: "リザードン", speed: CHARIZARD_SPEED });
    expect(output.pokemon2).toEqual({ name: "Gyarados", nameJa: "ギャラドス", speed: GYARADOS_SPEED });
    expect(output.pokemon1Faster).toBe(true);
  });

  it("性格と能力ポイントを素早さの実数値に反映する", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "ギャラドス", nature: "ようき", evs: { spe: MAX_STAT_POINT } },
      pokemon2: { name: "リザードン" },
    });

    expect(output.pokemon1.speed).toBe(GYARADOS_JOLLY_MAX_SPEED);
    expect(output.pokemon1Faster).toBe(true);
  });

  it("素早さはスロースタートで半分にしない静的な実数値を返す", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "レジギガス" },
      pokemon2: { name: "カビゴン" },
    });

    expect(output.pokemon1.speed).toBe(REGIGIGAS_SPEED);
  });

  it("スロースタートの解除を指定しても、素早さは同じ静的な実数値を返す", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "レジギガス", slowStartEnded: true },
      pokemon2: { name: "カビゴン" },
    });

    expect(output.pokemon1.speed).toBe(REGIGIGAS_SPEED);
  });

  it.each([
    ["こだわりスカーフ", { item: "こだわりスカーフ" }],
    ["素早さのランク +1", { boosts: { spe: ONE_RANK_UP } }],
    ["まひ", { status: "par" }],
  ])("素早さは%sで変わる前の実数値を返す", async (_label, modifier) => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "リザードン", ...modifier },
      pokemon2: { name: "ギャラドス" },
    });

    expect(output.pokemon1.speed).toBe(CHARIZARD_SPEED);
    expect(output.pokemon1Faster).toBe(true);
  });

  it("同速なら pokemon1Faster は false で、2 匹の speed が同じ値になる", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "リザードン" },
      pokemon2: { name: "リザードン" },
    });

    expect(output.pokemon1.speed).toBe(CHARIZARD_SPEED);
    expect(output.pokemon2.speed).toBe(CHARIZARD_SPEED);
    expect(output.pokemon1Faster).toBe(false);
  });

  it("ツールの説明に、同速の見分け方を書く", () => {
    expect(captureDescription()).toContain(
      "pokemon1Faster は pokemon1 のほうが速いときだけ true で、同速でも false になる。同速かどうかは、pokemon1 と pokemon2 の speed が同じ値かで確かめる。",
    );
  });

  it("ツールの説明に、素早さは天候やフィールドで働く特性なども含めて対戦中の補正を掛ける前の実数値で比べると書く", () => {
    expect(captureDescription()).toContain(
      "speed と pokemon1Faster は、持ち物・ランク・まひ・天候やフィールドで働く特性・スロースタートなど、対戦中に変わる補正を掛ける前の素早さの実数値で比べる。",
    );
    expect(captureDescription()).toContain(
      "ダメージの計算で掛けるスロースタートの半減と slowStartEnded の指定も、素早さには含めない。",
    );
  });
});

describe("analyze_matchup のダメージ", () => {
  // レベル 50・個体値 31・無振りのメタグロスは HP 155 で、さめはだのガブリアスのじしんの最大は 138。
  const EARTHQUAKE_MAX_PERCENT = 89;
  const STAB_TIMES_HALF = 0.75;
  const HALF_EFFECTIVE = 0.5;
  const QUAD_EFFECTIVE = 4;

  it("技ごとの結果はダメージ割合と日本語の確定数の要約で、乱数配列を含まず、説明文は最大打点の技にだけ付く", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "ガブリアス", ability: "さめはだ", moves: ["じしん", "げきりん"] },
      pokemon2: { name: "メタグロス", ability: "クリアボディ", moves: ["コメットパンチ", "しねんのずつき"] },
    });

    for (const attacks of [output.pokemon1Attacks, output.pokemon2Attacks]) {
      for (const attack of attacks) {
        expect(attack).not.toHaveProperty("damage");
        expect(attack).not.toHaveProperty("min");
        expect(attack).not.toHaveProperty("max");
      }
      expect(attacks[0]).toHaveProperty("description");
      expect(attacks[1]).not.toHaveProperty("description");
    }
    expect(output.pokemon1Attacks[0]).toMatchObject({
      move: "Earthquake",
      moveJa: "じしん",
      maxPercent: EARTHQUAKE_MAX_PERCENT,
      koChance: "確定 2 発",
    });
  });

  it("双方の技ごとの結果は、calculate_damage_all_moves の results と順番ごとに同じで、最大打点の技の説明文も同じになる", async () => {
    const garchomp = { name: "ガブリアス", ability: "さめはだ", moves: ["じしん", "げきりん", "アイアンヘッド"] };
    const mimikyu = { name: "ミミッキュ" };
    const conditions = { weather: "すなあらし" };

    const output = await analyzeMatchupOutput({ pokemon1: garchomp, pokemon2: mimikyu, conditions });
    const garchompResults = await calculateAllMovesResults({ attacker: garchomp, defender: mimikyu, conditions });
    const mimikyuResults = await calculateAllMovesResults({ attacker: mimikyu, defender: garchomp, conditions });

    expect(garchompResults.length).toBeGreaterThan(0);
    expect(mimikyuResults.length).toBeGreaterThan(0);
    expect(withoutDescription(output.pokemon1Attacks)).toEqual(withoutDescription(garchompResults));
    expect(withoutDescription(output.pokemon2Attacks)).toEqual(withoutDescription(mimikyuResults));
    expect(output.pokemon1Attacks[0].description).toBe(garchompResults[0].description);
    expect(output.pokemon2Attacks[0].description).toBe(mimikyuResults[0].description);
  });

  it("各技にタイプ・タイプ一致・相性倍率と、それらを掛けた倍率が付く", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "リザードン", moves: ["かえんほうしゃ", "かみなりパンチ"] },
      pokemon2: { name: "ギャラドス" },
    });
    const flamethrower = output.pokemon1Attacks.find(
      (attack: { move: string }) => attack.move === "Flamethrower",
    );
    const thunderPunch = output.pokemon1Attacks.find(
      (attack: { move: string }) => attack.move === "Thunder Punch",
    );

    expect(flamethrower).toMatchObject({
      moveType: "Fire",
      isStab: true,
      typeMultiplier: HALF_EFFECTIVE,
      effectivePowerMultiplier: STAB_TIMES_HALF,
    });
    expect(thunderPunch).toMatchObject({
      moveType: "Electric",
      isStab: false,
      typeMultiplier: QUAD_EFFECTIVE,
      effectivePowerMultiplier: QUAD_EFFECTIVE,
    });
  });

  it("覚える技のデータがないポケモンの技を省略すると、そのポケモンの攻撃だけを計算しない", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "ガブリアス", moves: ["ストーンエッジ"] },
      pokemon2: { name: "エーフィ" },
    });

    expect(moveNames(output.pokemon1Attacks)).toEqual(["Stone Edge"]);
    expect(output.pokemon2Attacks).toEqual([]);
  });

  it("技構成を省略すると、覚えない技を含めずに覚える攻撃技を計算する", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "エースバーン" },
      pokemon2: { name: "ピカチュウ" },
    });
    const attackerMoves = moveNames(output.pokemon1Attacks);
    const defenderMoves = moveNames(output.pokemon2Attacks);

    expect(attackerMoves).toContain("Pyro Ball");
    expect(attackerMoves).not.toContain("Triple Axel");
    expect(defenderMoves).toContain("Thunderbolt");
    expect(defenderMoves).not.toContain("Hydro Cannon");
  });

  it("メガシンカ後の姿は、覚える技で計算する", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "メガフーディン" },
      pokemon2: { name: "ギャラドス" },
    });
    const attackerMoves = moveNames(output.pokemon1Attacks);

    expect(attackerMoves).toContain("Psychic");
    expect(attackerMoves).not.toContain("Head Smash");
  });

  it("ツールの説明に、ほかのダメージ計算のツールと同じ前提と候補の技の決め方を書く", () => {
    const description = captureDescription();

    expect(description).toContain("当たる回数が変わる連続技は、ダメージ割合と koChance を最小の回数が当たる前提で出し");
    expect(description).toContain("行動順は turnOrder で指定し、省略すると攻撃側が先に動く前提で威力を上げずに出す。");
    expect(description).toContain("moves を省略すると覚える攻撃技すべてを計算し");
  });
});

describe("analyze_matchup の行動順", () => {
  // しっぺがえしは、ガブリアスからカビゴンへは威力 50 で最大 40、2 倍の 100 で最大 79 になり、HP 235 の 17% と 33.6%。
  // カビゴンからガブリアスへは、こうげき 130 とぼうぎょ 115 で威力 50 なら最大 26、100 なら最大 51 になり、HP 183 の 14.2% と 27.9%。
  // カビゴンからポリゴン Z へは、ぼうぎょ 90 で威力 100 なら最大 65 になり、HP 160 の 40.6%。
  const GARCHOMP_PAYBACK_FIRST_PERCENT = 17;
  const GARCHOMP_PAYBACK_DOUBLED_PERCENT = 33.6;
  const SNORLAX_PAYBACK_FIRST_PERCENT = 14.2;
  const SNORLAX_PAYBACK_DOUBLED_PERCENT = 27.9;
  const SNORLAX_PAYBACK_DOUBLED_TO_PORYGON_Z_PERCENT = 40.6;
  // ポリゴン Z のアナライズのトライアタックは、カビゴンに最大 64、1.3 倍で最大 84 になり、HP 235 の 27.2% と 35.7%。
  const TRI_ATTACK_PLAIN_PERCENT = 27.2;
  const TRI_ATTACK_ANALYTIC_PERCENT = 35.7;

  const paybackMatchup = (turnOrder?: unknown) =>
    analyzeMatchupOutput({
      pokemon1: { name: "ガブリアス", moves: ["しっぺがえし"] },
      pokemon2: { name: "カビゴン", moves: ["しっぺがえし"] },
      turnOrder,
    });
  const analyticMatchup = (turnOrder?: unknown) =>
    analyzeMatchupOutput({
      pokemon1: { name: "ポリゴンZ", ability: "アナライズ", moves: ["トライアタック"] },
      pokemon2: { name: "カビゴン", moves: ["しっぺがえし"] },
      turnOrder,
    });

  it("省略すると、双方とも先に動く前提でしっぺがえしの威力を上げない", async () => {
    const output = await paybackMatchup();

    expect(output.pokemon1Attacks[0].maxPercent).toBe(GARCHOMP_PAYBACK_FIRST_PERCENT);
    expect(output.pokemon2Attacks[0].maxPercent).toBe(SNORLAX_PAYBACK_FIRST_PERCENT);
  });

  it("pokemon1 が後に動くと指定すると、pokemon1 のしっぺがえしだけが 2 倍になり、pokemon2 は先に動く前提で出す", async () => {
    const output = await paybackMatchup({ laterPokemon: "pokemon1" });

    expect(output.pokemon1Attacks[0].maxPercent).toBe(GARCHOMP_PAYBACK_DOUBLED_PERCENT);
    expect(output.pokemon2Attacks[0].maxPercent).toBe(SNORLAX_PAYBACK_FIRST_PERCENT);
  });

  it("pokemon2 が後に動くと指定すると、pokemon2 のしっぺがえしだけが 2 倍になる", async () => {
    const output = await paybackMatchup({ laterPokemon: "pokemon2" });

    expect(output.pokemon1Attacks[0].maxPercent).toBe(GARCHOMP_PAYBACK_FIRST_PERCENT);
    expect(output.pokemon2Attacks[0].maxPercent).toBe(SNORLAX_PAYBACK_DOUBLED_PERCENT);
  });

  it("後に動くほうが場で最後に動くと指定したときだけ、アナライズの威力が上がる", async () => {
    const later = await analyticMatchup({ laterPokemon: "pokemon1" });
    const last = await analyticMatchup({ laterPokemon: "pokemon1", isLaterPokemonMovingLast: true });

    expect(later.pokemon1Attacks[0].maxPercent).toBe(TRI_ATTACK_PLAIN_PERCENT);
    expect(last.pokemon1Attacks[0].maxPercent).toBe(TRI_ATTACK_ANALYTIC_PERCENT);
  });

  it("先に動くほうは、場で最後に動くと指定しても先に動く前提で出す", async () => {
    const output = await analyticMatchup({ laterPokemon: "pokemon2", isLaterPokemonMovingLast: true });

    expect(output.pokemon1Attacks[0].maxPercent).toBe(TRI_ATTACK_PLAIN_PERCENT);
    expect(output.pokemon2Attacks[0].maxPercent).toBe(SNORLAX_PAYBACK_DOUBLED_TO_PORYGON_Z_PERCENT);
  });

  it("ツールの説明に、後に動くほうの指定と、省略したときの前提を書く", () => {
    expect(captureDescription()).toContain(
      "turnOrder の laterPokemon に後に動くほうを指定すると、そのポケモンの技は相手より後に動く前提で、もう一方の技は先に動く前提で出す。",
    );
  });
});

describe("analyze_matchup の壁と急所", () => {
  // レベル 50・個体値 31・無振りの HP は、メタグロスが 155、ガブリアスが 183。
  // 最大のダメージは、じしんが 138、れいとうパンチが 184、りゅうせいぐんが 40、ラスターカノンが 60。
  // シングルの壁は 0.5 倍で、順に 69、92、20、30。急所はじしんが 206、れいとうパンチが 276。
  const PLAIN = {
    じしん: 89,
    りゅうせいぐん: 25.8,
    れいとうパンチ: 100.5,
    ラスターカノン: 32.8,
  };
  const EARTHQUAKE_SCREENED = { じしん: 44.5 };
  const ICE_PUNCH_SCREENED = { れいとうパンチ: 50.3 };
  const DRACO_METEOR_SCREENED = { りゅうせいぐん: 12.9 };
  const FLASH_CANNON_SCREENED = { ラスターカノン: 16.4 };
  const EARTHQUAKE_CRITICAL = { じしん: 132.9 };
  const ICE_PUNCH_CRITICAL = { れいとうパンチ: 150.8 };
  // ダブルの全体技の 0.75 倍と壁の 2732/4096 倍で最大 68 になり、HP 155 の 43.9%。
  const EARTHQUAKE_DOUBLES_SCREENED_PERCENT = 43.9;
  // トリックフラワーは、こうげき 130 とぼうぎょ 150 で最大 31 になり、HP 155 の 20%。
  const FLOWER_TRICK_CRITICAL_PERCENT = 20;

  const GARCHOMP = { name: "ガブリアス", ability: "さめはだ", moves: ["じしん", "りゅうせいぐん"] };
  const METAGROSS = { name: "メタグロス", ability: "クリアボディ", moves: ["れいとうパンチ", "ラスターカノン"] };

  type Attack = { move: string; moveJa: string; minPercent: number; maxPercent: number; koChance: string };

  const analyzeWith = (conditions?: unknown): Promise<{ pokemon1Attacks: Attack[]; pokemon2Attacks: Attack[] }> =>
    analyzeMatchupOutput({ pokemon1: GARCHOMP, pokemon2: METAGROSS, conditions });

  async function maxPercentsWith(conditions?: unknown): Promise<Record<string, number>> {
    const { pokemon1Attacks, pokemon2Attacks } = await analyzeWith(conditions);
    return Object.fromEntries(
      [...pokemon1Attacks, ...pokemon2Attacks].map(({ moveJa, maxPercent }) => [moveJa, maxPercent]),
    );
  }

  it.each([
    ["conditions を省略する", undefined],
    ["conditions を空にする", {}],
    [
      "4 項目とも空の配列にする",
      { reflectSides: [], lightScreenSides: [], auroraVeilSides: [], criticalHitAttackers: [] },
    ],
  ])("%sと、どの技も壁と急所のないダメージになる", async (_label, conditions) => {
    expect(await maxPercentsWith(conditions)).toEqual(PLAIN);
  });

  it.each([
    ["pokemon2 のリフレクターは、pokemon1 の物理技", { reflectSides: ["pokemon2"] }, EARTHQUAKE_SCREENED],
    ["pokemon1 のリフレクターは、pokemon2 の物理技", { reflectSides: ["pokemon1"] }, ICE_PUNCH_SCREENED],
    [
      "両方のリフレクターは、双方の物理技",
      { reflectSides: ["pokemon1", "pokemon2"] },
      { ...EARTHQUAKE_SCREENED, ...ICE_PUNCH_SCREENED },
    ],
    ["pokemon2 のひかりのかべは、pokemon1 の特殊技", { lightScreenSides: ["pokemon2"] }, DRACO_METEOR_SCREENED],
    ["pokemon1 のひかりのかべは、pokemon2 の特殊技", { lightScreenSides: ["pokemon1"] }, FLASH_CANNON_SCREENED],
    [
      "pokemon2 のオーロラベールは、pokemon1 の物理技と特殊技",
      { auroraVeilSides: ["pokemon2"] },
      { ...EARTHQUAKE_SCREENED, ...DRACO_METEOR_SCREENED },
    ],
    [
      "pokemon1 のオーロラベールは、pokemon2 の物理技と特殊技",
      { auroraVeilSides: ["pokemon1"] },
      { ...ICE_PUNCH_SCREENED, ...FLASH_CANNON_SCREENED },
    ],
  ])("%sだけを半減する", async (_label, conditions, changed) => {
    expect(await maxPercentsWith(conditions)).toEqual({ ...PLAIN, ...changed });
  });

  it.each([
    ["pokemon1 だけ", ["pokemon1"], { ...EARTHQUAKE_CRITICAL, れいとうパンチ: PLAIN.れいとうパンチ }],
    ["pokemon2 だけ", ["pokemon2"], { じしん: PLAIN.じしん, ...ICE_PUNCH_CRITICAL }],
    ["両方", ["pokemon1", "pokemon2"], { ...EARTHQUAKE_CRITICAL, ...ICE_PUNCH_CRITICAL }],
  ])("急所に当てる側に%sを指定すると、指定した側の技だけを急所で計算する", async (_label, criticalHitAttackers, expected) => {
    expect(await maxPercentsWith({ criticalHitAttackers })).toMatchObject(expected);
  });

  it("両方がリフレクターを張っていても、急所に当てる側の技だけは壁を無視する", async () => {
    const maxPercents = await maxPercentsWith({
      reflectSides: ["pokemon1", "pokemon2"],
      criticalHitAttackers: ["pokemon1"],
    });

    expect(maxPercents).toMatchObject({ ...EARTHQUAKE_CRITICAL, ...ICE_PUNCH_SCREENED });
  });

  it("必ず急所に当たる技は、急所に当てる側を指定しなくても急所で計算し、壁を無視する", async () => {
    const flowerTrickWith = async (conditions?: unknown) =>
      (
        await analyzeMatchupOutput({
          pokemon1: { name: "マスカーニャ", moves: ["トリックフラワー"] },
          pokemon2: METAGROSS,
          conditions,
        })
      ).pokemon1Attacks;
    const plain = await flowerTrickWith();

    expect(moveNames(plain)).toEqual(["Flower Trick"]);
    expect(plain[0].maxPercent).toBe(FLOWER_TRICK_CRITICAL_PERCENT);
    expect((await flowerTrickWith({ criticalHitAttackers: ["pokemon1"] }))[0].maxPercent).toBe(FLOWER_TRICK_CRITICAL_PERCENT);
    expect((await flowerTrickWith({ reflectSides: ["pokemon2"] }))[0].maxPercent).toBe(FLOWER_TRICK_CRITICAL_PERCENT);
  });

  it("ダブルでは、壁を張った側が受ける技だけをダブルの軽減率で弱める", async () => {
    const maxPercents = await maxPercentsWith({ battleFormat: "doubles", reflectSides: ["pokemon2"] });

    expect(maxPercents).toMatchObject({
      じしん: EARTHQUAKE_DOUBLES_SCREENED_PERCENT,
      れいとうパンチ: PLAIN.れいとうパンチ,
    });
  });

  // 向きごとの条件を書き並べるのは、実装の振り分けから作ると、向きが逆でも一致してしまうため。
  it.each([
    [{ reflectSides: ["pokemon2"] }, { isReflect: true }, {}],
    [{ reflectSides: ["pokemon1"] }, {}, { isReflect: true }],
    [{ lightScreenSides: ["pokemon2"] }, { isLightScreen: true }, {}],
    [{ lightScreenSides: ["pokemon1"] }, {}, { isLightScreen: true }],
    [{ auroraVeilSides: ["pokemon2"] }, { isAuroraVeil: true }, {}],
    [{ auroraVeilSides: ["pokemon1"] }, {}, { isAuroraVeil: true }],
    [{ criticalHitAttackers: ["pokemon1"] }, { isCriticalHit: true }, {}],
    [{ criticalHitAttackers: ["pokemon2"] }, {}, { isCriticalHit: true }],
    [
      {
        weather: "Rain",
        battleFormat: "doubles",
        includeResidualDamage: true,
        reflectSides: ["pokemon2"],
        lightScreenSides: ["pokemon1"],
        auroraVeilSides: ["pokemon1"],
        criticalHitAttackers: ["pokemon2"],
      },
      { weather: "Rain", battleFormat: "doubles", includeResidualDamage: true, isReflect: true },
      {
        weather: "Rain",
        battleFormat: "doubles",
        includeResidualDamage: true,
        isLightScreen: true,
        isAuroraVeil: true,
        isCriticalHit: true,
      },
    ],
  ])("双方の結果は、向きごとに同じ条件を渡した 1 対 1 のダメージ計算と一致する (%j)", async (conditions, fromPokemon1, fromPokemon2) => {
    const output = await analyzeWith(conditions);

    for (const { attacker, defender, attacks, oneWayConditions } of [
      { attacker: GARCHOMP, defender: METAGROSS, attacks: output.pokemon1Attacks, oneWayConditions: fromPokemon1 },
      { attacker: METAGROSS, defender: GARCHOMP, attacks: output.pokemon2Attacks, oneWayConditions: fromPokemon2 },
    ]) {
      const allMoves = await calculateAllMovesResults({ attacker, defender, conditions: oneWayConditions });
      expect(attacks).toHaveLength(attacker.moves.length);
      expect(moveNames(attacks)).toEqual(moveNames(allMoves));
      for (const { moveJa, minPercent, maxPercent, koChance } of attacks) {
        const single = await callDamageTool("calculate_damage_single", {
          attacker,
          defender,
          moveName: moveJa,
          conditions: oneWayConditions,
        });
        expect({ minPercent, maxPercent, koChance }).toEqual({
          minPercent: single.minPercent,
          maxPercent: single.maxPercent,
          koChance: single.koChance,
        });
      }
    }
  });

  it("ツールの説明に、壁と急所をどちらのポケモンで指定するかと、どの技に掛かるかを書く", () => {
    const description = captureDescription();

    expect(description).toContain(
      "壁は conditions の reflectSides・lightScreenSides・auroraVeilSides に張っている側を指定し、その側が受ける技だけを弱める。",
    );
    expect(description).toContain("急所は criticalHitAttackers に当てる側を指定し、その側の技だけを急所で計算する。");
  });
});

describe("analyze_matchup の先制技", () => {
  const FAKE_OUT_PRIORITY = 3;

  it("覚える技から静的な優先度の先制技を、優先度の高い順に返す", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "ガオガエン" },
      pokemon2: { name: "メタモン" },
    });
    const priorityMoves: { move: string; priority: number }[] = output.pokemon1PriorityMoves;

    expect(priorityMoves.find((move) => move.move === "Fake Out")).toEqual({
      move: "Fake Out",
      moveJa: "ねこだまし",
      priority: FAKE_OUT_PRIORITY,
      category: "Physical",
    });
    for (let i = 1; i < priorityMoves.length; i++) {
      expect(priorityMoves[i - 1].priority).toBeGreaterThanOrEqual(priorityMoves[i].priority);
    }
    expect(output.pokemon2PriorityMoves).toEqual([]);
  });

  it("技構成を指定すると、その中の先制技だけを返し、覚えない技も攻撃の結果に含める", async () => {
    const SHADOW_SNEAK_PRIORITY = 1;
    expect(getLearnset("Mimikyu")).toContain("Shadow-Sneak");
    expect(getLearnset("Mimikyu")).not.toContain("Pound");

    const output = await analyzeMatchupOutput({
      pokemon1: { name: "ミミッキュ", moves: ["はたく", "かげうち"] },
      pokemon2: { name: "ギャラドス" },
    });

    expect(moveNames(output.pokemon1Attacks)).toEqual(expect.arrayContaining(["Pound", "Shadow Sneak"]));
    expect(output.pokemon1PriorityMoves).toEqual([
      { move: "Shadow Sneak", moveJa: "かげうち", priority: SHADOW_SNEAK_PRIORITY, category: "Physical" },
    ]);
  });

  it("技構成に同じ技を日本語名と英語名で重ねて指定しても、先制技は 1 件だけ返す", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "ミミッキュ", moves: ["かげうち", "Shadow Sneak", "かげうち"] },
      pokemon2: { name: "ギャラドス" },
    });

    expect(moveNames(output.pokemon1PriorityMoves)).toEqual(["Shadow Sneak"]);
    expect(moveNames(output.pokemon1Attacks)).toEqual(["Shadow Sneak"]);
  });

  describe("相手に効かない先制技", () => {
    const dragonite = { name: "カイリュー", moves: ["しんそく", "げきりん", "まもる"] };

    it.each([
      ["先制技を防ぐ特性", { name: "アマージョ", ability: "じょおうのいげん" }, undefined],
      ["サイコフィールド", { name: "カビゴン" }, { terrain: "Psychic" }],
      ["タイプ相性", { name: "ゲンガー" }, undefined],
    ])("%sで効かない先制技は、攻撃の結果から外れ、先制技の一覧には残る", async (_label, pokemon2, conditions) => {
      const output = await analyzeMatchupOutput({ pokemon1: dragonite, pokemon2, conditions });

      expect(moveNames(output.pokemon1Attacks)).toEqual(["Outrage"]);
      expect(moveNames(output.pokemon1PriorityMoves)).toEqual(["Protect", "Extreme Speed"]);
    });

    it.each([
      ["先制技を防ぐ特性がない相手", { name: "カビゴン" }, undefined],
      ["サイコフィールドでも地面にいない相手", { name: "リザードン" }, { terrain: "Psychic" }],
    ])("%sには、先制の攻撃技は攻撃の結果にも残り、変化技は先制技の一覧だけに載る", async (_label, pokemon2, conditions) => {
      const output = await analyzeMatchupOutput({ pokemon1: dragonite, pokemon2, conditions });

      expect(moveNames(output.pokemon1Attacks)).toEqual(["Outrage", "Extreme Speed"]);
      expect(moveNames(output.pokemon1PriorityMoves)).toEqual(["Protect", "Extreme Speed"]);
    });
  });

  it("ツールの説明に、先制技の一覧は効かない技も含むことと、効くかどうかの確かめ方を書く", () => {
    const description = captureDescription();

    expect(description).toContain("先制技を防ぐ特性、サイコフィールド、タイプ相性で効かない技も含む。");
    expect(description).toContain("PriorityMoves にある攻撃技が相手に効くかどうかは、同じポケモンの Attacks に同じ技があるかで確かめる。");
    expect(description).toContain("変化技は防がれなくても Attacks に載らないので、防がれるかどうかは相手の特性とフィールドから判断する。まもるのように相手を対象にしない変化技は、先制技を防ぐ特性にもサイコフィールドにも防がれない。");
  });
});

describe("analyze_matchup のタイプ相性の要約", () => {
  // ほのお・ひこう → みず・ひこうは、ほのおが 0.5 倍、ひこうが等倍で最大 1 倍。
  // みず・ひこう → ほのお・ひこうは、みずが 2 倍、ひこうが等倍で最大 2 倍。
  const CHARIZARD_TO_GYARADOS_MAX = 1;
  const GYARADOS_TO_CHARIZARD_MAX = 2;

  it("双方の種族のタイプで取れる最大の相性倍率を返す", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "リザードン" },
      pokemon2: { name: "ギャラドス" },
    });

    expect(output.typeSummary).toEqual({
      p1ToP2MaxByPokemonType: CHARIZARD_TO_GYARADOS_MAX,
      p2ToP1MaxByPokemonType: GYARADOS_TO_CHARIZARD_MAX,
    });
  });

  const IMMUNE = 0;
  const HALF_EFFECTIVE = 0.5;
  const NEUTRAL = 1;
  const SUPER_EFFECTIVE = 2;
  /** フェアリーオーラの補正 5448 / 4096 を小数第 3 位までに丸めた値 */
  const ROUNDED_FAIRY_AURA_MODIFIER = 1.33;

  it.each([
    ["カバルドンのじめんは、特性を省いたウォッシュロトムに無効", "カバルドン", { name: "ウォッシュロトム" }, IMMUNE],
    ["ガブリアスは、特性を省いたウォッシュロトムにドラゴンの等倍が残る", "ガブリアス", { name: "ウォッシュロトム" }, NEUTRAL],
    ["カバルドンのじめんは、どしょくのミミズズに無効", "カバルドン", { name: "ミミズズ", ability: "どしょく" }, IMMUNE],
    ["カバルドンのじめんは、特性を省いたミミズズに抜群", "カバルドン", { name: "ミミズズ" }, SUPER_EFFECTIVE],
    ["ウインディのほのおは、あついしぼうのカビゴンに半減", "ウインディ", { name: "カビゴン", ability: "あついしぼう" }, HALF_EFFECTIVE],
  ])("%s になる", async (_label, attackerName, defender, expected) => {
    const attacker = { name: attackerName };

    const forward = await analyzeMatchupOutput({ pokemon1: attacker, pokemon2: defender });
    const backward = await analyzeMatchupOutput({ pokemon1: defender, pokemon2: attacker });

    expect(forward.typeSummary.p1ToP2MaxByPokemonType).toBe(expected);
    expect(backward.typeSummary.p2ToP1MaxByPokemonType).toBe(expected);
  });

  it("メガフラエッテが受けるフェアリーの倍率を、小数第 3 位までに丸めて返す", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "ニンフィア" },
      pokemon2: { name: "メガフラエッテ(えいえんのはな)" },
    });

    expect(output.typeSummary).toEqual({
      p1ToP2MaxByPokemonType: ROUNDED_FAIRY_AURA_MODIFIER,
      p2ToP1MaxByPokemonType: NEUTRAL,
    });
  });

  it("どしょくのミミズズが pokemon1 なら、カバルドンからの倍率だけを無効にする", async () => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: "ミミズズ", ability: "どしょく" },
      pokemon2: { name: "カバルドン" },
    });

    expect(output.typeSummary).toEqual({
      p1ToP2MaxByPokemonType: NEUTRAL,
      p2ToP1MaxByPokemonType: IMMUNE,
    });
  });

  const ORTHWORM = { id: "Orthworm", types: ["Steel"], abilityId: "Earth-Eater", name: "ミミズズ", ability: "どしょく" } as const;
  const GARCHOMP = { id: "Garchomp", types: ["Dragon", "Ground"], abilityId: "Rough-Skin", name: "ガブリアス", ability: "さめはだ" } as const;
  const CAMERUPT = { id: "Camerupt", types: ["Fire", "Ground"], abilityId: "Solid-Rock", name: "バクーダ", ability: "ハードロック" } as const;
  const SNORLAX = { id: "Snorlax", types: ["Normal"], abilityId: "Thick-Fat", name: "カビゴン", ability: "あついしぼう" } as const;
  const GYARADOS = { id: "Gyarados", types: ["Water", "Flying"], abilityId: "Intimidate", name: "ギャラドス", ability: "いかく" } as const;
  type Combatant = typeof ORTHWORM | typeof GARCHOMP | typeof CAMERUPT | typeof SNORLAX | typeof GYARADOS;

  function maxMultiplier(attacker: Combatant, defender: Combatant): number {
    return Math.max(
      ...attacker.types.map((type) =>
        calculateDefensiveTypeMultiplier(defender.id, type, defender.abilityId),
      ),
    );
  }

  it.each<[Combatant, Combatant]>([
    [ORTHWORM, GARCHOMP],
    [CAMERUPT, GYARADOS],
    [SNORLAX, CAMERUPT],
  ])("双方向の倍率は、計算機が返す攻撃側のタイプごとの倍率の最大と一致する ($0.name と $1.name)", async (one, other) => {
    const output = await analyzeMatchupOutput({
      pokemon1: { name: one.name, ability: one.ability },
      pokemon2: { name: other.name, ability: other.ability },
    });

    expect(output.typeSummary).toEqual({
      p1ToP2MaxByPokemonType: maxMultiplier(one, other),
      p2ToP1MaxByPokemonType: maxMultiplier(other, one),
    });
  });

  it.each([
    ["両方の特性を指定した", { name: "ガブリアス", ability: "さめはだ" }, { name: "ミミズズ", ability: "どしょく" }],
    ["特性が 1 つしかないポケモンの特性を省いた", { name: "ガブリアス", ability: "さめはだ" }, { name: "ウォッシュロトム" }],
  ])("%sときは、特性の補正の注意書きを付けない", async (_label, pokemon1, pokemon2) => {
    expect(await analyzeMatchupNotices({ pokemon1, pokemon2 })).toEqual([]);
  });

  it.each([
    [
      "両方の特性が決まらないと、両方を 1 行にまとめて",
      { name: "ガブリアス" },
      { name: "ミミズズ" },
      "pokemon1 のガブリアス、pokemon2 のミミズズ",
      "ガブリアスが「すながくれ」、ミミズズが「どしょく」",
    ],
    [
      "同じポケモンの片方だけ特性を省くと、省いたほうだけを",
      { name: "ミミズズ", ability: "どしょく" },
      { name: "ミミズズ" },
      "pokemon2 のミミズズ",
      "ミミズズが「どしょく」",
    ],
  ])("%s、ダメージに使った特性と、倍率に特性の補正を入れていないことを知らせる", async (_label, pokemon1, pokemon2, subjects, usedAbilities) => {
    expect(await analyzeMatchupNotices({ pokemon1, pokemon2 })).toEqual([
      `注意\n- ability の指定がないポケモンは、ダメージの計算に 1 つ目の特性を使います。1 つ目の特性は、${usedAbilities}です。ability を指定すると、その特性で計算します。\n- ${subjects}は特性が 2 つ以上あり、指定がないため、typeSummary の倍率に特性の補正を入れていません。ability を指定すると反映します。`,
    ]);
  });

  it("ツールの説明に、特性を省いたときの扱いと、倍率に含めない効果と、ダメージの結果との違いを書く", () => {
    const description = captureDescription();

    expect(description).toContain("倍率には防御側の特性を反映する。");
    expect(description).toContain("ability を省略すると、typeSummary は、特性が 1 つしかないポケモンをその特性で判定する。特性が 2 つ以上あるポケモンは特性の補正を入れず、注意書きで知らせる。");
    expect(description).toContain("特性が 2 つ以上あるポケモンの ability を省略すると、typeSummary とダメージが食い違うことがある。");
    expect(description).toContain("typeSummary の倍率には、持ち物・天候・フィールド・攻撃側の特性と、マルチスケイルのように攻撃のタイプ以外の条件で決まる特性の効果を含めない。");
    expect(description).toContain("攻撃側がフェアリーオーラを持つときの補正は含めない。");
    expect(description).toContain("かたやぶりのように相手の特性を無視する攻撃側の特性も反映しない");
  });
});

describe("analyze_matchup のエラー", () => {
  it.each([
    [{ pokemon1: { name: "ソニック" } }, "ポケモン「ソニック」が見つかりません。"],
    [{ conditions: { weather: "Hail" } }, "天候「Hail」は計算できません。"],
    [{ pokemon1: { name: "ガブリアス", moves: ["たいあたり"] } }, "技「たいあたり」が見つかりません。"],
    [{ pokemon2: { name: "カビゴン", ability: "あついしぼお" } }, "特性「あついしぼお」が見つかりません。"],
    [{ pokemon2: { name: "ウォッシュロトム", ability: "" } }, "特性「」が見つかりません。"],
  ])("計算できない入力はエラーを返す (%o)", async (override, message) => {
    const { isError, text } = await analyzeMatchup({
      pokemon1: { name: "ガブリアス", moves: ["じしん"] },
      pokemon2: { name: "メタグロス" },
      ...override,
    });

    expect(isError).toBe(true);
    expect(text).toContain(message);
  });
});

describe("analyze_matchup のギルガルドのフォルム", () => {
  const GARCHOMP = { name: "ガブリアス", moves: ["じしん"] };
  const DEALT_BY_BLADE = { minPercent: 37.7, maxPercent: 44.8 };
  const TAKEN_BY_SHIELD = { minPercent: 80, maxPercent: 94.8 };
  const TAKEN_BY_BLADE = { minPercent: 179.3, maxPercent: 213.3 };

  it.each([
    { name: "ギルガルド(シールドフォルム)", taken: TAKEN_BY_SHIELD },
    { name: "ギルガルド(ブレードフォルム)", taken: TAKEN_BY_BLADE },
  ])(
    "$name は、与えるダメージをブレードフォルム、受けるダメージを渡されたフォルムの能力で計算する",
    async ({ name, taken }) => {
      const aegislash = { name, moves: ["シャドーボール"] };

      const first = await analyzeMatchupOutput({ pokemon1: aegislash, pokemon2: GARCHOMP });
      const second = await analyzeMatchupOutput({ pokemon1: GARCHOMP, pokemon2: aegislash });

      expect(first.pokemon1Attacks).toEqual([expect.objectContaining(DEALT_BY_BLADE)]);
      expect(first.pokemon2Attacks).toEqual([expect.objectContaining(taken)]);
      expect(second.pokemon2Attacks).toEqual(first.pokemon1Attacks);
      expect(second.pokemon1Attacks).toEqual(first.pokemon2Attacks);
      expect(first.pokemon1.nameJa).toBe(name);
    },
  );
});
