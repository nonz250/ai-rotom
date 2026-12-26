import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { nameInputSchema } from "@ai-rotom/shared";
import { getMoveEntry, type MoveCategory, type MoveEntry } from "../../data-store.js";
import { resolveMoveId } from "../../name-resolvers.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

const TOOL_NAME = "get_move_info";
const TOOL_DESCRIPTION =
  "ポケモンの技の詳細情報（タイプ・分類・威力・命中率・優先度・対象の範囲・性質）を取得する。対戦で使う技の仕様を確認したいときに使用する。"
  + "攻撃技の basePower が 0 のときは、威力が条件で決まる技、固定ダメージの技、受けたダメージや HP でダメージが決まる技、一撃必殺の技のどれかで、ダメージが無いという意味ではない。0 でなくても、しおふきやアシストパワーのように条件で威力が変わる技があり、変わるかどうかは返さない。"
  + "連続技の basePower は 1 発分の威力で、トリプルアクセルのように 1 発ごとに威力が上がる技では 1 発目の威力になる。連続技かどうかと攻撃の回数は返さない。"
  + "range は、相手全員に当たる技なら all-foes、相手全員と味方に当たる技なら all-adjacent、ほろびのうたのように使ったポケモンを含む場の全員にかかる技なら all-pokemon、それ以外の技なら null になる。null の変化技が誰にかかるかは返さないので、null でも、場の全員にはかからないとは判断できない。"
  + "flags は、接触・音・弾・かみつき・波動・パンチ・切る技と、反動・外したときの自傷・使うと自分が倒れる技だけを表す。まもるで防げるかや、粉・風・踊り・回復の技かどうかは返さない。"
  + "ポケモンチャンピオンズ対応。";

const inputSchema = toolInput({
  name: nameInputSchema.describe("技名（日本語 or 英語）"),
});

/**
 * get_move_info ツールの出力形式。
 * basePower は変化技の場合 null を返す（0 は true の威力 0 と混同されるため）。
 * accuracy は必中技の場合 true、通常は数値。
 */
export interface MoveInfoOutput {
  name: string;
  nameJa: string;
  type: MoveEntry["type"];
  category: MoveCategory;
  basePower: number | null;
  accuracy: number | true;
  priority: number;
  range: MoveEntry["range"];
  flags: MoveEntry["flags"];
}

/**
 * 変化技（Status）の威力は 0 だが、ユーザー側では null の方が意図が明確なので変換する。
 */
function normalizeBasePower(category: MoveCategory, basePower: number): number | null {
  if (category === "Status") {
    return null;
  }
  return basePower;
}

export function registerMoveInfoTool(server: McpServer): void {
  server.registerTool(TOOL_NAME, { description: TOOL_DESCRIPTION, inputSchema }, async (args) => {
    try {
      const entry = getMoveEntry(resolveMoveId(args.name));

      const output: MoveInfoOutput = {
        name: entry.name,
        nameJa: entry.nameJa,
        type: entry.type,
        category: entry.category,
        basePower: normalizeBasePower(entry.category, entry.basePower),
        accuracy: entry.accuracy,
        priority: entry.priority,
        range: entry.range,
        flags: entry.flags,
      };

      return withHint({ type: "text" as const, text: JSON.stringify(output) });
    } catch (error: unknown) {
      return toErrorResponse(error);
    }
  });
}
