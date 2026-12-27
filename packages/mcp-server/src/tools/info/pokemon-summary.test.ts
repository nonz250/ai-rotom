import { describe, it, expect, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  calculateDefensiveTypeMultiplier,
  getPokemonAbilities,
} from "@nonz250/pokemon-damage-calculator";
import { roundMultiplier } from "../../calc/defensive-matchups";
import { championsPokemon, championsTypes, getAbilityEntry } from "../../data-store";
import { TOOL_RESPONSE_HINT_TEXT } from "../../tool-response-hint";
import { registerPokemonSummaryTool, type PokemonSummaryOutput } from "./pokemon-summary";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const { hideLearnsets } = await import("../../learnset.fixture");
  return hideLearnsets(await importOriginal(), ["Espeon"]);
});

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

const QUADRUPLE = 4;
const DOUBLE = 2;
const HALF = 0.5;
const QUARTER = 0.25;
const NEUTRAL = 1;
const IMMUNE = 0;
/** フェアリーオーラの補正 5448 / 4096 を小数第 3 位までに丸めた値 */
const ROUNDED_FAIRY_AURA_MODIFIER = 1.33;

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
  registerPokemonSummaryTool(mockServer);
  if (handler === undefined) {
    throw new Error("get_pokemon_summary handler was not registered.");
  }
  return { handler, description };
}

const { handler, description } = captureTool();

async function callTool(
  args: unknown,
): Promise<{ isError: boolean; text: string; textsAfterResult: string[] }> {
  const res = await handler(args);
  const [text, ...textsAfterResult] = res.content.map((content) => content.text);
  return { isError: res.isError === true, text, textsAfterResult };
}

async function getSummary(name: string, ability?: string): Promise<PokemonSummaryOutput> {
  const res = await callTool({ name, ability });
  if (res.isError) {
    throw new Error(res.text);
  }
  return JSON.parse(res.text);
}

describe("get_pokemon_summary", () => {
  describe("basic", () => {
    it("日本語名で引いたガブリアスの基本情報を、日本語のタイプ名・特性名と種族値合計つきで返す", async () => {
      const GARCHOMP_BST = 600;

      const { basic } = await getSummary("ガブリアス");

      expect(basic).toMatchObject({
        name: "Garchomp",
        nameJa: "ガブリアス",
        types: ["Dragon", "Ground"],
        typesJa: ["ドラゴン", "じめん"],
        abilities: ["Sand Veil", "Rough Skin"],
        abilitiesJa: ["すながくれ", "さめはだ"],
        bst: GARCHOMP_BST,
      });
    });
  });

  describe("defenses", () => {
    it("ガブリアス (ドラゴン/じめん) は、こおり 4 倍とドラゴン・フェアリー 2 倍が弱点で、ほのお・どく・いわを半減し、でんきが無効", async () => {
      const { defenses } = await getSummary("Garchomp");

      expect(defenses.weaknesses.map((d) => [d.type, d.multiplier])).toEqual([
        ["Ice", QUADRUPLE],
        ["Dragon", DOUBLE],
        ["Fairy", DOUBLE],
      ]);
      expect(defenses.resistances.map((d) => [d.type, d.multiplier])).toEqual([
        ["Fire", HALF],
        ["Poison", HALF],
        ["Rock", HALF],
      ]);
      expect(defenses.immunities.map((d) => d.type)).toEqual(["Electric"]);
    });

    it("ゲンガー (ゴースト/どく) は、むし・どくを 1/4 にし、ノーマル・かくとうが無効", async () => {
      const { defenses } = await getSummary("ゲンガー");

      expect(defenses.weaknesses.map((d) => [d.type, d.multiplier])).toEqual([
        ["Dark", DOUBLE],
        ["Ghost", DOUBLE],
        ["Ground", DOUBLE],
        ["Psychic", DOUBLE],
      ]);
      expect(defenses.resistances.map((d) => [d.type, d.multiplier])).toEqual([
        ["Bug", QUARTER],
        ["Poison", QUARTER],
        ["Fairy", HALF],
        ["Grass", HALF],
      ]);
      expect(defenses.immunities.map((d) => [d.type, d.nameJa])).toEqual([
        ["Fighting", "かくとう"],
        ["Normal", "ノーマル"],
      ]);
    });
  });

  describe("defenses への特性の反映", () => {
    it("フェアリーオーラのメガフラエッテは、フェアリーの倍率を小数第 3 位までに丸めて返す", async () => {
      const { defenses } = await getSummary("メガフラエッテ(えいえんのはな)");

      expect(defenses.weaknesses.find(({ type }) => type === "Fairy")?.multiplier).toBe(
        ROUNDED_FAIRY_AURA_MODIFIER,
      );
    });

    it("特性を省いたウォッシュロトムは、1 つしかないふゆうで判定し、注意書きを付けない", async () => {
      const { text, textsAfterResult } = await callTool({ name: "ウォッシュロトム" });
      const { defenses } = JSON.parse(text) as PokemonSummaryOutput;

      expect(defenses.ability).toEqual({ name: "Levitate", nameJa: "ふゆう" });
      expect(defenses.immunities).toEqual([{ type: "Ground", nameJa: "じめん" }]);
      expect(defenses.weaknesses).toEqual([{ type: "Grass", nameJa: "くさ", multiplier: DOUBLE }]);
      expect(textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    });

    it("特性を省いたカビゴンは、タイプ相性だけで判定し、補正を入れていないことを知らせる", async () => {
      const { text, textsAfterResult } = await callTool({ name: "カビゴン" });
      const { defenses } = JSON.parse(text) as PokemonSummaryOutput;

      expect(defenses).toEqual({
        ability: null,
        weaknesses: [{ type: "Fighting", nameJa: "かくとう", multiplier: DOUBLE }],
        resistances: [],
        immunities: [{ type: "Ghost", nameJa: "ゴースト" }],
      });
      expect(textsAfterResult).toEqual([
        "注意\n- カビゴンは特性が 2 つ以上あり、指定がないため、弱点と耐性に特性の補正を入れていません。ability を指定すると反映します。",
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    });

    it("あついしぼうを指定したカビゴンは、ほのおとこおりが半減になり、ほかの項目は変わらない", async () => {
      const { defenses, ...others } = await getSummary("カビゴン", "あついしぼう");
      const { defenses: _withoutAbility, ...othersWithoutAbility } = await getSummary("カビゴン");

      expect(defenses.ability).toEqual({ name: "Thick Fat", nameJa: "あついしぼう" });
      expect(defenses.resistances).toEqual([
        { type: "Fire", nameJa: "ほのお", multiplier: HALF },
        { type: "Ice", nameJa: "こおり", multiplier: HALF },
      ]);
      expect(others).toEqual(othersWithoutAbility);
    });

    it("使えるすべてのポケモンについて、持っている特性を渡したときの倍率が、計算機の倍率を丸めた値と一致する", async () => {
      const cases = championsPokemon.flatMap(({ id, name }) =>
        (getPokemonAbilities(id) ?? []).map((abilityId) => ({ id, name, abilityId })),
      );
      expect(cases.length).toBeGreaterThan(championsPokemon.length);

      for (const { id, name, abilityId } of cases) {
        const ability = getAbilityEntry(abilityId).name;
        const { defenses } = await getSummary(name, ability);
        const actual = new Map([
          ...[...defenses.weaknesses, ...defenses.resistances].map(
            ({ type, multiplier }) => [type, multiplier] as const,
          ),
          ...defenses.immunities.map(({ type }) => [type, IMMUNE] as const),
        ]);
        const label = `${name} / ${ability}`;

        expect(defenses.ability?.name, label).toBe(ability);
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

    it("説明に、特性を省いたときの扱いと、倍率に含めない効果を書く", () => {
      expect(description).toContain("特性が 1 つしかないポケモンはその特性で判定する");
      expect(description).toContain("defenses.ability を null にして注意書きで知らせる");
      expect(description).toContain("持ち物・天候・フィールド・攻撃側の特性");
      expect(description).toContain("マルチスケイル");
      expect(description).toContain("ability の指定は defenses だけに反映し");
    });
  });

  describe("derivedStats", () => {
    it("ガブリアス (種族値 108/130/95/80/85/102) の無補正・能力ポイントなしの実数値を返す", async () => {
      const EXPECTED = { hp: 183, atk: 150, def: 115, spa: 100, spd: 105, spe: 122 };

      const { derivedStats } = await getSummary("Garchomp");

      expect(derivedStats).toEqual(EXPECTED);
    });
  });

  describe("learnableMoves", () => {
    it("メガシンカ後の姿も、元のポケモンと同じ集計を返す", async () => {
      const { learnableMoves } = await getSummary("メガガブリアス");

      expect(learnableMoves.count).toBeGreaterThan(0);
      expect(learnableMoves).toEqual((await getSummary("ガブリアス")).learnableMoves);
    });

    it("覚える技のデータが無いポケモンは 0 件になる", async () => {
      const { learnableMoves } = await getSummary("エーフィ");

      expect(learnableMoves).toEqual({
        count: 0,
        byType: [],
        byCategory: { physical: 0, special: 0, status: 0 },
      });
    });

    it("ガブリアスの攻撃技をタイプ別に数え、ドラゴン技とじめん技を含み、変化技はタイプ別に数えない", async () => {
      const { learnableMoves } = await getSummary("Garchomp");
      const { physical, special, status } = learnableMoves.byCategory;
      const byTypeTotal = learnableMoves.byType.reduce((sum, t) => sum + t.count, 0);

      expect(learnableMoves.byType.map((t) => t.type)).toEqual(
        expect.arrayContaining(["Dragon", "Ground"]),
      );
      expect(status).toBeGreaterThan(0);
      expect(byTypeTotal).toBe(physical + special);
    });
  });

  describe("エラー", () => {
    it.each([
      { ability: "あついしぼお", expected: /特性「あついしぼお」が見つかりません。.*あついしぼう/ },
      { ability: "", expected: /特性「」が見つかりません/ },
    ])("特性「$ability」は無視せずエラーにする", async ({ ability, expected }) => {
      const res = await callTool({ name: "カビゴン", ability });

      expect(res.isError).toBe(true);
      expect(res.text).toMatch(expected);
    });

    it("データにないポケモン名はエラーにする", async () => {
      const res = await callTool({ name: "ソニック" });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("ポケモン「ソニック」が見つかりません");
    });
  });
});
