import { describe, it, expect, vi } from "vitest";
import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import { candidateMoveIds } from "./candidate-moves";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const { hideLearnsets } = await import("../learnset.fixture");
  return hideLearnsets(await importOriginal(), ["Espeon"]);
});

describe("candidateMoveIds", () => {
  it("技構成を指定すると指定した技だけを返す", () => {
    expect(candidateMoveIds("Scizor", ["アイアンヘッド", "とんぼがえり"])).toEqual([
      "Iron-Head",
      "U-turn",
    ]);
  });

  it("技構成を省略すると習得技すべてを返す", () => {
    expect(candidateMoveIds("Scizor", undefined)).toContain("Bullet-Punch");
  });

  it("技構成が空配列なら習得技すべてを返す", () => {
    expect(candidateMoveIds("Scizor", [])).toContain("Bullet-Punch");
  });

  it("メガシンカ後の姿も、覚える技を返す", () => {
    expect(candidateMoveIds("Mega-Scizor", undefined)).toContain("Bullet-Punch");
  });

  it("覚える技のデータが無いポケモンは空になる", () => {
    expect(candidateMoveIds("Espeon", undefined)).toEqual([]);
  });

  it("技構成に覚えない技があっても、覚える技で絞らずに指定した技の ID を返す", () => {
    expect(getLearnset("Mimikyu")).toContain("Shadow-Sneak");
    expect(getLearnset("Mimikyu")).not.toContain("Pound");

    expect(candidateMoveIds("Mimikyu", ["はたく", "かげうち"])).toEqual(["Pound", "Shadow-Sneak"]);
  });

  it("技構成に重ねて指定した技は 1 件にまとめる", () => {
    expect(candidateMoveIds("Scizor", ["バレットパンチ", "Bullet Punch"])).toEqual(["Bullet-Punch"]);
  });

  it("技構成にデータにない技名があるとエラーにする", () => {
    expect(() => candidateMoveIds("Scizor", ["バレットパンチx"])).toThrow("技「バレットパンチx」が見つかりません");
  });
});
