import { beforeEach, describe, expect, it, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { calculateKnockOutDamage } from "@nonz250/pokemon-damage-calculator";
import { registerSelectionAnalysisTool } from "../tools/analysis/selection-analysis";
import { registerDamageCalculationTools } from "../tools/calc/damage-calculation";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const original = await importOriginal<typeof import("@nonz250/pokemon-damage-calculator")>();
  return { ...original, calculateKnockOutDamage: vi.fn(original.calculateKnockOutDamage) };
});

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(toolName: string, register: (server: McpServer) => void): ToolHandler {
  const handlers = new Map<string, ToolHandler>();
  register({
    tool: (name: string, _description: string, _schema: unknown, handler: ToolHandler) => {
      handlers.set(name, handler);
    },
  } as unknown as McpServer);
  const handler = handlers.get(toolName);
  if (handler === undefined) throw new Error(`${toolName} が登録されていません。`);
  return handler;
}

const calculatePartyMatchup = captureHandler("calculate_damage_party_matchup", registerDamageCalculationTools);
const analyzeSelection = captureHandler("analyze_selection", registerSelectionAnalysisTool);

interface Parties {
  myParty: { name: string; ability?: string; moves: string[] }[];
  opponentParty: { name: string; ability?: string }[];
}

interface SelectedDamage {
  move: string;
  maxPercent: number;
  koChance: string;
}

async function callTool(handler: ToolHandler, args: unknown) {
  const { content, isError } = await handler(args);
  expect(isError).toBeUndefined();
  return JSON.parse(content[0].text);
}

/** 対面ごとに選ばれた技の日本語名と結果。ダメージを与えられる技がない対面は null。 */
const SELECTED_DAMAGES_BY_TOOL: {
  toolName: string;
  selectedDamages: (parties: Parties) => Promise<(SelectedDamage | null)[]>;
}[] = [
  {
    toolName: "calculate_damage_party_matchup",
    selectedDamages: async (parties) => {
      const { matchups } = await callTool(calculatePartyMatchup, parties);
      return matchups.flatMap(
        ({
          results,
        }: {
          results: { bestMoveJa: string | null; maxDamagePercent: number; koChance: string }[];
        }) =>
          results.map(({ bestMoveJa, maxDamagePercent, koChance }) =>
            bestMoveJa === null
              ? null
              : { move: bestMoveJa, maxPercent: maxDamagePercent, koChance },
          ),
      );
    },
  },
  {
    toolName: "analyze_selection",
    selectedDamages: async (parties) => {
      const { matchupMatrix } = await callTool(analyzeSelection, { ...parties, battleFormat: "singles" });
      return matchupMatrix.map(
        ({
          damageEstimate,
        }: {
          damageEstimate: { move: { nameJa: string }; max: number; ohkoChance: string } | null;
        }) =>
          damageEstimate === null
            ? null
            : {
                move: damageEstimate.move.nameJa,
                maxPercent: damageEstimate.max,
                koChance: damageEstimate.ohkoChance,
              },
      );
    },
  },
];

const SELECTED_MOVES_BY_TOOL = SELECTED_DAMAGES_BY_TOOL.map(({ toolName, selectedDamages }) => ({
  toolName,
  selectedMoves: async (parties: Parties) =>
    (await selectedDamages(parties)).map((damage) => damage?.move ?? null),
}));

const HIPPOWDON = { name: "カバルドン", ability: "すなおこし" };
const KINGAMBIT = { name: "ドドゲザン", ability: "そうだいしょう" };
// 補正のないカバルドンのじしんは、HP 175 のドドゲザンに、タイプ一致と 2 倍の相性で最大 128。
const EARTHQUAKE_DAMAGE: SelectedDamage = {
  move: "じしん",
  maxPercent: 73.1,
  koChance: "確定 2 発",
};
const FISSURE_DAMAGE: SelectedDamage = { move: "じわれ", maxPercent: 100, koChance: "確定 1 発" };

describe.each(SELECTED_MOVES_BY_TOOL)("$toolName が対面ごとに選ぶ技", ({ selectedMoves }) => {
  it.each([
    { moves: ["かみくだく", "じごくづき"], first: "かみくだく" },
    { moves: ["じごくづき", "かみくだく"], first: "じごくづき" },
  ])("同じダメージの $moves では、先に指定した $first を選ぶ", async ({ moves, first }) => {
    expect(
      await selectedMoves({
        myParty: [{ name: "カビゴン", moves }],
        opponentParty: [{ name: "メタグロス" }],
      }),
    ).toEqual([first]);
  });
});

describe.each(SELECTED_DAMAGES_BY_TOOL)(
  "$toolName に一撃必殺の技を指定したとき",
  ({ selectedDamages }) => {
    it.each([{ moves: ["じわれ", "じしん"] }, { moves: ["じしん", "じわれ"] }])(
      "$moves では、じしんの結果を返す",
      async ({ moves }) => {
        expect(
          await selectedDamages({
            myParty: [{ ...HIPPOWDON, moves }],
            opponentParty: [KINGAMBIT],
          }),
        ).toEqual([EARTHQUAKE_DAMAGE]);
      },
    );

    it("ほかに技がなければ、一撃必殺の技の結果を返す", async () => {
      expect(
        await selectedDamages({
          myParty: [{ ...HIPPOWDON, moves: ["じわれ"] }],
          opponentParty: [KINGAMBIT],
        }),
      ).toEqual([FISSURE_DAMAGE]);
    });

    it("ほかの技がすべて無効の相手には、一撃必殺の技の結果を返す", async () => {
      expect(
        await selectedDamages({
          myParty: [{ ...HIPPOWDON, moves: ["じわれ", "のしかかり"] }],
          opponentParty: [{ name: "ゲンガー" }],
        }),
      ).toEqual([FISSURE_DAMAGE]);
    });

    it.each([
      { reason: "ひこうタイプ", move: "じわれ", defender: { name: "リザードン" } },
      { reason: "特性ががんじょう", move: "じわれ", defender: { name: "ボスゴドラ", ability: "がんじょう" } },
      { reason: "こおりタイプ", move: "ぜったいれいど", defender: { name: "マンムー" } },
    ])("$reason の $defender.name に $move だけを使うと、ダメージなしになる", async ({ move, defender }) => {
      expect(
        await selectedDamages({
          myParty: [{ ...HIPPOWDON, moves: [move] }],
          opponentParty: [defender],
        }),
      ).toEqual([null]);
    });
  },
);

describe.each(SELECTED_MOVES_BY_TOOL)("$toolName が一撃必殺の技と比べて選ぶ技", ({ selectedMoves }) => {
  it.each([
    { moves: ["つのドリル", "じわれ"], first: "つのドリル" },
    { moves: ["じわれ", "つのドリル"], first: "じわれ" },
  ])("一撃必殺の技だけの $moves では、先に指定した $first を選ぶ", async ({ moves, first }) => {
    expect(
      await selectedMoves({
        myParty: [{ name: "ドリュウズ", moves }],
        opponentParty: [KINGAMBIT],
      }),
    ).toEqual([first]);
  });

  it("一撃必殺でない固定ダメージの技は、比較に残す", async () => {
    expect(
      await selectedMoves({
        myParty: [{ name: "カビゴン", moves: ["じわれ", "ちきゅうなげ"] }],
        opponentParty: [KINGAMBIT],
      }),
    ).toEqual(["ちきゅうなげ"]);
  });
});

describe("analyze_selection の引数の moves", () => {
  it("一撃必殺の技を書いても、myParty の moves に書いたときと同じ結果になる", async () => {
    const moves = ["じわれ", "じしん"];
    const args = { opponentParty: [KINGAMBIT], battleFormat: "singles" };

    const byArgument = await callTool(analyzeSelection, {
      ...args,
      myParty: [HIPPOWDON],
      moves: { [HIPPOWDON.name]: moves },
    });
    const byMember = await callTool(analyzeSelection, {
      ...args,
      myParty: [{ ...HIPPOWDON, moves }],
    });

    expect(byArgument.matchupMatrix[0].damageEstimate.move.nameJa).toBe("じしん");
    expect(byArgument).toEqual(byMember);
  });
});

describe.each(SELECTED_MOVES_BY_TOOL)("$toolName が確定数を計算する技", ({ selectedMoves }) => {
  beforeEach(() => {
    vi.mocked(calculateKnockOutDamage).mockClear();
  });

  function knockOutMoveIds(): string[] {
    return vi.mocked(calculateKnockOutDamage).mock.calls.map(([{ moveId }]) => moveId);
  }

  it("対面ごとに、選ばれた技だけになる", async () => {
    const selected = await selectedMoves({
      myParty: [
        { name: "ガブリアス", ability: "さめはだ", moves: ["げきりん", "じしん", "ストーンエッジ"] },
      ],
      opponentParty: [{ name: "メタグロス" }, { name: "カイリュー" }],
    });

    expect(selected).toEqual(["じしん", "げきりん"]);
    expect(knockOutMoveIds()).toEqual(["Earthquake", "Outrage"]);
  });

  it("一撃必殺の技と一緒に指定しても、選ばれた技だけになる", async () => {
    await selectedMoves({
      myParty: [{ ...HIPPOWDON, moves: ["じわれ", "じしん"] }],
      opponentParty: [KINGAMBIT],
    });

    expect(knockOutMoveIds()).toEqual(["Earthquake"]);
  });

  it("ダメージを与えられる技がない対面では、1 つもない", async () => {
    const selected = await selectedMoves({
      myParty: [{ name: "カビゴン", moves: ["すてみタックル"] }],
      opponentParty: [{ name: "ゲンガー" }],
    });

    expect(selected).toEqual([null]);
    expect(knockOutMoveIds()).toEqual([]);
  });
});
