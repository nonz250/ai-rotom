import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import { nameInputSchema } from "@ai-rotom/shared";
import { getMoveEntry, getPokemonEntry } from "../../data-store.js";
import { resolvePokemonId } from "../../name-resolvers.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";
import { UserFacingError } from "@ai-rotom/shared";

const TOOL_NAME = "get_learnset";
const TOOL_DESCRIPTION =
  "ポケモンチャンピオンズで特定のポケモンが覚える技の一覧を取得する。"
  + "「○○は何を覚える？」のようにポケモン名と覚える技が話題に出たら、知識ベースで即答せず、まずこのツールを呼んでデータを引くこと"
  + "（チャンピオンズ固有の技プール変更=没収技等が反映される）。"
  + "パーティ構築や技構成の検討に使用する。";

const inputSchema = toolInput({
  name: nameInputSchema.describe("ポケモン名（日本語 or 英語）"),
});

/**
 * get_learnset ツールの出力形式。
 * moves は英語名と日本語名のペアで返す。
 */
export interface LearnsetOutput {
  pokemon: string;
  pokemonJa: string;
  moves: LearnsetMoveEntry[];
}

export interface LearnsetMoveEntry {
  en: string;
  ja: string;
}

export function registerLearnsetTool(server: McpServer): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      const { id, name, nameJa } = getPokemonEntry(resolvePokemonId(args.name));
      const moveIds = getLearnset(id);

      if (moveIds === undefined) {
        throw new UserFacingError(
          `ポケモン「${nameJa}」の覚える技のデータがありません。技を覚えないという意味ではありません。`,
        );
      }

      const output: LearnsetOutput = {
        pokemon: name,
        pokemonJa: nameJa,
        moves: moveIds.map(getMoveEntry).map((move) => ({ en: move.name, ja: move.nameJa })),
      };

      return withHint({ type: "text" as const, text: JSON.stringify(output) });
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
