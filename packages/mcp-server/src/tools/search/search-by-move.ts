import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import { nameInputSchema } from "@ai-rotom/shared";
import type { MoveCategory } from "../../data-store.js";
import { championsPokemon, getMoveEntry } from "../../data-store.js";
import { resolveMoveId } from "../../name-resolvers.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

const TOOL_NAME = "search_pokemon_by_move";
const TOOL_DESCRIPTION =
  "特定の技を覚えるポケモンを逆引き検索する。ステルスロックなど特定の技を覚えさせたい場合の候補ポケモン探しに使用する。ポケモンチャンピオンズ対応。";

const inputSchema = toolInput({
  moveName: nameInputSchema.describe("技名（日本語 or 英語）"),
});

export interface MoveSearchResultMove {
  id: string;
  name: string;
  nameJa: string;
  type: string;
  category: MoveCategory;
}

export interface MoveSearchResultPokemon {
  id: string;
  name: string;
  nameJa: string;
  types: string[];
  abilities: string[];
}

export interface SearchPokemonByMoveOutput {
  move: MoveSearchResultMove;
  pokemon: MoveSearchResultPokemon[];
}

export function registerSearchByMoveTool(server: McpServer): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      const moveEntry = getMoveEntry(resolveMoveId(args.moveName));

      const matchedPokemon: MoveSearchResultPokemon[] = [];
      for (const entry of championsPokemon) {
        if (getLearnset(entry.id)?.includes(moveEntry.id) !== true) {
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

      const output: SearchPokemonByMoveOutput = {
        move: {
          id: moveEntry.id,
          name: moveEntry.name,
          nameJa: moveEntry.nameJa,
          type: moveEntry.type,
          category: moveEntry.category,
        },
        pokemon: matchedPokemon,
      };

      return withHint({ type: "text" as const, text: JSON.stringify(output) });
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
