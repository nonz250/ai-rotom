import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { nameInputSchema } from "@ai-rotom/shared";
import { getNatureEntry } from "../../data-store.js";
import { resolveNatureId } from "../../name-resolvers.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

const TOOL_NAME = "get_nature_info";
const TOOL_DESCRIPTION =
  "ポケモンの性格の詳細情報（上昇ステ・下降ステ）を取得する。育成方針の検討や性格選びに使用する。plus/minus が null の性格は無補正。ポケモンチャンピオンズ対応。";

const inputSchema = toolInput({
  name: nameInputSchema.describe("性格名（日本語 or 英語、例: 'ひかえめ'、'Modest'）"),
});

/**
 * get_nature_info ツールの出力形式。
 * plus: 1.1 倍される能力（atk/def/spa/spd/spe）または null（無補正性格）。
 * minus: 0.9 倍される能力または null（無補正性格）。
 */
export interface NatureInfoOutput {
  name: string;
  nameJa: string;
  plus: string | null;
  minus: string | null;
}

export function registerNatureInfoTool(server: McpServer): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      const entry = getNatureEntry(resolveNatureId(args.name));

      const output: NatureInfoOutput = {
        name: entry.name,
        nameJa: entry.nameJa,
        plus: entry.plus,
        minus: entry.minus,
      };

      return withHint({ type: "text" as const, text: JSON.stringify(output) });
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
