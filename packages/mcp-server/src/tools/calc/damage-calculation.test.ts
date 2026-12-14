import { describe, it, expect } from "vitest";
import { MAX_STAT_POINT_PER_STAT, MIN_CURRENT_HP } from "@ai-rotom/shared";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerDamageCalculationTools } from "./damage-calculation";

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(toolName: string): ToolHandler {
  const handlers = new Map<string, ToolHandler>();
  const mockServer = {
    tool: (
      name: string,
      _description: string,
      _schema: unknown,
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

  it("メテオビームはためるときに上がる特攻を足さず、boosts で特攻 +1 を指定したときにその分を出す", async () => {
    const meteorBeam = async (boosts?: { spa: number }) =>
      (
        await single({
          attacker: { name: "ガブリアス", boosts },
          defender: { name: "カビゴン" },
          moveName: "メテオビーム",
        })
      ).output;

    const withoutBoost = await meteorBeam();
    const withBoost = await meteorBeam({ spa: 1 });

    expect([withoutBoost.min, withoutBoost.max]).toEqual([35, 42]);
    expect([withBoost.min, withBoost.max]).toEqual([52, 62]);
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

  it("天候は get_condition_info が返す日本語名でも、英語名と同じ天候として計算する", async () => {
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
    [{ moveName: "カウンター" }, "技「カウンター」は受けたダメージやたくわえた回数で決まるため"],
    [{ moveName: "たいあたり" }, "技「たいあたり」は計算エンジンが未対応のため計算できません。"],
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
    [{ attacker: { name: "ガブリアス", moves: ["わるあがき"] } }, "技「わるあがき」は計算エンジンが未対応のため計算できません。"],
    [{ attacker: { name: "ガブリアス", moves: ["じしんx"] } }, "技「じしんx」が見つかりません。"],
    [{ conditions: { weather: "Hail" } }, "天候「Hail」は計算できません。"],
    [{ attacker: { name: "ガブリアス", moves: ["じしん"], status: "foo" } }, "状態異常「foo」が見つかりません。"],
    [{ defender: { name: "イッカネズミ(4ひきかぞく)" } }, "ポケモン「イッカネズミ(4ひきかぞく)」は計算エンジンが未対応のため計算できません。"],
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

  it("対面ごとに calculate_damage_all_moves の先頭と同じ技・ダメージ割合・確定数を返す", async () => {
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
    [{ opponentParty: [{ name: "イッカネズミ(4ひきかぞく)" }] }, "ポケモン「イッカネズミ(4ひきかぞく)」は計算エンジンが未対応のため計算できません。"],
    [{ conditions: { weather: "Hail" } }, "天候「Hail」は計算できません。"],
    [{ myParty: [{ name: "ガブリアス", moves: ["わるあがき"] }] }, "技「わるあがき」は計算エンジンが未対応のため計算できません。"],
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
