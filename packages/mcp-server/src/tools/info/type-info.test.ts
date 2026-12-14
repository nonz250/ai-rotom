import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TYPE_NAMES } from "@ai-rotom/shared";
import { toTypeId } from "../../calc/type-matchup";
import { championsTypes, typesById } from "../../data-store";
import { registerTypeInfoTool, type TypeInfoOutput } from "./type-info";

const POKEMON_TYPE_COUNT = 18;
const IMMUNE = 0;
const HALF = 0.5;
const NEUTRAL = 1;
const SUPER_EFFECTIVE = 2;

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(): ToolHandler {
  let handler: ToolHandler | undefined;
  const mockServer = {
    tool: (_name: string, _description: string, _schema: unknown, h: ToolHandler) => {
      handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerTypeInfoTool(mockServer);
  if (handler === undefined) {
    throw new Error("get_type_info handler was not registered.");
  }
  return handler;
}

async function getTypeInfo(type: string): Promise<TypeInfoOutput> {
  const res = await captureHandler()({ type });
  if (res.isError === true) {
    throw new Error(res.content[0].text);
  }
  return JSON.parse(res.content[0].text);
}

describe("get_type_info logic", () => {
  describe("データ取得", () => {
    it("types.json に 18 タイプが含まれる", () => {
      expect(championsTypes).toHaveLength(POKEMON_TYPE_COUNT);
    });

    it("shared の TYPE_NAMES は types.json のタイプ名と同じ集合である", () => {
      expect([...TYPE_NAMES].sort()).toEqual(championsTypes.map((type) => type.name).sort());
    });

    it("types.json のタイプはすべて新しい計算機が持っている", () => {
      for (const type of championsTypes) {
        expect(() => toTypeId(type.name)).not.toThrow();
      }
    });

    it("英語名小文字から typesById で引ける", () => {
      const entry = typesById.get("fire");
      expect(entry).toBeDefined();
      expect(entry!.name).toBe("Fire");
      expect(entry!.nameJa).toBe("ほのお");
    });
  });

  describe("名前の解決", () => {
    it.each(["みず", "Water", "water", "WATER"])("%s をみずタイプとして返す", async (input) => {
      const info = await getTypeInfo(input);
      expect(info.name).toBe("Water");
      expect(info.nameJa).toBe("みず");
    });

    it("知らないタイプ名はエラーにする", async () => {
      await expect(getTypeInfo("ステラ")).rejects.toThrow("タイプ「ステラ」が見つかりません。");
    });
  });

  describe("攻撃時の相性", () => {
    it("攻撃時と防御時のどちらも 18 タイプすべての倍率を返す", async () => {
      const info = await getTypeInfo("ほのお");
      expect(Object.keys(info.attackingEffectiveness)).toHaveLength(POKEMON_TYPE_COUNT);
      expect(Object.keys(info.defendingEffectiveness)).toHaveLength(POKEMON_TYPE_COUNT);
    });

    it.each([
      ["ほのお", "Grass", SUPER_EFFECTIVE],
      ["ほのお", "Water", HALF],
      ["ほのお", "Normal", NEUTRAL],
      ["みず", "Fire", SUPER_EFFECTIVE],
      ["でんき", "Ground", IMMUNE],
      ["ドラゴン", "Fairy", IMMUNE],
    ])("%s の技は %s に %s 倍", async (type, defender, expected) => {
      const info = await getTypeInfo(type);
      expect(info.attackingEffectiveness[defender].multiplier).toBe(expected);
    });

    it("相手のタイプの日本語名を添える", async () => {
      const info = await getTypeInfo("ほのお");
      expect(info.attackingEffectiveness.Grass.nameJa).toBe("くさ");
    });
  });

  describe("防御時の相性", () => {
    it.each([
      ["ほのお", "Water", SUPER_EFFECTIVE],
      ["ほのお", "Grass", HALF],
      ["はがね", "Poison", IMMUNE],
      ["ゴースト", "Normal", IMMUNE],
      ["ゴースト", "Fighting", IMMUNE],
      ["フェアリー", "Dragon", IMMUNE],
    ])("%s タイプは %s の技を %s 倍で受ける", async (type, attacker, expected) => {
      const info = await getTypeInfo(type);
      expect(info.defendingEffectiveness[attacker].multiplier).toBe(expected);
    });
  });
});
