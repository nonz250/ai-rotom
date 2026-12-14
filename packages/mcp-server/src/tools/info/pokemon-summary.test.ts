import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { calculateStatValue, type StatId } from "@ai-rotom/shared";
import { championsPokemon, championsTypes, toDataId } from "../../data-store";
import {
  buildLearnableMovesProfile,
  registerPokemonSummaryTool,
  type PokemonSummaryOutput,
} from "./pokemon-summary";

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

const STAT_IDS: readonly StatId[] = ["hp", "atk", "def", "spa", "spd", "spe"];
const NO_STAT_POINT = 0;
const QUADRUPLE = 4;
const DOUBLE = 2;
const HALF = 0.5;
const QUARTER = 0.25;

/** 新しい計算機が持たないポケモン。種族値は同じでも重さが違うので、別のフォルムに読み替えない。 */
const POKEMON_NOT_IN_CALCULATOR: ReadonlySet<string> = new Set(["Maushold-Four"]);

function captureHandler(): ToolHandler {
  let handler: ToolHandler | undefined;
  const mockServer = {
    tool: (_name: string, _description: string, _schema: unknown, h: ToolHandler) => {
      handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerPokemonSummaryTool(mockServer);
  if (handler === undefined) {
    throw new Error("get_pokemon_summary handler was not registered.");
  }
  return handler;
}

const handler = captureHandler();

async function callTool(args: unknown): Promise<{ isError: boolean; text: string }> {
  const res = await handler(args);
  return { isError: res.isError === true, text: res.content[0].text };
}

async function getSummary(name: string): Promise<PokemonSummaryOutput> {
  const res = await callTool({ name });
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

  describe("derivedStats", () => {
    it("ガブリアス (種族値 108/130/95/80/85/102) の無補正・能力ポイントなしの実数値を返す", async () => {
      // HP は floor((種族値*2+31)*50/100)+60、それ以外は +5。
      const EXPECTED = { hp: 183, atk: 150, def: 115, spa: 100, spd: 105, spe: 122 };

      const { derivedStats } = await getSummary("Garchomp");

      expect(derivedStats).toEqual(EXPECTED);
    });

    it("新しい計算機が持つ全ポケモンで、実数値が pokemon.json の種族値から出した値になる", async () => {
      // 式そのものはガブリアスのテストで仕様の値と比べるので、ここでは ai-rotom の式を使い、種族値の食い違いだけを見る。
      const mismatches: string[] = [];
      for (const pokemon of championsPokemon) {
        if (POKEMON_NOT_IN_CALCULATOR.has(pokemon.name)) continue;
        const { basic, derivedStats } = await getSummary(pokemon.name);
        expect(basic.baseStats).toEqual(pokemon.baseStats);
        for (const stat of STAT_IDS) {
          const expected = calculateStatValue(stat, pokemon.baseStats[stat], NO_STAT_POINT, null, null);
          if (derivedStats[stat] !== expected) {
            mismatches.push(`${pokemon.name} ${stat}: ${derivedStats[stat]} != ${expected}`);
          }
        }
      }
      expect(mismatches).toEqual([]);
    });
  });

  describe("learnableMoves", () => {
    const typeJaMap = new Map(championsTypes.map((t) => [t.name, t.nameJa]));

    it("エースバーンの learnableMoves に Fire の技が含まれる", () => {
      const profile = buildLearnableMovesProfile(toDataId("Cinderace"), typeJaMap);
      expect(profile.count).toBeGreaterThan(0);
      expect(profile.byType.some((t) => t.type === "Fire")).toBe(true);
    });

    it("メガシンカ後のフォルムは learnset を持たないため count が 0 のまま", () => {
      const profile = buildLearnableMovesProfile(toDataId("Starmie-Mega"), typeJaMap);
      expect(profile.count).toBe(0);
      expect(profile.byType).toHaveLength(0);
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
    it("新しい計算機が持たないポケモンは、calculate_stats と同じく未対応のエラーにする", async () => {
      for (const name of POKEMON_NOT_IN_CALCULATOR) {
        const res = await callTool({ name });

        expect(res.isError).toBe(true);
        expect(res.text).toContain("未対応");
      }
    });

    it("データにないポケモン名はエラーにする", async () => {
      const res = await callTool({ name: "ソニック" });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("ポケモン「ソニック」が見つかりません");
    });
  });
});
