import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  abilitiesById,
  championsPokemon,
  toDataId,
} from "../../data-store";
import { abilityNameResolver } from "../../name-resolvers";
import {
  registerSearchByAbilityTool,
  type SearchPokemonByAbilityOutput,
} from "./search-by-ability";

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
  registerSearchByAbilityTool(mockServer);
  if (handler === undefined) {
    throw new Error("search_pokemon_by_ability handler was not registered.");
  }
  return handler;
}

async function searchByAbility(abilityName: string): Promise<SearchPokemonByAbilityOutput> {
  const res = await captureHandler()({ abilityName });
  if (res.isError === true) {
    throw new Error(res.content[0].text);
  }
  return JSON.parse(res.content[0].text);
}

describe("search_pokemon_by_ability の結果", () => {
  it("特性は id・英語名・日本語名だけを返す", async () => {
    expect((await searchByAbility("いかく")).ability).toEqual({
      id: "intimidate",
      name: "Intimidate",
      nameJa: "いかく",
    });
  });

  it("日本語名と英語名のどちらで検索しても同じ結果を返す", async () => {
    expect(await searchByAbility("Intimidate")).toEqual(await searchByAbility("いかく"));
  });

  it("特性を持つポケモンを英語名の昇順に返す", async () => {
    const { pokemon } = await searchByAbility("いかく");
    const names = pokemon.map((p) => p.name);

    expect(names).toEqual(expect.arrayContaining(["Arbok", "Arcanine", "Incineroar"]));
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("知らない特性はエラーにする", async () => {
    const res = await captureHandler()({ abilityName: "スーパーパワー特性" });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("特性「スーパーパワー特性」が見つかりません");
  });
});

describe("search_pokemon_by_ability logic", () => {
  describe("正常系", () => {
    it("英語名でも検索できる", () => {
      expect(abilityNameResolver.hasEnglishName("Blaze")).toBe(true);

      const entry = abilitiesById.get(toDataId("Blaze"));
      expect(entry).toBeDefined();

      const matched = championsPokemon.filter((p) =>
        p.abilities.includes(entry!.name),
      );
      // Blaze はほのおの御三家の通常特性
      expect(matched.length).toBeGreaterThan(0);
      const names = matched.map((p) => p.name);
      expect(names).toContain("Charizard");
    });

    it("hugepower(ちからもち)等のレアな特性も引ける", () => {
      const entry = abilitiesById.get(toDataId("Huge Power"));
      expect(entry).toBeDefined();

      const matched = championsPokemon.filter((p) =>
        p.abilities.includes(entry!.name),
      );
      expect(matched.length).toBeGreaterThan(0);
    });
  });
});
