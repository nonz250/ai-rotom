import { describe, it, expect } from "vitest";
import { z } from "zod";
import { MAX_MOVES_PER_MEMBER, MAX_NAME_LENGTH, MAX_PARTY_MEMBERS } from "./party";
import {
  conditionsSchema,
  coveragePokemonSchema,
  damagePokemonSchema,
  includeResidualDamageSchema,
  MIN_CURRENT_HP,
  movesByPokemonSchema,
  pokemonSchema,
  pokemonWithMovesSchema,
  pokemonWithPriorityMovesSchema,
  turnOrderSchema,
} from "./pokemon-input";

const MOVE_NAMES = ["じしん", "げきりん", "ストーンエッジ", "つるぎのまい", "ほのおのキバ"];

describe.each([
  ["pokemonWithMovesSchema", pokemonWithMovesSchema],
  ["pokemonWithPriorityMovesSchema", pokemonWithPriorityMovesSchema],
  ["coveragePokemonSchema", coveragePokemonSchema],
  ["pokemonSchema", pokemonSchema],
  ["damagePokemonSchema", damagePokemonSchema],
])("%s.moves", (_label, schema) => {
  it("技を 4 個まで指定できる", () => {
    const moves = MOVE_NAMES.slice(0, MAX_MOVES_PER_MEMBER);
    expect(schema.safeParse({ name: "ガブリアス", moves }).success).toBe(true);
  });

  it("技を 5 個以上指定すると拒否する", () => {
    const moves = MOVE_NAMES.slice(0, MAX_MOVES_PER_MEMBER + 1);
    expect(schema.safeParse({ name: "ガブリアス", moves }).success).toBe(false);
  });

  it("技の指定は省略できる", () => {
    expect(schema.safeParse({ name: "ガブリアス" }).success).toBe(true);
  });

  it("空文字の技名を拒否する", () => {
    expect(schema.safeParse({ name: "ガブリアス", moves: [""] }).success).toBe(false);
  });

  it("技名は最大文字数まで受け付け、超えると拒否する", () => {
    const atLimit = "あ".repeat(MAX_NAME_LENGTH);
    const overLimit = "あ".repeat(MAX_NAME_LENGTH + 1);
    expect(schema.safeParse({ name: "ガブリアス", moves: [atLimit] }).success).toBe(true);
    expect(schema.safeParse({ name: "ガブリアス", moves: [overLimit] }).success).toBe(false);
  });
});

describe.each([
  ["pokemonSchema", pokemonSchema],
  ["damagePokemonSchema", damagePokemonSchema],
])("%s の計算に使わない moves", (_label, schema) => {
  it("保存したパーティのメンバーをそのまま渡せるように受け取る", () => {
    const member = { name: "ガブリアス", moves: ["じしん"] };
    expect(schema.parse(member)).toEqual(member);
  });

  it("説明に、計算には使わないと書く", () => {
    const { properties } = z.toJSONSchema(schema);
    expect(properties?.moves).toMatchObject({ description: "技構成。このツールの計算には使わない。" });
  });
});

describe("pokemonSchema", () => {
  it("ダメージを計算しないツールに反映されたと誤解させないよう、スロースタートの解除を取り除く", () => {
    const parsed = pokemonSchema.parse({ name: "レジギガス", slowStartEnded: true });
    expect(parsed).not.toHaveProperty("slowStartEnded");
  });
});

describe("coveragePokemonSchema", () => {
  it("攻撃範囲のツールに反映されたと誤解させないよう、スロースタートの解除を取り除く", () => {
    const parsed = coveragePokemonSchema.parse({ name: "レジギガス", slowStartEnded: true });
    expect(parsed).not.toHaveProperty("slowStartEnded");
  });
});

describe.each([
  ["damagePokemonSchema", damagePokemonSchema],
  ["pokemonWithMovesSchema", pokemonWithMovesSchema],
  ["pokemonWithPriorityMovesSchema", pokemonWithPriorityMovesSchema],
])("%s.slowStartEnded", (_label, schema) => {
  it.each([true, false])("%s を受け付ける", (slowStartEnded) => {
    expect(schema.parse({ name: "レジギガス", slowStartEnded })).toMatchObject({ slowStartEnded });
  });

  it("省略できる", () => {
    expect(schema.safeParse({ name: "レジギガス" }).success).toBe(true);
  });

  it("真偽値でなければ拒否する", () => {
    expect(schema.safeParse({ name: "レジギガス", slowStartEnded: "true" }).success).toBe(false);
  });
});

const NAME_AT_LIMIT = "あ".repeat(MAX_NAME_LENGTH);
const NAME_OVER_LIMIT = "あ".repeat(MAX_NAME_LENGTH + 1);
const POKEMON_STRING_FIELDS = ["name", "nature", "ability", "item", "status"] as const;
const CONDITIONS_STRING_FIELDS = ["weather", "terrain"] as const;

describe.each([
  ["pokemonSchema", pokemonSchema],
  ["damagePokemonSchema", damagePokemonSchema],
  ["pokemonWithMovesSchema", pokemonWithMovesSchema],
  ["pokemonWithPriorityMovesSchema", pokemonWithPriorityMovesSchema],
  ["coveragePokemonSchema", coveragePokemonSchema],
])("%s の文字列項目", (_label, schema) => {
  it.each(POKEMON_STRING_FIELDS)("%s は最大文字数まで受け付ける", (field) => {
    const input = { name: "ガブリアス", [field]: NAME_AT_LIMIT };
    expect(schema.safeParse(input).success).toBe(true);
  });

  it.each(POKEMON_STRING_FIELDS)("%s は最大文字数を超えると拒否する", (field) => {
    const input = { name: "ガブリアス", [field]: NAME_OVER_LIMIT };
    expect(schema.safeParse(input).success).toBe(false);
  });
});

describe("conditionsSchema の文字列項目", () => {
  it.each(CONDITIONS_STRING_FIELDS)("%s は最大文字数まで受け付ける", (field) => {
    expect(conditionsSchema.safeParse({ [field]: NAME_AT_LIMIT }).success).toBe(true);
  });

  it.each(CONDITIONS_STRING_FIELDS)("%s は最大文字数を超えると拒否する", (field) => {
    expect(conditionsSchema.safeParse({ [field]: NAME_OVER_LIMIT }).success).toBe(false);
  });
});

describe("conditionsSchema.includeResidualDamage", () => {
  it.each([true, false])("%s を受け付ける", (includeResidualDamage) => {
    expect(conditionsSchema.parse({ includeResidualDamage })).toEqual({ includeResidualDamage });
  });

  it("真偽値でなければ拒否する", () => {
    expect(conditionsSchema.safeParse({ includeResidualDamage: "true" }).success).toBe(false);
  });

  it("説明に、防御側が攻撃したときの増減は確定数に含めないと書く", () => {
    expect(includeResidualDamageSchema.description).toContain(
      "いのちのたまの反動やゴツゴツメットのように、防御側が攻撃したときの増減は含めない。",
    );
  });
});

describe("turnOrderSchema", () => {
  it("相手より後に動くかと場で最後に動くかを、それぞれ省略して受け付ける", () => {
    expect(turnOrderSchema.parse({})).toEqual({});
    expect(turnOrderSchema.parse({ isAttackerMovingAfterDefender: true })).toEqual({
      isAttackerMovingAfterDefender: true,
    });
    expect(turnOrderSchema.parse({ isAttackerMovingLast: true })).toEqual({ isAttackerMovingLast: true });
  });

  it("analyze_matchup の形の laterPokemon を、黙って取り除かずに拒否する", () => {
    expect(turnOrderSchema.safeParse({ laterPokemon: "pokemon1" }).success).toBe(false);
  });

  it.each(["isAttackerMovingAfterDefender", "isAttackerMovingLast"])("%s が真偽値でなければ拒否する", (field) => {
    expect(turnOrderSchema.safeParse({ [field]: "true" }).success).toBe(false);
  });
});

function movesForPokemonCount(count: number): Record<string, string[]> {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [`ポケモン${index}`, ["じしん"]]));
}

describe("movesByPokemonSchema", () => {
  it("技を指定するポケモンは 6 匹まで受け付ける", () => {
    expect(movesByPokemonSchema.safeParse(movesForPokemonCount(MAX_PARTY_MEMBERS)).success).toBe(true);
  });

  it("技を指定するポケモンが 7 匹以上なら拒否する", () => {
    expect(movesByPokemonSchema.safeParse(movesForPokemonCount(MAX_PARTY_MEMBERS + 1)).success).toBe(false);
  });

  it("ポケモン名のキーは最大文字数まで受け付け、超えると拒否する", () => {
    expect(movesByPokemonSchema.safeParse({ [NAME_AT_LIMIT]: ["じしん"] }).success).toBe(true);
    expect(movesByPokemonSchema.safeParse({ [NAME_OVER_LIMIT]: ["じしん"] }).success).toBe(false);
  });

  it("1 匹あたりの技は 4 個まで受け付け、5 個以上なら拒否する", () => {
    const atLimit = MOVE_NAMES.slice(0, MAX_MOVES_PER_MEMBER);
    const overLimit = MOVE_NAMES.slice(0, MAX_MOVES_PER_MEMBER + 1);
    expect(movesByPokemonSchema.safeParse({ ガブリアス: atLimit }).success).toBe(true);
    expect(movesByPokemonSchema.safeParse({ ガブリアス: overLimit }).success).toBe(false);
  });

  it("技が多すぎるポケモンの名前をエラーメッセージで示す", () => {
    const overLimit = MOVE_NAMES.slice(0, MAX_MOVES_PER_MEMBER + 1);
    const result = movesByPokemonSchema.safeParse({ ガブリアス: overLimit, サーフゴー: ["ゴールドラッシュ"] });
    expect(result.success).toBe(false);
    const messages = result.error?.issues.map((issue) => issue.message).join("\n") ?? "";
    expect(messages).toContain("ガブリアス");
    expect(messages).not.toContain("サーフゴー");
  });

  it("技名は最大文字数まで受け付け、超えると拒否する", () => {
    expect(movesByPokemonSchema.safeParse({ ガブリアス: [NAME_AT_LIMIT] }).success).toBe(true);
    expect(movesByPokemonSchema.safeParse({ ガブリアス: [NAME_OVER_LIMIT] }).success).toBe(false);
  });
});

describe("pokemonSchema.currentHp", () => {
  it("残り HP は省略できる", () => {
    expect(pokemonSchema.safeParse({ name: "ガブリアス" }).success).toBe(true);
  });

  it("残り HP は下限の 1 を受け付ける", () => {
    expect(pokemonSchema.safeParse({ name: "ガブリアス", currentHp: MIN_CURRENT_HP }).success).toBe(true);
  });

  it("残り HP が下限より小さい 0 を拒否する", () => {
    expect(pokemonSchema.safeParse({ name: "ガブリアス", currentHp: MIN_CURRENT_HP - 1 }).success).toBe(false);
  });

  it("残り HP が整数でなければ拒否する", () => {
    const NON_INTEGER_HP = 1.5;
    expect(pokemonSchema.safeParse({ name: "ガブリアス", currentHp: NON_INTEGER_HP }).success).toBe(false);
  });
});
