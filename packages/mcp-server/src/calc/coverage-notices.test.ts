import { describe, expect, it, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TOOL_RESPONSE_HINT_TEXT } from "../tool-response-hint";
import { registerComparePartiesTool } from "../tools/analysis/compare-parties";
import { registerMatchupTool } from "../tools/analysis/matchup";
import { registerPartyCoverageTool } from "../tools/analysis/party-coverage";
import { registerSelectionAnalysisTool } from "../tools/analysis/selection-analysis";
import { registerDamageCalculationTools } from "../tools/calc/damage-calculation";
import { registerPokemonSummaryTool } from "../tools/info/pokemon-summary";

const { WITHOUT_LEARNSET } = vi.hoisted(() => ({
  WITHOUT_LEARNSET: new Set(["Garchomp", "Charizard"]),
}));

/** 覚える技のデータがないポケモンは実データに 1 匹しかいないので、2 匹のデータを隠して複数の場合を作る。 */
vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const original = await importOriginal<typeof import("@nonz250/pokemon-damage-calculator")>();
  return {
    ...original,
    getLearnset: (id: Parameters<typeof original.getLearnset>[0]) =>
      WITHOUT_LEARNSET.has(id) ? undefined : original.getLearnset(id),
  };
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

const analyzePartyCoverage = captureHandler("analyze_party_coverage", registerPartyCoverageTool);
const compareParties = captureHandler("compare_parties", registerComparePartiesTool);
const calculateAllMoves = captureHandler("calculate_damage_all_moves", registerDamageCalculationTools);
const calculatePartyMatchup = captureHandler("calculate_damage_party_matchup", registerDamageCalculationTools);
const analyzeMatchup = captureHandler("analyze_matchup", registerMatchupTool);
const analyzeSelection = captureHandler("analyze_selection", registerSelectionAnalysisTool);
const getPokemonSummary = captureHandler("get_pokemon_summary", registerPokemonSummaryTool);

async function textsAfterResult(handler: ToolHandler, args: unknown): Promise<string[]> {
  const { content, isError } = await handler(args);
  expect(isError).toBeUndefined();
  const [, ...rest] = content;
  return rest.map(({ text }) => text);
}

/** 特性を決めておくのは、特性を省いたことの注意書きを混ぜないため。 */
const XATU = { name: "ネイティオ", ability: "マジックミラー" };
const GARCHOMP = { name: "ガブリアス", ability: "さめはだ" };
const CHARIZARD = { name: "Charizard", ability: "もうか" };
const PIKACHU = { name: "ピカチュウ", ability: "せいでんき" };

function coverageNotice(nameJa: string): string {
  return `- ${nameJa}は覚える技のデータがないため、攻撃範囲に含めていません。技を覚えないという意味ではありません。moves に${nameJa}の技を指定すると、攻撃範囲に含められます。`;
}

function comparisonNotice(key: string, nameJa: string): string {
  return `- ${key} の${nameJa}は覚える技のデータがないため、カバレッジに含めていません。技を覚えないという意味ではありません。${key} の${nameJa}の moves に技を指定すると、カバレッジに含められます。`;
}

describe("analyze_party_coverage の、覚える技のデータがないポケモンの注意書き", () => {
  it("技を指定しないと、攻撃範囲に含めていないことを知らせる", async () => {
    expect(await textsAfterResult(analyzePartyCoverage, { myParty: [XATU, PIKACHU] })).toEqual([
      `注意\n${coverageNotice("ネイティオ")}`,
      TOOL_RESPONSE_HINT_TEXT,
    ]);
  });

  it("当てはまるポケモンが複数いれば、全員分を日本語名で知らせる", async () => {
    const [notices] = await textsAfterResult(analyzePartyCoverage, {
      myParty: [XATU, PIKACHU, GARCHOMP, CHARIZARD],
    });

    expect(notices).toBe(
      ["注意", ...["ネイティオ", "ガブリアス", "リザードン"].map(coverageNotice)].join("\n"),
    );
  });

  it.each(["ネイティオ", "Xatu"])("%s の技を指定すると知らせない", async (name) => {
    expect(
      await textsAfterResult(analyzePartyCoverage, {
        myParty: [XATU],
        moves: { [name]: ["サイコキネシス"] },
      }),
    ).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });

  it("メンバーの moves に技を指定すると知らせない", async () => {
    expect(
      await textsAfterResult(analyzePartyCoverage, { myParty: [{ ...XATU, moves: ["サイコキネシス"] }] }),
    ).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });

  it.each([
    ["メンバーの moves", { myParty: [{ ...XATU, moves: [] }] }],
    ["引数の moves", { myParty: [XATU], moves: { ネイティオ: [] } }],
  ])("%s が 0 件なら、省略したときと同じく知らせる", async (_label, args) => {
    const [notices] = await textsAfterResult(analyzePartyCoverage, args);

    expect(notices).toBe(`注意\n${coverageNotice("ネイティオ")}`);
  });

  it("一部のポケモンの技だけを指定すると、指定のないポケモンだけを知らせる", async () => {
    const [notices] = await textsAfterResult(analyzePartyCoverage, {
      myParty: [XATU, GARCHOMP],
      moves: { ネイティオ: ["サイコキネシス"] },
    });

    expect(notices).toBe(`注意\n${coverageNotice("ガブリアス")}`);
  });

  it("全員に覚える技のデータがあれば知らせない", async () => {
    expect(await textsAfterResult(analyzePartyCoverage, { myParty: [PIKACHU] })).toEqual([
      TOOL_RESPONSE_HINT_TEXT,
    ]);
  });

  it("見つからないポケモンがいてエラーになるときは、注意書きを付けない", async () => {
    const { content, isError } = await analyzePartyCoverage({
      myParty: [XATU, { name: "ソニック" }],
    });

    expect(isError).toBe(true);
    expect(content.map(({ text }) => text)).toEqual([
      expect.stringContaining("ポケモン「ソニック」が見つかりません"),
    ]);
  });
});

describe("compare_parties の、覚える技のデータがないポケモンの注意書き", () => {
  it.each([
    { key: "partyA", args: { partyA: [XATU], partyB: [PIKACHU] } },
    { key: "partyB", args: { partyA: [PIKACHU], partyB: [XATU] } },
  ])("$key だけにいれば、$key のポケモンとして知らせる", async ({ key, args }) => {
    expect(await textsAfterResult(compareParties, args)).toEqual([
      `注意\n${comparisonNotice(key, "ネイティオ")}`,
      TOOL_RESPONSE_HINT_TEXT,
    ]);
  });

  it("技を指定した側は知らせず、指定していない側だけを知らせる", async () => {
    const [notices] = await textsAfterResult(compareParties, {
      partyA: [{ ...XATU, moves: ["サイコキネシス"] }],
      partyB: [XATU],
    });

    expect(notices).toBe(`注意\n${comparisonNotice("partyB", "ネイティオ")}`);
  });

  it("両方のパーティにいれば、同じポケモンでもパーティごとに知らせる", async () => {
    const [notices] = await textsAfterResult(compareParties, {
      partyA: [XATU, GARCHOMP],
      partyB: [PIKACHU, XATU],
    });

    expect(notices).toBe(
      [
        "注意",
        comparisonNotice("partyA", "ネイティオ"),
        comparisonNotice("partyA", "ガブリアス"),
        comparisonNotice("partyB", "ネイティオ"),
      ].join("\n"),
    );
  });

  it("全員に覚える技のデータがあれば知らせない", async () => {
    expect(
      await textsAfterResult(compareParties, { partyA: [PIKACHU], partyB: [PIKACHU] }),
    ).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });
});

function damageNotice(field: string, nameJa: string): string {
  return `- ${field} の${nameJa}は覚える技のデータがないため、${nameJa}が与えるダメージを計算していません。ダメージを与えられないという意味ではありません。moves に技を指定すると計算できます。`;
}

function priorityNotice(field: string, nameJa: string): string {
  return `- ${field} の${nameJa}は覚える技のデータがないため、先制技の一覧を空にしています。先制技を覚えないという意味ではありません。`;
}

function noticeText(...notices: string[]): string[] {
  return [["注意", ...notices].join("\n"), TOOL_RESPONSE_HINT_TEXT];
}

const NO_NOTICE = [TOOL_RESPONSE_HINT_TEXT];
const XATU_WITH_MOVES = { ...XATU, moves: ["サイコキネシス"] };
const XATU_WITH_EMPTY_MOVES = { ...XATU, moves: [] };

describe("calculate_damage_all_moves の、覚える技のデータがないポケモンの注意書き", () => {
  it.each([
    ["技を省略する", XATU],
    ["技を 0 件で渡す", XATU_WITH_EMPTY_MOVES],
  ])("攻撃側の%sと、ダメージを計算していないことを知らせる", async (_label, attacker) => {
    expect(await textsAfterResult(calculateAllMoves, { attacker, defender: PIKACHU })).toEqual(
      noticeText(damageNotice("attacker", "ネイティオ")),
    );
  });

  it.each([
    ["攻撃側の技を指定する", { attacker: XATU_WITH_MOVES, defender: PIKACHU }],
    ["防御側だけにいる", { attacker: PIKACHU, defender: XATU }],
  ])("%sと知らせない", async (_label, args) => {
    expect(await textsAfterResult(calculateAllMoves, args)).toEqual(NO_NOTICE);
  });

  it("メガシンカ前の計算の注意書きと一緒に知らせる", async () => {
    const [notices] = await textsAfterResult(calculateAllMoves, {
      attacker: { ...CHARIZARD, item: "リザードナイトY" },
      defender: PIKACHU,
    });

    expect(notices).toContain("メガシンカ前の能力で計算しています");
    expect(notices).toContain(damageNotice("attacker", "リザードン"));
  });
});

describe("calculate_damage_party_matchup の、覚える技のデータがないポケモンの注意書き", () => {
  it("技を指定していない自分のポケモンだけを、全員分知らせる", async () => {
    expect(
      await textsAfterResult(calculatePartyMatchup, {
        myParty: [XATU, PIKACHU, GARCHOMP, { ...CHARIZARD, moves: ["かえんほうしゃ"] }],
        opponentParty: [PIKACHU],
      }),
    ).toEqual(
      noticeText(damageNotice("myParty", "ネイティオ"), damageNotice("myParty", "ガブリアス")),
    );
  });

  it("相手のパーティだけにいれば知らせない", async () => {
    expect(
      await textsAfterResult(calculatePartyMatchup, { myParty: [PIKACHU], opponentParty: [XATU] }),
    ).toEqual(NO_NOTICE);
  });
});

describe("analyze_matchup の、覚える技のデータがないポケモンの注意書き", () => {
  it.each([
    { key: "pokemon1", args: { pokemon1: XATU, pokemon2: PIKACHU } },
    { key: "pokemon2", args: { pokemon1: PIKACHU, pokemon2: XATU } },
    { key: "pokemon2", args: { pokemon1: XATU_WITH_MOVES, pokemon2: XATU } },
  ])("$key の技を省略すると、$key のダメージと先制技のことを知らせる", async ({ key, args }) => {
    expect(await textsAfterResult(analyzeMatchup, args)).toEqual(
      noticeText(damageNotice(key, "ネイティオ"), priorityNotice(key, "ネイティオ")),
    );
  });

  it("両方の技を指定すると知らせない", async () => {
    expect(
      await textsAfterResult(analyzeMatchup, { pokemon1: XATU_WITH_MOVES, pokemon2: XATU_WITH_MOVES }),
    ).toEqual(NO_NOTICE);
  });
});

describe("analyze_selection の、覚える技のデータがないポケモンの注意書き", () => {
  const battleFormat = "singles";

  it("自分のポケモンの技を省略すると、ダメージと先制技のことを知らせる", async () => {
    expect(
      await textsAfterResult(analyzeSelection, { myParty: [XATU], opponentParty: [PIKACHU], battleFormat }),
    ).toEqual(noticeText(damageNotice("myParty", "ネイティオ"), priorityNotice("myParty", "ネイティオ")));
  });

  it("相手のポケモンは攻撃しないので、先制技のことだけを知らせる", async () => {
    expect(
      await textsAfterResult(analyzeSelection, { myParty: [PIKACHU], opponentParty: [XATU], battleFormat }),
    ).toEqual(noticeText(priorityNotice("opponentParty", "ネイティオ")));
  });

  it.each([
    ["ポケモンの moves", { myParty: [XATU_WITH_MOVES] }],
    ["引数の直下の moves", { myParty: [XATU], moves: { Xatu: ["サイコキネシス"] } }],
  ])("%sで技を指定すると知らせない", async (_label, args) => {
    expect(
      await textsAfterResult(analyzeSelection, { ...args, opponentParty: [PIKACHU], battleFormat }),
    ).toEqual(NO_NOTICE);
  });

  it("引数の直下の moves が 0 件なら、省略したときと同じく知らせる", async () => {
    const [notices] = await textsAfterResult(analyzeSelection, {
      myParty: [XATU],
      moves: { ネイティオ: [] },
      opponentParty: [PIKACHU],
      battleFormat,
    });

    expect(notices).toContain(damageNotice("myParty", "ネイティオ"));
  });
});

describe("get_pokemon_summary の、覚える技のデータがないポケモンの注意書き", () => {
  it("覚える技が 0 件なのは、データがないためだと知らせる", async () => {
    expect(await textsAfterResult(getPokemonSummary, { ...XATU, name: "Xatu" })).toEqual(
      noticeText(
        "- ネイティオは覚える技のデータがないため、learnableMoves を 0 件にしています。技を覚えないという意味ではありません。",
      ),
    );
  });

  it("覚える技のデータがあれば知らせない", async () => {
    expect(await textsAfterResult(getPokemonSummary, PIKACHU)).toEqual(NO_NOTICE);
  });
});
