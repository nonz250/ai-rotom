import { MAX_MOVES_PER_MEMBER } from "@ai-rotom/shared";
import { moveNameResolver } from "./name-resolvers.js";
import { POKESOL_TEXT_EXAMPLE } from "./pokesol-text-example.js";

/** 技がないことを表すデータ上の名前。技名として書いても読めないので、候補にも出さない。 */
const NO_MOVE_NAME = "(技なし)";

const MOVE_SEPARATOR = "/";

const HALF_WIDTH_ALPHANUMERIC = /[0-9A-Za-z]/g;
const FULL_WIDTH_CODE_OFFSET = "Ａ".charCodeAt(0) - "A".charCodeAt(0);

/** 解析のライブラリは、技名の数字と英字が半角だと読めない。候補を半角のまま示すと、そのとおりに直しても読めない。 */
export function toPartyTextMoveName(name: string): string {
  return name.replace(HALF_WIDTH_ALPHANUMERIC, (character) =>
    String.fromCharCode(character.charCodeAt(0) + FULL_WIDTH_CODE_OFFSET),
  );
}

const READABLE_MOVE_NAMES: ReadonlySet<string> = new Set(
  moveNameResolver
    .allJapaneseNames()
    .filter((name) => name !== NO_MOVE_NAME)
    .map(toPartyTextMoveName),
);

const MOVES_RULE = `技は、日本語名を半角の ${MOVE_SEPARATOR} で区切って 1 行に ${MAX_MOVES_PER_MEMBER} つまで書きます。技名の数字と英字は全角で、空白は半角で書きます。`;

export type UnreadPart =
  | { kind: "nature" | "stats" | "moves" | "nextPokemon"; line: string }
  | { kind: "afterMoves"; lines: string[] };

export function describeUnreadHeading(firstLine: string): string {
  return `「${firstLine}」で始まる文章から、ポケモン名、特性、能力補正の行を、例の順に読み取れません。名前は日本語名で書き、@ と : と空白は半角で書きます。テラスタイプの行があれば省きます。`;
}

export function describeUnreadPart(part: UnreadPart): string {
  switch (part.kind) {
    case "nature":
      return `「${part.line}」の性格を読めません。性格は「いじっぱり」のように名前だけを平仮名で書き、空白は半角にします。`;
    case "stats":
      return `「${part.line}」を実数値と SP の行として読めません。HP・攻撃・防御・特攻・特防・素早さの順に、6 つの実数値を半角の - で区切り、能力補正の行の次に書きます。SP は実数値の後ろに半角で (32) のように書き、SP が 0 のステータスには括弧を付けません。- と括弧の前後には空白を入れません。`;
    case "moves":
      return describeMovesLine(part.line);
    case "nextPokemon":
      return `「${part.line}」の前に空行がありません。次のポケモンの前には空行を入れます。`;
    case "afterMoves":
      return `技の行の後ろにある${part.lines.map((line) => `「${line}」`).join("")}を読めません。技は 1 行にまとめ、次のポケモンの前には空行を入れます。メモは memo に渡します。`;
  }
}

function describeMovesLine(line: string): string {
  // 全角の空白は読めない原因になるので、trim で消さずに名前の一部として示す。
  const names = line
    .split(MOVE_SEPARATOR)
    .map((name) => name.replace(/^[ \t]+|[ \t]+$/g, ""));
  const writtenNames = names.filter((name) => name !== "");

  if (writtenNames.length > MAX_MOVES_PER_MEMBER) {
    return `「${line}」に技が ${writtenNames.length} つあります。技は ${MAX_MOVES_PER_MEMBER} つまでです。`;
  }

  const problems = [...new Set(writtenNames)]
    .filter((name) => !READABLE_MOVE_NAMES.has(name))
    .map((name) => `「${name}」を技として読めません。${suggestMoves(name)}`);
  if (writtenNames.length < names.length) {
    problems.push(`区切りの ${MOVE_SEPARATOR} の前か後ろに技名がありません。`);
  }
  return `「${line}」の${problems.join("また、")}\n${MOVES_RULE}`;
}

function suggestMoves(name: string): string {
  const suggestions = moveNameResolver
    .suggestSimilar(name)
    .filter((suggestion) => suggestion !== NO_MOVE_NAME)
    .map(toPartyTextMoveName);
  return suggestions.length > 0
    ? `もしかして: ${suggestions.join(", ")}。`
    : "";
}

export function buildUnreadableTextMessage(descriptions: string[]): string {
  return [
    "読めない部分があるため、パーティを登録していません。次の部分を直し、全員分の文章を渡し直してください。",
    ...descriptions,
    `正しい書き方の例:\n${POKESOL_TEXT_EXAMPLE}`,
  ].join("\n\n");
}
