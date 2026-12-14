import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { toTypeId } from "../../calc/type-matchup";
import { championsLearnsets, championsPokemon, movesById, toDataId } from "../../data-store";
import {
  hasAttackingMoveOfType,
  registerSearchByTypeEffectivenessTool,
  type SearchByTypeEffectivenessOutput,
} from "./search-by-type-effectiveness";

const IMMUNE = 0;
const QUARTER = 0.25;
const HALF = 0.5;
const SUPER_EFFECTIVE = 2;
const DOUBLE_SUPER_EFFECTIVE = 4;

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(): ToolHandler {
  let handler: ToolHandler | undefined;
  const mockServer = {
    tool: (_name: string, _description: string, _schema: unknown, h: ToolHandler) => {
      handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerSearchByTypeEffectivenessTool(mockServer);
  if (handler === undefined) {
    throw new Error("search_pokemon_by_type_effectiveness handler was not registered.");
  }
  return handler;
}

async function search(args: Record<string, string>): Promise<SearchByTypeEffectivenessOutput> {
  const res = await captureHandler()(args);
  if (res.isError === true) {
    throw new Error(res.content[0].text);
  }
  return JSON.parse(res.content[0].text);
}

async function matchedEffectivenessOf(
  args: Record<string, string>,
  name: string,
): Promise<number | undefined> {
  const { pokemon } = await search(args);
  return pokemon.find((p) => p.name === name)?.matchedEffectiveness;
}

async function namesOf(args: Record<string, string>): Promise<string[]> {
  const { pokemon } = await search(args);
  return pokemon.map((p) => p.name);
}

describe("search_pokemon_by_type_effectiveness", () => {
  describe("resistsType (0.5 倍以下で受ける)", () => {
    it.each([
      ["Charizard", HALF],
      ["Blastoise", HALF],
      ["Ninetales", HALF],
      ["Charizard-Mega-X", QUARTER],
    ])("ほのおを %s は %s 倍で受けるので含める", async (name, expected) => {
      expect(await matchedEffectivenessOf({ resistsType: "ほのお" }, name)).toBe(expected);
    });

    it("じめんを無効にするリザードンも半減以下として含める", async () => {
      expect(await matchedEffectivenessOf({ resistsType: "じめん" }, "Charizard")).toBe(IMMUNE);
    });

    it("ほのおを 2 倍で受けるフシギバナは含めない", async () => {
      expect(await namesOf({ resistsType: "ほのお" })).not.toContain("Venusaur");
    });

    it.each(["Snorlax", "Heatran"])("ほのおを等倍で受ける %s は含めない", async (name) => {
      expect(await namesOf({ resistsType: "ほのお" })).not.toContain(name);
    });
  });

  describe("immuneToType (0 倍)", () => {
    it.each([
      ["でんき", "Garchomp"],
      ["じめん", "Charizard"],
      ["ノーマル", "Gengar"],
      ["ドラゴン", "Clefable"],
      ["どく", "Corviknight"],
    ])("%s を %s は無効にするので 0 倍で含める", async (type, name) => {
      expect(await matchedEffectivenessOf({ immuneToType: type }, name)).toBe(IMMUNE);
    });

    it("でんきを半減するだけのピカチュウは含めない", async () => {
      expect(await matchedEffectivenessOf({ resistsType: "でんき" }, "Pikachu")).toBe(HALF);
      expect(await namesOf({ immuneToType: "でんき" })).not.toContain("Pikachu");
    });
  });

  describe("weakToType (2 倍以上で受ける)", () => {
    it.each([
      ["Garchomp", DOUBLE_SUPER_EFFECTIVE],
      ["Venusaur", SUPER_EFFECTIVE],
    ])("こおりを %s は %s 倍で受けるので含める", async (name, expected) => {
      expect(await matchedEffectivenessOf({ weakToType: "こおり" }, name)).toBe(expected);
    });

    it("こおりがほのおで半減、ひこうで 2 倍になり等倍のリザードンは含めない", async () => {
      expect(await namesOf({ weakToType: "こおり" })).not.toContain("Charizard");
    });
  });

  describe("複合条件 (AND)", () => {
    it("ほのお半減かつじめん弱点のポケモンに絞り、倍率は resistsType のものを返す", async () => {
      const { pokemon } = await search({ resistsType: "ほのお", weakToType: "じめん" });
      const arcanine = pokemon.find((p) => p.name === "Arcanine");
      expect(arcanine?.matchedEffectiveness).toBe(HALF);
      expect(pokemon.map((p) => p.name)).not.toContain("Garchomp");
    });

    it("ほのお半減かつみず攻撃技持ちにカメックスが入る", async () => {
      expect(await namesOf({ resistsType: "ほのお", hasAttackingType: "みず" })).toContain(
        "Blastoise",
      );
    });
  });

  describe("データ", () => {
    it("pokemon.json のポケモンのタイプはすべて新しい計算機が持っている", () => {
      for (const entry of championsPokemon) {
        for (const type of entry.types) {
          expect(() => toTypeId(type)).not.toThrow();
        }
      }
    });
  });

  describe("名前の解決と結果の形", () => {
    it("英語名と日本語名で同じ結果を返し、条件は英語名で返す", async () => {
      const ja = await search({ resistsType: "ほのお" });
      const en = await search({ resistsType: "fire" });
      expect(en.pokemon).toEqual(ja.pokemon);
      expect(ja.conditions).toEqual({
        resistsType: "Fire",
        immuneToType: null,
        weakToType: null,
        hasAttackingType: null,
      });
    });

    it("結果は英語名の昇順に並ぶ", async () => {
      const names = await namesOf({ immuneToType: "でんき" });
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    });

    it("hasAttackingType だけのときは matchedEffectiveness を付けない", async () => {
      const { pokemon } = await search({ hasAttackingType: "ドラゴン" });
      const garchomp = pokemon.find((p) => p.name === "Garchomp");
      expect(garchomp).toBeDefined();
      expect(garchomp).not.toHaveProperty("matchedEffectiveness");
    });

    it("条件がないときはエラーにする", async () => {
      await expect(search({})).rejects.toThrow("少なくとも 1 つの条件");
    });

    it("知らないタイプ名はエラーにする", async () => {
      await expect(search({ resistsType: "ステラ" })).rejects.toThrow(
        "タイプ「ステラ」が見つかりません。",
      );
    });
  });

  describe("hasAttackingType (指定タイプの攻撃技を覚える)", () => {
    it("みずの技が変化技のあまごいだけのアブソルは含めず、みずの攻撃技を覚えるカメックスは含める", async () => {
      const rainDance = movesById.get("raindance");
      expect(rainDance?.category).toBe("Status");
      expect(rainDance?.type).toBe("Water");
      expect(championsLearnsets[toDataId("Absol")]).toContain("raindance");

      const names = await namesOf({ hasAttackingType: "みず" });
      expect(names).not.toContain("Absol");
      expect(names).toContain("Blastoise");
    });
  });

  describe("hasAttackingMoveOfType", () => {
    it.each([
      ["Garchomp", "Dragon"],
      ["Weavile", "Ice"],
      ["Cinderace", "Fire"],
    ])("%s は %s の攻撃技を覚える", (name, type) => {
      expect(hasAttackingMoveOfType(toDataId(name), type)).toBe(true);
    });

    it("メガシンカ後のフォルムは learnset を持たないため false になる", () => {
      expect(hasAttackingMoveOfType(toDataId("Starmie-Mega"), "Water")).toBe(false);
    });
  });
});
