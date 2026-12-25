import { describe, expect, it } from "vitest";
import { MAX_PARTY_MEMBERS, UserFacingError } from "@ai-rotom/shared";
import { explicitMovesFor, resolveMovesMap } from "./specified-moves";

const FULL_PARTY = ["ガブリアス", "リザードン", "サーフゴー", "ハッサム", "ギャラドス", "カイリュー"];

function partyOf(...names: string[]) {
  return names.map((name) => ({ name }));
}

describe("resolveMovesMap", () => {
  it.each(["ガブリアス", "Garchomp"])("%s をキーにした技を、ポケモンの ID で引ける", (name) => {
    expect(resolveMovesMap({ [name]: ["じしん"] }, partyOf("ガブリアス")).get("Garchomp")).toEqual(["じしん"]);
  });

  it("技の指定を省略すると、どのポケモンの技も持たない", () => {
    expect(resolveMovesMap(undefined, partyOf("ガブリアス")).size).toBe(0);
  });

  it("存在しない技は、似た名前の候補を付けてエラーにする", () => {
    expect(() => resolveMovesMap({ ガブリアス: ["じしそ"] }, partyOf("ガブリアス"))).toThrow(
      /技「じしそ」が見つかりません。 もしかして: .*じしん/,
    );
  });

  it("存在しないポケモンは、渡した呼び名を付けてエラーにする", () => {
    expect(() =>
      resolveMovesMap({ ソニック: ["じしん"] }, partyOf("ガブリアス"), "moves に指定したポケモン"),
    ).toThrow("moves に指定したポケモン「ソニック」が見つかりません。");
  });

  it("呼び名を省略すると、存在しないポケモンはポケモンとだけ書いてエラーにする", () => {
    expect(() => resolveMovesMap({ ソニック: ["じしん"] }, partyOf("ガブリアス"))).toThrow(
      /^ポケモン「ソニック」が見つかりません。/,
    );
  });

  it("パーティにいないポケモンをすべて書いた順に挙げ、パーティにいるポケモンを渡した順に示してエラーにする", () => {
    expect(() =>
      resolveMovesMap(
        { カビゴン: ["のしかかり"], ミミッキュ: ["かげうち"] },
        partyOf("ガブリアス", "ギルガルド(シールドフォルム)"),
      ),
    ).toThrow(
      new UserFacingError(
        "moves に指定したポケモン「カビゴン」「ミミッキュ」は myParty にいません。"
          + "moves のキーには myParty にいるポケモンの名前を指定してください。"
          + "myParty にいるポケモン: ガブリアス, ギルガルド(シールドフォルム)",
      ),
    );
  });

  it.each<{ label: string; moves: Record<string, string[]>; party: string[]; absent: string }>([
    {
      label: "パーティにいるポケモンが混ざっていても、いないポケモンだけ",
      moves: { ガブリアス: ["じしん"], カビゴン: ["のしかかり"] },
      party: ["ガブリアス"],
      absent: "「カビゴン」",
    },
    {
      label: "技が空の配列でも、パーティにいないポケモン",
      moves: { カビゴン: [] },
      party: ["ガブリアス"],
      absent: "「カビゴン」",
    },
    {
      label: "フォルムが違うポケモン",
      moves: { "ギルガルド(ブレードフォルム)": ["せいなるつるぎ"] },
      party: ["ギルガルド(シールドフォルム)"],
      absent: "「ギルガルド(ブレードフォルム)」",
    },
    {
      label: "メガシンカ後のポケモンがパーティにいるときの、メガシンカ前のポケモン",
      moves: { リザードン: ["かえんほうしゃ"] },
      party: ["メガリザードンY"],
      absent: "「リザードン」",
    },
    {
      label: "同じポケモンを 2 通りの名前で書いたら、両方の名前",
      moves: { カビゴン: ["のしかかり"], Snorlax: ["じしん"] },
      party: ["ガブリアス"],
      absent: "「カビゴン」「Snorlax」",
    },
    {
      label: "上限の数のキーのうち 1 つだけがいなければ、そのポケモンだけ",
      moves: Object.fromEntries([...FULL_PARTY.slice(1), "カビゴン"].map((name) => [name, []])),
      party: FULL_PARTY,
      absent: "「カビゴン」",
    },
  ])("$labelをエラーに挙げる", ({ moves, party, absent }) => {
    expect(() => resolveMovesMap(moves, partyOf(...party))).toThrow(
      `moves に指定したポケモン${absent}は myParty にいません。`,
    );
  });

  it("上限の数のキーがすべてパーティにいれば、全員の技を引ける", () => {
    const moves = Object.fromEntries(FULL_PARTY.map((name) => [name, ["まもる"]]));

    expect(FULL_PARTY).toHaveLength(MAX_PARTY_MEMBERS);
    expect(resolveMovesMap(moves, partyOf(...FULL_PARTY)).size).toBe(MAX_PARTY_MEMBERS);
  });

  it("同じ名前のポケモンが 2 匹いても、パーティの一覧には 1 回だけ示す", () => {
    expect(() =>
      resolveMovesMap({ カビゴン: ["のしかかり"] }, partyOf("ガブリアス", "ガブリアス")),
    ).toThrow(/myParty にいるポケモン: ガブリアス$/);
  });

  it("フォルムを省いた名前は、パーティにいないとは書かず、フォルムの候補を示してエラーにする", () => {
    expect(() =>
      resolveMovesMap({ ギルガルド: ["せいなるつるぎ"] }, partyOf("ギルガルド(シールドフォルム)")),
    ).toThrow(/ポケモン「ギルガルド」はフォルムを省いた名前です。.*ギルガルド\(シールドフォルム\)/);
  });

  it("存在しないポケモンとパーティにいないポケモンの両方があれば、存在しないポケモンを先にエラーにする", () => {
    expect(() =>
      resolveMovesMap({ カビゴン: ["のしかかり"], ソニック: ["じしん"] }, partyOf("ガブリアス")),
    ).toThrow("ポケモン「ソニック」が見つかりません。");
  });
});

describe("explicitMovesFor", () => {
  it("指定した技を返す", () => {
    expect(explicitMovesFor("Garchomp", new Map([["Garchomp", ["じしん"]]]))).toEqual(["じしん"]);
  });

  it("空の一覧は、技を指定していないものとして扱う", () => {
    expect(explicitMovesFor("Garchomp", new Map([["Garchomp", []]]))).toBeUndefined();
  });

  it("ほかのポケモンの技だけがあれば、技を指定していないものとして扱う", () => {
    expect(explicitMovesFor("Garchomp", new Map([["Snorlax", ["じしん"]]]))).toBeUndefined();
  });
});
