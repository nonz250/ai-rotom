import { describe, it, expect, vi } from "vitest";
import type { ZodObject, ZodType } from "zod";
import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { championsPokemon } from "../../data-store";
import { TOOL_RESPONSE_HINT_TEXT } from "../../tool-response-hint";
import { registerDamageCalculationTools } from "../calc/damage-calculation";
import {
  analyzePartyCoverage,
  EFFECTIVE_THRESHOLD,
  registerPartyCoverageTool,
  type PartyCoverageOutput,
} from "./party-coverage";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const { hideLearnsets } = await import("../../learnset.fixture");
  return hideLearnsets(await importOriginal(), ["Espeon"]);
});

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

interface CapturedTool {
  handler: ToolHandler;
  description: string;
  schema: Record<string, ZodType>;
}

/** MCP SDK と同じく、入力スキーマを通してからハンドラを呼ぶ。 */
function captureTool(toolName: string, register: (server: McpServer) => void): CapturedTool {
  const tools = new Map<string, CapturedTool>();
  register({
    registerTool: (
      name: string,
      { description, inputSchema }: { description: string; inputSchema: ZodObject },
      handler: ToolHandler,
    ) => {
      tools.set(name, {
        handler: async (args) => handler(inputSchema.parse(args)),
        description,
        schema: inputSchema.shape,
      });
    },
  } as unknown as McpServer);
  const tool = tools.get(toolName);
  if (tool === undefined) throw new Error(`${toolName} が登録されていません。`);
  return tool;
}

const coverageTool = captureTool("analyze_party_coverage", registerPartyCoverageTool);
const damageTool = captureTool("calculate_damage_single", registerDamageCalculationTools);

async function callCoverage(
  args: unknown,
): Promise<{ output: PartyCoverageOutput; textsAfterResult: string[] }> {
  const { content, isError } = await coverageTool.handler(args);
  const [text, ...textsAfterResult] = content.map((item) => item.text);
  if (isError === true) throw new Error(text);
  return { output: JSON.parse(text) as PartyCoverageOutput, textsAfterResult };
}

function multiplierOf(output: PartyCoverageOutput, ...defenderTypes: string[]): number | undefined {
  const [first, second] = [...defenderTypes].sort();
  return second === undefined
    ? output.coverage.find(({ defenderType }) => defenderType === first)?.maxMultiplier
    : output.dualTypeCoverage.find(
        ({ defenderTypes: [a, b] }) => a === first && b === second,
      )?.maxMultiplier;
}

describe("analyze_party_coverage logic", () => {
  const SUPER_EFFECTIVE = 2;
  const NOT_VERY_EFFECTIVE = 0.5;
  const NO_EFFECT = 0;
  const NEUTRAL = 1;
  const POKEMON_TYPE_COUNT = 18;

  function maxMultiplierOf(
    output: ReturnType<typeof analyzePartyCoverage>,
    defenderType: string,
  ): number | undefined {
    return output.coverage.find((c) => c.defenderType === defenderType)?.maxMultiplier;
  }

  describe("攻撃タイプ集合の算出", () => {
    it("指定した技のタイプだけ attackingTypes に含まれる", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "リザードン" }],
        moves: { リザードン: ["Earthquake", "Flamethrower"] },
      });
      expect(out.attackingTypes.map((t) => t.type)).toEqual(["Fire", "Ground"]);
    });
  });

  describe("18 タイプへのカバレッジ計算", () => {
    it("ほのお技は はがね・くさ・こおり・むし に 2倍、みず・いわ・ほのお・ドラゴンに 0.5倍", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "リザードン" }],
        moves: { リザードン: ["Flamethrower"] },
      });
      for (const type of ["Steel", "Grass", "Ice", "Bug"]) {
        expect(maxMultiplierOf(out, type)).toBe(SUPER_EFFECTIVE);
      }
      for (const type of ["Water", "Rock", "Fire", "Dragon"]) {
        expect(maxMultiplierOf(out, type)).toBe(NOT_VERY_EFFECTIVE);
      }
    });

    it("じめん技は でんき・どく・いわ・はがね・ほのおに 2倍", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["Earthquake"] },
      });
      for (const type of ["Electric", "Poison", "Rock", "Steel", "Fire"]) {
        expect(maxMultiplierOf(out, type)).toBe(SUPER_EFFECTIVE);
      }
    });

    it("ノーマル技は ゴーストに 0倍", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["Hyper Beam"] },
      });
      expect(maxMultiplierOf(out, "Ghost")).toBe(NO_EFFECT);
    });
  });

  describe("uncoveredTypes の判定", () => {
    it("ほのお技だけなら 0.5倍の ドラゴンは uncovered", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "リザードン" }],
        moves: { リザードン: ["Flamethrower"] },
      });
      expect(out.uncoveredTypes.some((t) => t.type === "Dragon")).toBe(true);
    });
  });

  describe("エラー系", () => {
    it("存在しないポケモンは見つからないエラーになる", () => {
      expect(() => analyzePartyCoverage({ myParty: [{ name: "NotAPokemon" }] })).toThrow(
        "ポケモン「NotAPokemon」が見つかりません。",
      );
    });

    it("括弧を含む日本語名のイッカネズミ(4ひきかぞく)も、技のタイプで分析する", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "イッカネズミ(4ひきかぞく)" }],
        moves: { "イッカネズミ(4ひきかぞく)": ["Population Bomb"] },
      });
      expect(maxMultiplierOf(out, "Ghost")).toBe(NO_EFFECT);
      expect(maxMultiplierOf(out, "Normal")).toBe(NEUTRAL);
    });
  });

  describe("analyzePartyCoverage の境界条件（uncoveredTypes 判定の実挙動）", () => {
    // ガブリアスのじしんを用例として使う。じめん技のタイプ相性:
    //   無効 (0倍): Flying
    //   半減 (0.5倍): Grass / Bug
    //   等倍 (1倍): Normal / Water / Psychic / Ice / Dragon / Dark / Fairy / Ghost / Ground / Fighting
    //   抜群 (2倍): Electric / Poison / Rock / Steel / Fire
    const GROUND_ATTACKER = { name: "ガブリアス" };
    const GROUND_MOVE_SET = { ガブリアス: ["Earthquake"] };

    it("しきい値定数は等倍（1倍）である仕様", () => {
      const EQUAL_EFFECTIVENESS = 1;
      expect(EFFECTIVE_THRESHOLD).toBe(EQUAL_EFFECTIVENESS);
    });

    it("maxMultiplier === 1（等倍）のタイプは uncoveredTypes に含まれる", () => {
      const out = analyzePartyCoverage({
        myParty: [GROUND_ATTACKER],
        moves: GROUND_MOVE_SET,
      });
      const normal = out.coverage.find((c) => c.defenderType === "Normal");
      expect(normal?.maxMultiplier).toBe(EFFECTIVE_THRESHOLD);
      expect(out.uncoveredTypes.some((t) => t.type === "Normal")).toBe(true);
    });

    it("maxMultiplier === 2（抜群）のタイプは uncoveredTypes から除外される", () => {
      const out = analyzePartyCoverage({
        myParty: [GROUND_ATTACKER],
        moves: GROUND_MOVE_SET,
      });
      const fire = out.coverage.find((c) => c.defenderType === "Fire");
      expect(fire?.maxMultiplier).toBe(SUPER_EFFECTIVE);
      expect(out.uncoveredTypes.some((t) => t.type === "Fire")).toBe(false);
    });

    it("maxMultiplier === 0（無効）のタイプは uncoveredTypes に含まれる", () => {
      const out = analyzePartyCoverage({
        myParty: [GROUND_ATTACKER],
        moves: GROUND_MOVE_SET,
      });
      const flying = out.coverage.find((c) => c.defenderType === "Flying");
      expect(flying?.maxMultiplier).toBe(NO_EFFECT);
      expect(out.uncoveredTypes.some((t) => t.type === "Flying")).toBe(true);
    });

    it("半減（0.5倍）のタイプも uncoveredTypes に含まれる", () => {
      const HALF_EFFECTIVE = 0.5;
      const out = analyzePartyCoverage({
        myParty: [GROUND_ATTACKER],
        moves: GROUND_MOVE_SET,
      });
      const grass = out.coverage.find((c) => c.defenderType === "Grass");
      expect(grass?.maxMultiplier).toBe(HALF_EFFECTIVE);
      expect(out.uncoveredTypes.some((t) => t.type === "Grass")).toBe(true);
    });

    it("抜群タイプは bestAttackers に最大倍率技が記録される", () => {
      const out = analyzePartyCoverage({
        myParty: [GROUND_ATTACKER],
        moves: GROUND_MOVE_SET,
      });
      const electric = out.coverage.find((c) => c.defenderType === "Electric");
      expect(electric?.maxMultiplier).toBe(SUPER_EFFECTIVE);
      expect(electric?.bestAttackers).toHaveLength(1);
      expect(electric?.bestAttackers[0].move).toBe("Earthquake");
    });

    it("特性なし + ノーマル技は effectiveType が設定されない（regression）", () => {
      const NORMAL_ATTACKER = { name: "ガブリアス" };
      const NORMAL_MOVE_SET = { ガブリアス: ["Hyper Beam"] };
      const out = analyzePartyCoverage({
        myParty: [NORMAL_ATTACKER],
        moves: NORMAL_MOVE_SET,
      });
      const normal = out.coverage.find((c) => c.defenderType === "Normal");
      const attacker = normal?.bestAttackers[0];
      expect(attacker?.move).toBe("Hyper Beam");
      expect(attacker?.effectiveType).toBeUndefined();
      expect(out.attackingTypes.some((t) => t.type === "Normal")).toBe(true);
      expect(out.attackingTypes.some((t) => t.type === "Fairy")).toBe(false);
    });
  });

  describe("moves パラメータの技名解決（日本語・英語両対応）", () => {
    it("日本語技名（じしん）でも attackingTypes に Ground が含まれる", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["じしん"] },
      });

      expect(out.attackingTypes.some((t) => t.type === "Ground")).toBe(true);
      const electric = out.coverage.find((c) => c.defenderType === "Electric");
      expect(electric?.maxMultiplier).toBe(SUPER_EFFECTIVE);
      expect(electric?.bestAttackers[0].move).toBe("Earthquake");
    });

    it("日本語名と英語名が混在する moves マップでも動作する", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["じしん", "Hyper Beam"] },
      });

      expect(out.attackingTypes.some((t) => t.type === "Ground")).toBe(true);
      expect(out.attackingTypes.some((t) => t.type === "Normal")).toBe(true);
    });

    it("Issue #80 再現ケース: 日本語技名で attackingTypes が空にならず正しい攻撃タイプ集合が得られる", () => {
      // Issue #80 で報告された構築・moves セット。修正前は attackingTypes: [] だった。
      const out = analyzePartyCoverage({
        myParty: [
          { name: "ヒスイダイケンキ", nature: "いじっぱり", ability: "きれあじ", item: "くろいメガネ" },
          { name: "オオニューラ", nature: "いじっぱり", ability: "かるわざ", item: "しろいハーブ" },
          { name: "カイリュー", nature: "ひかえめ", ability: "マルチスケイル", item: "カイリュナイト" },
        ],
        moves: {
          ヒスイダイケンキ: ["ひけん・ちえなみ", "シェルブレード", "せいなるつるぎ", "ふいうち"],
          オオニューラ: ["フェイタルクロー", "インファイト", "ねこだまし", "ちょうはつ"],
          カイリュー: ["りゅうせいぐん", "かえんほうしゃ", "１０まんボルト", "ぼうふう"],
        },
      });

      // 修正前は attackingTypes が空配列だったので、空でないことを最低限保証する
      expect(out.attackingTypes.length).toBeGreaterThan(0);
      // 各メンバーの代表的な攻撃タイプが反映されていること
      // ヒスイダイケンキ: あく (ふいうち) / みず (シェルブレード) / かくとう (せいなるつるぎ) を含む
      const types = out.attackingTypes.map((t) => t.type);
      expect(types).toContain("Dark");
      expect(types).toContain("Water");
      expect(types).toContain("Fighting");
      // オオニューラ: どく (フェイタルクロー) など
      expect(types).toContain("Poison");
      // カイリュー: ドラゴン / ほのお / でんき / ひこう を含む
      expect(types).toContain("Dragon");
      expect(types).toContain("Fire");
      expect(types).toContain("Electric");
      expect(types).toContain("Flying");

      // 全タイプの maxMultiplier=0 にはならない（少なくとも 1 タイプ以上は抜群を取れる）
      const hasAnyEffectiveCoverage = out.coverage.some((c) => c.maxMultiplier > EFFECTIVE_THRESHOLD);
      expect(hasAnyEffectiveCoverage).toBe(true);
      // dualTypeUncoveredCount は 93（全エントリ uncovered）ではない
      expect(out.dualTypeUncoveredCount).toBeLessThan(out.dualTypeCoverage.length);
    });

    it("日本語技名でも Pixilate のタイプ変換特性が反映される", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "メガチルタリス", ability: "フェアリースキン" }],
        moves: { メガチルタリス: ["はかいこうせん"] },
      });

      expect(out.attackingTypes.some((t) => t.type === "Fairy")).toBe(true);
      expect(out.attackingTypes.some((t) => t.type === "Normal")).toBe(false);

      const dragon = out.coverage.find((c) => c.defenderType === "Dragon");
      expect(dragon?.maxMultiplier).toBe(SUPER_EFFECTIVE);
      expect(dragon?.bestAttackers[0].effectiveType).toBe("Fairy");
    });

    it("未知の技名はサジェスト付きエラーで throw される（silent skip しない）", () => {
      expect(() =>
        analyzePartyCoverage({
          myParty: [{ name: "ガブリアス" }],
          moves: { ガブリアス: ["そんなわざない"] },
        }),
      ).toThrow(/技「そんなわざない」が見つかりません/);
    });

    it("日本語の変化技（つるぎのまい）は silent skip される（既存仕様の維持）", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["つるぎのまい"] },
      });
      // 変化技のみ指定 → 攻撃技ゼロ扱い
      expect(out.attackingTypes).toHaveLength(0);
      for (const entry of out.coverage) {
        expect(entry.maxMultiplier).toBe(NO_EFFECT);
      }
      expect(out.uncoveredTypes).toHaveLength(POKEMON_TYPE_COUNT);
    });
  });

  describe("タイプ変更系特性の反映", () => {
    // メガチルタリス (altariamega) は pixilate を持つ
    const PIXILATE_MEGA = {
      name: "メガチルタリス",
      ability: "フェアリースキン",
    };

    it("Pixilate + Hyper Beam → Fairy として評価される", () => {
      const out = analyzePartyCoverage({
        myParty: [PIXILATE_MEGA],
        moves: { メガチルタリス: ["Hyper Beam"] },
      });

      expect(out.attackingTypes.some((t) => t.type === "Fairy")).toBe(true);
      expect(out.attackingTypes.some((t) => t.type === "Normal")).toBe(false);

      // Fairy は Dragon に 2 倍
      const dragon = out.coverage.find((c) => c.defenderType === "Dragon");
      expect(dragon?.maxMultiplier).toBe(SUPER_EFFECTIVE);
      expect(dragon?.bestAttackers[0].move).toBe("Hyper Beam");
      expect(dragon?.bestAttackers[0].effectiveType).toBe("Fairy");
    });

    it("Pixilate + Hyper Beam は Steel に半減（元ノーマルの等倍から変化）", () => {
      const HALF_EFFECTIVE = 0.5;
      const out = analyzePartyCoverage({
        myParty: [PIXILATE_MEGA],
        moves: { メガチルタリス: ["Hyper Beam"] },
      });
      const steel = out.coverage.find((c) => c.defenderType === "Steel");
      expect(steel?.maxMultiplier).toBe(HALF_EFFECTIVE);
      expect(out.uncoveredTypes.some((t) => t.type === "Steel")).toBe(true);
    });

    it("Pixilate + Earthquake は Ground のまま (非ノーマル技はスルー)", () => {
      const out = analyzePartyCoverage({
        myParty: [PIXILATE_MEGA],
        moves: { メガチルタリス: ["Earthquake"] },
      });

      expect(out.attackingTypes.some((t) => t.type === "Ground")).toBe(true);
      expect(out.attackingTypes.some((t) => t.type === "Fairy")).toBe(false);

      // Fire は Ground に 2 倍（Fairy は等倍のため、変換されていたら値が 1 になる）
      const fire = out.coverage.find((c) => c.defenderType === "Fire");
      expect(fire?.maxMultiplier).toBe(SUPER_EFFECTIVE);
      expect(fire?.bestAttackers[0].effectiveType).toBeUndefined();
    });

    it("存在しない特性は、似た名前の候補を付けてエラーにする", async () => {
      await expect(
        callCoverage({ myParty: [{ name: "メガオーダイル", ability: "ドラゴンスキソ" }] }),
      ).rejects.toThrow(/特性「ドラゴンスキソ」が見つかりません。 もしかして: .*ドラゴンスキン/);
    });

    it("空文字の特性は、省略とはみなさずエラーにする", async () => {
      await expect(callCoverage({ myParty: [{ name: "メガオーダイル", ability: "" }] })).rejects.toThrow(
        "特性「」が見つかりません",
      );
    });

    it("日本語特性名（フェアリースキン）でも解決されて変換される", () => {
      const PIXILATE_JA = {
        name: "メガチルタリス",
        ability: "フェアリースキン",
      };
      const out = analyzePartyCoverage({
        myParty: [PIXILATE_JA],
        moves: { メガチルタリス: ["Hyper Beam"] },
      });

      expect(out.attackingTypes.some((t) => t.type === "Fairy")).toBe(true);
      expect(out.attackingTypes.some((t) => t.type === "Normal")).toBe(false);

      const dragon = out.coverage.find((c) => c.defenderType === "Dragon");
      expect(dragon?.maxMultiplier).toBe(SUPER_EFFECTIVE);
      expect(dragon?.bestAttackers[0].effectiveType).toBe("Fairy");
    });
  });

  describe("dualTypeCoverage（実在する複合タイプへのカバレッジ）", () => {
    const QUAD_EFFECTIVE = 4;

    it("ドラゴン/じめん × こおり技 で maxMultiplier=4 になる", () => {
      // マンムー (こおり/じめん) → Icicle Crash / Icicle Spear 等を習得
      const out = analyzePartyCoverage({
        myParty: [{ name: "マンムー" }],
        moves: { マンムー: ["Icicle Crash"] },
      });
      const dragonGround = out.dualTypeCoverage.find(
        (e) =>
          (e.defenderTypes[0] === "Dragon" && e.defenderTypes[1] === "Ground") ||
          (e.defenderTypes[0] === "Ground" && e.defenderTypes[1] === "Dragon"),
      );
      expect(dragonGround).toBeDefined();
      expect(dragonGround?.maxMultiplier).toBe(QUAD_EFFECTIVE);
      expect(dragonGround?.bestAttackers[0].move).toBe("Icicle Crash");
    });

    it("ほのお/ひこう × いわ技 で maxMultiplier=4 になる", () => {
      // バンギラス (いわ/あく) は Stone Edge を習得する
      const out = analyzePartyCoverage({
        myParty: [{ name: "バンギラス" }],
        moves: { バンギラス: ["Stone Edge"] },
      });
      const fireFlying = out.dualTypeCoverage.find(
        (e) =>
          (e.defenderTypes[0] === "Fire" && e.defenderTypes[1] === "Flying") ||
          (e.defenderTypes[0] === "Flying" && e.defenderTypes[1] === "Fire"),
      );
      expect(fireFlying).toBeDefined();
      expect(fireFlying?.maxMultiplier).toBe(QUAD_EFFECTIVE);
      expect(fireFlying?.bestAttackers[0].move).toBe("Stone Edge");
    });

    it("実在しない複合タイプ（Fairy/Poison 等）は dualTypeCoverage に含まれない", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["Earthquake"] },
      });

      // データから実在する複合タイプ集合を再構築して突合
      const realDualTypes = new Set<string>();
      for (const p of championsPokemon) {
        const DUAL_COUNT = 2;
        if (p.types.length === DUAL_COUNT) {
          const sorted = [...p.types].sort();
          realDualTypes.add(`${sorted[0]}/${sorted[1]}`);
        }
      }

      expect(out.dualTypeCoverage.length).toBe(realDualTypes.size);
      for (const entry of out.dualTypeCoverage) {
        const key = `${entry.defenderTypes[0]}/${entry.defenderTypes[1]}`;
        expect(realDualTypes.has(key)).toBe(true);
      }
      // 実在しない代表例を複数チェック（データ追加で片方のみ実在になっても検出できるように）
      const nonExistentPairs: ReadonlyArray<readonly [string, string]> = [
        ["Bug", "Dragon"],
        ["Fairy", "Poison"],
        ["Fighting", "Ground"],
      ];
      for (const [a, b] of nonExistentPairs) {
        const hit = out.dualTypeCoverage.find(
          (e) =>
            (e.defenderTypes[0] === a && e.defenderTypes[1] === b) ||
            (e.defenderTypes[0] === b && e.defenderTypes[1] === a),
        );
        expect(hit).toBeUndefined();
      }
    });

    it("examplePokemon に そのタイプを持つ代表的なポケモンの日本語名が入る", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["Earthquake"] },
      });
      const dragonGround = out.dualTypeCoverage.find(
        (e) => e.defenderTypes[0] === "Dragon" && e.defenderTypes[1] === "Ground",
      );
      expect(dragonGround).toBeDefined();
      expect(dragonGround?.examplePokemon).toContain("ガブリアス");
    });

    describe("examplePokemon に並ぶフォルム違い", () => {
      const EXAMPLE_LIMIT = 3;
      const { dualTypeCoverage } = analyzePartyCoverage({ myParty: [{ name: "ガブリアス" }] });

      function examplesOf(...types: [string, string]): string[] | undefined {
        return dualTypeCoverage.find(
          ({ defenderTypes }) => defenderTypes.join() === types.join(),
        )?.examplePokemon;
      }

      function nameWithoutForm(nameJa: string): string {
        return nameJa.replace(/\(.*$/, "");
      }

      it.each<{ types: [string, string]; nameJa: string }>([
        { types: ["Ghost", "Grass"], nameJa: "ヤバソチャ" },
        { types: ["Dragon", "Water"], nameJa: "メガオーダイル" },
        { types: ["Normal", "Psychic"], nameJa: "ヤレユータン" },
      ])("$types の $nameJa が、別のポケモンのフォルム違いに押し出されない", ({ types, nameJa }) => {
        expect(examplesOf(...types)).toContain(nameJa);
      });

      it("ほかに並べるポケモンがいなければ、フォルム違いを 2 匹とも並べる", () => {
        expect(examplesOf("Ghost", "Water")).toEqual(
          expect.arrayContaining(["イダイトウ(オス)", "イダイトウ(メス)"]),
        );
      });

      it("どの複合タイプでも、別のポケモンが残っているうちはフォルム違いを並べない", () => {
        for (const { defenderTypes, examplePokemon } of dualTypeCoverage) {
          const names = championsPokemon
            .filter(({ types }) => [...types].sort().join() === defenderTypes.join())
            .map(({ nameJa }) => nameWithoutForm(nameJa));

          expect(examplePokemon).toHaveLength(Math.min(names.length, EXAMPLE_LIMIT));
          expect(new Set(examplePokemon.map(nameWithoutForm)).size).toBe(
            Math.min(new Set(names).size, EXAMPLE_LIMIT),
          );
        }
      });
    });

    it("dualTypeUncoveredCount が maxMultiplier<=EFFECTIVE_THRESHOLD の件数と一致する", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["Earthquake"] },
      });
      const uncoveredByFilter = out.dualTypeCoverage.filter(
        (e) => e.maxMultiplier <= EFFECTIVE_THRESHOLD,
      ).length;
      expect(out.dualTypeUncoveredCount).toBe(uncoveredByFilter);
    });

    it("defenderTypes は英名辞書順でソートされている", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["Earthquake"] },
      });
      for (const entry of out.dualTypeCoverage) {
        expect(entry.defenderTypes[0].localeCompare(entry.defenderTypes[1])).toBeLessThanOrEqual(0);
      }
    });

    it("電気無効を活用: でんき技 × ひこう/じめん 系の複合タイプに 0 倍が出る", () => {
      // Flying/Ground は実在しないが、Ground を含む複合タイプ (例: Dragon/Ground)
      // に対して Electric 技は 0 倍になる
      const out = analyzePartyCoverage({
        myParty: [{ name: "ピカチュウ" }],
        moves: { ピカチュウ: ["Thunderbolt"] },
      });
      const dragonGround = out.dualTypeCoverage.find(
        (e) => e.defenderTypes[0] === "Dragon" && e.defenderTypes[1] === "Ground",
      );
      expect(dragonGround?.maxMultiplier).toBe(NO_EFFECT);
    });

    it("攻撃技が無いパーティは 全エントリの maxMultiplier=0 かつ dualTypeUncoveredCount=エントリ数", () => {
      // 変化技のみ指定 → resolveAttackingMoveIds が Status を除外するので攻撃技ゼロ
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["Swords Dance"] },
      });
      expect(out.dualTypeCoverage.length).toBeGreaterThan(0);
      for (const entry of out.dualTypeCoverage) {
        expect(entry.maxMultiplier).toBe(NO_EFFECT);
        expect(entry.bestAttackers).toHaveLength(0);
      }
      expect(out.dualTypeUncoveredCount).toBe(out.dualTypeCoverage.length);
    });

    it("dualTypeCoverage は maxMultiplier 昇順でソートされる", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "ガブリアス" }],
        moves: { ガブリアス: ["Earthquake"] },
      });
      for (let i = 1; i < out.dualTypeCoverage.length; i += 1) {
        const prev = out.dualTypeCoverage[i - 1].maxMultiplier;
        const curr = out.dualTypeCoverage[i].maxMultiplier;
        expect(prev).toBeLessThanOrEqual(curr);
      }
    });

    it("いわ技は ほのお/ひこう に 抜群以上、ガブリアス (Dragon/Ground) は 等倍以下を維持", () => {
      // 複合分析の副作用で単一タイプ結果が壊れないことを確認
      const out = analyzePartyCoverage({
        myParty: [{ name: "バンギラス" }],
        moves: { バンギラス: ["Stone Edge"] },
      });
      expect(out.coverage.find((c) => c.defenderType === "Fire")?.maxMultiplier).toBe(SUPER_EFFECTIVE);
      expect(out.coverage.find((c) => c.defenderType === "Flying")?.maxMultiplier).toBe(SUPER_EFFECTIVE);
    });
  });

  describe("dualTypeCoverage × タイプ変更系特性の反映", () => {
    // タイプ相性の倍率
    const QUAD_EFFECTIVE = 4;

    // 防御側の代表的な複合タイプ（英名辞書順）
    const DARK_DRAGON: readonly [string, string] = ["Dark", "Dragon"];

    // 攻撃側のパーティ定義
    const PIXILATE_MEGA_ALTARIA = {
      name: "メガチルタリス",
      ability: "Pixilate",
    };
    const PIXILATE_MEGA_ALTARIA_JA = {
      name: "メガチルタリス",
      ability: "フェアリースキン",
    };
    const HYPER_BEAM_MOVES = { メガチルタリス: ["Hyper Beam"] };
    const DRAGON_PULSE_MOVES = { メガチルタリス: ["Dragon Pulse"] };

    /**
     * 指定した複合タイプのエントリを `dualTypeCoverage` から取り出す。
     * `defenderTypes` は英名辞書順でソート済みなので、与えた順序どおりに検索する。
     */
    function findDualTypeEntry(
      out: ReturnType<typeof analyzePartyCoverage>,
      types: readonly [string, string],
    ): ReturnType<typeof analyzePartyCoverage>["dualTypeCoverage"][number] | undefined {
      return out.dualTypeCoverage.find(
        (e) => e.defenderTypes[0] === types[0] && e.defenderTypes[1] === types[1],
      );
    }

    it("サザンドラ (Dark/Dragon) は Pixilate 存在確認のデータ前提を満たす", () => {
      // テスト対象の前提: サザンドラが実在し Dark/Dragon 複合タイプであること
      const hydreigon = championsPokemon.find((p) => p.name === "Hydreigon");
      expect(hydreigon).toBeDefined();
      expect(hydreigon?.types).toEqual(["Dark", "Dragon"]);
    });

    it("Pixilate + Hyper Beam は サザンドラ (Dark/Dragon) に 4 倍になる", () => {
      // Arrange
      const party = {
        myParty: [PIXILATE_MEGA_ALTARIA],
        moves: HYPER_BEAM_MOVES,
      };

      // Act
      const out = analyzePartyCoverage(party);
      const darkDragon = findDualTypeEntry(out, DARK_DRAGON);

      // Assert: Fairy は Dark 2倍 × Dragon 2倍 = 4 倍
      expect(darkDragon).toBeDefined();
      expect(darkDragon?.maxMultiplier).toBe(QUAD_EFFECTIVE);
      expect(darkDragon?.bestAttackers).toHaveLength(1);
      expect(darkDragon?.bestAttackers[0].move).toBe("Hyper Beam");
      expect(darkDragon?.bestAttackers[0].effectiveType).toBe("Fairy");
    });

    it("Pixilate + 非ノーマル技（Dragon Pulse）では effectiveType が付与されない（regression）", () => {
      // Arrange: ノーマル技でない技はタイプ変更対象外
      const party = {
        myParty: [PIXILATE_MEGA_ALTARIA],
        moves: DRAGON_PULSE_MOVES,
      };

      // Act
      const out = analyzePartyCoverage(party);

      // Assert: dualTypeCoverage の全エントリで effectiveType は未設定
      expect(out.dualTypeCoverage.length).toBeGreaterThan(0);
      for (const entry of out.dualTypeCoverage) {
        for (const attacker of entry.bestAttackers) {
          expect(attacker.effectiveType).toBeUndefined();
        }
      }
      // 攻撃タイプは Dragon のまま（Fairy に変換されていない）
      expect(out.attackingTypes.some((t) => t.type === "Dragon")).toBe(true);
      expect(out.attackingTypes.some((t) => t.type === "Fairy")).toBe(false);
    });

    it("日本語特性名（フェアリースキン）でも dualTypeCoverage に反映される", () => {
      // Arrange: 英語名 "Pixilate" と同じ挙動になるはず
      const party = {
        myParty: [PIXILATE_MEGA_ALTARIA_JA],
        moves: HYPER_BEAM_MOVES,
      };

      // Act
      const out = analyzePartyCoverage(party);
      const darkDragon = findDualTypeEntry(out, DARK_DRAGON);

      // Assert
      expect(darkDragon?.maxMultiplier).toBe(QUAD_EFFECTIVE);
      expect(darkDragon?.bestAttackers[0].effectiveType).toBe("Fairy");
    });

    it("単一 coverage と dualTypeCoverage で effectiveType が一致する（対称性）", () => {
      // Arrange: 同一パーティ・同一特性
      const party = {
        myParty: [PIXILATE_MEGA_ALTARIA],
        moves: HYPER_BEAM_MOVES,
      };

      // Act
      const out = analyzePartyCoverage(party);
      const singleDragon = out.coverage.find((c) => c.defenderType === "Dragon");
      const darkDragon = findDualTypeEntry(out, DARK_DRAGON);

      // Assert: 単一 Dragon に対して Fairy として 2 倍、複合 Dark/Dragon に対しても Fairy として 4 倍
      expect(singleDragon?.maxMultiplier).toBe(SUPER_EFFECTIVE);
      expect(singleDragon?.bestAttackers[0].effectiveType).toBe("Fairy");
      expect(darkDragon?.maxMultiplier).toBe(QUAD_EFFECTIVE);
      expect(darkDragon?.bestAttackers[0].effectiveType).toBe("Fairy");
      // 両側が同じ effectiveType であること（対称性）
      expect(singleDragon?.bestAttackers[0].effectiveType).toBe(
        darkDragon?.bestAttackers[0].effectiveType,
      );
    });
  });

  describe("learnset 追補後の攻撃タイプ", () => {
    it("技未指定のエースバーン単体で attackingTypes が空にならない", () => {
      const out = analyzePartyCoverage({ myParty: [{ name: "エースバーン" }] });
      expect(out.attackingTypes.length).toBeGreaterThan(0);
      expect(out.attackingTypes.some((t) => t.type === "Fire")).toBe(true);
    });

    it("技未指定のメガシンカ後の姿は、元のポケモンと同じ攻撃タイプになる", () => {
      const out = analyzePartyCoverage({ myParty: [{ name: "メガスターミー" }] });

      expect(out.attackingTypes.some((t) => t.type === "Water")).toBe(true);
      expect(out.attackingTypes).toEqual(
        analyzePartyCoverage({ myParty: [{ name: "スターミー" }] }).attackingTypes,
      );
    });

    it("覚える技のデータが無いポケモンは、技未指定なら attackingTypes が空になる", () => {
      expect(analyzePartyCoverage({ myParty: [{ name: "エーフィ" }] }).attackingTypes).toEqual([]);
    });

    it("タイプのないわるあがきは、どのタイプにも等倍で、攻撃タイプには数えない", () => {
      const out = analyzePartyCoverage({
        myParty: [{ name: "リザードン" }],
        moves: { リザードン: ["わるあがき"] },
      });

      expect(out.attackingTypes).toEqual([]);
      expect(out.coverage.map((c) => c.maxMultiplier)).toEqual(
        Array<number>(POKEMON_TYPE_COUNT).fill(NEUTRAL),
      );
    });
  });
});

describe("analyze_party_coverage の、特性と技の仕様の反映", () => {
  const NO_EFFECT = 0;
  const NEUTRAL = 1;
  const DOUBLE = 2;
  const QUADRUPLE = 4;

  it.each([
    {
      label: "ドラゴンスキンのメガオーダイルのはかいこうせんは、ドラゴンに抜群を取る",
      name: "メガオーダイル",
      ability: "ドラゴンスキン",
      move: "はかいこうせん",
      defenderType: "Dragon",
      effectiveType: "Dragon",
    },
    {
      label: "うるおいボイスのアシレーヌのハイパーボイスは、ほのおに抜群を取る",
      name: "アシレーヌ",
      ability: "うるおいボイス",
      move: "ハイパーボイス",
      defenderType: "Fire",
      effectiveType: "Water",
    },
    {
      label: "パルデアケンタロス(ほのお)のレイジングブルは、くさに抜群を取る",
      name: "パルデアケンタロス(ほのお)",
      ability: "いかく",
      move: "レイジングブル",
      defenderType: "Grass",
      effectiveType: "Fire",
    },
  ])("$label", async ({ name, ability, move, defenderType, effectiveType }) => {
    const { output } = await callCoverage({ myParty: [{ name, ability }], moves: { [name]: [move] } });

    expect(output.attackingTypes.map(({ type }) => type)).toEqual([effectiveType]);
    expect(multiplierOf(output, defenderType)).toBe(DOUBLE);
    expect(
      output.coverage.find((entry) => entry.defenderType === defenderType)?.bestAttackers[0].effectiveType,
    ).toBe(effectiveType);
  });

  it("フリーズドライは、みずに 2 倍、みず・じめんに 4 倍になる", async () => {
    const { output } = await callCoverage({
      myParty: [{ name: "アマルルガ" }],
      moves: { アマルルガ: ["フリーズドライ"] },
    });

    expect(multiplierOf(output, "Water")).toBe(DOUBLE);
    expect(multiplierOf(output, "Water", "Ground")).toBe(QUADRUPLE);
  });

  it("フライングプレスは、くさ・かくとうに 4 倍になる", async () => {
    const { output } = await callCoverage({
      myParty: [{ name: "ルチャブル" }],
      moves: { ルチャブル: ["フライングプレス"] },
    });

    expect(multiplierOf(output, "Grass", "Fighting")).toBe(QUADRUPLE);
  });

  it.each([
    { ability: "きもったま", expected: NEUTRAL },
    { ability: "せいしんりょく", expected: NO_EFFECT },
  ])("$ability のガルーラのはかいこうせんは、ゴーストに $expected 倍になる", async ({ ability, expected }) => {
    const { output } = await callCoverage({
      myParty: [{ name: "ガルーラ", ability }],
      moves: { ガルーラ: ["はかいこうせん"] },
    });

    expect(multiplierOf(output, "Ghost")).toBe(expected);
  });

  it("ポケモンが持てない特性も、指定どおりに反映する", async () => {
    const { output } = await callCoverage({
      myParty: [{ name: "カビゴン", ability: "きもったま" }],
      moves: { カビゴン: ["はかいこうせん"] },
    });

    expect(output.members[0].ability).toEqual({ name: "Scrappy", nameJa: "きもったま" });
    expect(multiplierOf(output, "Ghost")).toBe(NEUTRAL);
  });

  it("特性を省いたメガオーダイルは、1 つしかないドラゴンスキンで判定し、注意書きを付けない", async () => {
    const { output, textsAfterResult } = await callCoverage({
      myParty: [{ name: "メガオーダイル" }],
      moves: { メガオーダイル: ["はかいこうせん"] },
    });

    expect(output.members[0]).toMatchObject({
      name: "Mega Feraligatr",
      nameJa: "メガオーダイル",
      ability: { nameJa: "ドラゴンスキン" },
    });
    expect(multiplierOf(output, "Dragon")).toBe(DOUBLE);
    expect(textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });

  it("特性を省いたアシレーヌは特性の補正を入れずに判定し、ability を null にして知らせる", async () => {
    const { output, textsAfterResult } = await callCoverage({
      myParty: [{ name: "アシレーヌ" }],
      moves: { アシレーヌ: ["ハイパーボイス"] },
    });

    expect(output.members[0].ability).toBeNull();
    expect(output.attackingTypes.map(({ type }) => type)).toEqual(["Normal"]);
    expect(textsAfterResult).toEqual([
      "注意\n- アシレーヌは特性が 2 つ以上あり、指定がないため、攻撃範囲に特性の補正を入れていません。ability を指定すると反映します。",
      TOOL_RESPONSE_HINT_TEXT,
    ]);
  });

  it("倍率に使わない持ち物は、存在しない名前でもエラーにしない", async () => {
    const { output } = await callCoverage({ myParty: [{ name: "ガブリアス", item: "存在しない持ち物" }] });

    expect(output.members.map(({ nameJa }) => nameJa)).toEqual(["ガブリアス"]);
  });

  it("説明に、特性を省いたときの扱いと、倍率に含めない効果を書く", () => {
    expect(coverageTool.description).toContain("特性が 1 つしかないポケモンはその特性で判定する");
    expect(coverageTool.description).toContain("members の ability を null にして注意書きで知らせる");
    expect(coverageTool.description).toContain(
      "防御側の特性、持ち物、天候、フィールド、技が失敗する条件は、カバレッジの倍率に含めない",
    );
    expect(coverageTool.description).toContain("固定ダメージの技と一撃必殺の技も、タイプ相性の倍率で数える");
  });
});

describe("analyze_party_coverage の、メンバーの技の指定", () => {
  const EARTHQUAKE_SUPER_EFFECTIVE = ["Electric", "Fire", "Poison", "Rock", "Steel"];
  const GARCHOMP = { name: "ガブリアス", ability: "さめはだ" };
  const SNORLAX = { name: "カビゴン", ability: "めんえき" };

  function attackingTypesOf(output: PartyCoverageOutput): string[] {
    return output.attackingTypes.map(({ type }) => type);
  }

  function superEffectiveTypesOf(output: PartyCoverageOutput): string[] {
    return output.coverage
      .filter(({ maxMultiplier }) => maxMultiplier > EFFECTIVE_THRESHOLD)
      .map(({ defenderType }) => defenderType)
      .sort();
  }

  it("メンバーに指定した技だけで調べる", async () => {
    const { output } = await callCoverage({ myParty: [{ ...GARCHOMP, moves: ["じしん"] }] });

    expect(output.members[0].moveSource).toBe("specified");
    expect(attackingTypesOf(output)).toEqual(["Ground"]);
    expect(superEffectiveTypesOf(output)).toEqual(EARTHQUAKE_SUPER_EFFECTIVE);
  });

  it.each([
    ["メンバーの moves を空にする", { myParty: [{ ...GARCHOMP, moves: [] }] }],
    ["引数の moves を空にする", { myParty: [GARCHOMP], moves: { ガブリアス: [] } }],
  ])("%sと、省略したときと同じく覚える攻撃技すべてで調べる", async (_label, args) => {
    const { output: omitted } = await callCoverage({ myParty: [GARCHOMP] });
    const { output } = await callCoverage(args);

    expect(omitted.members[0].moveSource).toBe("learnset");
    expect(attackingTypesOf(omitted)).toEqual(expect.arrayContaining(["Dragon", "Fire", "Ground"]));
    expect(output).toEqual(omitted);
  });

  it("変化技だけを指定したメンバーは、攻撃のタイプにも倍率にも何も足さない", async () => {
    const attacker = { ...GARCHOMP, moves: ["じしん"] };
    const { output: alone } = await callCoverage({ myParty: [attacker] });
    const { output } = await callCoverage({
      myParty: [attacker, { ...SNORLAX, moves: ["つるぎのまい"] }],
    });

    expect(output.members[1].moveSource).toBe("specified");
    expect(output.attackingTypes).toEqual(alone.attackingTypes);
    expect(output.coverage).toEqual(alone.coverage);
    expect(output.dualTypeCoverage).toEqual(alone.dualTypeCoverage);
  });

  it("覚えない技でも、存在する技なら指定どおりに調べる", async () => {
    const learnset = getLearnset("Snorlax") ?? [];
    expect(learnset.length).toBeGreaterThan(0);
    expect(learnset).not.toContain("Freeze-Dry");

    const { output } = await callCoverage({ myParty: [{ ...SNORLAX, moves: ["フリーズドライ"] }] });

    expect(attackingTypesOf(output)).toEqual(["Ice"]);
  });

  it("引数の moves とメンバーの moves の両方があれば、引数の moves を使う", async () => {
    const { output } = await callCoverage({
      myParty: [{ ...GARCHOMP, moves: ["げきりん"] }],
      moves: { ガブリアス: ["じしん"] },
    });

    expect(attackingTypesOf(output)).toEqual(["Ground"]);
  });

  it("引数の moves が空の配列なら、メンバーの moves を使う", async () => {
    const { output } = await callCoverage({
      myParty: [{ ...GARCHOMP, moves: ["げきりん"] }],
      moves: { ガブリアス: [] },
    });

    expect(output.members[0].moveSource).toBe("specified");
    expect(attackingTypesOf(output)).toEqual(["Dragon"]);
  });

  it.each([
    ["メンバーの moves", { myParty: [{ ...GARCHOMP, moves: ["じしそ"] }] }],
    [
      "引数の moves で上書きされるメンバーの moves",
      { myParty: [{ ...GARCHOMP, moves: ["じしそ"] }], moves: { ガブリアス: ["げきりん"] } },
    ],
    ["パーティにいないポケモンの moves", { myParty: [GARCHOMP], moves: { カビゴン: ["じしそ"] } }],
  ])("%s に存在しない技があれば、似た名前の候補を付けてエラーにする", async (_label, args) => {
    await expect(callCoverage(args)).rejects.toThrow(/技「じしそ」が見つかりません。 もしかして: .*じしん/);
  });

  it("同じポケモンが 2 匹いて技が違えば、それぞれの技で調べる", async () => {
    const { output } = await callCoverage({
      myParty: [
        { ...GARCHOMP, moves: ["じしん"] },
        { ...GARCHOMP, moves: ["げきりん"] },
      ],
    });

    expect(attackingTypesOf(output)).toEqual(["Dragon", "Ground"]);
  });

  it("覚える技のデータがないポケモンは、技を指定しなければ moveSource が null になり、指定すれば調べる", async () => {
    const espeon = { name: "エーフィ", ability: "マジックミラー" };
    const { output: unchecked } = await callCoverage({ myParty: [espeon] });
    const { output: checked } = await callCoverage({ myParty: [{ ...espeon, moves: ["サイコキネシス"] }] });

    expect(unchecked.members[0].moveSource).toBeNull();
    expect(unchecked.attackingTypes).toEqual([]);
    expect(checked.members[0].moveSource).toBe("specified");
    expect(attackingTypesOf(checked)).toEqual(["Psychic"]);
  });

  it("説明に、技を選ぶ順番と moveSource の意味を書く", () => {
    expect(coverageTool.description).toContain(
      "技は、引数の moves、myParty 各メンバーの moves、覚える攻撃技すべての順に、指定のあるものを使う",
    );
    expect(coverageTool.description).toContain("どの技で調べたかを members の moveSource に返す");
  });
});

describe("analyze_party_coverage の、メガシンカ前の姿で調べたことの注意書き", () => {
  const CHARIZARD = { name: "リザードン", ability: "もうか" };
  const CHARIZARD_WITH_STONE_X = { ...CHARIZARD, item: "リザードナイトＸ" };
  const STONE_X_NOTICE =
    "リザードンはリザードナイトXを持っていますが、メガシンカ前の姿で調べています。メガシンカ後は、name に「メガリザードンX」、ability に「かたいツメ」を指定すると調べられます。";
  const ABILITY_NOTICE =
    "リザードンは特性が 2 つ以上あり、指定がないため、攻撃範囲に特性の補正を入れていません。ability を指定すると反映します。";
  const LEARNSET_NOTICE =
    "エーフィは覚える技のデータがないため、攻撃範囲に含めていません。技を覚えないという意味ではありません。moves にエーフィの技を指定すると、攻撃範囲に含められます。";

  it("メガストーンを持つリザードンは、結果を変えずに、メガシンカ後の名前と特性を案内する", async () => {
    const withStone = await coverageTool.handler({ myParty: [CHARIZARD_WITH_STONE_X] });
    const withoutItem = await coverageTool.handler({ myParty: [CHARIZARD] });
    const [result, ...textsAfterResult] = withStone.content.map(({ text }) => text);

    expect(withoutItem.content.map(({ text }) => text)).toEqual([result, TOOL_RESPONSE_HINT_TEXT]);
    expect(textsAfterResult).toEqual([`注意\n- ${STONE_X_NOTICE}`, TOOL_RESPONSE_HINT_TEXT]);
  });

  it("メガリザードンＸを渡すと知らせない", async () => {
    const { textsAfterResult } = await callCoverage({
      myParty: [{ name: "メガリザードンＸ", ability: "かたいツメ", item: "リザードナイトＸ" }],
    });

    expect(textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });

  it("メガシンカ、特性、覚える技のデータの順に知らせる", async () => {
    const { textsAfterResult } = await callCoverage({
      myParty: [
        { name: "エーフィ", ability: "マジックミラー" },
        { name: "リザードン", item: "リザードナイトＸ" },
      ],
    });

    expect(textsAfterResult).toEqual([
      `注意\n- ${STONE_X_NOTICE}\n- ${ABILITY_NOTICE}\n- ${LEARNSET_NOTICE}`,
      TOOL_RESPONSE_HINT_TEXT,
    ]);
  });

  it.each(["存在しない持ち物", ""])("持ち物が「%s」でも、エラーにせず、知らせない", async (item) => {
    const { textsAfterResult } = await callCoverage({ myParty: [{ ...CHARIZARD, item }] });

    expect(textsAfterResult).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });

  it("データにないポケモン名がまざると、注意書きを付けずにエラーだけを返す", async () => {
    const { isError, content } = await coverageTool.handler({
      myParty: [CHARIZARD_WITH_STONE_X, { name: "ソニック" }],
    });

    expect(isError).toBe(true);
    expect(content.map(({ text }) => text)).toEqual([
      expect.stringContaining("ポケモン「ソニック」が見つかりません"),
    ]);
  });
});

describe("analyze_party_coverage の、引数の moves のキー", () => {
  it.each([
    { name: "ガブリアス", key: "Garchomp" },
    { name: "Garchomp", key: "ガブリアス" },
    { name: "Garchomp", key: "Ｇａｒｃｈｏｍｐ" },
    { name: "メガリザードンY", key: "メガリザードンＹ" },
    { name: "ギルガルド(シールドフォルム)", key: "ギルガルド（シールドフォルム）" },
    { name: "ギルガルド(シールドフォルム)", key: "Aegislash" },
  ])("myParty の $name の技を、$key をキーにして指定できる", async ({ name, key }) => {
    const { output } = await callCoverage({ myParty: [{ name }], moves: { [key]: ["つばめがえし"] } });

    expect(output.members.map(({ moveSource }) => moveSource)).toEqual(["specified"]);
    expect(output.attackingTypes.map(({ type }) => type)).toEqual(["Flying"]);
  });

  it.each([
    {
      label: "パーティにいないポケモンだけを書く",
      name: "ガブリアス",
      moves: { カビゴン: ["のしかかり"] },
      absent: "「カビゴン」",
    },
    {
      label: "パーティにいないポケモンを 2 匹書く",
      name: "ガブリアス",
      moves: { カビゴン: ["のしかかり"], ミミッキュ: ["かげうち"] },
      absent: "「カビゴン」「ミミッキュ」",
    },
    {
      label: "パーティにいるポケモンといないポケモンを書く",
      name: "ガブリアス",
      moves: { ガブリアス: ["じしん"], カビゴン: ["のしかかり"] },
      absent: "「カビゴン」",
    },
    {
      label: "フォルムが違うポケモンを書く",
      name: "ギルガルド(シールドフォルム)",
      moves: { "ギルガルド(ブレードフォルム)": ["せいなるつるぎ"] },
      absent: "「ギルガルド(ブレードフォルム)」",
    },
  ])("$labelと、結果を返さずにエラーにする", async ({ name, moves, absent }) => {
    const { isError, content } = await coverageTool.handler({ myParty: [{ name }], moves });

    expect(isError).toBe(true);
    expect(content.map(({ text }) => JSON.parse(text))).toEqual([
      {
        error:
          `moves に指定したポケモン${absent}は myParty にいません。`
          + "moves のキーには myParty にいるポケモンの名前を指定してください。"
          + `myParty にいるポケモン: ${name}`,
      },
    ]);
  });

  it("同じポケモンを日本語名と英語名の両方で書くと、後ろの指定を使う", async () => {
    const { output } = await callCoverage({
      myParty: [{ name: "ガブリアス" }],
      moves: { ガブリアス: ["じしん"], Garchomp: ["げきりん"] },
    });

    expect(output.attackingTypes.map(({ type }) => type)).toEqual(["Dragon"]);
  });

  it("キーを 1 つも書かなければ、moves を省いたときと同じ結果を返す", async () => {
    const myParty = [{ name: "ガブリアス" }];

    expect(await callCoverage({ myParty, moves: {} })).toEqual(await callCoverage({ myParty }));
  });

  it("moves の説明に、パーティにいないポケモンとフォルムが違うポケモンの扱いを書く", () => {
    expect(coverageTool.schema.moves.description).toContain(
      "myParty にいないポケモンをキーに書くとエラーになる。"
        + "フォルムが違うポケモンも、myParty にいないものとして扱う。",
    );
  });
});

describe("analyze_party_coverage と calculate_damage_single の一致", () => {
  const ATTACKERS = [
    { name: "ニンフィア", ability: "フェアリースキン" },
    { name: "アマルルガ", ability: "フリーズスキン" },
    { name: "メガカイロス", ability: "スカイスキン" },
    { name: "メガオーダイル", ability: "ドラゴンスキン" },
    { name: "アシレーヌ", ability: "うるおいボイス" },
    { name: "ガルーラ", ability: "きもったま" },
    { name: "メガメガニウム", ability: "メガソーラー" },
    { name: "パルデアケンタロス(みず)", ability: "いかく" },
    { name: "モルペコ(はらぺこもよう)", ability: "はらぺこスイッチ" },
    { name: "カビゴン", ability: "めんえき" },
  ];
  const MOVES = [
    "はかいこうせん",
    "ハイパーボイス",
    "フリーズドライ",
    "フライングプレス",
    "じしん",
    "インファイト",
    "ウェザーボール",
    "レイジングブル",
    "オーラぐるま",
    "ぜったいれいど",
    "サイコキネシス",
  ];
  /** 倍率に関わらない特性にするのは、攻撃範囲が防御側の特性を含めないため。 */
  const DEFENDER_ABILITY = "にげあし";
  const defenders = [
    ...new Map(championsPokemon.map((entry) => [[...entry.types].sort().join(), entry])).values(),
  ];

  it.each(ATTACKERS)("$ability の $name の倍率と技のタイプが、実在するタイプの組すべてで一致する", async (attacker) => {
    const mismatches: string[] = [];
    for (const moveName of MOVES) {
      const { output } = await callCoverage({ myParty: [attacker], moves: { [attacker.name]: [moveName] } });
      const [{ type: attackingType }] = output.attackingTypes;
      for (const { nameJa, types } of defenders) {
        const { content } = await damageTool.handler({
          attacker,
          defender: { name: nameJa, ability: DEFENDER_ABILITY },
          moveName,
        });
        const { typeMultiplier, moveType } = JSON.parse(content[0].text) as {
          typeMultiplier: number;
          moveType: string;
        };
        if (typeMultiplier !== multiplierOf(output, ...types) || moveType !== attackingType) {
          mismatches.push(`${moveName} → ${nameJa}`);
        }
      }
    }

    expect(defenders.length).toBeGreaterThan(0);
    expect(mismatches).toEqual([]);
  });
});
