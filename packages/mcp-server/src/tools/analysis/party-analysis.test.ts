import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  calculateDefensiveTypeMultiplier,
  getPokemonAbilities,
} from "@nonz250/pokemon-damage-calculator";
import { roundMultiplier } from "../../calc/defensive-matchups";
import { championsPokemon, championsTypes, getAbilityEntry } from "../../data-store";
import { TOOL_RESPONSE_HINT_TEXT } from "../../tool-response-hint";
import { registerPartyAnalysisTool, type PartyAnalysisOutput } from "./party-analysis";

type TypeMultiplier = PartyAnalysisOutput["members"][number]["weaknesses"][number];

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

const QUARTER = 0.25;
const HALF = 0.5;
const NEUTRAL = 1;
const IMMUNE = 0;
const DOUBLE = 2;
const QUADRUPLE = 4;
/** フィルターで抜群の倍率に掛かる補正 */
const FILTER_MODIFIER = 0.75;
/** かんそうはだがほのおの倍率に掛ける補正 */
const DRY_SKIN_FIRE_MODIFIER = 1.25;
/** フェアリーオーラの補正 5448 / 4096 を小数第 3 位までに丸めた値 */
const ROUNDED_FAIRY_AURA_MODIFIER = 1.33;
const ONE_MEMBER = 1;
const TWO_MEMBERS = 2;

function captureTool(): { handler: ToolHandler; description: string } {
  let handler: ToolHandler | undefined;
  let description = "";
  const mockServer = {
    registerTool: (_name: string, { description: d }: { description: string }, h: ToolHandler) => {
      handler = h;
      description = d;
      return {} as never;
    },
  } as unknown as McpServer;
  registerPartyAnalysisTool(mockServer);
  if (handler === undefined) {
    throw new Error("analyze_party_weakness handler was not registered.");
  }
  return { handler, description };
}

const { handler, description } = captureTool();

async function callTool(
  args: unknown,
): Promise<{ isError: boolean; text: string; textsAfterResult: string[] }> {
  const res = await handler(args);
  const [result, ...rest] = res.content.map(({ text }) => text);
  return { isError: res.isError === true, text: result, textsAfterResult: rest };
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

    it("フェアリーオーラのメガフラエッテは、フェアリーの倍率を小数第 3 位までに丸めて返す", async () => {
      const [floette] = (await analyze([{ name: "メガフラエッテ(えいえんのはな)" }])).members;

      expect(multipliers(floette.weaknesses).Fairy).toBe(ROUNDED_FAIRY_AURA_MODIFIER);
    });

    it("フィルターを指定したバンギラスは、かくとう 4 倍の弱点が 3 倍になる", async () => {
      const [tyranitar] = (await analyze([{ name: "Tyranitar", ability: "Filter" }])).members;

      expect(multipliers(tyranitar.weaknesses).Fighting).toBe(QUADRUPLE * FILTER_MODIFIER);
    });

    it("イッカネズミ(4ひきかぞく)を、ノーマルタイプの相性で分析する", async () => {
      const [maushold] = (await analyze([{ name: "Maushold-Four" }])).members;

      expect(maushold.types).toEqual(["Normal"]);
      expect(multipliers(maushold.weaknesses)).toEqual({ Fighting: DOUBLE });
      expect(maushold.immunities).toEqual(["Ghost"]);
    });
  });

  describe("特性の反映", () => {
    it.each([
      { name: "ミミズズ", ability: "どしょく" },
      { name: "メガシビルドン", ability: "うなぎのぼり" },
    ])("$ability の $name は、じめんが無効になる", async ({ name, ability }) => {
      const [member] = (await analyze([{ name, ability }])).members;

      expect(member.ability?.nameJa).toBe(ability);
      expect(member.immunities).toContain("Ground");
      expect(multipliers(member.weaknesses)).not.toHaveProperty("Ground");
    });

    it("特性を省いたウォッシュロトムは、1 つしかないふゆうで判定し、注意書きを付けない", async () => {
      const { text, textsAfterResult } = await callTool({ party: [{ name: "ウォッシュロトム" }] });
      const [rotom] = (JSON.parse(text) as PartyAnalysisOutput).members;

      expect(rotom.ability).toEqual({ name: "Levitate", nameJa: "ふゆう" });
      expect(rotom.immunities).toEqual(["Ground"]);
      expect(multipliers(rotom.weaknesses)).toEqual({ Grass: DOUBLE });
      expect(textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    });

    it("特性を省いたカビゴンは、タイプ相性だけで判定し、補正を入れていないことを知らせる", async () => {
      const { text, textsAfterResult } = await callTool({ party: [{ name: "カビゴン" }] });
      const [snorlax] = (JSON.parse(text) as PartyAnalysisOutput).members;

      expect(snorlax.ability).toBeNull();
      expect(multipliers(snorlax.weaknesses)).toEqual({ Fighting: DOUBLE });
      expect(snorlax.resistances).toEqual([]);
      expect(snorlax.immunities).toEqual(["Ghost"]);
      expect(textsAfterResult).toEqual([
        "注意\n- カビゴンは特性が 2 つ以上あり、指定がないため、弱点と耐性に特性の補正を入れていません。ability を指定すると反映します。",
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    });

    it("あついしぼうを指定したカビゴンは、ほのおとこおりが半減になる", async () => {
      const [snorlax] = (await analyze([{ name: "カビゴン", ability: "あついしぼう" }])).members;

      expect(snorlax.ability).toEqual({ name: "Thick Fat", nameJa: "あついしぼう" });
      expect(multipliers(snorlax.resistances)).toEqual({ Fire: HALF, Ice: HALF });
    });

    it("特性の指定があるポケモンとないポケモンが混ざると、ないポケモンだけを知らせる", async () => {
      const { textsAfterResult } = await callTool({
        party: [{ name: "カビゴン", ability: "あついしぼう" }, { name: "ガブリアス" }],
      });

      expect(textsAfterResult[0]).toContain("- ガブリアスは特性が 2 つ以上あり");
      expect(textsAfterResult[0]).not.toContain("カビゴン");
    });

    it("使えるすべてのポケモンについて、持っている特性を渡したときの倍率が、計算機の倍率を丸めた値と一致する", async () => {
      const cases = championsPokemon.flatMap(({ id, name }) =>
        (getPokemonAbilities(id) ?? []).map((abilityId) => ({ id, name, abilityId })),
      );
      expect(cases.length).toBeGreaterThan(championsPokemon.length);

      for (const { id, name, abilityId } of cases) {
        const ability = getAbilityEntry(abilityId).name;
        const [member] = (await analyze([{ name, ability }])).members;
        const actual = new Map([
          ...[...member.weaknesses, ...member.resistances].map(
            ({ type, multiplier }) => [type, multiplier] as const,
          ),
          ...member.immunities.map((type) => [type, IMMUNE] as const),
        ]);
        const label = `${name} / ${ability}`;

        expect(member.ability?.name, label).toBe(ability);
        expect(
          championsTypes.map((type) => actual.get(type.id) ?? NEUTRAL),
          label,
        ).toEqual(
          championsTypes.map((type) =>
            roundMultiplier(calculateDefensiveTypeMultiplier(id, type.id, abilityId)),
          ),
        );
      }
    });
  });

  describe("メガシンカ前の姿で調べたことの注意書き", () => {
    const CHARIZARD = { name: "リザードン", ability: "もうか" };
    const CHARIZARD_WITH_STONE_X = { ...CHARIZARD, item: "リザードナイトＸ" };
    const STONE_X_NOTICE =
      "リザードンはリザードナイトXを持っていますが、メガシンカ前の姿で調べています。メガシンカ後は、name に「メガリザードンX」、ability に「かたいツメ」を指定すると調べられます。";
    const STONE_Y_NOTICE =
      "リザードンはリザードナイトYを持っていますが、メガシンカ前の姿で調べています。メガシンカ後は、name に「メガリザードンY」、ability に「ひでり」を指定すると調べられます。";
    const ABILITY_NOTICE =
      "リザードンは特性が 2 つ以上あり、指定がないため、弱点と耐性に特性の補正を入れていません。ability を指定すると反映します。";

    it("メガストーンを持つリザードンは、結果を変えずに、メガシンカ後の名前と特性を案内する", async () => {
      const withStone = await callTool({ party: [CHARIZARD_WITH_STONE_X] });
      const withoutItem = await callTool({ party: [CHARIZARD] });
      const [charizard] = (JSON.parse(withStone.text) as PartyAnalysisOutput).members;

      expect(multipliers(charizard.weaknesses)).toEqual({
        Electric: DOUBLE,
        Rock: QUADRUPLE,
        Water: DOUBLE,
      });
      expect(withStone.text).toBe(withoutItem.text);
      expect(withStone.textsAfterResult).toEqual([`注意\n- ${STONE_X_NOTICE}`, TOOL_RESPONSE_HINT_TEXT]);
      expect(withoutItem.textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    });

    it("案内どおりにメガリザードンＸとかたいツメを渡すと、メガシンカ後の弱点になり、知らせない", async () => {
      const { text, textsAfterResult } = await callTool({
        party: [{ name: "メガリザードンＸ", ability: "かたいツメ", item: "リザードナイトＸ" }],
      });
      const [megaCharizard] = (JSON.parse(text) as PartyAnalysisOutput).members;

      expect(multipliers(megaCharizard.weaknesses)).toEqual({
        Dragon: DOUBLE,
        Ground: DOUBLE,
        Rock: DOUBLE,
      });
      expect(textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    });

    it("特性も省いたリザードンは、メガシンカ、特性の順に両方を知らせる", async () => {
      const { textsAfterResult } = await callTool({
        party: [{ name: "リザードン", item: "リザードナイトＸ" }],
      });

      expect(textsAfterResult).toEqual([
        `注意\n- ${STONE_X_NOTICE}\n- ${ABILITY_NOTICE}`,
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    });

    it("同じメガストーンを持つリザードンが 2 匹いても、1 回だけ知らせる", async () => {
      const { textsAfterResult } = await callTool({
        party: [CHARIZARD_WITH_STONE_X, CHARIZARD_WITH_STONE_X],
      });

      expect(textsAfterResult).toEqual([`注意\n- ${STONE_X_NOTICE}`, TOOL_RESPONSE_HINT_TEXT]);
    });

    it("違うメガストーンを持つリザードンが 2 匹いると、それぞれのメガシンカ後の名前を案内する", async () => {
      const { textsAfterResult } = await callTool({
        party: [CHARIZARD_WITH_STONE_X, { ...CHARIZARD, item: "リザードナイトＹ" }],
      });

      expect(textsAfterResult).toEqual([
        `注意\n- ${STONE_X_NOTICE}\n- ${STONE_Y_NOTICE}`,
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    });

    it.each(["存在しない持ち物", ""])("持ち物が「%s」でも、エラーにせず、知らせない", async (item) => {
      const { isError, textsAfterResult } = await callTool({ party: [{ ...CHARIZARD, item }] });

      expect(isError).toBe(false);
      expect(textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    });

    it("データにないポケモン名がまざると、注意書きを付けずにエラーだけを返す", async () => {
      const res = await callTool({ party: [CHARIZARD_WITH_STONE_X, { name: "ソニック" }] });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("ポケモン「ソニック」が見つかりません");
      expect(res.textsAfterResult).toEqual([]);
    });
  });

  describe("teamWeaknesses", () => {
    it("1 倍より少し大きいだけの弱点と、特性で無効になる弱点を、特性どおりに数える", async () => {
      const { members, teamWeaknesses } = await analyze([
        { name: "ドクロッグ", ability: "かんそうはだ" },
        { name: "ウォッシュロトム" },
      ]);

      expect(multipliers(members[0].weaknesses).Fire).toBe(DRY_SKIN_FIRE_MODIFIER);
      expect(teamWeaknesses.Fire).toEqual({ count: ONE_MEMBER, members: ["Toxicroak"] });
      expect(teamWeaknesses.Ground).toEqual({ count: ONE_MEMBER, members: ["Toxicroak"] });
    });

    it("リザードンとウルガモスがともに弱点にする いわ は、2 体ぶん数える", async () => {
      const { teamWeaknesses } = await analyze([{ name: "Charizard" }, { name: "Volcarona" }]);

      expect(teamWeaknesses.Rock).toEqual({ count: TWO_MEMBERS, members: ["Charizard", "Volcarona"] });
      expect(teamWeaknesses.Electric).toEqual({ count: ONE_MEMBER, members: ["Charizard"] });
    });
  });

  describe("uncoveredTypes", () => {
    it("リザードンだけのパーティは、ほのお・ひこうで抜群を取れない 13 タイプを 計算エンジンの並びで返す", async () => {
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

  describe("説明", () => {
    it("特性を省いたときの扱いと、倍率に含めない効果を書く", () => {
      expect(description).toContain("特性が 1 つしかないポケモンはその特性で判定する");
      expect(description).toContain("members の ability を null にして注意書きで知らせる");
      expect(description).toContain("持ち物・天候・フィールド・攻撃側の特性");
      expect(description).toContain("マルチスケイル");
    });
  });

  describe("エラー", () => {
    it("実在しない特性は、似た名前の候補を付けてエラーにする", async () => {
      const res = await callTool({ party: [{ name: "カビゴン", ability: "あついしぼお" }] });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("特性「あついしぼお」が見つかりません");
      expect(res.text).toContain("あついしぼう");
    });

    it("空文字の特性は、省略とはみなさずエラーにする", async () => {
      const res = await callTool({ party: [{ name: "ウォッシュロトム", ability: "" }] });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("特性「」が見つかりません");
    });

    it("データにないポケモン名はエラーにする", async () => {
      const res = await callTool({ party: [{ name: "ソニック" }] });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("ポケモン「ソニック」が見つかりません");
    });
  });
});
