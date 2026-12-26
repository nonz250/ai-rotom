import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { nameInputSchema } from "@ai-rotom/shared";
import {
  championsPokemon,
  getAbilityEntry,
} from "../../data-store.js";
import { resolveAbilityId } from "../../name-resolvers.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

const TOOL_NAME = "search_pokemon_by_ability";
const TOOL_DESCRIPTION =
  "特定の特性を持つポケモンを逆引き検索する。いかく・もうか等の特性を持つポケモンを絞り込みたい場合に使用する。ポケモンチャンピオンズ対応。";

const inputSchema = toolInput({
  abilityName: nameInputSchema.describe("特性名（日本語 or 英語）"),
});

export interface AbilitySearchResultAbility {
  id: string;
  name: string;
  nameJa: string;
}

export interface AbilitySearchResultPokemon {
  id: string;
  name: string;
  nameJa: string;
  types: string[];
  abilities: string[];
}

export interface SearchPokemonByAbilityOutput {
  ability: AbilitySearchResultAbility;
  pokemon: AbilitySearchResultPokemon[];
}

export function registerSearchByAbilityTool(server: McpServer): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      const abilityEntry = getAbilityEntry(resolveAbilityId(args.abilityName));

      const matchedPokemon: AbilitySearchResultPokemon[] = [];
      for (const entry of championsPokemon) {
        if (!entry.abilities.includes(abilityEntry.name)) {
          continue;
        }
        matchedPokemon.push({
          id: entry.id,
          name: entry.name,
          nameJa: entry.nameJa,
          types: [...entry.types],
          abilities: [...entry.abilities],
        });
      }

      // name 昇順ソート
      matchedPokemon.sort((a, b) => a.name.localeCompare(b.name));

      const output: SearchPokemonByAbilityOutput = {
        ability: {
          id: abilityEntry.id,
          name: abilityEntry.name,
          nameJa: abilityEntry.nameJa,
        },
        pokemon: matchedPokemon,
      };

      return withHint({ type: "text" as const, text: JSON.stringify(output) });
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
