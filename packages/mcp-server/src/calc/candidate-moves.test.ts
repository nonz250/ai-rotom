import { describe, it, expect } from "vitest";
import { getLearnsetMoveIdSet, toDataId } from "../data-store";
import { candidateMoveIds } from "./candidate-moves";

describe("candidateMoveIds", () => {
  it("技構成を指定すると指定した技だけを返す", () => {
    expect(candidateMoveIds("Scizor", ["アイアンヘッド", "とんぼがえり"])).toEqual([
      "ironhead",
      "uturn",
    ]);
  });

  it("技構成を省略すると習得技すべてを返す", () => {
    expect(candidateMoveIds("Scizor", undefined)).toContain("bulletpunch");
  });

  it("技構成が空配列なら習得技すべてを返す", () => {
    expect(candidateMoveIds("Scizor", [])).toContain("bulletpunch");
  });

  it("learnset 未整備のフォルムは元のポケモンの習得技を返す", () => {
    expect(candidateMoveIds("Scizor-Mega", undefined)).toContain("bulletpunch");
  });

  it("技構成に覚えない技があっても、覚える技で絞らずに指定した技の ID を返す", () => {
    const mimikyuMoveIds = getLearnsetMoveIdSet(toDataId("Mimikyu"));
    expect(mimikyuMoveIds.has("shadowsneak")).toBe(true);
    expect(mimikyuMoveIds.has("pound")).toBe(false);

    expect(candidateMoveIds("Mimikyu", ["はたく", "かげうち"])).toEqual(["pound", "shadowsneak"]);
  });

  it("技構成に重ねて指定した技は 1 件にまとめる", () => {
    expect(candidateMoveIds("Scizor", ["バレットパンチ", "Bullet Punch"])).toEqual(["bulletpunch"]);
  });

  it("技構成にデータにない技名があるとエラーにする", () => {
    expect(() => candidateMoveIds("Scizor", ["バレットパンチx"])).toThrow("技「バレットパンチx」が見つかりません");
  });
});
