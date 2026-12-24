import { describe, expect, it } from "vitest";
import { UserFacingError } from "@ai-rotom/shared";
import { assumedAbility, toAbilityRef, unadjustedAbilityNotices } from "./assumed-ability";

describe("assumedAbility", () => {
  it("特性を省略すると、特性が 1 つのポケモンはその特性になる", () => {
    expect(assumedAbility("Wash-Rotom", undefined)).toBe("Levitate");
  });

  it.each([
    ["2 つのミミズズ", "Orthworm"],
    ["3 つのカビゴン", "Snorlax"],
  ] as const)("特性を省略すると、特性が %s はどの特性にも決めない", (_label, pokemonId) => {
    expect(assumedAbility(pokemonId, undefined)).toBeUndefined();
  });

  it.each(["あついしぼう", "Thick Fat"])("特性を %s と指定すると、その特性になる", (name) => {
    expect(assumedAbility("Snorlax", name)).toBe("Thick-Fat");
  });

  it("特性が 1 つのポケモンでも、別の特性を指定するとその特性になる", () => {
    expect(assumedAbility("Wash-Rotom", "ちくでん")).toBe("Volt-Absorb");
  });

  it("実在しない特性は、似た名前の候補を付けてエラーにする", () => {
    expect(() => assumedAbility("Snorlax", "あついしぼお")).toThrow(UserFacingError);
    expect(() => assumedAbility("Snorlax", "あついしぼお")).toThrow(
      /特性「あついしぼお」が見つかりません。 もしかして: .*あついしぼう/,
    );
  });

  it("空文字の特性は、省略とはみなさずエラーにする", () => {
    expect(() => assumedAbility("Wash-Rotom", "")).toThrow("特性「」が見つかりません。");
  });
});

describe("toAbilityRef", () => {
  it("特性の英語名と日本語名を返す", () => {
    expect(toAbilityRef("Thick-Fat")).toEqual({ name: "Thick Fat", nameJa: "あついしぼう" });
  });

  it("特性が決まっていなければ null を返す", () => {
    expect(toAbilityRef(undefined)).toBeNull();
  });
});

describe("unadjustedAbilityNotices", () => {
  it("補正を入れていないポケモンを、1 行にまとめて知らせる", () => {
    expect(unadjustedAbilityNotices(["カビゴン", "ガブリアス"], "弱点と耐性")).toEqual([
      "カビゴン、ガブリアスは特性が 2 つ以上あり、指定がないため、弱点と耐性に特性の補正を入れていません。ability を指定すると反映します。",
    ]);
  });

  it("同じ呼び名は 1 回だけ書く", () => {
    const [notice] = unadjustedAbilityNotices(["カビゴン", "カビゴン"], "弱点と耐性");

    expect(notice).toMatch(/^カビゴンは特性が/);
  });

  it("補正を入れていない結果を、渡した呼び名で書く", () => {
    const [notice] = unadjustedAbilityNotices(["カビゴン"], "攻撃範囲");

    expect(notice).toContain("指定がないため、攻撃範囲に特性の補正を入れていません。");
  });

  it("全員の特性が決まっていれば知らせない", () => {
    expect(unadjustedAbilityNotices([], "弱点と耐性")).toEqual([]);
  });
});
