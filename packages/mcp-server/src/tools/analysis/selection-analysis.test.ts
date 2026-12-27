import { describe, it, expect, vi } from "vitest";
import type { DamageCalcResult } from "@ai-rotom/shared";
import {
  calculateDefensiveTypeMultiplier,
  getLearnset,
} from "@nonz250/pokemon-damage-calculator";
import { TOOL_RESPONSE_HINT_TEXT } from "../../tool-response-hint";
import type { PokemonId } from "@nonz250/pokemon-damage-calculator";
import { moveNameResolver, resolveMoveId } from "../../name-resolvers";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerDamageCalculationTools } from "../calc/damage-calculation";
import {
  bestDamageEstimate,
  calculateDamageForMatchup,
  registerSelectionAnalysisTool,
} from "./selection-analysis";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const { hideLearnsets } = await import("../../learnset.fixture");
  return hideLearnsets(await importOriginal(), ["Espeon"]);
});

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

interface CapturedTool {
  handler: ToolHandler;
  description: string;
  schema: Record<string, { description?: string }>;
}

function captureTool(): CapturedTool {
  let captured: CapturedTool | undefined;
  const mockServer = {
    registerTool: (
      _name: string,
      { description, inputSchema }: { description: string; inputSchema: { shape: CapturedTool["schema"] } },
      handler: ToolHandler,
    ) => {
      captured = { handler, description, schema: inputSchema.shape };
      return {} as never;
    },
  } as unknown as McpServer;
  registerSelectionAnalysisTool(mockServer);
  if (captured === undefined) {
    throw new Error("analyze_selection handler was not registered.");
  }
  return captured;
}

function captureHandler(): ToolHandler {
  return captureTool().handler;
}

async function analyzeSelection(args: Record<string, unknown>) {
  const res = await captureHandler()({ battleFormat: "singles", ...args });
  if (res.isError === true) {
    throw new Error(res.content[0].text);
  }
  return JSON.parse(res.content[0].text);
}

async function selectionNotices(args: Record<string, unknown>): Promise<string[]> {
  const [, ...notices] = (await captureHandler()({ battleFormat: "singles", ...args })).content;
  return notices.map(({ text }) => text).filter((text) => text !== TOOL_RESPONSE_HINT_TEXT);
}

async function calculateAllMovesResults(args: unknown) {
  let handler: ToolHandler | undefined;
  const mockServer = {
    registerTool: (name: string, _config: unknown, h: ToolHandler) => {
      if (name === "calculate_damage_all_moves") handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerDamageCalculationTools(mockServer);
  const res = await handler!(args);
  return JSON.parse(res.content[0].text).results;
}

describe("analyze_selection のプロフィール", () => {
  // レベル 50・個体値 31・無振り・補正なしの実数値。HP は (種族値 × 2 + 31) / 2 + 60、ほかは + 5 を切り捨てで出す。
  // リザードンの種族値は 78 / 84 / 78 / 109 / 85 / 100。
  const CHARIZARD_STATS = { hp: 153, atk: 104, def: 98, spa: 129, spd: 105, spe: 120 };
  // 種族値 81 のギャラドスの素早さ。
  const GYARADOS_SPEED = 101;

  it("種族のタイプと、補正を掛ける前の実数値を返す", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "リザードン" }],
      opponentParty: [{ name: "ギャラドス" }],
    });

    expect(output.myParty[0]).toMatchObject({
      name: "Charizard",
      nameJa: "リザードン",
      types: ["Fire", "Flying"],
      actualStats: CHARIZARD_STATS,
    });
    expect(output.opponentParty[0].actualStats.spe).toBe(GYARADOS_SPEED);
  });

  it("myParty と opponentParty の先制技を、覚える技から優先度の高い順に返す", async () => {
    const FAKE_OUT_PRIORITY = 3;
    const EXTREME_SPEED_PRIORITY = 2;

    const output = await analyzeSelection({
      myParty: [{ name: "ガオガエン" }],
      opponentParty: [{ name: "カイリュー" }, { name: "メタモン" }, { name: "ガオガエン" }],
    });
    const incineroarPriority: { move: string; priority: number }[] = output.myParty[0].priorityMoves;

    expect(incineroarPriority.find((move) => move.move === "Fake Out")).toEqual({
      move: "Fake Out",
      moveJa: "ねこだまし",
      priority: FAKE_OUT_PRIORITY,
      category: "Physical",
    });
    for (let i = 1; i < incineroarPriority.length; i++) {
      expect(incineroarPriority[i - 1].priority).toBeGreaterThanOrEqual(incineroarPriority[i].priority);
    }
    expect(
      output.opponentParty[0].priorityMoves.find((move: { move: string }) => move.move === "Extreme Speed")
        ?.priority,
    ).toBe(EXTREME_SPEED_PRIORITY);
    expect(output.opponentParty[1].priorityMoves).toEqual([]);
    expect(output.opponentParty[2].priorityMoves).toEqual(incineroarPriority);
  });
});

describe("analyze_selection のマトリクス", () => {
  // ほのお・ひこう → みず・ひこうは最大 1 倍、みず・ひこう → ほのお・ひこうは最大 2 倍、
  // でんき → みず・ひこうは 4 倍。
  const CHARIZARD_TO_GYARADOS = 1;
  const GYARADOS_TO_CHARIZARD = 2;
  const PIKACHU_TO_GYARADOS = 4;
  const PARTY_SIZE = 3;

  it("全対面のエントリに、種族のタイプの最大の相性倍率と素早さの比較を返す", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "リザードン" }, { name: "ピカチュウ" }, { name: "ギャラドス" }],
      opponentParty: [{ name: "ギャラドス" }, { name: "リザードン" }, { name: "カビゴン" }],
    });

    expect(output.matchupMatrix).toHaveLength(PARTY_SIZE * PARTY_SIZE);
    expect(output.matchupMatrix[0]).toMatchObject({
      mine: "Charizard",
      opponent: "Gyarados",
      typeAdvantage: { myToOpp: CHARIZARD_TO_GYARADOS, oppToMy: GYARADOS_TO_CHARIZARD },
      speedCompare: "faster",
    });
    expect(output.matchupMatrix[PARTY_SIZE].typeAdvantage.myToOpp).toBe(PIKACHU_TO_GYARADOS);
  });

  it.each([
    {
      battleFormat: "singles",
      attacker: { name: "ガブリアス", ability: "さめはだ", moves: ["じしん", "げきりん", "ストーンエッジ"] },
      defender: { name: "メタグロス" },
    },
    { battleFormat: "singles", attacker: { name: "カイリキー" }, defender: { name: "ミミッキュ" } },
    {
      battleFormat: "doubles",
      attacker: { name: "ガブリアス", moves: ["じしん", "ドラゴンクロー"] },
      defender: { name: "カビゴン" },
    },
  ] as const)(
    "一撃必殺の技がなければ、$battleFormat で $attacker.name から $defender.name への damageEstimate は、calculate_damage_all_moves の先頭の技と同じ値を返す",
    async ({ battleFormat, attacker, defender }) => {
      const output = await analyzeSelection({ myParty: [attacker], opponentParty: [defender], battleFormat });
      const [best] = await calculateAllMovesResults({ attacker, defender, conditions: { battleFormat } });

      expect(output.matchupMatrix[0].damageEstimate).toEqual({
        min: best.minPercent,
        max: best.maxPercent,
        ohkoChance: best.koChance,
        move: { name: best.move, nameJa: best.moveJa },
        typeMultiplier: best.typeMultiplier,
        isStab: best.isStab,
        effectivePowerMultiplier: best.effectivePowerMultiplier,
      });
    },
  );

  it("damageEstimate の ohkoChance は 1 発で倒せないときも確定数を返す", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "ガブリアス", ability: "さめはだ", moves: ["じしん", "げきりん", "ストーンエッジ"] }],
      opponentParty: [{ name: "メタグロス" }],
    });

    expect(output.matchupMatrix[0].damageEstimate.ohkoChance).toBe("確定 2 発");
  });

  it("ダメージを与えられる技がない対面は damageEstimate を null で返す", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "カビゴン", moves: ["すてみタックル"] }],
      opponentParty: [{ name: "ゲンガー" }],
    });

    expect(output.matchupMatrix[0].damageEstimate).toBeNull();
  });

  it("覚える技のデータがないポケモンの技を省略すると計算せず、damageEstimate を null で返す", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "エーフィ" }, { name: "エーフィ", moves: ["サイコキネシス"] }],
      opponentParty: [{ name: "カビゴン" }],
    });

    expect(output.matchupMatrix[0].damageEstimate).toBeNull();
    expect(output.matchupMatrix[1].damageEstimate.move.name).toBe("Psychic");
  });

  it("先制技を防ぐ特性の相手には damageEstimate から先制技が外れ、priorityMoves には残る", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "カイリュー", moves: ["しんそく"] }],
      opponentParty: [{ name: "アマージョ", ability: "じょおうのいげん" }, { name: "カビゴン" }],
    });

    expect(output.myParty[0].priorityMoves.map((move: { move: string }) => move.move)).toEqual([
      "Extreme Speed",
    ]);
    expect(output.matchupMatrix[0].damageEstimate).toBeNull();
    expect(output.matchupMatrix[1].damageEstimate.move.name).toBe("Extreme Speed");
  });

  it("ツールの説明に、priorityMoves は効かない技も含むことと、効くかどうかの確かめ方を書く", () => {
    const { description } = captureTool();

    expect(description).toContain("先制技を防ぐ特性、サイコフィールド、タイプ相性で効かない技も含む。");
    expect(description).toContain(
      "priorityMoves にある攻撃技が相手に効くかどうかは、対面ごとに calculate_damage_all_moves に相手の特性とフィールドを指定し、結果に同じ技があるかで確かめる。damageEstimate は最大ダメージの技だけを返し、フィールドも計算に入れないので確認には使えない。",
    );
    expect(description).toContain(
      "変化技は防がれなくても calculate_damage_all_moves の結果に載らないので、防がれるかどうかは相手の特性とフィールドから判断する。まもるのように相手を対象にしない変化技は、先制技を防ぐ特性にもサイコフィールドにも防がれない。",
    );
  });

  it("myParty の moves と moves のどちらで技構成を指定しても、覚えない技でエラーにせず、先制技と damageEstimate を技構成の技から出す", async () => {
    expect(getLearnset("Mimikyu")).toContain("Shadow-Sneak");
    expect(getLearnset("Mimikyu")).not.toContain("Pound");

    for (const args of [
      { myParty: [{ name: "ミミッキュ", moves: ["はたく", "かげうち"] }] },
      { myParty: [{ name: "ミミッキュ" }], moves: { ミミッキュ: ["はたく", "かげうち"] } },
    ]) {
      // かげうちはタイプ一致で、威力が同じはたくより大きい。
      const output = await analyzeSelection({ ...args, opponentParty: [{ name: "ギャラドス" }] });

      expect(output.myParty[0].priorityMoves.map((move: { move: string }) => move.move)).toEqual([
        "Shadow Sneak",
      ]);
      expect(output.matchupMatrix[0].damageEstimate.move.name).toBe("Shadow Sneak");
    }
  });

  it("ツールの説明に、ほかのダメージ計算のツールと同じ前提と候補の技の決め方を書く", () => {
    const { description } = captureTool();

    expect(description).toContain("当たる回数が変わる連続技は、damageEstimate の min・max と koChance を最小の回数が当たる前提で出し");
    expect(description).toContain("行動順は turnOrder で指定し、省略すると攻撃側が先に動く前提で威力を上げずに出す。");
    expect(description).toContain("moves を省略すると覚える攻撃技すべてを計算し");
    expect(description).toContain("技は確定数ではなく 1 回のダメージで選ぶ。");
    expect(description).toContain("以下の前提で koChance と書くものは、damageEstimate の ohkoChance を指す。");
    expect(description).toContain("includeResidualDamage を true にすると、天候・グラスフィールド・状態異常・持ち物・特性によるターンの経過での HP の増減を koChance に含め、回復で倒しきれないときは koChance を空にする。");
  });

  it("ツールの説明に、相手の技の書き方と、省いたときの扱いと、相手からのダメージを計算しないことを書く", () => {
    const { description } = captureTool();

    expect(description).toContain("相手の技は opponentParty の各メンバーの moves に書く。");
    expect(description).toContain("moves を省略した相手には、覚える先制技をすべて載せる。");
    expect(description).toContain("相手から自分へのダメージは計算しない。");
  });

  it("ツールの説明に、moves に書いた変化技の先制技も priorityMoves に載せると書く", () => {
    const { description } = captureTool();

    expect(description).toContain("moves に書いた先制技は、変化技でも priorityMoves に載せる。");
  });

  it("opponentParty の説明に、技構成がわかっている場合と、一部しかわからない場合の書き方を書く", () => {
    const { description } = captureTool().schema.opponentParty;

    expect(description).toContain("技構成がわかっているポケモンは moves を指定する。");
    expect(description).toContain(
      "技の一部しかわからないポケモンは、書かなかった先制技が一覧に載らなくなるので、moves を省略する。",
    );
  });

  it("ツールの説明に、includeResidualDamage を conditions ではなく battleFormat と同じ直下で受けると書く", () => {
    const { description } = captureTool();

    expect(description).toContain(
      "このツールは conditions を受けず、includeResidualDamage は battleFormat と同じく引数の直下で受ける。",
    );
  });

  it("ツールの説明に、analyze_matchup と同じく slowStartEnded の指定を素早さに含めないと書く", () => {
    const { description } = captureTool();

    expect(description).toContain(
      "ダメージの計算で掛けるスロースタートの半減と slowStartEnded の指定も、素早さには含めない。",
    );
  });
});

describe("analyze_selection のタイプ相性の倍率", () => {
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

    const forward = await analyzeSelection({ myParty: [attacker], opponentParty: [defender] });
    const backward = await analyzeSelection({ myParty: [defender], opponentParty: [attacker] });

    expect(forward.matchupMatrix[0].typeAdvantage.myToOpp).toBe(expected);
    expect(backward.matchupMatrix[0].typeAdvantage.oppToMy).toBe(expected);
  });

  it("メガフラエッテが受けるフェアリーの倍率を、小数第 3 位までに丸めて返す", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "ニンフィア" }],
      opponentParty: [{ name: "メガフラエッテ(えいえんのはな)" }],
    });

    expect(output.matchupMatrix[0].typeAdvantage).toEqual({
      myToOpp: ROUNDED_FAIRY_AURA_MODIFIER,
      oppToMy: NEUTRAL,
    });
  });

  it("どしょくのミミズズが myParty にいるなら、カバルドンからの倍率だけを無効にする", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "ミミズズ", ability: "どしょく" }],
      opponentParty: [{ name: "カバルドン" }],
    });

    expect(output.matchupMatrix[0].typeAdvantage).toEqual({ myToOpp: NEUTRAL, oppToMy: IMMUNE });
  });

  it("同じポケモンが 2 匹いても、それぞれに指定した特性で倍率を出す", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "カバルドン" }],
      opponentParty: [{ name: "ミミズズ", ability: "どしょく" }, { name: "ミミズズ", ability: "すながくれ" }],
    });

    expect(
      output.matchupMatrix.map(
        ({ typeAdvantage }: { typeAdvantage: { myToOpp: number } }) => typeAdvantage.myToOpp,
      ),
    ).toEqual([IMMUNE, SUPER_EFFECTIVE]);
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

  it("全対面の双方向の倍率は、計算機が返す攻撃側のタイプごとの倍率の最大と一致する", async () => {
    const myParty = [ORTHWORM, CAMERUPT, SNORLAX];
    const opponentParty = [GARCHOMP, GYARADOS, CAMERUPT];
    const toInput = ({ name, ability }: Combatant) => ({ name, ability });

    const output = await analyzeSelection({
      myParty: myParty.map(toInput),
      opponentParty: opponentParty.map(toInput),
    });

    expect(
      output.matchupMatrix.map(({ typeAdvantage }: { typeAdvantage: unknown }) => typeAdvantage),
    ).toEqual(
      myParty.flatMap((mine) =>
        opponentParty.map((opponent) => ({
          myToOpp: maxMultiplier(mine, opponent),
          oppToMy: maxMultiplier(opponent, mine),
        })),
      ),
    );
  });

  it.each([
    ["全員の特性を指定した", { name: "ガブリアス", ability: "さめはだ" }, { name: "ミミズズ", ability: "どしょく" }],
    ["特性が 1 つしかないポケモンの特性を省いた", { name: "ガブリアス", ability: "さめはだ" }, { name: "ウォッシュロトム" }],
  ])("%sときは、特性の補正の注意書きを付けない", async (_label, mine, opponent) => {
    expect(await selectionNotices({ myParty: [mine], opponentParty: [opponent] })).toEqual([]);
  });

  it.each([
    [
      "両方のパーティに特性が決まらないポケモンがいると、全員を 1 行にまとめて",
      [{ name: "ガブリアス" }, { name: "カビゴン" }],
      [{ name: "ミミズズ" }],
      "myParty のガブリアス、myParty のカビゴン、opponentParty のミミズズ",
      "ガブリアスが「すながくれ」、カビゴンが「めんえき」、ミミズズが「どしょく」",
    ],
    [
      "同じポケモンの片方だけ特性を省くと、省いたほうだけを",
      [{ name: "ミミズズ", ability: "どしょく" }],
      [{ name: "ミミズズ" }],
      "opponentParty のミミズズ",
      "ミミズズが「どしょく」",
    ],
  ])("%s、ダメージに使った特性と、倍率に特性の補正を入れていないことを知らせる", async (_label, myParty, opponentParty, subjects, usedAbilities) => {
    expect(await selectionNotices({ myParty, opponentParty })).toEqual([
      `注意\n- ability の指定がないポケモンは、ダメージの計算に 1 つ目の特性を使います。1 つ目の特性は、${usedAbilities}です。ability を指定すると、その特性で計算します。\n- ${subjects}は特性が 2 つ以上あり、指定がないため、typeAdvantage の倍率に特性の補正を入れていません。ability を指定すると反映します。`,
    ]);
  });

  it("ツールの説明に、特性を省いたときの扱いと、倍率に含めない効果と、ダメージの結果との違いを書く", () => {
    const { description } = captureTool();

    expect(description).toContain("倍率には防御側の特性を反映する。");
    expect(description).toContain("ability を省略すると、typeAdvantage は、特性が 1 つしかないポケモンをその特性で判定する。特性が 2 つ以上あるポケモンは特性の補正を入れず、注意書きで知らせる。");
    expect(description).toContain("特性が 2 つ以上あるポケモンの ability を省略すると、typeAdvantage とダメージが食い違うことがある。");
    expect(description).toContain("typeAdvantage の倍率には、持ち物・天候・フィールド・攻撃側の特性と、マルチスケイルのように攻撃のタイプ以外の条件で決まる特性の効果を含めない。");
    expect(description).toContain("かたやぶりのように相手の特性を無視する攻撃側の特性も反映しない");
  });
});

describe("analyze_selection のエラー", () => {
  it.each([
    [{ opponentParty: [{ name: "メタグロスx" }] }, "ポケモン「メタグロスx」が見つかりません。"],
    [{ myParty: [{ name: "ガブリアス", moves: ["たいあたり"] }] }, "技「たいあたり」が見つかりません。"],
    [{ moves: { ガブリアス: ["たいあたり"] } }, "技「たいあたり」が見つかりません。"],
    [{ opponentParty: [{ name: "カビゴン", ability: "あついしぼお" }] }, "特性「あついしぼお」が見つかりません。"],
    [{ opponentParty: [{ name: "ウォッシュロトム", ability: "" }] }, "特性「」が見つかりません。"],
  ])("計算できない入力は、対面を null にせずエラーを返す (%o)", async (override, message) => {
    const res = await captureHandler()({
      myParty: [{ name: "ガブリアス", moves: ["じしん"] }],
      opponentParty: [{ name: "メタグロス" }],
      battleFormat: "singles",
      ...override,
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(message);
  });
});

describe("calculateDamageForMatchup", () => {
  it("movesMap 未指定時は attacker が覚えない技を候補から除外する", () => {
    const attackerId = "Charizard";

    const best = calculateDamageForMatchup(
      { name: "リザードン" },
      { name: "ギャラドス" },
      attackerId,
      new Map(),
    );

    expect(getLearnset(attackerId)).toContain(resolveMoveId(best!.move));
  });

  it("movesMap 明示指定時は learnset 外の技もフィルタされず計算される", () => {
    const attackerId = "Charizard";
    expect(getLearnset(attackerId)).not.toContain("Blizzard");

    const best = calculateDamageForMatchup(
      { name: "リザードン" },
      { name: "ギャラドス" },
      attackerId,
      new Map([[attackerId, ["Blizzard"]]]),
    );

    expect(best?.move).toBe("Blizzard");
  });

  it("movesMap 明示指定時も、ダメージが 0 の技は候補に含めない", () => {
    const attackerId = "Garchomp";

    const best = calculateDamageForMatchup(
      { name: "ガブリアス" },
      { name: "ラティアス" },
      attackerId,
      new Map([[attackerId, ["Earthquake"]]]),
    );

    expect(best).toBeUndefined();
  });

  describe("battleFormat による全体技のダメージ補正", () => {
    // 相手全体に当たる技はダブルで 3072 / 4096 倍になる。乱数の切り捨てがあるので幅を持たせて比べる。
    const SPREAD_MOVE_DOUBLES_MULTIPLIER = 3072 / 4096;
    const TOLERANCE = 0.06;
    function maxDamage(
      attacker: string,
      attackerId: PokemonId,
      defender: string,
      move: string,
      battleFormat?: "singles" | "doubles",
    ): number {
      const best = calculateDamageForMatchup(
        { name: attacker },
        { name: defender },
        attackerId,
        new Map([[attackerId, [move]]]),
        battleFormat === undefined ? undefined : { battleFormat },
      );
      return best!.max;
    }

    it("じしんはダブル指定時にシングル比でおおむね 0.75 倍になる", () => {
      const ratio =
        maxDamage("ガブリアス", "Garchomp", "カビゴン", "Earthquake", "doubles")
        / maxDamage("ガブリアス", "Garchomp", "カビゴン", "Earthquake", "singles");

      expect(ratio).toBeGreaterThan(SPREAD_MOVE_DOUBLES_MULTIPLIER - TOLERANCE);
      expect(ratio).toBeLessThan(SPREAD_MOVE_DOUBLES_MULTIPLIER + TOLERANCE);
    });

    it("単体技のれいとうビームはダブル指定でもダメージが変わらない", () => {
      expect(maxDamage("リザードン", "Charizard", "ガブリアス", "Ice Beam", "doubles")).toBe(
        maxDamage("リザードン", "Charizard", "ガブリアス", "Ice Beam", "singles"),
      );
    });

    it("battleFormat を省略するとシングル扱いになる", () => {
      expect(maxDamage("ガブリアス", "Garchomp", "カビゴン", "Earthquake")).toBe(
        maxDamage("ガブリアス", "Garchomp", "カビゴン", "Earthquake", "singles"),
      );
    });
  });
});

describe("analyze_selection logic", () => {
  describe("bestDamageEstimate", () => {
    const SAMPLE_MIN_PERCENT = 80;
    const SAMPLE_MAX_PERCENT = 120;
    const SAMPLE_MIN_DAMAGE = 100;
    const SAMPLE_MAX_DAMAGE = 150;
    const SAMPLE_TYPE_MULTIPLIER = 1;
    const SAMPLE_EFFECTIVE_POWER_MULTIPLIER = 1;

    function makeResult(
      overrides: Partial<DamageCalcResult> = {},
    ): DamageCalcResult {
      return {
        attacker: "Charizard",
        defender: "Garchomp",
        move: "Blizzard",
        damage: [SAMPLE_MIN_DAMAGE, SAMPLE_MAX_DAMAGE],
        min: SAMPLE_MIN_DAMAGE,
        max: SAMPLE_MAX_DAMAGE,
        minPercent: SAMPLE_MIN_PERCENT,
        maxPercent: SAMPLE_MAX_PERCENT,
        koChance: "確定 1 発",
        description: "test",
        hasNoEffect: false,
        moveType: "Ice",
        typeMultiplier: SAMPLE_TYPE_MULTIPLIER,
        isStab: false,
        effectivePowerMultiplier: SAMPLE_EFFECTIVE_POWER_MULTIPLIER,
        ...overrides,
      };
    }

    it("選ばれた技がなければ null を返す", () => {
      expect(bestDamageEstimate(undefined, () => undefined)).toBeNull();
    });

    it("選ばれた技の技名を name/nameJa にセットする", () => {
      const best = makeResult({ move: "Blizzard" });
      const out = bestDamageEstimate(best, (en) =>
        en === "Blizzard" ? "ふぶき" : undefined,
      );
      expect(out?.move.name).toBe("Blizzard");
      expect(out?.move.nameJa).toBe("ふぶき");
    });

    it("日本語名未解決時は英名を nameJa にフォールバックする", () => {
      const best = makeResult({ move: "UnknownMove" });
      const out = bestDamageEstimate(best, () => undefined);
      expect(out?.move.name).toBe("UnknownMove");
      expect(out?.move.nameJa).toBe("UnknownMove");
    });

    it("min / max / ohkoChance を引き継ぐ", () => {
      const best = makeResult();
      const out = bestDamageEstimate(best, () => undefined);
      expect(out?.min).toBe(SAMPLE_MIN_PERCENT);
      expect(out?.max).toBe(SAMPLE_MAX_PERCENT);
      expect(out?.ohkoChance).toBe("確定 1 発");
    });

    it("実データで moveNameResolver と統合して動作する", () => {
      const best = makeResult({ move: "Earthquake" });
      const out = bestDamageEstimate(best, (en) =>
        moveNameResolver.toJapanese(en),
      );
      expect(out?.move.name).toBe("Earthquake");
      expect(out?.move.nameJa).toBe("じしん");
    });

    it("選ばれた技の typeMultiplier / isStab / effectivePowerMultiplier を引き継ぐ", () => {
      const STAB_SUPER_EFFECTIVE_POWER = 3;
      const SUPER_EFFECTIVE_MULTIPLIER = 2;
      const best = makeResult({
        isStab: true,
        typeMultiplier: SUPER_EFFECTIVE_MULTIPLIER,
        effectivePowerMultiplier: STAB_SUPER_EFFECTIVE_POWER,
      });
      const out = bestDamageEstimate(best, () => undefined);
      expect(out?.isStab).toBe(true);
      expect(out?.typeMultiplier).toBe(SUPER_EFFECTIVE_MULTIPLIER);
      expect(out?.effectivePowerMultiplier).toBe(STAB_SUPER_EFFECTIVE_POWER);
    });

    it("非 STAB で抜群の場合も倍率を保持する", () => {
      const SUPER_EFFECTIVE_MULTIPLIER = 2;
      const NON_STAB_SUPER_EFFECTIVE_POWER = 2;
      const best = makeResult({
        isStab: false,
        typeMultiplier: SUPER_EFFECTIVE_MULTIPLIER,
        effectivePowerMultiplier: NON_STAB_SUPER_EFFECTIVE_POWER,
      });
      const out = bestDamageEstimate(best, () => undefined);
      expect(out?.isStab).toBe(false);
      expect(out?.typeMultiplier).toBe(SUPER_EFFECTIVE_MULTIPLIER);
      expect(out?.effectivePowerMultiplier).toBe(NON_STAB_SUPER_EFFECTIVE_POWER);
    });

    it("無効 (typeMultiplier=0) でも数値をそのまま伝搬する", () => {
      const IMMUNE_MULTIPLIER = 0;
      const IMMUNE_POWER = 0;
      const best = makeResult({
        isStab: false,
        typeMultiplier: IMMUNE_MULTIPLIER,
        effectivePowerMultiplier: IMMUNE_POWER,
      });
      const out = bestDamageEstimate(best, () => undefined);
      expect(out?.typeMultiplier).toBe(IMMUNE_MULTIPLIER);
      expect(out?.effectivePowerMultiplier).toBe(IMMUNE_POWER);
    });
  });
});

describe("analyze_selection 技構成の指定", () => {
  it("myParty の moves に存在しない技名があるとエラーを返す", async () => {
    const res = await captureHandler()({
      myParty: [{ name: "ガブリアス", moves: ["じしん", "げきりんn"] }],
      opponentParty: [{ name: "サーフゴー" }],
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("技「げきりんn」が見つかりません");
  });
});

describe("analyze_selection の moves 引数", () => {
  it("moves に存在しない技名があるとエラーを返す", async () => {
    const res = await captureHandler()({
      myParty: [{ name: "ガブリアス" }],
      opponentParty: [{ name: "サーフゴー" }],
      battleFormat: "singles",
      moves: { ガブリアス: ["じしんん"] },
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("技「じしんん」が見つかりません");
  });

  it("moves のキーに存在しないポケモン名があるとエラーを返す", async () => {
    const res = await captureHandler()({
      myParty: [{ name: "ガブリアス" }],
      opponentParty: [{ name: "サーフゴー" }],
      battleFormat: "singles",
      moves: { ガブリアスス: ["じしん"] },
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain(
      "moves に指定したポケモン「ガブリアスス」が見つかりません。",
    );
  });

  it("name をメガシンカ後の名前に変えたら、キーも同じ名前に変えると指定した技で計算する", async () => {
    const megaName = "メガリザードンY";

    const output = await analyzeSelection({
      myParty: [{ name: megaName }],
      opponentParty: [{ name: "ガブリアス" }],
      moves: { [megaName]: ["かえんほうしゃ"] },
    });

    expect(output.matchupMatrix[0].damageEstimate.move.nameJa).toBe("かえんほうしゃ");
  });

  it.each([
    { name: "ガブリアス", key: "Garchomp" },
    { name: "Garchomp", key: "ガブリアス" },
    { name: "Garchomp", key: "Ｇａｒｃｈｏｍｐ" },
    { name: "メガリザードンY", key: "メガリザードンＹ" },
    { name: "ギルガルド(シールドフォルム)", key: "ギルガルド（シールドフォルム）" },
    { name: "ギルガルド(シールドフォルム)", key: "Aegislash" },
  ])("myParty の $name の技を、$key をキーにして指定できる", async ({ name, key }) => {
    const parties = { myParty: [{ name }], opponentParty: [{ name: "カビゴン" }] };
    const omitted = await analyzeSelection(parties);
    const output = await analyzeSelection({ ...parties, moves: { [key]: ["つばめがえし"] } });

    expect(omitted.matchupMatrix[0].damageEstimate.move.nameJa).not.toBe("つばめがえし");
    expect(output.matchupMatrix[0].damageEstimate.move.nameJa).toBe("つばめがえし");
  });

  it.each([
    {
      label: "パーティにいないポケモンだけを書く",
      name: "ガブリアス",
      moves: { カビゴン: ["のしかかり"] },
      absent: "「カビゴン」",
    },
    {
      label: "パーティにいないポケモンを 2 匹書く",
      name: "ガブリアス",
      moves: { カビゴン: ["のしかかり"], ミミッキュ: ["かげうち"] },
      absent: "「カビゴン」「ミミッキュ」",
    },
    {
      label: "パーティにいるポケモンといないポケモンを書く",
      name: "ガブリアス",
      moves: { ガブリアス: ["じしん"], カビゴン: ["のしかかり"] },
      absent: "「カビゴン」",
    },
    {
      label: "フォルムが違うポケモンを書く",
      name: "ギルガルド(シールドフォルム)",
      moves: { "ギルガルド(ブレードフォルム)": ["せいなるつるぎ"] },
      absent: "「ギルガルド(ブレードフォルム)」",
    },
    {
      label: "opponentParty にだけいるポケモンを書く",
      name: "ガブリアス",
      moves: { サーフゴー: ["ゴールドラッシュ"] },
      absent: "「サーフゴー」",
    },
  ])("$labelと、結果を返さずにエラーにする", async ({ name, moves, absent }) => {
    const { isError, content } = await captureHandler()({
      myParty: [{ name }],
      opponentParty: [{ name: "サーフゴー" }],
      battleFormat: "singles",
      moves,
    });

    expect(isError).toBe(true);
    expect(content.map(({ text }) => JSON.parse(text))).toEqual([
      {
        error:
          `moves に指定したポケモン${absent}は myParty にいません。`
          + "moves のキーには myParty にいるポケモンの名前を指定してください。"
          + `myParty にいるポケモン: ${name}`,
      },
    ]);
  });

  it("同じポケモンを日本語名と英語名の両方で書くと、後ろの指定を使う", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "ガブリアス" }],
      opponentParty: [{ name: "サーフゴー" }],
      moves: { ガブリアス: ["じしん"], Garchomp: ["げきりん"] },
    });

    expect(output.matchupMatrix[0].damageEstimate.move.nameJa).toBe("げきりん");
  });

  it("キーを 1 つも書かなければ、moves を省いたときと同じ結果を返す", async () => {
    const parties = { myParty: [{ name: "ガブリアス" }], opponentParty: [{ name: "サーフゴー" }] };

    expect(await analyzeSelection({ ...parties, moves: {} })).toEqual(await analyzeSelection(parties));
  });

  it("moves の説明に、キーを myParty の name とそろえると書く", () => {
    expect(captureTool().schema.moves!.description).toContain(
      "キーは myParty の name と同じポケモンにし、name をメガシンカ後の名前に変えたらキーも変える。",
    );
  });

  it("moves の説明に、パーティにいないポケモンとフォルムが違うポケモンの扱いを書く", () => {
    expect(captureTool().schema.moves.description).toContain(
      "myParty にいないポケモンをキーに書くとエラーになる。"
        + "フォルムが違うポケモンも、myParty にいないものとして扱う。",
    );
  });

  it("moves の説明に、相手の技を書く場所を案内する", () => {
    expect(captureTool().schema.moves.description).toContain(
      "相手の技はここではなく opponentParty の各メンバーの moves に書く。",
    );
  });

  it("先制技の一覧は moves の指定に揃う", async () => {
    const res = await captureHandler()({
      myParty: [{ name: "ハッサム" }],
      opponentParty: [{ name: "サーフゴー" }],
      battleFormat: "singles",
      moves: { ハッサム: ["アイアンヘッド", "とんぼがえり"] },
    });
    const output = JSON.parse(res.content[0].text);
    const priorityMoves = output.myParty[0].priorityMoves.map(
      (m: { move: string }) => m.move,
    );

    expect(priorityMoves).toEqual([]);
  });
});

describe("analyze_selection の moves 引数の技数", () => {
  it("技構成が任意なら、技数の上限を超える候補技でも計算する", async () => {
    const res = await captureHandler()({
      myParty: [{ name: "ガブリアス" }],
      opponentParty: [{ name: "サーフゴー" }],
      battleFormat: "singles",
      moves: {
        ガブリアス: ["じしん", "げきりん", "ストーンエッジ", "ほのおのキバ", "アイアンヘッド"],
      },
    });

    expect(res.isError).not.toBe(true);
    expect(JSON.parse(res.content[0].text).matchupMatrix[0].damageEstimate.move.nameJa).toBe(
      "じしん",
    );
  });
});

describe("analyze_selection の技構成の適用範囲", () => {
  it.each([
    { label: "自軍指定を相手に適用しない", individual: ["バレットパンチ"], override: ["アイアンヘッド"] },
    { label: "空のトップレベル指定は個別指定にフォールバックする", individual: ["アイアンヘッド"], override: [] },
  ])("$label", async ({ individual, override }) => {
    const response = await captureHandler()({
      myParty: [{ name: "ハッサム", moves: individual }],
      opponentParty: [{ name: "ハッサム" }],
      battleFormat: "singles",
      moves: { ハッサム: override },
    });
    expect(response.isError).not.toBe(true);
    const output = JSON.parse(response.content[0].text);
    expect(output.myParty[0].priorityMoves).toEqual([]);
    expect(output.matchupMatrix[0].damageEstimate.move.name).toBe("Iron Head");
    expect(output.opponentParty[0].priorityMoves.map((m: { move: string }) => m.move)).toContain("Bullet Punch");
  });
});

describe("analyze_selection のギルガルドのフォルム", () => {
  const SHIELD_FORME_STATS = { hp: 135, atk: 70, def: 160, spa: 70, spd: 160, spe: 80 };
  const BLADE_SHADOW_BALL_MAX_PERCENT = 44.8;

  it("シールドフォルムの名前と実数値を変えずに、与えるダメージをブレードフォルムの能力で計算する", async () => {
    const output = await analyzeSelection({
      myParty: [{ name: "ギルガルド(シールドフォルム)", moves: ["シャドーボール"] }],
      opponentParty: [{ name: "ガブリアス" }],
    });

    expect(output.myParty[0]).toMatchObject({
      nameJa: "ギルガルド(シールドフォルム)",
      actualStats: SHIELD_FORME_STATS,
    });
    expect(output.matchupMatrix[0].damageEstimate.max).toBe(BLADE_SHADOW_BALL_MAX_PERCENT);
  });
});
