import { describe, it, expect, vi } from "vitest";
import { MAX_STAT_POINT_PER_STAT, MIN_CURRENT_HP } from "@ai-rotom/shared";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { assumesRepeatedFirstUseDamage, getMoves } from "@nonz250/pokemon-damage-calculator";
import { championsMoves } from "../../data-store";
import { registerDamageCalculationTools } from "./damage-calculation";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const { hideLearnsets } = await import("../../learnset.fixture");
  return hideLearnsets(await importOriginal(), ["Espeon"]);
});

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(toolName: string): ToolHandler {
  const handlers = new Map<string, ToolHandler>();
  const mockServer = {
    registerTool: (
      name: string,
      _config: unknown,
      handler: ToolHandler,
    ) => {
      handlers.set(name, handler);
      return {} as never;
    },
  } as unknown as McpServer;
  registerDamageCalculationTools(mockServer);
  const handler = handlers.get(toolName);
  if (handler === undefined) {
    throw new Error(`${toolName} handler was not registered.`);
  }
  return handler;
}

function captureDescriptions(): Map<string, string> {
  const descriptions = new Map<string, string>();
  const mockServer = {
    registerTool: (name: string, { description }: { description: string }) => {
      descriptions.set(name, description);
      return {} as never;
    },
  } as unknown as McpServer;
  registerDamageCalculationTools(mockServer);
  return descriptions;
}

// 補正のないさめはだのガブリアスのじしんは、クリアボディのメタグロスに 116 - 138。
const METAGROSS_EARTHQUAKE_RANGE = [116, 138];

const DAMAGE_TOOL_NAMES = [
  "calculate_damage_single",
  "calculate_damage_all_moves",
  "calculate_damage_party_matchup",
];

describe("calculate_damage_party_matchup の出力", () => {
  it("技構成がすべて無効な相手も、ダメージなしとして結果に残す", async () => {
    const res = await captureHandler("calculate_damage_party_matchup")({
      myParty: [{ name: "カイリキー", moves: ["インファイト", "ばくれつパンチ"] }],
      opponentParty: [{ name: "ゲンガー" }, { name: "カビゴン" }],
    });
    const output = JSON.parse(res.content[0].text);
    const results = output.matchups[0].results;

    expect(results.map((r: { defender: string }) => r.defender)).toEqual([
      "Gengar",
      "Snorlax",
    ]);
    expect(results[0]).toMatchObject({
      defenderNameJa: "ゲンガー",
      bestMove: null,
      bestMoveJa: null,
      maxDamagePercent: 0,
      koChance: null,
    });
  });

  it("覚える技のデータがないポケモンの技を省略すると計算せず、同じパーティのほかのポケモンは計算する", async () => {
    const res = await captureHandler("calculate_damage_party_matchup")({
      myParty: [{ name: "エーフィ" }, { name: "ガブリアス" }],
      opponentParty: [{ name: "カビゴン" }],
    });
    const [espeon, garchomp] = JSON.parse(res.content[0].text).matchups;

    expect(espeon.results).toEqual([
      {
        defender: "Snorlax",
        defenderNameJa: "カビゴン",
        bestMove: null,
        bestMoveJa: null,
        maxDamagePercent: 0,
        koChance: null,
      },
    ]);
    expect(garchomp.results[0].bestMove).not.toBeNull();
  });
});

describe("calculate_damage_all_moves の、覚える技のデータがないポケモン", () => {
  async function moveNamesOf(attacker: unknown): Promise<string[]> {
    const res = await captureHandler("calculate_damage_all_moves")({
      attacker,
      defender: { name: "カビゴン" },
    });
    expect(res.isError).toBeUndefined();
    return JSON.parse(res.content[0].text).results.map((r: { move: string }) => r.move);
  }

  it.each([
    ["省略する", { name: "エーフィ" }],
    ["0 件で渡す", { name: "エーフィ", moves: [] }],
  ])("技を%sと、結果を空で返す", async (_label, attacker) => {
    expect(await moveNamesOf(attacker)).toEqual([]);
  });

  it("技を指定すると、指定した技だけを計算する", async () => {
    expect(await moveNamesOf({ name: "エーフィ", moves: ["サイコキネシス"] })).toEqual(["Psychic"]);
  });
});

describe("calculate_damage_all_moves の出力", () => {
  it("技ごとの結果は要約形式で、乱数配列を含まず、説明文は最大打点の技にだけ付く", async () => {
    const res = await captureHandler("calculate_damage_all_moves")({
      attacker: { name: "ガブリアス", moves: ["じしん", "げきりん"] },
      defender: { name: "サーフゴー" },
    });
    const output = JSON.parse(res.content[0].text);
    const earthquake = output.results.find(
      (r: { move: string }) => r.move === "Earthquake",
    );

    expect(earthquake.moveJa).toBe("じしん");
    for (const entry of output.results) {
      expect(entry).not.toHaveProperty("damage");
      expect(entry).not.toHaveProperty("min");
      expect(entry).not.toHaveProperty("max");
    }
    expect(output.results[0]).toHaveProperty("description");
    expect(output.results[1]).not.toHaveProperty("description");
  });
});

describe("一撃必殺の技の結果", () => {
  const ATTACKER = { name: "カバルドン", ability: "すなおこし" };
  const DEFENDER = { name: "ドドゲザン", ability: "そうだいしょう" };
  const REMAINING_HP_PERCENT = 100;
  const EARTHQUAKE_MAX_PERCENT = 73.1;

  it("calculate_damage_all_moves は、ほかの技と一緒に最大ダメージの順で並べる", async () => {
    const res = await captureHandler("calculate_damage_all_moves")({
      attacker: { ...ATTACKER, moves: ["じしん", "じわれ"] },
      defender: DEFENDER,
    });

    expect(JSON.parse(res.content[0].text).results).toMatchObject([
      { moveJa: "じわれ", maxPercent: REMAINING_HP_PERCENT, koChance: "確定 1 発" },
      { moveJa: "じしん", maxPercent: EARTHQUAKE_MAX_PERCENT, koChance: "確定 2 発" },
    ]);
  });

  it("calculate_damage_single は、相手の残り HP と同じダメージを返す", async () => {
    const res = await captureHandler("calculate_damage_single")({
      attacker: ATTACKER,
      defender: DEFENDER,
      moveName: "じわれ",
    });

    expect(JSON.parse(res.content[0].text)).toMatchObject({
      minPercent: REMAINING_HP_PERCENT,
      maxPercent: REMAINING_HP_PERCENT,
      koChance: "確定 1 発",
    });
  });
});

describe("calculate_damage_single の出力", () => {
  it("無効の技は、エラーにせずダメージ 0 と効果がないことを返す", async () => {
    const res = await captureHandler("calculate_damage_single")({
      attacker: { name: "カビゴン" },
      defender: { name: "ゲンガー" },
      moveName: "すてみタックル",
    });
    const output = JSON.parse(res.content[0].text);

    expect(res.isError).toBeUndefined();
    expect(output).toMatchObject({
      min: 0,
      max: 0,
      typeMultiplier: 0,
      hasNoEffect: true,
      koChance: "",
    });
  });
});

describe("calculate_damage_single のダメージと確定数", () => {
  const ROLL_COUNT = 16;

  async function single(args: unknown) {
    const res = await captureHandler("calculate_damage_single")(args);
    return { isError: res.isError, output: JSON.parse(res.content[0].text) };
  }

  it("技 1 回のダメージを乱数 16 個と、日本語の確定数と説明で返す", async () => {
    const { output } = await single({
      attacker: { name: "ガブリアス", ability: "さめはだ" },
      defender: { name: "メタグロス", ability: "クリアボディ" },
      moveName: "じしん",
    });

    expect(output).toMatchObject({
      attacker: "Garchomp",
      defender: "Metagross",
      move: "Earthquake",
      min: 116,
      max: 138,
      minPercent: 74.8,
      maxPercent: 89,
      koChance: "確定 2 発",
      description: "ガブリアス の じしん → メタグロス: 116 - 138 (74.8% - 89%) 確定 2 発",
      hasNoEffect: false,
      moveType: "Ground",
      typeMultiplier: 2,
      isStab: true,
      effectivePowerMultiplier: 3,
    });
    expect(output.damage).toHaveLength(ROLL_COUNT);
  });

  it("ほのおのたてがみのほのおのキバは、チャンピオンズの実機での検証結果と同じダメージになる", async () => {
    const { output } = await single({
      attacker: { name: "メガカエンジシ", nature: "ずぶとい", evs: { atk: 12 }, ability: "ほのおのたてがみ" },
      defender: { name: "アローラライチュウ", nature: "さみしがり", evs: { def: 8 } },
      moveName: "ほのおのキバ",
    });

    expect(output).toMatchObject({ min: 84, max: 100, koChance: "確定 2 発" });
    expect([...new Set(output.damage)]).toEqual([84, 85, 87, 88, 90, 91, 93, 94, 96, 97, 99, 100]);
  });

  it("乱数で倒せる確率を koChance に出す", async () => {
    const { output } = await single({
      attacker: { name: "ガブリアス", nature: "ようき", evs: { atk: 32, spe: 32 }, ability: "さめはだ" },
      defender: { name: "メタグロス", ability: "クリアボディ" },
      moveName: "じしん",
    });

    expect(output.koChance).toBe("確定 2 発 / 乱数 1 発 (37.5%)");
  });

  it("連続技は最小の回数が当たる前提で、技 1 回の合計を乱数 16 個で返す", async () => {
    // スケイルショットは最小の 2 回が当たる前提で 1 回 50 - 62 になり、HP 235 のカビゴンを 5 回で確実に倒す。
    // 4 回の最大は 248 なので、4 回で倒れる乱数もある。1 発ごとの 25 - 31 で数えると 10 発になる。
    const { output } = await single({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
      moveName: "スケイルショット",
    });

    expect(output.damage).toHaveLength(ROLL_COUNT);
    expect([output.min, output.max]).toEqual([50, 62]);
    expect(output.koChance).toMatch(/^確定 5 発 \/ 乱数 4 発 \(/);
  });

  // 無振りのガブリアスのスケイルショット 1 発は、HP 163 の無振りのドラパルトに 48 - 56。
  it.each([
    { hits: 2, min: 96, max: 112, koChance: "確定 2 発" },
    { hits: 3, min: 144, max: 168, koChance: "確定 2 発 / 乱数 1 発 (2.2%)" },
    { hits: 4, min: 192, max: 224, koChance: "確定 1 発" },
    { hits: 5, min: 240, max: 280, koChance: "確定 1 発" },
  ])("2 - 5 回当たる技に $hits 回を指定すると、ダメージと確定数をその回数で計算する", async ({ hits, min, max, koChance }) => {
    const { output } = await single({
      attacker: { name: "ガブリアス" },
      defender: { name: "ドラパルト" },
      moveName: "スケイルショット",
      hits,
    });

    expect(output.damage).toHaveLength(ROLL_COUNT);
    expect([output.min, output.max]).toEqual([min, max]);
    expect(output.koChance).toBe(koChance);
  });

  // こうげき 189 のドラパルトのドラゴンアロー 1 発は、HP 183・ぼうぎょ 115 の無振りのガブリアスに 96 - 114。
  it.each([
    { battleFormat: "doubles", label: "省略する", hits: undefined, damage: [96, 114], koChance: "確定 2 発" },
    { battleFormat: "doubles", label: "1 にする", hits: 1, damage: [96, 114], koChance: "確定 2 発" },
    { battleFormat: "doubles", label: "2 にする", hits: 2, damage: [192, 228], koChance: "確定 1 発" },
    { battleFormat: "singles", label: "省略する", hits: undefined, damage: [192, 228], koChance: "確定 1 発" },
  ])("$battleFormat のドラゴンアローは、hits を$label と $damage で $koChance になる", async ({ battleFormat, hits, damage, koChance }) => {
    const { output } = await single({
      attacker: { name: "ドラパルト", nature: "いじっぱり", evs: { atk: MAX_STAT_POINT_PER_STAT } },
      defender: { name: "ガブリアス" },
      moveName: "ドラゴンアロー",
      hits,
      conditions: { battleFormat },
    });

    expect([output.min, output.max]).toEqual(damage);
    expect(output.koChance).toBe(koChance);
  });

  it.each(DAMAGE_TOOL_NAMES)("%s の説明に、ダブルのドラゴンアローを 1 発で計算することを書く", (name) => {
    expect(captureDescriptions().get(name)).toContain("ダブルのドラゴンアローは 1 発で出す。");
  });

  // 晴れのウェザーボールは威力 100 のほのお技で、ほのおタイプのポワルンにはタイプ一致が掛かる。
  // 雨の水技の 1.5 倍は、みずタイプになったポワルンが半減する。
  it.each([
    {
      attacker: "ポワルン",
      moveName: "ウェザーボール",
      defender: "ガブリアス",
      weather: "Sun",
      expected: { min: 36, max: 43, moveType: "Fire", isStab: true, typeMultiplier: 0.5 },
    },
    {
      attacker: "ダイケンキ",
      moveName: "ハイドロカノン",
      defender: "ポワルン",
      weather: "Rain",
      expected: { min: 90, max: 106, moveType: "Water", isStab: true, typeMultiplier: 0.5 },
    },
  ])("$weather の$attacker の$moveName → $defender は、ポワルンを天候に合うタイプで計算する", async ({ attacker, moveName, defender, weather, expected }) => {
    const { output } = await single({
      attacker: { name: attacker },
      defender: { name: defender },
      moveName,
      conditions: { weather },
    });

    expect(output).toMatchObject(expected);
  });

  it("おやこあいは 2 発を合わせた技 1 回のダメージで確定数を数える", async () => {
    const { output } = await single({
      attacker: { name: "メガガルーラ" },
      defender: { name: "カビゴン" },
      moveName: "すてみタックル",
    });

    expect(output.damage).toHaveLength(ROLL_COUNT);
    expect([output.min, output.max]).toEqual([145, 172]);
    expect(output.koChance).toBe("確定 2 発");
  });

  it("メガガルーラのダメおしは、1 発目が当たると 2 発目の威力が 2 倍になる", async () => {
    // 2 発目のダメージは 4 分の 1 になる。2 発目も威力 60 なら 36 - 44、威力 120 なら 43 - 52 になる。
    const { output } = await single({
      attacker: { name: "メガガルーラ" },
      defender: { name: "カイリュー", ability: "せいしんりょく" },
      moveName: "ダメおし",
    });

    expect([output.min, output.max]).toEqual([43, 52]);
    expect(output.koChance).toBe("確定 4 発");
  });

  it.each(DAMAGE_TOOL_NAMES)("%s の説明に、確定数を 1 回目のダメージの繰り返しで数える技を、過不足なく挙げる", (name) => {
    // 1 発で倒せないときは確定数を出さない技なので、繰り返しで数える技には挙げない。
    const MOVES_WITHOUT_REPEATED_COUNT = ["いかりのまえば", "がむしゃら", "にぎりつぶす", "ハードプレス"];
    const premise = captureDescriptions()
      .get(name)!
      .split("。")
      .find((sentence) => sentence.endsWith("の確定数は、1 回目のダメージが 2 回目以降も続くものとして数える"));
    const listedMoves = [...premise!.matchAll(/（(.+?)）/g)].flatMap((match) => match[1]!.split("・"));

    const expectedMoves = championsMoves
      .filter(({ id }) => assumesRepeatedFirstUseDamage(getMoves(id)!))
      .map(({ nameJa }) => nameJa)
      .filter((nameJa) => !MOVES_WITHOUT_REPEATED_COUNT.includes(nameJa));

    expect(listedMoves.sort()).toEqual(expectedMoves.sort());
  });

  it.each(DAMAGE_TOOL_NAMES)("%s の説明に、続けて使うと失敗するのに成功し続けるものとして数える技を、過不足なく挙げる", (name) => {
    // なげつけるは 1 発で倒せないときに確定数を出さず、はきだすは計算しないので、挙げない。
    const MOVES_WITHOUT_REPEATED_COUNT = ["なげつける", "はきだす"];
    const [, listedMoves] = /。([^。]+)のように続けて使うと失敗する技は、成功し続けるとみなす。/.exec(
      captureDescriptions().get(name)!,
    )!;

    const expectedMoves = championsMoves
      .filter(({ id }) => getMoves(id)!.failsWhenRepeated === true)
      .map(({ nameJa }) => nameJa)
      .filter((nameJa) => !MOVES_WITHOUT_REPEATED_COUNT.includes(nameJa));

    expect(listedMoves!.split("・").sort()).toEqual(expectedMoves.sort());
  });

  it("はたきおとすは、持ち物がなくなる 2 回目以降も 1 回目のダメージが続くものとして確定数を数え、その前提を説明に書く", async () => {
    // 持ち物があると 70 - 84、なくなると 48 - 57 になる。HP 198 には、1 回目が続くなら 3 発、下がるなら 4 発かかる。
    const { output } = await single({
      attacker: { name: "マニューラ", ability: "プレッシャー", nature: "いじっぱり", evs: { atk: MAX_STAT_POINT_PER_STAT } },
      defender: {
        name: "カイリュー",
        ability: "せいしんりょく",
        item: "たべのこし",
        evs: { hp: MAX_STAT_POINT_PER_STAT, def: MAX_STAT_POINT_PER_STAT },
      },
      moveName: "はたきおとす",
    });

    expect(output).toMatchObject({ min: 70, max: 84, koChance: "確定 3 発" });
    expect(captureDescriptions().get("calculate_damage_single")).toContain(
      "はたきおとすなどの技、ノーマルジュエル、相手が技を受けたあとに発動するとびだすハバネロ・じきゅうりょく・くだけるよろい・へんしょく・ミイラ・さまようたましい・こぼれダネ・すなはきなどでダメージが変わる場合も、同様に数える。",
    );
  });

  it.each([
    {
      // こうげき 150 の威力 100 が、ぼうぎょ 105 に 81 - 96。やけどになると 40 - 48 に下がり、2 回の合計の最小 121 は HP 140 に届かない。
      label: "とびだすハバネロの相手への物理技は、やけどになる 2 回目以降",
      attacker: { name: "ガブリアス", ability: "さめはだ" },
      defender: { name: "メガスコヴィラン" },
      moveName: "じしん",
      expected: { min: 81, max: 96, koChance: "確定 2 発" },
    },
    {
      // こうげき 130 の威力 85 が、ぼうぎょ 130 に 63 - 75。ジュエルがなくなると 49 - 58 に下がり、3 回の合計の最小 161 は HP 170 に届かない。
      label: "ノーマルジュエルを持つノーマル技は、ジュエルがなくなる 2 回目以降",
      attacker: { name: "カビゴン", ability: "めんえき", item: "ノーマルジュエル" },
      defender: { name: "ヤドラン", ability: "マイペース" },
      moveName: "のしかかり",
      expected: { min: 63, max: 75, koChance: "確定 3 発" },
    },
  ])("$labelも 1 回目のダメージが続くものとして確定数を数える", async ({ attacker, defender, moveName, expected }) => {
    const { output } = await single({ attacker, defender, moveName });

    expect(output).toMatchObject(expected);
  });

  describe("ためるときに特攻が上がる技", () => {
    // 無振りのガブリアスの特攻は、ランク 0 で 100、+1 で 150、+2 で 200、+6 で 400。カビゴンのとくぼうは 130。
    // 最大ダメージは floor(floor(22 * 威力 * 特攻 / 130) / 50) + 2 で、最小はその 0.85 倍になる。
    const METEOR_BEAM_AT_PLUS_1 = [52, 62];
    const METEOR_BEAM_AT_PLUS_2 = [70, 83];
    const METEOR_BEAM_AT_PLUS_6 = [139, 164];
    const ELECTRO_SHOT_AT_PLUS_1 = [57, 68];
    const ELECTRO_SHOT_AT_PLUS_2 = [76, 90];
    const ONE_RANK_UP = 1;
    const MAX_RANK = 6;

    async function chargeMove(moveName: string, spa?: number) {
      const { output } = await single({
        attacker: { name: "ガブリアス", boosts: spa === undefined ? undefined : { spa } },
        defender: { name: "カビゴン" },
        moveName,
      });
      return output;
    }

    it.each([
      ["メテオビーム", METEOR_BEAM_AT_PLUS_1],
      ["エレクトロビーム", ELECTRO_SHOT_AT_PLUS_1],
    ])("%s は、boosts を指定しなくても特攻 +1 のダメージになる", async (moveName, expected) => {
      const output = await chargeMove(moveName);

      expect([output.min, output.max]).toEqual(expected);
    });

    it.each([
      ["メテオビーム", METEOR_BEAM_AT_PLUS_2],
      ["エレクトロビーム", ELECTRO_SHOT_AT_PLUS_2],
    ])("%s に boosts で特攻 +1 を指定すると、ためる前のランクとして扱い特攻 +2 のダメージになる", async (moveName, expected) => {
      const output = await chargeMove(moveName, ONE_RANK_UP);

      expect([output.min, output.max]).toEqual(expected);
    });

    it("ためる前の特攻が上限の +6 なら、+6 のまま計算する", async () => {
      const output = await chargeMove("メテオビーム", MAX_RANK);

      expect([output.min, output.max]).toEqual(METEOR_BEAM_AT_PLUS_6);
    });

    it("確定数は、使うたびに特攻がさらに上がる前提で数える", async () => {
      // 1 回目 52 - 62、2 回目 70 - 83、3 回目 87 - 103 で、HP 235 に 3 回の合計は 209 - 248。
      // 1 回目のダメージを繰り返す前提なら確定 5 発になる。
      const output = await chargeMove("メテオビーム");

      expect(output.koChance).toMatch(/^確定 4 発 \/ 乱数 3 発 \(/);
    });
  });

  it("わるあがきはタイプのない技として、ノーマルタイプが使ってもゴーストタイプに等倍・タイプ不一致で当たる", async () => {
    // 威力 50、カビゴンのこうげき 130、ゲンガーのぼうぎょ 80 で、補正はかからない。
    const STRUGGLE_RANGE = [31, 37];

    const { output } = await single({
      attacker: { name: "カビゴン" },
      defender: { name: "ゲンガー" },
      moveName: "わるあがき",
    });

    expect([output.min, output.max]).toEqual(STRUGGLE_RANGE);
    expect(output).toMatchObject({
      moveType: "Typeless",
      typeMultiplier: 1,
      isStab: false,
      hasNoEffect: false,
    });
  });

  it.each(DAMAGE_TOOL_NAMES)("%s の説明に、ためるときに上がる特攻は計算に入るので boosts にはためる前のランクを指定すると書く", (name) => {
    expect(captureDescriptions().get(name)).toContain(
      "メテオビーム・エレクトロビームは、ためて上がる特攻を計算に入れるので、boosts にはためる前のランクを指定する。",
    );
  });

  it("きあいのタスキを持つ満タンの防御側は 1 発では倒れない", async () => {
    const { output } = await single({
      attacker: { name: "ガブリアス", nature: "いじっぱり", evs: { atk: 32 }, item: "いのちのたま" },
      defender: { name: "メタグロス", item: "きあいのタスキ" },
      moveName: "じしん",
    });

    expect(output.minPercent).toBeGreaterThan(100);
    expect(output.koChance).toBe("確定 2 発");
  });

  it("くろいてっきゅうを持つふゆうのポケモンにはじめん技が当たる", async () => {
    const { output } = await single({
      attacker: { name: "ガブリアス" },
      defender: { name: "ウォッシュロトム", ability: "ふゆう", item: "くろいてっきゅう" },
      moveName: "じしん",
    });

    expect(output.max).toBeGreaterThan(0);
    expect(output.hasNoEffect).toBe(false);
  });

  it("持ち物のない相手へのポルターガイストのように失敗する技は、相性と威力の倍率を 0 にする", async () => {
    const { output } = await single({
      attacker: { name: "ドラパルト" },
      defender: { name: "ガブリアス" },
      moveName: "ポルターガイスト",
    });

    expect(output).toMatchObject({
      max: 0,
      hasNoEffect: true,
      typeMultiplier: 0,
      effectivePowerMultiplier: 0,
    });
  });

  it("天候は ai-rotom のデータの日本語名でも、英語名と同じ天候として計算する", async () => {
    const damageWithWeather = async (weather?: string) =>
      (
        await single({
          attacker: { name: "メガリザードンY", nature: "ひかえめ", evs: { spa: 32 } },
          defender: { name: "メタグロス" },
          moveName: "かえんほうしゃ",
          conditions: { weather },
        })
      ).output.damage;

    const withJapaneseName = await damageWithWeather("はれ");

    expect(withJapaneseName).toEqual(await damageWithWeather("Sun"));
    expect(withJapaneseName).not.toEqual(await damageWithWeather());
  });
});

describe("calculate_damage_single の計算できない入力", () => {
  it.each([
    ["ギルガルド", ["ギルガルド(シールドフォルム)", "ギルガルド(ブレードフォルム)"]],
    ["イダイトウ", ["イダイトウ(オス)", "イダイトウ(メス)"]],
  ])("フォルムを省いた %s は、片方に決めて計算せず、選べる名前をエラーで返す", async (name, formNames) => {
    const handler = captureHandler("calculate_damage_single");
    const opponent = { name: "カビゴン" };

    for (const pokemon of [
      { attacker: { name }, defender: opponent },
      { attacker: opponent, defender: { name } },
    ]) {
      const res = await handler({ ...pokemon, moveName: "じしん" });

      expect(res.isError).toBe(true);
      expect(res.content).toHaveLength(1);
      for (const formName of formNames) {
        expect(res.content[0].text).toContain(formName);
      }
    }
  });

  it("イッカネズミは 3 びきかぞくとして計算し、4 ひきかぞくと取り違えない", async () => {
    const lowKick = async (name: string) => {
      const res = await captureHandler("calculate_damage_single")({
        attacker: { name: "カイリキー" },
        defender: { name },
        moveName: "けたぐり",
      });
      return JSON.parse(res.content[0].text);
    };

    expect((await lowKick("イッカネズミ")).defender).toBe("Maushold");
    expect((await lowKick("イッカネズミ(4ひきかぞく)")).defender).toBe("Maushold (Family of Four)");
  });

  it.each([
    [{ moveName: "カウンター" }, "技「カウンター」は受けたダメージやたくわえた回数で決まるため"],
    [{ moveName: "たいあたり" }, "技「たいあたり」が見つかりません。"],
    [{ moveName: "つるぎのまい" }, "技「つるぎのまい」は変化技のためダメージを計算できません。"],
    [{ conditions: { weather: "Hail" } }, "天候「Hail」は計算できません。"],
    [{ attacker: { name: "ガブリアス", status: "foo" } }, "状態異常「foo」が見つかりません。"],
  ])("ダメージ 0 の結果にせずエラーを返す (%o)", async (override, message) => {
    const res = await captureHandler("calculate_damage_single")({
      attacker: { name: "ガブリアス" },
      defender: { name: "カビゴン" },
      moveName: "じしん",
      ...override,
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(message);
  });
});

describe("calculate_damage_all_moves のダメージと確定数", () => {
  // レベル 50・個体値 31・無振りのメタグロスは HP 155 で、さめはだのガブリアスのじしんは 116 - 138。
  const EARTHQUAKE_MIN_PERCENT = 74.8;
  const EARTHQUAKE_MAX_PERCENT = 89;

  async function allMoves(args: unknown) {
    const res = await captureHandler("calculate_damage_all_moves")(args);
    return { isError: res.isError, output: JSON.parse(res.content[0].text) };
  }

  it("技ごとの確定数を calculate_damage_single と同じ日本語の文面で出し、最大ダメージの大きい順に並べる", async () => {
    const { output } = await allMoves({
      attacker: { name: "ガブリアス", ability: "さめはだ", moves: ["げきりん", "じしん"] },
      defender: { name: "メタグロス", ability: "クリアボディ" },
    });

    expect(output.attacker).toBe("Garchomp");
    expect(output.defender).toBe("Metagross");
    expect(output.results.map((r: { move: string }) => r.move)).toEqual(["Earthquake", "Outrage"]);
    expect(output.results[0]).toMatchObject({
      minPercent: EARTHQUAKE_MIN_PERCENT,
      maxPercent: EARTHQUAKE_MAX_PERCENT,
      koChance: "確定 2 発",
    });
    expect(output.results[0].description).toBe(
      "ガブリアス の じしん → メタグロス: 116 - 138 (74.8% - 89%) 確定 2 発",
    );
  });

  it("連続技は最小の回数が当たる前提で、技 1 回ごとに確定数を数える", async () => {
    // スケイルショットは最小の 2 回が当たる前提で 1 回 50 - 62 になり、HP 235 のカビゴンを 5 回で確実に倒す。
    const { output } = await allMoves({
      attacker: { name: "ガブリアス", moves: ["スケイルショット"] },
      defender: { name: "カビゴン" },
    });

    expect(output.results[0].koChance).toMatch(/^確定 5 発 \/ 乱数 4 発 \(/);
  });

  it("きあいのタスキを持つ満タンの防御側は 1 発では倒れない", async () => {
    const { output } = await allMoves({
      attacker: { name: "ガブリアス", nature: "いじっぱり", evs: { atk: 32 }, item: "いのちのたま", moves: ["じしん"] },
      defender: { name: "メタグロス", item: "きあいのタスキ" },
    });

    expect(output.results[0].koChance).toBe("確定 2 発");
  });

  it("変化技と、受けたダメージで決まる技は、エラーにせず結果から外す", async () => {
    const { isError, output } = await allMoves({
      attacker: { name: "カビゴン", moves: ["カウンター", "のろい", "すてみタックル"] },
      defender: { name: "ガブリアス" },
    });

    expect(isError).toBeUndefined();
    expect(output.results.map((r: { move: string }) => r.move)).toEqual(["Double-Edge"]);
  });

  it("技構成を省略すると、固定ダメージと受けたダメージで決まる技は候補にしない", async () => {
    const { output } = await allMoves({
      attacker: { name: "カイリキー" },
      defender: { name: "カビゴン" },
    });
    const moves = output.results.map((r: { move: string }) => r.move);

    expect(moves).toContain("Close Combat");
    expect(moves).not.toContain("Seismic Toss");
    expect(moves).not.toContain("Counter");
  });

  it("技構成を省略しても、けたぐりのように相手の重さで威力が決まる技は候補にする", async () => {
    // カビゴンは 200 kg 以上なので、けたぐりの威力は 120 になり、ばくれつパンチ（威力 100）より大きい。
    const { output } = await allMoves({
      attacker: { name: "カイリキー" },
      defender: { name: "カビゴン" },
    });
    const moves = output.results.map((r: { move: string }) => r.move);

    expect(moves).toContain("Low Kick");
    expect(moves.indexOf("Low Kick")).toBeLessThan(moves.indexOf("Dynamic Punch"));
  });

  it("技構成に指定すれば、威力 0 の固定ダメージの技も計算する", async () => {
    // ちきゅうなげはレベル 50 なので 50 ダメージ。
    const SEISMIC_TOSS_DAMAGE_PERCENT = 21.3;
    const { output } = await allMoves({
      attacker: { name: "カイリキー", moves: ["ちきゅうなげ"] },
      defender: { name: "カビゴン" },
    });

    expect(output.results[0]).toMatchObject({
      move: "Seismic Toss",
      minPercent: SEISMIC_TOSS_DAMAGE_PERCENT,
      maxPercent: SEISMIC_TOSS_DAMAGE_PERCENT,
    });
  });

  it.each(["にぎりつぶす", "ハードプレス"])(
    "%s は相手の残り HP が減ると威力が下がるので、1 発で倒せないなら確定数を出さない",
    async (moveName) => {
      const { output } = await allMoves({
        attacker: { name: "レジギガス", moves: [moveName] },
        defender: { name: "カビゴン" },
      });

      expect(output.results[0].koChance).toBe("");
    },
  );

  it("なげつけるは使うと持ち物がなくなるので、1 発で倒せないなら確定数を出さない", async () => {
    // くろいてっきゅうを投げると威力 130 で、カビゴンに 36.6% - 43.4% を与える。
    const { output } = await allMoves({
      attacker: { name: "ガブリアス", item: "くろいてっきゅう", moves: ["なげつける"] },
      defender: { name: "カビゴン" },
    });

    expect(output.results[0].koChance).toBe("");
  });

  it("にぎりつぶすで 1 発で倒せるかが乱数で決まるなら、乱数 1 発を出す", async () => {
    // いじっぱりで攻撃に 32 振ったレジギガスのにぎりつぶすは、満タンのフーディンに 93.1% - 110.8% を与える。
    const { output } = await allMoves({
      attacker: { name: "レジギガス", nature: "いじっぱり", evs: { atk: MAX_STAT_POINT_PER_STAT }, moves: ["にぎりつぶす"] },
      defender: { name: "フーディン" },
    });

    expect(output.results[0].koChance).toMatch(/^乱数 1 発 \(/);
  });

  it("にぎりつぶすでも、1 発で確実に倒せるなら確定 1 発を出す", async () => {
    const { output } = await allMoves({
      attacker: { name: "レジギガス", moves: ["にぎりつぶす"] },
      defender: { name: "カビゴン", currentHp: MIN_CURRENT_HP },
    });

    expect(output.results[0].koChance).toBe("確定 1 発");
  });

  it.each([
    [{ attacker: { name: "ガブリアス", moves: ["たいあたり"] } }, "技「たいあたり」が見つかりません。"],
    [{ attacker: { name: "ガブリアス", moves: ["じしんx"] } }, "技「じしんx」が見つかりません。"],
    [{ conditions: { weather: "Hail" } }, "天候「Hail」は計算できません。"],
    [{ attacker: { name: "ガブリアス", moves: ["じしん"], status: "foo" } }, "状態異常「foo」が見つかりません。"],
    [{ defender: { name: "カビゴンx" } }, "ポケモン「カビゴンx」が見つかりません。"],
  ])("計算できない入力は、技を除いた結果にせずエラーを返す (%o)", async (override, message) => {
    const res = await captureHandler("calculate_damage_all_moves")({
      attacker: { name: "ガブリアス", moves: ["じしん"] },
      defender: { name: "カビゴン" },
      ...override,
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(message);
  });
});

describe("calculate_damage_party_matchup のダメージと確定数", () => {
  // レベル 50・個体値 31・無振りのメタグロスは HP 155 で、さめはだのガブリアスのじしんの最大は 138。
  const EARTHQUAKE_MAX_PERCENT = 89;

  async function partyMatchup(args: unknown) {
    const res = await captureHandler("calculate_damage_party_matchup")(args);
    return { isError: res.isError, output: JSON.parse(res.content[0].text) };
  }

  it("一撃必殺の技がなければ、対面ごとに calculate_damage_all_moves の先頭と同じ技・ダメージ割合・確定数を返す", async () => {
    const myParty = [
      { name: "カイリキー" },
      { name: "カイリュー", moves: ["いかりのまえば", "アクアテール", "しんそく"] },
    ];
    const opponentParty = [
      { name: "ミミッキュ" },
      { name: "メタグロス", item: "きあいのタスキ" },
    ];
    const conditions = { weather: "すなあらし" };

    const { output } = await partyMatchup({ myParty, opponentParty, conditions });

    for (const [attackerIndex, attacker] of myParty.entries()) {
      for (const [defenderIndex, defender] of opponentParty.entries()) {
        const allMovesRes = await captureHandler("calculate_damage_all_moves")({ attacker, defender, conditions });
        const top = JSON.parse(allMovesRes.content[0].text).results[0];
        expect(output.matchups[attackerIndex].results[defenderIndex]).toMatchObject({
          bestMove: top.move,
          bestMoveJa: top.moveJa,
          maxDamagePercent: top.maxPercent,
          koChance: top.koChance,
        });
      }
    }
  });

  it("対面ごとに最大ダメージの技と、日本語の確定数を返す", async () => {
    const { output } = await partyMatchup({
      myParty: [{ name: "ガブリアス", ability: "さめはだ", moves: ["げきりん", "じしん"] }],
      opponentParty: [{ name: "メタグロス", ability: "クリアボディ" }],
    });

    expect(output.myParty).toEqual(["ガブリアス"]);
    expect(output.opponentParty).toEqual(["メタグロス"]);
    expect(output.matchups[0].results[0]).toEqual({
      defender: "Metagross",
      defenderNameJa: "メタグロス",
      bestMove: "Earthquake",
      bestMoveJa: "じしん",
      maxDamagePercent: EARTHQUAKE_MAX_PERCENT,
      koChance: "確定 2 発",
    });
  });

  it("きあいのタスキを持つ満タンの相手は 1 発では倒れない", async () => {
    const { output } = await partyMatchup({
      myParty: [{ name: "ガブリアス", nature: "いじっぱり", evs: { atk: 32 }, item: "いのちのたま", moves: ["じしん"] }],
      opponentParty: [{ name: "メタグロス", item: "きあいのタスキ" }],
    });

    expect(output.matchups[0].results[0].koChance).toBe("確定 2 発");
  });

  it("技は確定数ではなく 1 回のダメージで選ぶので、1 発で倒せないいかりのまえばが選ばれると koChance は空になる", async () => {
    // いかりのまえばは HP 155 のメタグロスに、半分を切り捨てた 77 を与える。
    const SUPER_FANG_MAX_PERCENT = 49.7;

    const { output } = await partyMatchup({
      myParty: [{ name: "カイリュー", moves: ["いかりのまえば", "アクアテール"] }],
      opponentParty: [{ name: "メタグロス" }],
    });

    expect(output.matchups[0].results[0]).toMatchObject({
      bestMove: "Super Fang",
      maxDamagePercent: SUPER_FANG_MAX_PERCENT,
      koChance: "",
    });
  });

  it.each([
    [{ opponentParty: [{ name: "メタグロスx" }] }, "ポケモン「メタグロスx」が見つかりません。"],
    [{ conditions: { weather: "Hail" } }, "天候「Hail」は計算できません。"],
    [{ myParty: [{ name: "ガブリアス", moves: ["たいあたり"] }] }, "技「たいあたり」が見つかりません。"],
  ])("計算できない入力は、対面を除いた結果にせずエラーを返す (%o)", async (override, message) => {
    const res = await captureHandler("calculate_damage_party_matchup")({
      myParty: [{ name: "ガブリアス", moves: ["じしん"] }],
      opponentParty: [{ name: "メタグロス" }],
      ...override,
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(message);
  });
});

describe("スロースタートの解除", () => {
  // レベル 50・個体値 31・無振り・補正なしの実数値は、レジギガスがこうげき 180・とくこう 100・ぼうぎょ 130・素早さ 120・HP 185、
  // カビゴンがぼうぎょ 85・とくぼう 130・素早さ 50・HP 235、ガブリアスがこうげき 150・素早さ 122。
  // レジギガスのタイプ一致ののしかかりは威力 85 で、こうげきが半分の 90 なら 51 - 61、180 なら 102 - 121。
  const BODY_SLAM_HALVED = [51, 52, 52, 54, 54, 54, 55, 55, 57, 57, 57, 58, 58, 60, 60, 61];
  const BODY_SLAM_FULL = [102, 103, 105, 106, 108, 108, 109, 111, 112, 114, 114, 115, 117, 118, 120, 121];
  // エレキボールの威力は素早さの比で決まり、半分の 60 ÷ 50 なら 60、120 ÷ 50 なら 80 になる。
  const ELECTRO_BALL_HALVED = [18, 18, 19, 19, 19, 19, 20, 20, 20, 20, 20, 21, 21, 21, 21, 22];
  const ELECTRO_BALL_FULL = [24, 24, 25, 25, 25, 26, 26, 26, 26, 27, 27, 27, 28, 28, 28, 29];
  // ジャイロボールの威力は 25 × 相手の素早さ ÷ 自分の素早さ + 1 で、相手が半分の 60 なら 13、120 なら 25 になる。
  const GYRO_BALL_VS_HALVED = [6, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 8];
  const GYRO_BALL_VS_FULL = [11, 12, 12, 12, 12, 12, 12, 12, 13, 13, 13, 13, 13, 13, 13, 14];
  const BODY_SLAM_HALVED_MAX_PERCENT = 26;
  const BODY_SLAM_FULL_MAX_PERCENT = 51.5;
  // HP 185 のレジギガスへのジャイロボールの最大 14 は 7.6%。
  const GYRO_BALL_VS_FULL_MAX_PERCENT = 7.6;

  async function single(args: unknown) {
    const res = await captureHandler("calculate_damage_single")(args);
    return JSON.parse(res.content[0].text);
  }

  it("省略すると、スロースタートの攻撃側はこうげきが半分のダメージになる", async () => {
    const output = await single({
      attacker: { name: "レジギガス" },
      defender: { name: "カビゴン" },
      moveName: "のしかかり",
    });

    expect(output.damage).toEqual(BODY_SLAM_HALVED);
  });

  it("攻撃側のスロースタートが解けていると指定すると、こうげきの半減がなくなる", async () => {
    const output = await single({
      attacker: { name: "レジギガス", slowStartEnded: true },
      defender: { name: "カビゴン" },
      moveName: "のしかかり",
    });

    expect(output.damage).toEqual(BODY_SLAM_FULL);
  });

  it("解けていないと false で指定すると、省略したときと同じ半減したダメージになる", async () => {
    const output = await single({
      attacker: { name: "レジギガス", slowStartEnded: false },
      defender: { name: "カビゴン" },
      moveName: "のしかかり",
    });

    expect(output.damage).toEqual(BODY_SLAM_HALVED);
  });

  it("攻撃側のスロースタートが解けていると、自分の素早さで威力が決まるエレキボールも素早さの半減がなくなる", async () => {
    const halved = await single({
      attacker: { name: "レジギガス" },
      defender: { name: "カビゴン" },
      moveName: "エレキボール",
    });
    const ended = await single({
      attacker: { name: "レジギガス", slowStartEnded: true },
      defender: { name: "カビゴン" },
      moveName: "エレキボール",
    });

    expect(halved.damage).toEqual(ELECTRO_BALL_HALVED);
    expect(ended.damage).toEqual(ELECTRO_BALL_FULL);
  });

  it("防御側のスロースタートが解けていると、相手の素早さで威力が決まるジャイロボールも素早さの半減がなくなる", async () => {
    const halved = await single({
      attacker: { name: "ガブリアス" },
      defender: { name: "レジギガス" },
      moveName: "ジャイロボール",
    });
    const ended = await single({
      attacker: { name: "ガブリアス" },
      defender: { name: "レジギガス", slowStartEnded: true },
      moveName: "ジャイロボール",
    });

    expect(halved.damage).toEqual(GYRO_BALL_VS_HALVED);
    expect(ended.damage).toEqual(GYRO_BALL_VS_FULL);
  });

  it("スロースタートでないポケモンに解除を指定しても、エラーにせず結果は変わらない", async () => {
    const output = await single({
      attacker: { name: "ガブリアス", ability: "さめはだ", slowStartEnded: true },
      defender: { name: "メタグロス", ability: "クリアボディ", slowStartEnded: true },
      moveName: "じしん",
    });

    expect([output.min, output.max]).toEqual(METAGROSS_EARTHQUAKE_RANGE);
  });

  it("calculate_damage_all_moves も、攻撃側のスロースタートの解除をダメージに反映する", async () => {
    const allMoves = async (slowStartEnded?: boolean) => {
      const res = await captureHandler("calculate_damage_all_moves")({
        attacker: { name: "レジギガス", moves: ["のしかかり"], slowStartEnded },
        defender: { name: "カビゴン" },
      });
      return JSON.parse(res.content[0].text).results[0];
    };

    expect((await allMoves()).maxPercent).toBe(BODY_SLAM_HALVED_MAX_PERCENT);
    expect((await allMoves(true)).maxPercent).toBe(BODY_SLAM_FULL_MAX_PERCENT);
  });

  it("calculate_damage_party_matchup は、自分と相手のポケモンごとのスロースタートの解除をダメージに反映する", async () => {
    const res = await captureHandler("calculate_damage_party_matchup")({
      myParty: [
        { name: "レジギガス", moves: ["のしかかり"] },
        { name: "レジギガス", moves: ["のしかかり"], slowStartEnded: true },
        { name: "ガブリアス", moves: ["ジャイロボール"] },
      ],
      opponentParty: [{ name: "カビゴン" }, { name: "レジギガス", slowStartEnded: true }],
    });
    const { matchups } = JSON.parse(res.content[0].text);

    expect(matchups[0].results[0].maxDamagePercent).toBe(BODY_SLAM_HALVED_MAX_PERCENT);
    expect(matchups[1].results[0].maxDamagePercent).toBe(BODY_SLAM_FULL_MAX_PERCENT);
    expect(matchups[2].results[1].maxDamagePercent).toBe(GYRO_BALL_VS_FULL_MAX_PERCENT);
  });

  it.each(DAMAGE_TOOL_NAMES)("%s の説明に、スロースタートの解除の指定を書く", (name) => {
    expect(captureDescriptions().get(name)).toContain(
      "スロースタートは攻撃と素早さを半分にして出し、slowStartEnded が true なら半減を解く。",
    );
  });
});

describe("ターン経過の増減", () => {
  // こうげきに 26 振ったガブリアスのじしんは、HP 235 のカビゴンに 118 - 139 で、2 回で必ず倒せる。
  // たべのこしで 1 回目のあとに 235 ÷ 16 の切り捨ての 14 を回復すると、2 回の合計が 249 以上の 256 通り中 196 通りでしか倒せない。
  const EARTHQUAKE_ROLLS = [118, 118, 120, 121, 123, 124, 126, 127, 129, 130, 132, 133, 135, 136, 138, 139];
  const KO_WITHOUT_RESIDUAL = "確定 2 発";
  const KO_WITH_LEFTOVERS = "確定 3 発 / 乱数 2 発 (76.6%)";
  const ATTACK_STAT_POINT = 26;
  const attacker = { name: "ガブリアス", evs: { atk: ATTACK_STAT_POINT } };
  const defender = { name: "カビゴン", item: "たべのこし" };

  async function single(conditions?: unknown) {
    const res = await captureHandler("calculate_damage_single")({ attacker, defender, moveName: "じしん", conditions });
    return JSON.parse(res.content[0].text);
  }

  it("省略すると、たべのこしの回復を確定数に含めない", async () => {
    const output = await single();

    expect(output.damage).toEqual(EARTHQUAKE_ROLLS);
    expect(output.koChance).toBe(KO_WITHOUT_RESIDUAL);
  });

  it("含めないと false で指定すると、省略したときと同じ確定数になる", async () => {
    const output = await single({ includeResidualDamage: false });

    expect(output.koChance).toBe(KO_WITHOUT_RESIDUAL);
  });

  it("含めると指定すると、たべのこしの回復で倒しきれなくなる確定数に変わり、乱数の 16 個は変わらない", async () => {
    const output = await single({ includeResidualDamage: true });

    expect(output.damage).toEqual(EARTHQUAKE_ROLLS);
    expect(output.koChance).toBe(KO_WITH_LEFTOVERS);
  });

  it("calculate_damage_all_moves と calculate_damage_party_matchup も、ターン経過の増減を確定数に含める", async () => {
    const conditions = { includeResidualDamage: true };
    const allMovesRes = await captureHandler("calculate_damage_all_moves")({
      attacker: { ...attacker, moves: ["じしん"] },
      defender,
      conditions,
    });
    const partyRes = await captureHandler("calculate_damage_party_matchup")({
      myParty: [{ ...attacker, moves: ["じしん"] }],
      opponentParty: [defender],
      conditions,
    });

    expect(JSON.parse(allMovesRes.content[0].text).results[0].koChance).toBe(KO_WITH_LEFTOVERS);
    expect(JSON.parse(partyRes.content[0].text).matchups[0].results[0].koChance).toBe(KO_WITH_LEFTOVERS);
  });

  describe("確定数を探す回数の上限の前後", () => {
    // 補正のないピカチュウのでんこうせっかは、HP 235 のカビゴンに最小 15、最大 18。こうげき -1 なら 10 - 12。
    // たべのこしは使用のあいだに 235 ÷ 16 の切り捨ての 14 を回復する。
    const LEFTOVERS_HEAL = 14;
    const MIN_DAMAGE = 15;
    const ATTACK_STAT_POINT_FOR_MIN_DAMAGE = 3;
    const WEAKENED_ATTACK_RANK = -1;
    // 最小乱数を引き続けると、使用と回復の 1 回ごとに差し引き 1 減り、n 回目で倒れるのは残り HP が n + 14 以下のとき。
    const HP_KNOCKED_OUT_BEFORE_LIMIT = 113;
    const HP_KNOCKED_OUT_AT_LIMIT = 114;
    const HP_KNOCKED_OUT_AFTER_LIMIT = 115;

    async function quickAttack(attackerInput: unknown, currentHp: number | undefined, conditions?: unknown) {
      const res = await captureHandler("calculate_damage_single")({
        attacker: attackerInput,
        defender: { name: "カビゴン", item: "たべのこし", currentHp },
        moveName: "でんこうせっか",
        conditions,
      });
      return JSON.parse(res.content[0].text);
    }

    const pikachu = { name: "ピカチュウ", evs: { atk: ATTACK_STAT_POINT_FOR_MIN_DAMAGE } };
    const weakenedPikachu = { name: "ピカチュウ", boosts: { atk: WEAKENED_ATTACK_RANK } };

    it("回復が最大乱数以上で倒しきれないときは、ターン経過の増減を含めると確定数を空にする", async () => {
      const output = await quickAttack(weakenedPikachu, undefined, { includeResidualDamage: true });

      expect(Math.max(...output.damage)).toBeLessThanOrEqual(LEFTOVERS_HEAL);
      expect(output.koChance).toBe("");
    });

    it("回復が最大乱数以上の組み合わせでも、増減を省略すると回復を含めない確定数を出す", async () => {
      // 235 ÷ 10 の切り上げで確定 24 発、235 ÷ 12 の切り上げで乱数 20 発。20 回とも最大近くを引く確率は 0.1% に届かない。
      const output = await quickAttack(weakenedPikachu, undefined);

      expect(output.koChance).toBe("確定 24 発 / 乱数 20 発 (0.1% 未満)");
    });

    it("上限の手前の 99 回で倒しきれるときは、確定 99 発を出す", async () => {
      // 最大乱数 18 を引き続けると差し引き 4 ずつ減り、残り HP 113 は 25 回目で倒れる。25 回とも最大近くを引く確率は 0.1% に届かない。
      const output = await quickAttack(pikachu, HP_KNOCKED_OUT_BEFORE_LIMIT, { includeResidualDamage: true });

      expect(Math.min(...output.damage)).toBe(MIN_DAMAGE);
      expect(output.koChance).toBe("確定 99 発 / 乱数 25 発 (0.1% 未満)");
    });

    it("上限の 100 回ちょうどで倒しきれるときも、確定 100 発を出す", async () => {
      const output = await quickAttack(pikachu, HP_KNOCKED_OUT_AT_LIMIT, { includeResidualDamage: true });

      expect(output.koChance).toBe("確定 100 発 / 乱数 25 発 (0.1% 未満)");
    });

    it("最小乱数では上限を超えて 101 回かかるときは、確定なしと乱数の回数を出す", async () => {
      // 最大乱数 18 を引き続けると差し引き 4 ずつ減り、残り HP 115 は 26 回目で倒れる。
      const output = await quickAttack(pikachu, HP_KNOCKED_OUT_AFTER_LIMIT, { includeResidualDamage: true });

      expect(output.koChance).toBe("確定なし / 乱数 26 発 (0.1% 未満)");
    });
  });

  it.each(DAMAGE_TOOL_NAMES)("%s の説明に、ターン経過の増減を確定数に含める指定を書く", (name) => {
    expect(captureDescriptions().get(name)).toContain(
      "includeResidualDamage を true にすると、天候・グラスフィールド・状態異常・持ち物・特性によるターンの経過での HP の増減を koChance に含め、回復で倒しきれないときは koChance を空にする。",
    );
  });

  it.each(DAMAGE_TOOL_NAMES)("%s の説明に、防御側が攻撃したときの増減と、雨のうるおいボディの相手の状態異常のダメージは確定数に含めないと書く", (name) => {
    expect(captureDescriptions().get(name)).toContain(
      "ステルスロック・まきびし・バインドと、いのちのたまの反動やゴツゴツメットのように防御側が攻撃したときの増減、雨のうるおいボディの相手のどく・もうどく・やけどは含めない。",
    );
  });
});

describe("きあいのハチマキを持つ相手への確定数", () => {
  // きあいのハチマキは倒れる攻撃を 10% で耐えるので、何回使っても必ず倒せるとは限らない。
  const attacker = { name: "ガブリアス", ability: "さめはだ", evs: { atk: MAX_STAT_POINT_PER_STAT } };
  const dragonite = { name: "カイリュー", ability: "せいしんりょく", item: "きあいのハチマキ" };
  const sylveon = { name: "ニンフィア", ability: "メロメロボディ", item: "きあいのハチマキ" };
  const CASES = [
    { moveName: "げきりん", defender: dragonite, koChance: "確定なし / 乱数 1 発 (90.0%)" },
    { moveName: "じしん", defender: sylveon, koChance: "確定なし / 乱数 2 発 (90.0%)" },
  ];

  async function single(args: Record<string, unknown>) {
    const res = await captureHandler("calculate_damage_single")({ attacker, ...args });
    return JSON.parse(res.content[0].text);
  }

  it.each(CASES)(
    "$defender.name への$moveName は、確定なしと乱数の回数を koChance と description に出す",
    async ({ moveName, defender, koChance }) => {
      const output = await single({ moveName, defender });

      expect(output.koChance).toBe(koChance);
      expect(output.description.endsWith(` ${koChance}`)).toBe(true);
    },
  );

  it.each(CASES)(
    "$defender.name への$moveName は、全技の計算とパーティ同士の計算でも同じ文になる",
    async ({ moveName, defender, koChance }) => {
      const attackerWithMove = { ...attacker, moves: [moveName] };
      const allMovesRes = await captureHandler("calculate_damage_all_moves")({ attacker: attackerWithMove, defender });
      const partyRes = await captureHandler("calculate_damage_party_matchup")({
        myParty: [attackerWithMove],
        opponentParty: [defender],
      });

      expect(JSON.parse(allMovesRes.content[0].text).results[0].koChance).toBe(koChance);
      expect(JSON.parse(partyRes.content[0].text).matchups[0].results[0].koChance).toBe(koChance);
    },
  );

  it("すなあらしのダメージで必ず倒れるなら、確定数を出す", async () => {
    const output = await single({
      moveName: "じしん",
      defender: sylveon,
      conditions: { weather: "Sand", includeResidualDamage: true },
    });

    expect(output.koChance).toBe("確定 3 発 / 乱数 2 発 (90.0%)");
  });

  it("効かない技なら、確定なしと書かずに空にする", async () => {
    const output = await single({ moveName: "げきりん", defender: sylveon });

    expect(output.hasNoEffect).toBe(true);
    expect(output.koChance).toBe("");
  });

  it.each(DAMAGE_TOOL_NAMES)("%s の説明に、確定で倒せる回数がないときの書き方を書く", (name) => {
    expect(captureDescriptions().get(name)).toContain(
      "100 回までに確定で倒せず、乱数なら倒せるときは「確定なし / 乱数 2 発 (90.0%)」の形で出す。",
    );
  });
});

describe("行動順", () => {
  // ガブリアスのこうげき 150、カビゴンのぼうぎょ 85 で、タイプ不一致のしっぺがえしは威力 50 なら 34 - 40、2 倍の 100 なら 67 - 79。
  const PAYBACK_FIRST = [34, 34, 34, 35, 35, 36, 36, 36, 37, 37, 38, 38, 38, 39, 39, 40];
  const PAYBACK_DOUBLED = [67, 67, 68, 69, 70, 71, 71, 72, 73, 74, 75, 75, 76, 77, 78, 79];
  // ポリゴン Z のとくこう 155、カビゴンのとくぼう 130 で、タイプ一致のトライアタックは威力 80 なら 54 - 64、
  // アナライズで 80 × 5325 / 4096 を丸めた 104 なら 70 - 84。
  const TRI_ATTACK_PLAIN = [54, 54, 55, 55, 57, 57, 58, 58, 58, 60, 60, 61, 61, 63, 63, 64];
  const TRI_ATTACK_ANALYTIC = [70, 72, 72, 73, 73, 75, 75, 76, 78, 78, 79, 79, 81, 81, 82, 84];

  async function single(args: Record<string, unknown>) {
    const res = await captureHandler("calculate_damage_single")(args);
    return JSON.parse(res.content[0].text);
  }

  const payback = (turnOrder?: unknown) =>
    single({ attacker: { name: "ガブリアス" }, defender: { name: "カビゴン" }, moveName: "しっぺがえし", turnOrder });
  const analytic = (turnOrder?: unknown, battleFormat?: string) =>
    single({
      attacker: { name: "ポリゴンZ", ability: "アナライズ" },
      defender: { name: "カビゴン" },
      moveName: "トライアタック",
      conditions: battleFormat === undefined ? undefined : { battleFormat },
      turnOrder,
    });

  it("省略すると、攻撃側が先に動く前提でしっぺがえしの威力を上げない", async () => {
    expect((await payback()).damage).toEqual(PAYBACK_FIRST);
  });

  it("相手より後に動くと指定すると、しっぺがえしは威力が 2 倍のダメージになる", async () => {
    expect((await payback({ isAttackerMovingAfterDefender: true })).damage).toEqual(PAYBACK_DOUBLED);
  });

  it("相手より後に動かないと false で指定すると、省略したときと同じダメージになる", async () => {
    expect((await payback({ isAttackerMovingAfterDefender: false })).damage).toEqual(PAYBACK_FIRST);
  });

  it("行動順に関係しないじしんは、後に動き場で最後に動くと指定してもダメージが変わらない", async () => {
    const output = await single({
      attacker: { name: "ガブリアス", ability: "さめはだ" },
      defender: { name: "メタグロス", ability: "クリアボディ" },
      moveName: "じしん",
      turnOrder: { isAttackerMovingAfterDefender: true, isAttackerMovingLast: true },
    });

    expect([output.min, output.max]).toEqual(METAGROSS_EARTHQUAKE_RANGE);
  });

  it("省略すると、アナライズは威力を上げない", async () => {
    expect((await analytic()).damage).toEqual(TRI_ATTACK_PLAIN);
  });

  it("場で最後に動くと指定すると、アナライズは威力が 1.3 倍のダメージになる", async () => {
    const output = await analytic({ isAttackerMovingAfterDefender: true, isAttackerMovingLast: true });

    expect(output.damage).toEqual(TRI_ATTACK_ANALYTIC);
  });

  it("ダブルで相手より後に動くが場で最後ではないと指定すると、アナライズの威力は上がらない", async () => {
    const output = await analytic(
      { isAttackerMovingAfterDefender: true, isAttackerMovingLast: false },
      "doubles",
    );

    expect(output.damage).toEqual(TRI_ATTACK_PLAIN);
  });

  it("calculate_damage_all_moves と calculate_damage_party_matchup も、攻撃側の行動順をダメージに反映する", async () => {
    // HP 235 のカビゴンに 79 は 33.6%、40 は 17%。
    const PAYBACK_DOUBLED_MAX_PERCENT = 33.6;
    const PAYBACK_FIRST_MAX_PERCENT = 17;
    const turnOrder = { isAttackerMovingAfterDefender: true };
    const allMoves = async (order?: unknown) => {
      const res = await captureHandler("calculate_damage_all_moves")({
        attacker: { name: "ガブリアス", moves: ["しっぺがえし"] },
        defender: { name: "カビゴン" },
        turnOrder: order,
      });
      return JSON.parse(res.content[0].text).results[0].maxPercent;
    };
    const partyRes = await captureHandler("calculate_damage_party_matchup")({
      myParty: [{ name: "ガブリアス", moves: ["しっぺがえし"] }],
      opponentParty: [{ name: "カビゴン" }],
      turnOrder,
    });

    expect(await allMoves()).toBe(PAYBACK_FIRST_MAX_PERCENT);
    expect(await allMoves(turnOrder)).toBe(PAYBACK_DOUBLED_MAX_PERCENT);
    expect(JSON.parse(partyRes.content[0].text).matchups[0].results[0].maxDamagePercent).toBe(
      PAYBACK_DOUBLED_MAX_PERCENT,
    );
  });

  it.each(DAMAGE_TOOL_NAMES)("%s の説明に、行動順の指定と、省略したときの前提を書く", (name) => {
    const description = captureDescriptions().get(name);

    expect(description).toContain(
      "しっぺがえしは相手より後に動くと威力が 2 倍に、アナライズはそのターンに場で最後に動くと威力が 1.3 倍になる。",
    );
    expect(description).toContain("行動順は素早さから決めず、turnOrder を省略すると、攻撃側が先に動く前提で威力を上げずに出す。");
  });
});

describe("ギルガルドのフォルム", () => {
  const SHIELD_FORME = "ギルガルド(シールドフォルム)";
  const BLADE_FORME = "ギルガルド(ブレードフォルム)";
  const GARCHOMP = { name: "ガブリアス" };
  const SHADOW_BALL = "シャドーボール";
  const ONE_RANK_UP = 1;
  // ブレードフォルムのとくこう 160 から、HP 183・とくぼう 105 のガブリアスへのダメージ。
  const BLADE_SHADOW_BALL = { min: 69, max: 82, minPercent: 37.7, maxPercent: 44.8 };
  // シールドフォルムのとくこう 70 で計算したときのダメージ。
  const SHIELD_SHADOW_BALL = { min: 31, max: 37, minPercent: 16.9, maxPercent: 20.2 };

  async function single(args: unknown) {
    const res = await captureHandler("calculate_damage_single")(args);
    expect(res.isError).toBeUndefined();
    return JSON.parse(res.content[0].text);
  }

  async function damageFrom(name: string, moveName: string, modifier: object = {}) {
    const {
      attacker: _attacker,
      description: _description,
      ...damage
    } = await single({ attacker: { name, ...modifier }, defender: GARCHOMP, moveName });
    return damage;
  }

  it("攻撃側のシールドフォルムは、名前を変えずにブレードフォルムの能力で計算する", async () => {
    const output = await single({
      attacker: { name: SHIELD_FORME },
      defender: GARCHOMP,
      moveName: SHADOW_BALL,
    });

    expect(output).toMatchObject({ attacker: "Aegislash (Shield Forme)", ...BLADE_SHADOW_BALL });
    expect(output.description).toContain(
      "ギルガルド(シールドフォルム) の シャドーボール → ガブリアス: 69 - 82 (37.7% - 44.8%)",
    );
  });

  it.each([
    ["何も指定しない", {}],
    ["SP を指定した", { evs: { spa: MAX_STAT_POINT_PER_STAT } }],
    ["性格を指定した", { nature: "ひかえめ" }],
    ["ランクを指定した", { boosts: { spa: ONE_RANK_UP } }],
    ["持ち物を指定した", { item: "いのちのたま" }],
    ["特性にバトルスイッチを指定した", { ability: "バトルスイッチ" }],
    ["残り HP と状態異常を指定した", { currentHp: MIN_CURRENT_HP, status: "brn" }],
    [
      "すべてを指定した",
      {
        evs: { spa: MAX_STAT_POINT_PER_STAT },
        nature: "ひかえめ",
        boosts: { spa: ONE_RANK_UP },
        item: "いのちのたま",
        ability: "バトルスイッチ",
        currentHp: MIN_CURRENT_HP,
        status: "brn",
      },
    ],
  ])("%sとき、どちらのフォルムを攻撃側に渡しても、与えるダメージが一致する", async (_label, modifier) => {
    const damage = await damageFrom(SHIELD_FORME, SHADOW_BALL, modifier);

    expect(damage.min).toBeGreaterThanOrEqual(BLADE_SHADOW_BALL.min);
    expect(damage).toEqual(await damageFrom(BLADE_FORME, SHADOW_BALL, modifier));
  });

  it.each([
    "せいなるつるぎ",
    "ボディプレス",
    "イカサマ",
    "ナイトヘッド",
    "きしかいせい",
    "ふくろだたき",
    "つばめがえし",
    "トリプルアクセル",
    "シェルアームズ",
  ])("%s でも、どちらのフォルムを攻撃側に渡しても、与えるダメージが一致する", async (moveName) => {
    const damage = await damageFrom(SHIELD_FORME, moveName);

    expect(damage.hasNoEffect).toBe(false);
    expect(damage).toEqual(await damageFrom(BLADE_FORME, moveName));
  });

  it("ボディプレスは、ブレードフォルムのぼうぎょで計算する", async () => {
    // シールドフォルムのぼうぎょ 160 なら 42 - 50 になる。
    const BLADE_BODY_PRESS = { min: 19, max: 23 };

    expect(await damageFrom(SHIELD_FORME, "ボディプレス")).toMatchObject(BLADE_BODY_PRESS);
  });

  it("バトルスイッチでない特性を指定すると、渡されたシールドフォルムの能力で計算する", async () => {
    expect(await damageFrom(SHIELD_FORME, SHADOW_BALL, { ability: "さめはだ" })).toMatchObject(
      SHIELD_SHADOW_BALL,
    );
  });

  it.each([
    { attacker: "ガブリアス", moveName: "じしん", expected: { min: 108, max: 128 } },
    { attacker: "ガブリアス", moveName: "イカサマ", expected: { min: 34, max: 40 } },
    { attacker: SHIELD_FORME, moveName: SHADOW_BALL, expected: { min: 92, max: 110 } },
  ])(
    "防御側のシールドフォルムは、$attacker の$moveName をシールドフォルムの能力で受ける",
    async ({ attacker, moveName, expected }) => {
      const output = await single({
        attacker: { name: attacker },
        defender: { name: SHIELD_FORME },
        moveName,
      });

      expect(output).toMatchObject({ defender: "Aegislash (Shield Forme)", ...expected });
    },
  );

  it("calculate_damage_all_moves と calculate_damage_party_matchup も、ブレードフォルムの能力で計算する", async () => {
    const attacker = { name: SHIELD_FORME, moves: [SHADOW_BALL] };
    const allMoves = await captureHandler("calculate_damage_all_moves")({
      attacker,
      defender: GARCHOMP,
    });
    const party = await captureHandler("calculate_damage_party_matchup")({
      myParty: [attacker],
      opponentParty: [GARCHOMP],
    });

    expect(JSON.parse(allMoves.content[0].text).results[0].maxPercent).toBe(
      BLADE_SHADOW_BALL.maxPercent,
    );
    expect(JSON.parse(party.content[0].text).matchups[0].results[0].maxDamagePercent).toBe(
      BLADE_SHADOW_BALL.maxPercent,
    );
  });
});
