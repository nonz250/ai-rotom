import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { nameInputSchema } from "@ai-rotom/shared";
import type { MoveCategory } from "../../data-store.js";
import {
  championsLearnsets,
  movesById,
  pokemonById,
  toDataId,
} from "../../data-store.js";
import { resolveMoveName } from "../../name-resolvers.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";
import { UserFacingError } from "@ai-rotom/shared";

const TOOL_NAME = "search_pokemon_by_move";
const TOOL_DESCRIPTION =
  "特定の技を覚えるポケモンを逆引き検索する。ステルスロックなど特定の技を覚えさせたい場合の候補ポケモン探しに使用する。ポケモンチャンピオンズ対応。";

const inputSchema = {
  moveName: nameInputSchema.describe("技名（日本語 or 英語）"),
};

export interface MoveSearchResultMove {
  id: string;
  name: string;
  nameJa: string | null;
  type: string;
  category: MoveCategory;
}

export interface MoveSearchResultPokemon {
  id: string;
  name: string;
  nameJa: string | null;
  types: string[];
  abilities: string[];
}

export interface SearchPokemonByMoveOutput {
  move: MoveSearchResultMove;
  pokemon: MoveSearchResultPokemon[];
}

export function registerSearchByMoveTool(server: McpServer): void {
  server.tool(TOOL_NAME, TOOL_DESCRIPTION, inputSchema, async (args) => {
    try {
      const englishName = resolveMoveName(args.moveName);
      const moveId = toDataId(englishName);
      const moveEntry = movesById.get(moveId);

      if (moveEntry === undefined) {
        throw new UserFacingError(
          `技「${args.moveName}」はチャンピオンズでは使用できません。`,
        );
      }

      const matchedPokemon: MoveSearchResultPokemon[] = [];
      for (const [pokemonId, moveIds] of Object.entries(championsLearnsets)) {
        if (!moveIds.includes(moveId)) {
          continue;
        }
        const entry = pokemonById.get(pokemonId);
        if (entry === undefined) {
          // learnset には存在するが pokemon.json に無い（データ欠落）はスキップ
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
