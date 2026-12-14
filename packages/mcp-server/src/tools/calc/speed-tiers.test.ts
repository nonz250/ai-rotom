import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { calculateStatValue, MAX_STAT_POINT_PER_STAT } from "@ai-rotom/shared";
import { championsPokemon } from "../../data-store";
import { registerSpeedTiersTool, type SpeedTiersOutput } from "./speed-tiers";

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

type SpeedTierEntry = SpeedTiersOutput["entries"][number];

/** around で返す素早さの幅。ツールの説明に書いた ±10 */
const AROUND_WINDOW = 10;

/** 素早さに振らないときの能力ポイント */
const NO_STAT_POINT = 0;

/** 新しい計算機が持たないポケモン。種族値は同じでも重さが違うので、別のフォルムに読み替えない。 */
const POKEMON_NOT_IN_CALCULATOR: ReadonlySet<string> = new Set(["Maushold-Four"]);

function captureHandler(): ToolHandler {
  let handler: ToolHandler | undefined;
  const mockServer = {
    tool: (_name: string, _description: string, _schema: unknown, h: ToolHandler) => {
      handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerSpeedTiersTool(mockServer);
  if (handler === undefined) {
    throw new Error("list_speed_tiers handler was not registered.");
  }
  return handler;
}

const handler = captureHandler();

async function callTool(args: unknown): Promise<{ isError: boolean; text: string }> {
  const res = await handler(args);
  return { isError: res.isError === true, text: res.content[0].text };
}

async function listSpeedTiers(args: unknown): Promise<SpeedTierEntry[]> {
  const res = await callTool(args);
  if (res.isError) {
    throw new Error(res.text);
  }
  return (JSON.parse(res.text) as SpeedTiersOutput).entries;
}

function findEntry(entries: readonly SpeedTierEntry[], name: string): SpeedTierEntry {
  const entry = entries.find((e) => e.pokemon === name);
  if (entry === undefined) {
    throw new Error(`${name} is not listed.`);
  }
  return entry;
}

describe("list_speed_tiers", () => {
  describe("素早さの 3 列", () => {
    it("リザードン (素早さ 100) は無振り無補正 120、準速 152、最速 167 になる", async () => {
      // floor((100*2+31)*50/100)+5=120。準速は +32 SP で 152、最速は floor(152*1.1)=167。
      const EXPECTED = { baseSpeed: 100, finalSpeed: 120, withNeutralMax: 152, withJollyMax: 167 };

      const entry = findEntry(await listSpeedTiers({}), "Charizard");

      expect(entry).toMatchObject({ pokemonJa: "リザードン", ...EXPECTED });
    });

    it("ガブリアス (素早さ 102) は無振り無補正 122、準速 154、最速 169 になる", async () => {
      // floor((102*2+31)*50/100)+5=122。準速は +32 SP で 154、最速は floor(154*1.1)=169。
      const EXPECTED = { baseSpeed: 102, finalSpeed: 122, withNeutralMax: 154, withJollyMax: 169 };

      const entry = findEntry(await listSpeedTiers({}), "Garchomp");

      expect(entry).toMatchObject(EXPECTED);
    });

    it("新しい計算機が持つ全ポケモンで、3 列が pokemon.json の素早さの種族値から出した値になる", async () => {
      // 式そのものは上の 2 体で仕様の値と比べるので、ここでは ai-rotom の式を使い、種族値の食い違いだけを見る。
      const entries = await listSpeedTiers({});
      const mismatches: string[] = [];
      for (const pokemon of championsPokemon) {
        if (POKEMON_NOT_IN_CALCULATOR.has(pokemon.name)) continue;
        const base = pokemon.baseStats.spe;
        const expected = {
          baseSpeed: base,
          finalSpeed: calculateStatValue("spe", base, NO_STAT_POINT, null, null),
          withNeutralMax: calculateStatValue("spe", base, MAX_STAT_POINT_PER_STAT, null, null),
          withJollyMax: calculateStatValue("spe", base, MAX_STAT_POINT_PER_STAT, "spe", "spa"),
        };
        const actual = entries.find((e) => e.pokemon === pokemon.name);
        const columns = actual && {
          baseSpeed: actual.baseSpeed,
          finalSpeed: actual.finalSpeed,
          withNeutralMax: actual.withNeutralMax,
          withJollyMax: actual.withJollyMax,
        };
        if (JSON.stringify(columns) !== JSON.stringify(expected)) {
          mismatches.push(`${pokemon.name}: ${JSON.stringify(columns)} != ${JSON.stringify(expected)}`);
        }
      }
      expect(mismatches).toEqual([]);
    });
  });

  describe("一覧", () => {
    it("最速の実数値の降順に並べ、同じなら無振り無補正の実数値の降順に並べる", async () => {
      const entries = await listSpeedTiers({});

      for (let i = 1; i < entries.length; i++) {
        const prev = entries[i - 1];
        const cur = entries[i];
        expect(prev.withJollyMax).toBeGreaterThanOrEqual(cur.withJollyMax);
        if (prev.withJollyMax === cur.withJollyMax) {
          expect(prev.finalSpeed).toBeGreaterThanOrEqual(cur.finalSpeed);
        }
      }
    });

    it("新しい計算機が持たないポケモンは一覧に含めず、それ以外の pokemon.json の全ポケモンを返す", async () => {
      const listed = new Set((await listSpeedTiers({})).map((e) => e.pokemon));

      for (const name of POKEMON_NOT_IN_CALCULATOR) {
        expect(listed.has(name)).toBe(false);
      }
      expect(listed.size).toBe(championsPokemon.length - POKEMON_NOT_IN_CALCULATOR.size);
    });
  });

  describe("around", () => {
    it("日本語名で指定したポケモンの無振り無補正の実数値から ±10 のポケモンだけを返す", async () => {
      // ガブリアスの無振り無補正は 122 なので、種族値から出した無振り無補正が 112〜132 のポケモン。
      const GARCHOMP_FINAL_SPEED = 122;
      const expected = championsPokemon
        .filter((p) => !POKEMON_NOT_IN_CALCULATOR.has(p.name))
        .filter(
          (p) =>
            Math.abs(calculateStatValue("spe", p.baseStats.spe, NO_STAT_POINT, null, null) - GARCHOMP_FINAL_SPEED) <=
            AROUND_WINDOW,
        )
        .map((p) => p.name);

      const entries = await listSpeedTiers({ around: "ガブリアス" });

      expect(entries.map((e) => e.pokemon).sort()).toEqual(expected.sort());
      expect(entries.map((e) => e.pokemon)).toContain("Garchomp");
    });

    it("新しい計算機が持たないポケモンを指定すると、未対応のエラーにする", async () => {
      for (const name of POKEMON_NOT_IN_CALCULATOR) {
        const res = await callTool({ around: name });

        expect(res.isError).toBe(true);
        expect(res.text).toContain("未対応");
      }
    });

    it("データにないポケモン名はエラーにする", async () => {
      const res = await callTool({ around: "ソニック" });

      expect(res.isError).toBe(true);
      expect(res.text).toContain("ポケモン「ソニック」が見つかりません");
    });
  });

  describe("range", () => {
    const CHARIZARD_FINAL_SPEED = 120;

    it("無振り無補正の実数値が min・max と等しいポケモンを含める", async () => {
      const entries = await listSpeedTiers({
        range: { min: CHARIZARD_FINAL_SPEED, max: CHARIZARD_FINAL_SPEED },
      });

      expect(entries.map((e) => e.pokemon)).toContain("Charizard");
      for (const entry of entries) {
        expect(entry.finalSpeed).toBe(CHARIZARD_FINAL_SPEED);
      }
    });

    it("無振り無補正の実数値が min より小さいポケモンを外す", async () => {
      const entries = await listSpeedTiers({ range: { min: CHARIZARD_FINAL_SPEED + 1 } });

      expect(entries.length).toBeGreaterThan(0);
      expect(entries.map((e) => e.pokemon)).not.toContain("Charizard");
      for (const entry of entries) {
        expect(entry.finalSpeed).toBeGreaterThan(CHARIZARD_FINAL_SPEED);
      }
    });

    it("無振り無補正の実数値が max より大きいポケモンを外す", async () => {
      const entries = await listSpeedTiers({ range: { max: CHARIZARD_FINAL_SPEED - 1 } });

      expect(entries.length).toBeGreaterThan(0);
      expect(entries.map((e) => e.pokemon)).not.toContain("Charizard");
      for (const entry of entries) {
        expect(entry.finalSpeed).toBeLessThan(CHARIZARD_FINAL_SPEED);
      }
    });
  });
});
