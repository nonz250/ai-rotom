import { describe, expect, it } from "vitest";
import { UserFacingError } from "@ai-rotom/shared";
import { assumedAbility } from "./assumed-ability";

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
