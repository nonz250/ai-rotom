import { describe, expect, it } from "vitest";
import { explicitMovesFor, resolveMovesMap } from "./specified-moves";

describe("resolveMovesMap", () => {
  it.each(["ガブリアス", "Garchomp"])("%s をキーにした技を、ポケモンの ID で引ける", (name) => {
    expect(resolveMovesMap({ [name]: ["じしん"] }).get("Garchomp")).toEqual(["じしん"]);
  });

  it("技の指定を省略すると、どのポケモンの技も持たない", () => {
    expect(resolveMovesMap(undefined).size).toBe(0);
  });

  it("存在しない技は、似た名前の候補を付けてエラーにする", () => {
    expect(() => resolveMovesMap({ ガブリアス: ["じしそ"] })).toThrow(
      /技「じしそ」が見つかりません。 もしかして: .*じしん/,
    );
  });

  it("存在しないポケモンは、渡した呼び名を付けてエラーにする", () => {
    expect(() => resolveMovesMap({ ソニック: ["じしん"] }, "moves に指定したポケモン")).toThrow(
      "moves に指定したポケモン「ソニック」が見つかりません。",
    );
  });

  it("呼び名を省略すると、存在しないポケモンはポケモンとだけ書いてエラーにする", () => {
    expect(() => resolveMovesMap({ ソニック: ["じしん"] })).toThrow(/^ポケモン「ソニック」が見つかりません。/);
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
