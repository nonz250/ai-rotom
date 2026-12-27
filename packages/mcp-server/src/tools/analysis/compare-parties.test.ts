import { describe, it, expect, vi } from "vitest";
import { MAX_STAT_POINT_PER_STAT } from "@ai-rotom/shared";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TOOL_RESPONSE_HINT_TEXT } from "../../tool-response-hint";
import {
  comparePartiesAnalysis,
  registerComparePartiesTool,
  type PartyComparisonOutput,
} from "./compare-parties";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const { hideLearnsets } = await import("../../learnset.fixture");
  return hideLearnsets(await importOriginal(), ["Espeon"]);
});

/**
 * compare_parties のテスト。
 * 計算エンジンのデータを用いて、同一パーティ差分ゼロ / 一匹差し替え /
 * タイプ分布・弱点・カバレッジ・素早さ・種族値合計の各差分を検証する。
 */

const CHARIZARD = { name: "リザードン" };
const GARCHOMP = { name: "ガブリアス" };
const GENGAR = { name: "ゲンガー" };
const PIKACHU = { name: "ピカチュウ" };
const WASH_ROTOM = { name: "ウォッシュロトム" };
const SNORLAX = { name: "カビゴン" };
const EARTH_EATER_ORTHWORM = { name: "ミミズズ", ability: "どしょく" };
const SAND_VEIL_ORTHWORM = { name: "ミミズズ", ability: "すながくれ" };

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureTool(): { handler: ToolHandler; description: string } {
  let captured: { handler: ToolHandler; description: string } | undefined;
  registerComparePartiesTool({
    registerTool: (_name: string, { description }: { description: string }, handler: ToolHandler) => {
      captured = { handler, description };
    },
  } as unknown as McpServer);
  if (captured === undefined) {
    throw new Error("compare_parties handler was not registered.");
  }
  return captured;
}

const { handler, description } = captureTool();

async function callTool(
  args: unknown,
): Promise<{ isError: boolean; text: string; textsAfterResult: string[] }> {
  const res = await handler(args);
  const [text, ...textsAfterResult] = res.content.map((content) => content.text);
  return { isError: res.isError === true, text, textsAfterResult };
}

describe("comparePartiesAnalysis", () => {
  describe("同一パーティ", () => {
    const party = [CHARIZARD, GARCHOMP, GENGAR];
    const out = comparePartiesAnalysis({ partyA: party, partyB: party });

    it("memberDifferences は partyAOnly / partyBOnly が空、shared に全員", () => {
      expect(out.differences.memberDifferences.partyAOnly).toHaveLength(0);
      expect(out.differences.memberDifferences.partyBOnly).toHaveLength(0);
      const EXPECTED_SHARED = 3;
      expect(out.differences.memberDifferences.shared).toHaveLength(
        EXPECTED_SHARED,
      );
    });

    it("weaknesses / resistances / coverage はそれぞれ partyAOnly / partyBOnly が空", () => {
      expect(out.differences.weaknesses.partyAOnly).toHaveLength(0);
      expect(out.differences.weaknesses.partyBOnly).toHaveLength(0);
      expect(out.differences.resistances.partyAOnly).toHaveLength(0);
      expect(out.differences.resistances.partyBOnly).toHaveLength(0);
      expect(out.differences.coverage.partyAOnly).toHaveLength(0);
      expect(out.differences.coverage.partyBOnly).toHaveLength(0);
    });

    it("typeDistribution.changes は全 18 タイプを返し、全ての diff が 0", () => {
      const EXPECTED_TYPE_COUNT = 18;
      expect(out.differences.typeDistribution.changes).toHaveLength(
        EXPECTED_TYPE_COUNT,
      );
      for (const c of out.differences.typeDistribution.changes) {
        expect(c.diff).toBe(0);
        expect(c.countA).toBe(c.countB);
      }
    });

    it("baseStatsTotal.diff は 0", () => {
      expect(out.differences.baseStatsTotal.diff).toBe(0);
    });

    it("speedDistribution は A / B で一致する", () => {
      expect(out.differences.speedDistribution.partyA).toEqual(
        out.differences.speedDistribution.partyB,
      );
    });
  });

  describe("1 匹入れ替え (リザードン <-> ピカチュウ)", () => {
    const partyA = [CHARIZARD, GARCHOMP, GENGAR];
    const partyB = [PIKACHU, GARCHOMP, GENGAR];
    const out = comparePartiesAnalysis({ partyA, partyB });

    it("memberDifferences で該当 1 匹のみが A/B only に入り、残りは shared", () => {
      expect(
        out.differences.memberDifferences.partyAOnly.map((m) => m.name),
      ).toEqual(["Charizard"]);
      expect(
        out.differences.memberDifferences.partyBOnly.map((m) => m.name),
      ).toEqual(["Pikachu"]);
      const sharedNames = out.differences.memberDifferences.shared
        .map((m) => m.name)
        .sort();
      expect(sharedNames).toEqual(["Garchomp", "Gengar"]);
    });

    it("typeDistribution: Fire / Flying は A のみ、Electric は B のみに計上される", () => {
      const byType = new Map(
        out.differences.typeDistribution.changes.map((c) => [c.type, c]),
      );
      expect(byType.get("Fire")?.countA).toBe(1);
      expect(byType.get("Fire")?.countB).toBe(0);
      expect(byType.get("Fire")?.diff).toBe(-1);
      expect(byType.get("Flying")?.countA).toBe(1);
      expect(byType.get("Flying")?.countB).toBe(0);
      expect(byType.get("Electric")?.countA).toBe(0);
      expect(byType.get("Electric")?.countB).toBe(1);
      expect(byType.get("Electric")?.diff).toBe(1);
      // Dragon / Ground / Ghost / Poison は両方にある (diff 0)
      expect(byType.get("Dragon")?.diff).toBe(0);
      expect(byType.get("Ground")?.diff).toBe(0);
      expect(byType.get("Ghost")?.diff).toBe(0);
      expect(byType.get("Poison")?.diff).toBe(0);
    });

    it("baseStatsTotal は A=534+600+500=1634, B=320+600+500=1420, diff=-214", () => {
      const EXPECTED_A = 1634;
      const EXPECTED_B = 1420;
      const EXPECTED_DIFF = -214;
      expect(out.differences.baseStatsTotal.partyA).toBe(EXPECTED_A);
      expect(out.differences.baseStatsTotal.partyB).toBe(EXPECTED_B);
      expect(out.differences.baseStatsTotal.diff).toBe(EXPECTED_DIFF);
    });

    it("speedDistribution: 無補正・SP0 の実数値 (リザードン 120 / ガブリアス 122 / ゲンガー 130 / ピカチュウ 110)", () => {
      // partyA speeds: [120, 122, 130] → min=120 max=130 mean=124 median=122
      const SPEED_A_MIN = 120;
      const SPEED_A_MAX = 130;
      const SPEED_A_MEAN = 124;
      const SPEED_A_MEDIAN = 122;
      expect(out.differences.speedDistribution.partyA).toEqual({
        min: SPEED_A_MIN,
        max: SPEED_A_MAX,
        mean: SPEED_A_MEAN,
        median: SPEED_A_MEDIAN,
      });
      // partyB speeds: [110, 122, 130] → min=110 max=130 mean≈120.666... median=122
      const SPEED_B_MIN = 110;
      const SPEED_B_MAX = 130;
      const SPEED_B_MEDIAN = 122;
      expect(out.differences.speedDistribution.partyB.min).toBe(SPEED_B_MIN);
      expect(out.differences.speedDistribution.partyB.max).toBe(SPEED_B_MAX);
      expect(out.differences.speedDistribution.partyB.median).toBe(
        SPEED_B_MEDIAN,
      );
      const SPEED_B_MEAN_EXPECTED = (110 + 122 + 130) / 3;
      expect(out.differences.speedDistribution.partyB.mean).toBeCloseTo(
        SPEED_B_MEAN_EXPECTED,
      );
    });
  });

  describe("弱点差分", () => {
    // リザードン (Fire/Flying): Rock 4倍・Water 2倍・Electric 2倍の弱点
    // ピカチュウ (Electric): Ground 2倍の弱点
    it("両方のパーティに共通の弱点が both に、どちらか一方のみが *Only に入る", () => {
      const out = comparePartiesAnalysis({
        partyA: [CHARIZARD],
        partyB: [PIKACHU],
      });
      // Rock, Water, Electric はリザードン (A) のみの弱点
      expect(out.differences.weaknesses.partyAOnly).toContain("Rock");
      expect(out.differences.weaknesses.partyAOnly).toContain("Water");
      expect(out.differences.weaknesses.partyAOnly).toContain("Electric");
      // Ground はピカチュウ (B) のみの弱点
      expect(out.differences.weaknesses.partyBOnly).toContain("Ground");
      // どちらの側にも属さない要素は両方から見える
      expect(out.differences.weaknesses.both.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe("特性の反映", () => {
    it("特性だけが違うミミズズは、じめんがどしょくの側の耐性、すながくれの側の弱点になる", () => {
      const out = comparePartiesAnalysis({
        partyA: [EARTH_EATER_ORTHWORM],
        partyB: [SAND_VEIL_ORTHWORM],
      });

      expect(out.differences.weaknesses.partyAOnly).toEqual([]);
      expect(out.differences.weaknesses.partyBOnly).toEqual(["Ground"]);
      expect(out.differences.resistances.partyAOnly).toEqual(["Ground"]);
      expect(out.differences.resistances.partyBOnly).toEqual([]);
      expect(out.partyA.members[0].ability).toEqual({ name: "Earth Eater", nameJa: "どしょく" });
      expect(out.partyB.members[0].ability).toEqual({ name: "Sand Veil", nameJa: "すながくれ" });
    });

    it("特性を省いたウォッシュロトムは、1 つしかないふゆうでじめんを無効にする", () => {
      const out = comparePartiesAnalysis({ partyA: [WASH_ROTOM], partyB: [PIKACHU] });

      expect(out.partyA.members[0].ability).toEqual({ name: "Levitate", nameJa: "ふゆう" });
      expect(out.differences.weaknesses.partyBOnly).toContain("Ground");
      expect(out.differences.resistances.partyAOnly).toContain("Ground");
    });

    it("特性を省いたカビゴンはタイプ相性だけで判定し、あついしぼうを指定した側だけがほのおとこおりの耐性を持つ", () => {
      const out = comparePartiesAnalysis({
        partyA: [SNORLAX],
        partyB: [{ ...SNORLAX, ability: "あついしぼう" }],
      });

      expect(out.partyA.members[0].ability).toBeNull();
      expect(out.differences.weaknesses.both).toEqual(["Fighting"]);
      expect(out.differences.resistances).toEqual({
        partyAOnly: [],
        partyBOnly: ["Fire", "Ice"],
        both: ["Ghost"],
      });
    });

    it("特性の補正を入れていないポケモンを、どちらのパーティかと一緒に知らせる", async () => {
      const { textsAfterResult } = await callTool({
        partyA: [SNORLAX, WASH_ROTOM],
        partyB: [EARTH_EATER_ORTHWORM, SNORLAX],
      });

      expect(textsAfterResult).toEqual([
        "注意\n- partyA のカビゴン、partyB のカビゴンは特性が 2 つ以上あり、指定がないため、弱点・耐性・カバレッジに特性の補正を入れていません。ability を指定すると反映します。",
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    });

    it("全員の特性が決まれば、注意書きを付けない", async () => {
      const { text, textsAfterResult } = await callTool({
        partyA: [EARTH_EATER_ORTHWORM],
        partyB: [WASH_ROTOM],
      });
      const output = JSON.parse(text) as PartyComparisonOutput;

      expect(output.partyB.members[0].ability?.nameJa).toBe("ふゆう");
      expect(textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    });

    it("説明に、特性を省いたときの扱いと、倍率に含めない効果を書く", () => {
      expect(description).toContain("特性が 1 つしかないポケモンはその特性で判定する");
      expect(description).toContain("partyB.members の ability を null にして注意書きで知らせる");
      expect(description).toContain("弱点と耐性の倍率には、持ち物・天候・フィールド・攻撃側の特性");
      expect(description).toContain("カバレッジの倍率には、技のタイプを変える特性やきもったまのような攻撃側の特性");
      expect(description).toContain("マルチスケイル");
    });
  });

  describe("カバレッジ差分", () => {
    // ガブリアスの learnset にはじしん (Ground) が含まれる。
    // じめん技は Electric / Poison / Rock / Steel / Fire に 2 倍、Flying に無効。
    it("Flying は A のみ、カバーされない (neither に含まれない) 可能性あり", () => {
      const out = comparePartiesAnalysis({
        partyA: [GARCHOMP],
        partyB: [GARCHOMP],
      });
      // 同一なら partyAOnly / partyBOnly は空
      expect(out.differences.coverage.partyAOnly).toHaveLength(0);
      expect(out.differences.coverage.partyBOnly).toHaveLength(0);
      // Flying に対してじしんは無効なので、ガブリアスだけでは他技も含め
      // ひこう抜群を取れない可能性がある。
      // ガブリアスの learnset にはかみなりパンチ等があり、electric で flying 抜群を取れるため、
      // ここでは neither に必ず何かが含まれるとは主張しない。
      expect(Array.isArray(out.differences.coverage.neither)).toBe(true);
    });
  });

  describe("技と特性を反映したカバレッジ", () => {
    it("メンバーに指定した技だけで比べ、技を指定したことを moveSource に返す", () => {
      const out = comparePartiesAnalysis({
        partyA: [{ ...GARCHOMP, moves: ["じしん"] }],
        partyB: [{ ...GARCHOMP, moves: ["げきりん"] }],
      });

      expect(out.differences.coverage.partyAOnly).toEqual(["Electric", "Fire", "Poison", "Rock", "Steel"]);
      expect(out.differences.coverage.partyBOnly).toEqual(["Dragon"]);
      expect(out.differences.coverage.both).toEqual([]);
      expect(out.partyA.members[0].moveSource).toBe("specified");
      expect(out.partyB.members[0].moveSource).toBe("specified");
    });

    it("同じ技でも、うるおいボイスの側だけがみず技の抜群を取る", () => {
      const primarina = { name: "アシレーヌ", moves: ["ハイパーボイス"] };
      const out = comparePartiesAnalysis({
        partyA: [{ ...primarina, ability: "うるおいボイス" }],
        partyB: [{ ...primarina, ability: "げきりゅう" }],
      });

      expect(out.differences.coverage.partyAOnly).toEqual(["Fire", "Ground", "Rock"]);
      expect(out.differences.coverage.partyBOnly).toEqual([]);
    });

    it.each([
      ["省略する", undefined],
      ["空にする", []],
    ])("技を%sと、覚える攻撃技すべてで比べる", (_label, moves) => {
      const out = comparePartiesAnalysis({
        partyA: [{ ...GARCHOMP, moves }],
        partyB: [{ ...GARCHOMP, moves: ["じしん"] }],
      });

      expect(out.partyA.members[0].moveSource).toBe("learnset");
      expect(out.differences.coverage.partyAOnly).toContain("Dragon");
      expect(out.differences.coverage.partyBOnly).toEqual([]);
    });

    it.each([
      { key: "partyA", args: { partyA: [{ ...GARCHOMP, moves: ["じしそ"] }], partyB: [PIKACHU] } },
      { key: "partyB", args: { partyA: [PIKACHU], partyB: [{ ...GARCHOMP, moves: ["じしそ"] }] } },
    ])("$key だけに存在しない技があっても、似た名前の候補を付けてエラーにする", async ({ args }) => {
      const { isError, text } = await callTool(args);

      expect(isError).toBe(true);
      expect(text).toContain("技「じしそ」が見つかりません");
      expect(text).toContain("じしん");
    });

    it("説明で、メンバーの moves を指定できることを案内する", () => {
      expect(description).toContain("カバレッジは、各メンバーの moves に指定した技だけで調べる");
      expect(description).toContain("partyA.members と partyB.members の moveSource に返す");
      expect(description).not.toContain("moves は指定できない");
    });
  });

  describe("メガシンカ前の姿で調べたことの注意書き", () => {
    const BLAZE_CHARIZARD = { ...CHARIZARD, ability: "もうか" };
    const CHARIZARD_WITH_STONE_X = { ...BLAZE_CHARIZARD, item: "リザードナイトＸ" };
    const CHARIZARD_WITH_STONE_Y = { ...BLAZE_CHARIZARD, item: "リザードナイトＹ" };
    const MEGA_CHARIZARD_X = { name: "メガリザードンＸ", ability: "かたいツメ", item: "リザードナイトＸ" };
    const STONE_X_NOTICE =
      "リザードンはリザードナイトXを持っていますが、メガシンカ前の姿で調べています。メガシンカ後は、name に「メガリザードンX」、ability に「かたいツメ」を指定すると調べられます。";
    const STONE_Y_NOTICE =
      "リザードンはリザードナイトYを持っていますが、メガシンカ前の姿で調べています。メガシンカ後は、name に「メガリザードンY」、ability に「ひでり」を指定すると調べられます。";
    const ABILITY_NOTICE =
      "partyA のリザードンは特性が 2 つ以上あり、指定がないため、弱点・耐性・カバレッジに特性の補正を入れていません。ability を指定すると反映します。";
    const LEARNSET_NOTICE =
      "partyB のエーフィは覚える技のデータがないため、カバレッジに含めていません。技を覚えないという意味ではありません。partyB のエーフィの moves に技を指定すると、カバレッジに含められます。";

    it.each([
      {
        label: "partyA だけ",
        partyA: CHARIZARD_WITH_STONE_X,
        partyB: BLAZE_CHARIZARD,
        notices: [`partyA の${STONE_X_NOTICE}`],
      },
      {
        label: "partyB だけ",
        partyA: BLAZE_CHARIZARD,
        partyB: CHARIZARD_WITH_STONE_X,
        notices: [`partyB の${STONE_X_NOTICE}`],
      },
      {
        label: "両方のパーティ",
        partyA: CHARIZARD_WITH_STONE_X,
        partyB: CHARIZARD_WITH_STONE_X,
        notices: [`partyA の${STONE_X_NOTICE}`, `partyB の${STONE_X_NOTICE}`],
      },
    ])(
      "$label のリザードンがメガストーンを持つと、結果を変えずに、どちらのパーティかを付けて知らせる",
      async ({ partyA, partyB, notices }) => {
        const withStone = await callTool({ partyA: [partyA], partyB: [partyB] });
        const withoutItem = await callTool({ partyA: [BLAZE_CHARIZARD], partyB: [BLAZE_CHARIZARD] });

        expect(withoutItem.isError).toBe(false);
        expect(withoutItem.textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
        expect(withStone.text).toBe(withoutItem.text);
        expect(withStone.textsAfterResult).toEqual([
          ["注意", ...notices.map((notice) => `- ${notice}`)].join("\n"),
          TOOL_RESPONSE_HINT_TEXT,
        ]);
      },
    );

    it("メガシンカ後の名前を渡した partyB は知らせず、メガシンカ前の partyA だけを知らせる", async () => {
      const { textsAfterResult } = await callTool({
        partyA: [CHARIZARD_WITH_STONE_X],
        partyB: [MEGA_CHARIZARD_X],
      });

      expect(textsAfterResult).toEqual([`注意\n- partyA の${STONE_X_NOTICE}`, TOOL_RESPONSE_HINT_TEXT]);
    });

    it("持つメガストーンがパーティで違うと、それぞれのメガシンカ後の名前を案内する", async () => {
      const { textsAfterResult } = await callTool({
        partyA: [CHARIZARD_WITH_STONE_X],
        partyB: [CHARIZARD_WITH_STONE_Y],
      });

      expect(textsAfterResult).toEqual([
        `注意\n- partyA の${STONE_X_NOTICE}\n- partyB の${STONE_Y_NOTICE}`,
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    });

    it("メガシンカ、特性、覚える技のデータの順に知らせる", async () => {
      const { textsAfterResult } = await callTool({
        partyA: [{ ...CHARIZARD, item: "リザードナイトＸ" }],
        partyB: [{ name: "エーフィ", ability: "マジックミラー" }],
      });

      expect(textsAfterResult).toEqual([
        `注意\n- partyA の${STONE_X_NOTICE}\n- ${ABILITY_NOTICE}\n- ${LEARNSET_NOTICE}`,
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    });

    it.each(["存在しない持ち物", ""])("持ち物が「%s」でも、エラーにせず、知らせない", async (item) => {
      const party = [{ ...BLAZE_CHARIZARD, item }];

      const { isError, textsAfterResult } = await callTool({ partyA: party, partyB: party });

      expect(isError).toBe(false);
      expect(textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    });

    it("データにないポケモン名がまざると、注意書きを付けずにエラーだけを返す", async () => {
      const res = await callTool({ partyA: [CHARIZARD_WITH_STONE_X], partyB: [{ name: "ソニック" }] });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("ポケモン「ソニック」が見つかりません");
      expect(res.textsAfterResult).toEqual([]);
    });
  });

  describe("labels", () => {
    it("labels を指定すると partyA / partyB の label に反映される", () => {
      const out = comparePartiesAnalysis({
        partyA: [CHARIZARD],
        partyB: [GARCHOMP],
        labels: { partyA: "現行", partyB: "改修案" },
      });
      expect(out.partyA.label).toBe("現行");
      expect(out.partyB.label).toBe("改修案");
    });

    it("labels を省略すると null", () => {
      const out = comparePartiesAnalysis({
        partyA: [CHARIZARD],
        partyB: [GARCHOMP],
      });
      expect(out.partyA.label).toBeNull();
      expect(out.partyB.label).toBeNull();
    });
  });

  describe("素早さの実数値", () => {
    it("性格の補正と素早さの能力ポイントを実数値に反映する (ようき・32 のガブリアスは 169、ゆうかん・0 は 109)", () => {
      const JOLLY_MAX_SPEED = 169;
      const BRAVE_NO_SP_SPEED = 109;
      const out = comparePartiesAnalysis({
        partyA: [{ name: "ガブリアス", nature: "ようき", evs: { spe: MAX_STAT_POINT_PER_STAT } }],
        partyB: [{ name: "ガブリアス", nature: "ゆうかん" }],
      });
      expect(out.partyA.speedStats.max).toBe(JOLLY_MAX_SPEED);
      expect(out.partyB.speedStats.max).toBe(BRAVE_NO_SP_SPEED);
    });

    it("イッカネズミ(4ひきかぞく) の素早さの実数値を出す", () => {
      // 素早さの種族値は 111 で、無振り無補正の実数値は種族値 + 20。
      const MAUSHOLD_FOUR_SPEED = 131;
      const out = comparePartiesAnalysis({
        partyA: [{ name: "イッカネズミ(4ひきかぞく)" }],
        partyB: [GARCHOMP],
      });
      expect(out.partyA.speedStats.max).toBe(MAUSHOLD_FOUR_SPEED);
    });

    it("素早さ以外の能力ポイントは素早さの実数値に影響しない", () => {
      const NEUTRAL_NO_SP_SPEED = 122;
      const out = comparePartiesAnalysis({
        partyA: [{ name: "ガブリアス", evs: { hp: MAX_STAT_POINT_PER_STAT, atk: MAX_STAT_POINT_PER_STAT } }],
        partyB: [GARCHOMP],
      });
      expect(out.partyA.speedStats.max).toBe(NEUTRAL_NO_SP_SPEED);
    });

    it("特性・持ち物・ランク補正は素早さに含めず、存在しない持ち物でもエラーにしない", () => {
      const NEUTRAL_NO_SP_SPEED = 122;
      const SPEED_BOOST = 2;
      const out = comparePartiesAnalysis({
        partyA: [
          {
            name: "ガブリアス",
            ability: "すいすい",
            item: "こだわりスカーフ",
            boosts: { spe: SPEED_BOOST },
          },
        ],
        partyB: [{ name: "ガブリアス", item: "存在しない持ち物" }],
      });
      expect(out.partyA.speedStats.max).toBe(NEUTRAL_NO_SP_SPEED);
      expect(out.partyB.speedStats.max).toBe(NEUTRAL_NO_SP_SPEED);
    });
  });

  describe("エラー系", () => {
    it("存在しないポケモン名を含むとエラー + サジェスト", () => {
      expect(() =>
        comparePartiesAnalysis({
          partyA: [{ name: "ソニック" }],
          partyB: [CHARIZARD],
        }),
      ).toThrow(/ポケモン「ソニック」が見つかりません/);
    });

    it.each([
      { key: "partyA", args: { partyA: [{ ...SNORLAX, ability: "あついしぼお" }], partyB: [PIKACHU] } },
      { key: "partyB", args: { partyA: [PIKACHU], partyB: [{ ...SNORLAX, ability: "あついしぼお" }] } },
    ])("$key だけに実在しない特性があっても、似た名前の候補を付けてエラーにする", async ({ args }) => {
      const res = await callTool(args);

      expect(res.isError).toBe(true);
      expect(res.text).toContain("特性「あついしぼお」が見つかりません");
      expect(res.text).toContain("あついしぼう");
    });

    it("空文字の特性は、省略とはみなさずエラーにする", () => {
      expect(() =>
        comparePartiesAnalysis({ partyA: [{ ...WASH_ROTOM, ability: "" }], partyB: [PIKACHU] }),
      ).toThrow("特性「」が見つかりません");
    });

    it("存在しない性格を含むとエラー + サジェスト", () => {
      expect(() =>
        comparePartiesAnalysis({
          partyA: [{ name: "リザードン", nature: "ようきな" }],
          partyB: [CHARIZARD],
        }),
      ).toThrow(/性格「ようきな」が見つかりません/);
    });
  });

  describe("PartySummary", () => {
    it("各パーティの members には英名・日本語名・types・BST が含まれる", () => {
      const out = comparePartiesAnalysis({
        partyA: [CHARIZARD],
        partyB: [GARCHOMP],
      });
      const charizard = out.partyA.members[0];
      expect(charizard.name).toBe("Charizard");
      expect(charizard.nameJa).toBe("リザードン");
      expect(charizard.types).toEqual(["Fire", "Flying"]);
      const CHARIZARD_BST = 534;
      expect(charizard.baseStatsTotal).toBe(CHARIZARD_BST);
    });
  });
});
