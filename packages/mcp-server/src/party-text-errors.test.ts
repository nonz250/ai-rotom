import { describe, expect, it } from "vitest";
import { describeUnreadPart, toPartyTextMoveName } from "./party-text-errors.js";

describe("describeUnreadPart", () => {
  it.each([
    { written: "10まんボルト", firstSuggestion: "１０まんボルト" },
    { written: "テクスチャー2", firstSuggestion: "テクスチャー２" },
    { written: "ドラゴンクロウ", firstSuggestion: "ドラゴンクロー" },
  ])("$written には、候補の先頭に $firstSuggestion を出す", ({ written, firstSuggestion }) => {
    const description = describeUnreadPart({ kind: "moves", line: written });

    expect(description).toContain(
      `「${written}」を技として読めません。もしかして: ${firstSuggestion}`,
    );
  });

  it.each([
    { written: "Earthquake", firstSuggestion: "じしん" },
    { written: "Thunderbol", firstSuggestion: "１０まんボルト" },
  ])("英語名 $written には、候補の先頭に日本語名の $firstSuggestion を出す", ({ written, firstSuggestion }) => {
    const description = describeUnreadPart({ kind: "moves", line: `じしん / ${written}` });

    expect(description).toContain(
      `「${written}」を技として読めません。もしかして: ${firstSuggestion}`,
    );
  });

  it("似た名前の技がなければ、候補を出さない", () => {
    const description = describeUnreadPart({
      kind: "moves",
      line: "じしん / zzzzzzzzzzzz",
    });

    expect(description).toContain("「zzzzzzzzzzzz」を技として読めません。");
    expect(description).not.toContain("もしかして");
  });

  it("読めない技名をすべて挙げ、読める技名は挙げない", () => {
    const description = describeUnreadPart({
      kind: "moves",
      line: "10まんボルト / じしん / テクスチャー2",
    });

    expect(description).toContain("「10まんボルト」を技として読めません");
    expect(description).toContain("「テクスチャー2」を技として読めません");
    expect(description).not.toContain("「じしん」を技として読めません");
  });

  it("技がないことを表すデータ上の名前を、候補に出さない", () => {
    const description = describeUnreadPart({ kind: "moves", line: "技なし" });

    expect(description).toContain("「技なし」を技として読めません");
    expect(description).not.toContain("(技なし)");
  });

  it("前後に全角の空白がある技名を、空白を残して示す", () => {
    const description = describeUnreadPart({
      kind: "moves",
      line: "じしん　/　ドラゴンクロー",
    });

    expect(description).toContain("「じしん　」を技として読めません");
    expect(description).toContain("「　ドラゴンクロー」を技として読めません");
    expect(description).toContain("空白は半角で書きます");
  });

  it.each([
    { line: "185(2) - 200(32) - 115 - 90 - 105 - 154(32)" },
    { line: "185 (2)-200 (32)-115-90-105-154 (32)" },
  ])("$line には、- と括弧の前後に空白を入れないと示す", ({ line }) => {
    expect(describeUnreadPart({ kind: "stats", line })).toContain(
      "- と括弧の前後には空白を入れません",
    );
  });

  it("技が 5 つなら、書いた数と上限だけを示す", () => {
    const line =
      "じしん / ドラゴンクロー / がんせきふうじ / ステルスロック / 10まんボルト";

    expect(describeUnreadPart({ kind: "moves", line })).toBe(
      `「${line}」に技が 5 つあります。技は 4 つまでです。`,
    );
  });

  it.each([
    { line: "じしん /" },
    { line: "/ じしん" },
    { line: "じしん / / ドラゴンクロー" },
    { line: "/" },
    { line: "じしん / ドラゴンクロー / がんせきふうじ / ステルスロック /" },
  ])("$line には、技名が抜けていると示す", ({ line }) => {
    expect(describeUnreadPart({ kind: "moves", line })).toContain(
      "技名がありません",
    );
  });
});

describe("toPartyTextMoveName", () => {
  it.each([
    ["10まんボルト", "１０まんボルト"],
    ["DDラリアット", "ＤＤラリアット"],
    ["１０まんボルト", "１０まんボルト"],
    ["じしん", "じしん"],
    ["", ""],
    ["Earthquake", "じしん"],
    ["Thunderbolt", "１０まんボルト"],
  ])("%j を、文章に書ける %j にする", (name, expected) => {
    expect(toPartyTextMoveName(name)).toBe(expected);
  });
});
