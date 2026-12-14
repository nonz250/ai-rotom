import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { championsTypes } from "../../data-store";
import { registerPartyAnalysisTool, type PartyAnalysisOutput } from "./party-analysis";

type TypeMultiplier = PartyAnalysisOutput["members"][number]["weaknesses"][number];

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

const QUARTER = 0.25;
const HALF = 0.5;
const DOUBLE = 2;
const QUADRUPLE = 4;
/** フィルターで抜群の倍率に掛かる補正 */
const FILTER_MODIFIER = 0.75;
const ONE_MEMBER = 1;
const TWO_MEMBERS = 2;

function captureHandler(): ToolHandler {
  let handler: ToolHandler | undefined;
  const mockServer = {
    tool: (_name: string, _description: string, _schema: unknown, h: ToolHandler) => {
      handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerPartyAnalysisTool(mockServer);
  if (handler === undefined) {
    throw new Error("analyze_party_weakness handler was not registered.");
  }
  return handler;
}

const handler = captureHandler();

async function callTool(args: unknown): Promise<{ isError: boolean; text: string }> {
  const res = await handler(args);
  return { isError: res.isError === true, text: res.content[0].text };
}

async function analyze(party: { name: string; ability?: string }[]): Promise<PartyAnalysisOutput> {
  const res = await callTool({ party });
  if (res.isError) {
    throw new Error(res.text);
  }
  return JSON.parse(res.text);
}

function multipliers(entries: readonly TypeMultiplier[]): Record<string, number> {
  return Object.fromEntries(entries.map((e) => [e.type, e.multiplier]));
}

describe("analyze_party_weakness", () => {
  describe("メンバーのタイプ相性", () => {
    it("リザードン (ほのお/ひこう) は、いわ 4 倍・みずとでんき 2 倍が弱点で、くさとむしを 1/4 にし、じめんが無効", async () => {
      const [charizard] = (await analyze([{ name: "リザードン" }])).members;

      expect(charizard).toMatchObject({ name: "Charizard", nameJa: "リザードン", types: ["Fire", "Flying"] });
      expect(multipliers(charizard.weaknesses)).toEqual({ Electric: DOUBLE, Rock: QUADRUPLE, Water: DOUBLE });
      expect(multipliers(charizard.resistances)).toEqual({
        Bug: QUARTER,
        Fairy: HALF,
        Fighting: HALF,
        Fire: HALF,
        Grass: QUARTER,
        Steel: HALF,
      });
      expect(charizard.immunities).toEqual(["Ground"]);
    });

    it("フーディンは、ふゆうを指定したときだけじめんを無効にする", async () => {
      const [withoutAbility] = (await analyze([{ name: "Alakazam" }])).members;
      const [withLevitate] = (await analyze([{ name: "Alakazam", ability: "ふゆう" }])).members;

      expect(withoutAbility.immunities).not.toContain("Ground");
      expect(withLevitate.immunities).toContain("Ground");
    });

    it("ガオガエンは、もらいびを指定するとほのおを半減ではなく無効にする", async () => {
      const [withoutAbility] = (await analyze([{ name: "Incineroar" }])).members;
      const [withFlashFire] = (await analyze([{ name: "Incineroar", ability: "Flash Fire" }])).members;

      expect(withoutAbility.resistances.map((r) => r.type)).toContain("Fire");
      expect(withoutAbility.immunities).not.toContain("Fire");
      expect(withFlashFire.immunities).toContain("Fire");
      expect(withFlashFire.resistances.map((r) => r.type)).not.toContain("Fire");
    });

    it("フィルターを指定したバンギラスは、かくとう 4 倍の弱点が 3 倍になる", async () => {
      const [tyranitar] = (await analyze([{ name: "Tyranitar", ability: "Filter" }])).members;

      expect(multipliers(tyranitar.weaknesses).Fighting).toBe(QUADRUPLE * FILTER_MODIFIER);
    });

    it("データにない特性は無視し、特性を指定しないときと同じ相性を返す", async () => {
      const withUnknown = await analyze([{ name: "Alakazam", ability: "でたらめ" }]);
      const withoutAbility = await analyze([{ name: "Alakazam" }]);

      expect(withUnknown).toEqual(withoutAbility);
    });

    it("タイプ相性だけで出すので、新しい計算機が持たないイッカネズミ(4ひきかぞく)も分析する", async () => {
      const [maushold] = (await analyze([{ name: "Maushold-Four" }])).members;

      expect(maushold.types).toEqual(["Normal"]);
      expect(multipliers(maushold.weaknesses)).toEqual({ Fighting: DOUBLE });
      expect(maushold.immunities).toEqual(["Ghost"]);
    });
  });

  describe("teamWeaknesses", () => {
    it("リザードンとウルガモスがともに弱点にする いわ は、2 体ぶん数える", async () => {
      const { teamWeaknesses } = await analyze([{ name: "Charizard" }, { name: "Volcarona" }]);

      expect(teamWeaknesses.Rock).toEqual({ count: TWO_MEMBERS, members: ["Charizard", "Volcarona"] });
      expect(teamWeaknesses.Electric).toEqual({ count: ONE_MEMBER, members: ["Charizard"] });
    });
  });

  describe("uncoveredTypes", () => {
    it("リザードンだけのパーティは、ほのお・ひこうで抜群を取れない 13 タイプを types.json の並びで返す", async () => {
      const { uncoveredTypes } = await analyze([{ name: "Charizard" }]);

      const charizardUncovered = new Set([
        "Dark",
        "Dragon",
        "Electric",
        "Fairy",
        "Fire",
        "Flying",
        "Ghost",
        "Ground",
        "Normal",
        "Poison",
        "Psychic",
        "Rock",
        "Water",
      ]);

      expect(uncoveredTypes).toHaveLength(charizardUncovered.size);
      expect(uncoveredTypes).toEqual(
        championsTypes.map((type) => type.name).filter((type) => charizardUncovered.has(type)),
      );
    });
  });

  describe("エラー", () => {
    it("データにないポケモン名はエラーにする", async () => {
      const res = await callTool({ party: [{ name: "ソニック" }] });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("ポケモン「ソニック」が見つかりません");
    });
  });
});
