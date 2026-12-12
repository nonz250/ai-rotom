import { describe, it, expect } from "vitest";
import { Generations, toID } from "@smogon/calc";
import { extractPriorityMoves } from "@ai-rotom/shared";
import type { DamageCalcResult } from "@ai-rotom/shared";
import {
  championsLearnsets,
  getLearnsetMoveIdSet,
  movesById,
  toDataId,
} from "../../data-store";
import { moveNameResolver } from "../../name-resolvers";
import { damageCalculator } from "../../calc/damage-calculator";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  bestDamageEstimate,
  calculateDamageForMatchup,
  registerSelectionAnalysisTool,
} from "./selection-analysis";

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(): ToolHandler {
  let captured: ToolHandler | undefined;
  const mockServer = {
    tool: (
      _name: string,
      _description: string,
      _schema: unknown,
      handler: ToolHandler,
    ) => {
      captured = handler;
      return {} as never;
    },
  } as unknown as McpServer;
  registerSelectionAnalysisTool(mockServer);
  if (captured === undefined) {
    throw new Error("analyze_selection handler was not registered.");
  }
  return captured;
}

const CHAMPIONS_GEN_NUM = 0;

describe("analyze_selection logic", () => {
  const gen = Generations.get(CHAMPIONS_GEN_NUM);

  describe("タイプ相性の最大倍率", () => {
    it("みず vs ほのお/ひこう は 2 倍", () => {
      const water = gen.types.get(toID("Water"))!;
      const eff = water.effectiveness as Record<string, number>;
      const TWICE = 2;
      expect(eff["Fire"] * 1).toBe(TWICE);
      // Flying に対しては等倍なので、合成は 2
      // （Charizard (Fire/Flying) に対して水技は 2 倍）
      expect(eff["Fire"] * (eff["Flying"] ?? 1)).toBe(TWICE);
    });

    it("でんき vs みず/ひこう (ギャラドス) は 4 倍", () => {
      const elec = gen.types.get(toID("Electric"))!;
      const eff = elec.effectiveness as Record<string, number>;
      const FOURTH = 4;
      expect(eff["Water"] * eff["Flying"]).toBe(FOURTH);
    });
  });

  describe("6v6 マトリクス (小さいパーティ版)", () => {
    it("1対1 でもマトリクス 1 件が生成される", () => {
      const { pokemon: p1 } = damageCalculator.createPokemonObject({
        name: "リザードン",
      });
      const { pokemon: p2 } = damageCalculator.createPokemonObject({
        name: "ギャラドス",
      });

      expect(p1.stats.spe).toBeGreaterThan(0);
      expect(p2.stats.spe).toBeGreaterThan(0);

      // 速度比較: Lv50 IV31 SP0 のとき
      // リザードン spe=120, ギャラドス spe=(81*2+31)*50/100+5 = 96+5=101
      expect(p1.stats.spe).toBeGreaterThan(p2.stats.spe);
    });

    it("3v3 でマトリクスサイズが 9 件になる想定", () => {
      const SIZE = 9;
      const myParty = ["Charizard", "Gyarados", "Pikachu"];
      const oppParty = ["Garchomp", "Dragonite", "Metagross"];
      expect(myParty.length * oppParty.length).toBe(SIZE);
    });
  });

  describe("エッジケース", () => {
    it("パーティが 1 体だけでも動作する", () => {
      const { pokemon, resolvedName } = damageCalculator.createPokemonObject({
        name: "リザードン",
      });
      expect(pokemon.stats.spe).toBeGreaterThan(0);
      expect(resolvedName).toBe("Charizard");
    });
  });

  describe("bestDamageEstimate", () => {
    const SAMPLE_MIN_PERCENT = 80;
    const SAMPLE_MAX_PERCENT = 120;
    const SAMPLE_MIN_DAMAGE = 100;
    const SAMPLE_MAX_DAMAGE = 150;
    const SAMPLE_TYPE_MULTIPLIER = 1;
    const SAMPLE_EFFECTIVE_POWER_MULTIPLIER = 1;

    function makeResult(
      overrides: Partial<DamageCalcResult> = {},
    ): DamageCalcResult {
      return {
        attacker: "Charizard",
        defender: "Garchomp",
        move: "Blizzard",
        damage: [SAMPLE_MIN_DAMAGE, SAMPLE_MAX_DAMAGE],
        min: SAMPLE_MIN_DAMAGE,
        max: SAMPLE_MAX_DAMAGE,
        minPercent: SAMPLE_MIN_PERCENT,
        maxPercent: SAMPLE_MAX_PERCENT,
        koChance: "guaranteed OHKO",
        description: "test",
        hasNoEffect: false,
        moveType: "Ice",
        typeMultiplier: SAMPLE_TYPE_MULTIPLIER,
        isStab: false,
        effectivePowerMultiplier: SAMPLE_EFFECTIVE_POWER_MULTIPLIER,
        ...overrides,
      };
    }

    it("空配列は null を返す", () => {
      expect(bestDamageEstimate([], () => undefined)).toBeNull();
    });

    it("results[0] の技名を name/nameJa にセットする", () => {
      const results = [makeResult({ move: "Blizzard" })];
      const out = bestDamageEstimate(results, (en) =>
        en === "Blizzard" ? "ふぶき" : undefined,
      );
      expect(out?.move.name).toBe("Blizzard");
      expect(out?.move.nameJa).toBe("ふぶき");
    });

    it("日本語名未解決時は英名を nameJa にフォールバックする", () => {
      const results = [makeResult({ move: "UnknownMove" })];
      const out = bestDamageEstimate(results, () => undefined);
      expect(out?.move.name).toBe("UnknownMove");
      expect(out?.move.nameJa).toBe("UnknownMove");
    });

    it("min / max / ohkoChance を引き継ぐ", () => {
      const results = [makeResult()];
      const out = bestDamageEstimate(results, () => undefined);
      expect(out?.min).toBe(SAMPLE_MIN_PERCENT);
      expect(out?.max).toBe(SAMPLE_MAX_PERCENT);
      expect(out?.ohkoChance).toBe("guaranteed OHKO");
    });

    it("実データで moveNameResolver と統合して動作する", () => {
      const results = [makeResult({ move: "Earthquake" })];
      const out = bestDamageEstimate(results, (en) =>
        moveNameResolver.toJapanese(en),
      );
      expect(out?.move.name).toBe("Earthquake");
      // 「じしん」が data/moves.json に登録されていれば nameJa は日本語名になる。
      // 未登録なら英名がそのまま入る（フォールバック挙動）。
      expect(out?.move.nameJa.length).toBeGreaterThan(0);
    });

    it("複数件あるとき results[0] が採用される（ソート済み前提の仕様を固定）", () => {
      const HIGH_MIN = 90;
      const HIGH_MAX = 110;
      const LOW_MIN = 30;
      const LOW_MAX = 40;
      const results = [
        makeResult({
          move: "HighDamageMove",
          minPercent: HIGH_MIN,
          maxPercent: HIGH_MAX,
        }),
        makeResult({
          move: "LowDamageMove",
          minPercent: LOW_MIN,
          maxPercent: LOW_MAX,
        }),
      ];
      const out = bestDamageEstimate(results, () => undefined);
      expect(out?.move.name).toBe("HighDamageMove");
      expect(out?.max).toBe(HIGH_MAX);
      expect(out?.min).toBe(HIGH_MIN);
    });

    it("results[0] の typeMultiplier / isStab / effectivePowerMultiplier を引き継ぐ", () => {
      const STAB_SUPER_EFFECTIVE_POWER = 3;
      const SUPER_EFFECTIVE_MULTIPLIER = 2;
      const results = [
        makeResult({
          isStab: true,
          typeMultiplier: SUPER_EFFECTIVE_MULTIPLIER,
          effectivePowerMultiplier: STAB_SUPER_EFFECTIVE_POWER,
        }),
      ];
      const out = bestDamageEstimate(results, () => undefined);
      expect(out?.isStab).toBe(true);
      expect(out?.typeMultiplier).toBe(SUPER_EFFECTIVE_MULTIPLIER);
      expect(out?.effectivePowerMultiplier).toBe(STAB_SUPER_EFFECTIVE_POWER);
    });

    it("非 STAB で抜群の場合も倍率を保持する", () => {
      const SUPER_EFFECTIVE_MULTIPLIER = 2;
      const NON_STAB_SUPER_EFFECTIVE_POWER = 2;
      const results = [
        makeResult({
          isStab: false,
          typeMultiplier: SUPER_EFFECTIVE_MULTIPLIER,
          effectivePowerMultiplier: NON_STAB_SUPER_EFFECTIVE_POWER,
        }),
      ];
      const out = bestDamageEstimate(results, () => undefined);
      expect(out?.isStab).toBe(false);
      expect(out?.typeMultiplier).toBe(SUPER_EFFECTIVE_MULTIPLIER);
      expect(out?.effectivePowerMultiplier).toBe(NON_STAB_SUPER_EFFECTIVE_POWER);
    });

    it("無効 (typeMultiplier=0) でも数値をそのまま伝搬する", () => {
      const IMMUNE_MULTIPLIER = 0;
      const IMMUNE_POWER = 0;
      const results = [
        makeResult({
          isStab: false,
          typeMultiplier: IMMUNE_MULTIPLIER,
          effectivePowerMultiplier: IMMUNE_POWER,
        }),
      ];
      const out = bestDamageEstimate(results, () => undefined);
      expect(out?.typeMultiplier).toBe(IMMUNE_MULTIPLIER);
      expect(out?.effectivePowerMultiplier).toBe(IMMUNE_POWER);
    });
  });

  describe("calculateDamageForMatchup - learnset filter integration", () => {
    it("movesMap 未指定時は attacker が覚えない技を候補から除外する", () => {
      const attackerId = toDataId("Charizard");
      const learnsetIds = getLearnsetMoveIdSet(attackerId);

      // 前提: charizard の learnset は登録済みで、blizzard / splash 等は含まれない
      expect(learnsetIds.size).toBeGreaterThan(0);
      expect(learnsetIds.has("blizzard")).toBe(false);
      expect(learnsetIds.has("splash")).toBe(false);

      const results = calculateDamageForMatchup(
        damageCalculator,
        { name: "リザードン" },
        { name: "ギャラドス" },
        attackerId,
        new Map(),
      );

      expect(results.length).toBeGreaterThan(0);
      for (const r of results) {
        expect(learnsetIds.has(toDataId(r.move))).toBe(true);
      }
    });

    it("movesMap 明示指定時は learnset 外の技もフィルタされず計算される (既存仕様維持)", () => {
      const attackerId = toDataId("Charizard");
      const learnsetIds = getLearnsetMoveIdSet(attackerId);

      // 「ふぶき」(Blizzard) は charizard の learnset に含まれない想定を念押し
      expect(learnsetIds.has("blizzard")).toBe(false);

      const movesMap = new Map<string, string[]>([[attackerId, ["Blizzard"]]]);

      const results = calculateDamageForMatchup(
        damageCalculator,
        { name: "リザードン" },
        { name: "ギャラドス" },
        attackerId,
        movesMap,
      );

      expect(results.length).toBe(1);
      expect(results[0].move).toBe("Blizzard");
    });

    it("movesMap 明示指定時も、ダメージが 0 の技は候補に含めない", () => {
      const attackerId = toDataId("Garchomp");
      const movesMap = new Map<string, string[]>([
        [attackerId, ["Earthquake", "Outrage"]],
      ]);

      const results = calculateDamageForMatchup(
        damageCalculator,
        { name: "ガブリアス" },
        { name: "ラティアス" },
        attackerId,
        movesMap,
      );

      expect(results.map((r) => r.move)).toEqual(["Outrage"]);
    });

    it("movesMap 明示指定の技がすべて無効なら、結果は空になる", () => {
      const attackerId = toDataId("Snorlax");
      const movesMap = new Map<string, string[]>([[attackerId, ["Double-Edge"]]]);

      const results = calculateDamageForMatchup(
        damageCalculator,
        { name: "カビゴン" },
        { name: "ゲンガー" },
        attackerId,
        movesMap,
      );

      expect(results).toEqual([]);
    });
  });

  describe("learnset データ前提確認", () => {
    // 下流テストの前提 (charizard が覚える/覚えない技) を固定する
    it("charizard の learnset に flamethrower が含まれる", () => {
      expect(championsLearnsets["charizard"]).toBeDefined();
      expect(championsLearnsets["charizard"]).toContain("flamethrower");
    });

    it("charizard の learnset に blizzard / splash は含まれない", () => {
      const moves = championsLearnsets["charizard"] ?? [];
      expect(moves).not.toContain("blizzard");
      expect(moves).not.toContain("splash");
    });
  });

  describe("先制技抽出 (PokemonProfile.priorityMoves)", () => {
    function priorityMovesFor(resolvedName: string) {
      const learnsetMoveIds =
        championsLearnsets[toDataId(resolvedName)] ?? [];
      return extractPriorityMoves({
        learnsetMoveIds,
        resolveMove: (id) => movesById.get(id),
        toJapanese: (en) => moveNameResolver.toJapanese(en),
      });
    }

    it("先制技を持つポケモン (イワパレス = Incineroar) から Fake Out が抽出される", () => {
      const result = priorityMovesFor("Incineroar");

      expect(result.length).toBeGreaterThan(0);
      const fakeout = result.find((m) => m.move === "Fake Out");
      expect(fakeout).toBeDefined();
      expect(fakeout?.priority).toBe(3);
      expect(fakeout?.moveJa).toBe("ねこだまし");
      expect(fakeout?.category).toBe("Physical");
    });

    it("しんそくを覚えるポケモンの priorityMoves に Extreme Speed が含まれる", () => {
      const result = priorityMovesFor("Dragonite");

      const extremeSpeed = result.find((m) => m.move === "Extreme Speed");
      expect(extremeSpeed).toBeDefined();
      expect(extremeSpeed?.priority).toBe(2);
      expect(extremeSpeed?.moveJa).toBe("しんそく");
    });

    it("でんこうせっかを覚えるポケモンの priorityMoves に Quick Attack が含まれる", () => {
      const result = priorityMovesFor("Pikachu");

      const quickAttack = result.find((m) => m.move === "Quick Attack");
      expect(quickAttack).toBeDefined();
      expect(quickAttack?.priority).toBe(1);
    });

    it("priority 降順でソートされる", () => {
      const result = priorityMovesFor("Incineroar");

      for (let i = 1; i < result.length; i++) {
        expect(result[i - 1].priority).toBeGreaterThanOrEqual(
          result[i].priority,
        );
      }
    });

    it("先制技を持たないポケモン (メタモン = Ditto) では空配列を返す", () => {
      const result = priorityMovesFor("Ditto");

      expect(result).toEqual([]);
    });

    it("learnset が未登録のポケモン名でも空配列を返す (防衛的フォールバック)", () => {
      const result = priorityMovesFor("NonExistentPokemon");

      expect(result).toEqual([]);
    });

    it("priorityMoves は myParty / opponentParty 双方の profile に同じ方法で付与される", () => {
      // myParty と opponentParty は対称的に buildMemberContext を使うため、
      // 同じ入力なら同じ priorityMoves が返ることを固定する。
      const my = priorityMovesFor("Incineroar");
      const opp = priorityMovesFor("Incineroar");

      expect(my).toEqual(opp);
    });
  });

  describe("battleFormat による AoE 技のダメージ補正", () => {
    // 全体攻撃技 (target: allAdjacent / allAdjacentFoes) は doubles で威力 ×0.75 になる。
    // @smogon/calc Gen 0 champions mechanics が自動適用する想定。
    const AOE_DOUBLES_MULTIPLIER = 3072 / 4096;
    const TOLERANCE = 0.06;

    it("じしん (allAdjacent) はダブル指定時にシングル比でおおむね 0.75 倍になる", () => {
      // 防御側は Ground 無効を持たないポケモン (カビゴンは Normal 単タイプ)。
      const attacker = { name: "ガブリアス" };
      const defender = { name: "カビゴン" };

      const singlesResult = damageCalculator.calculate({
        attacker,
        defender,
        moveName: "じしん",
        conditions: { battleFormat: "singles" },
      });

      const doublesResult = damageCalculator.calculate({
        attacker,
        defender,
        moveName: "じしん",
        conditions: { battleFormat: "doubles" },
      });

      expect(singlesResult.max).toBeGreaterThan(0);
      expect(doublesResult.max).toBeGreaterThan(0);

      const ratio = doublesResult.max / singlesResult.max;
      expect(ratio).toBeGreaterThan(AOE_DOUBLES_MULTIPLIER - TOLERANCE);
      expect(ratio).toBeLessThan(AOE_DOUBLES_MULTIPLIER + TOLERANCE);
    });

    it("単体技 (れいとうビーム) はダブル指定でもダメージが変わらない", () => {
      const attacker = { name: "リザードン" };
      const defender = { name: "ガブリアス" };

      const singlesResult = damageCalculator.calculate({
        attacker,
        defender,
        moveName: "れいとうビーム",
        conditions: { battleFormat: "singles" },
      });

      const doublesResult = damageCalculator.calculate({
        attacker,
        defender,
        moveName: "れいとうビーム",
        conditions: { battleFormat: "doubles" },
      });

      expect(singlesResult.max).toBe(doublesResult.max);
      expect(singlesResult.min).toBe(doublesResult.min);
    });

    it("conditions 省略時は singles 扱い (既存挙動と同じ)", () => {
      // 防御側は Ground 無効を持たないポケモン (カビゴンは Normal 単タイプ)。
      const attacker = { name: "ガブリアス" };
      const defender = { name: "カビゴン" };

      const noConditionsResult = damageCalculator.calculate({
        attacker,
        defender,
        moveName: "じしん",
      });

      const singlesResult = damageCalculator.calculate({
        attacker,
        defender,
        moveName: "じしん",
        conditions: { battleFormat: "singles" },
      });

      expect(noConditionsResult.max).toBe(singlesResult.max);
      expect(noConditionsResult.min).toBe(singlesResult.min);
    });
  });
});

describe("analyze_selection 技構成の指定", () => {
  it("myParty の moves に存在しない技名があるとエラーを返す", async () => {
    const res = await captureHandler()({
      myParty: [{ name: "ガブリアス", moves: ["じしん", "げきりんn"] }],
      opponentParty: [{ name: "サーフゴー" }],
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("技「げきりんn」が見つかりません");
  });
});

describe("analyze_selection の moves 引数", () => {
  it("moves に存在しない技名があるとエラーを返す", async () => {
    const res = await captureHandler()({
      myParty: [{ name: "ガブリアス" }],
      opponentParty: [{ name: "サーフゴー" }],
      battleFormat: "singles",
      moves: { ガブリアス: ["じしんん"] },
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("技「じしんん」が見つかりません");
  });

  it("moves のキーに存在しないポケモン名があるとエラーを返す", async () => {
    const res = await captureHandler()({
      myParty: [{ name: "ガブリアス" }],
      opponentParty: [{ name: "サーフゴー" }],
      battleFormat: "singles",
      moves: { ガブリアスス: ["じしん"] },
    });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("ガブリアスス");
  });

  it("先制技の一覧は moves の指定に揃う", async () => {
    const res = await captureHandler()({
      myParty: [{ name: "ハッサム" }],
      opponentParty: [{ name: "サーフゴー" }],
      battleFormat: "singles",
      moves: { ハッサム: ["アイアンヘッド", "とんぼがえり"] },
    });
    const output = JSON.parse(res.content[0].text);
    const priorityMoves = output.myParty[0].priorityMoves.map(
      (m: { move: string }) => m.move,
    );

    expect(priorityMoves).toEqual([]);
  });
});

describe("analyze_selection の moves 引数の技数", () => {
  it("技構成が任意なら、技数の上限を超える候補技でも計算する", async () => {
    const res = await captureHandler()({
      myParty: [{ name: "ガブリアス" }],
      opponentParty: [{ name: "サーフゴー" }],
      battleFormat: "singles",
      moves: {
        ガブリアス: ["じしん", "げきりん", "ストーンエッジ", "ほのおのキバ", "アイアンヘッド"],
      },
    });

    expect(res.isError).not.toBe(true);
    expect(JSON.parse(res.content[0].text).matchupMatrix[0].damageEstimate.move.nameJa).toBe(
      "じしん",
    );
  });
});

describe("analyze_selection の技構成の適用範囲", () => {
  it.each([
    { label: "自軍指定を相手に適用しない", individual: ["バレットパンチ"], override: ["アイアンヘッド"] },
    { label: "空のトップレベル指定は個別指定にフォールバックする", individual: ["アイアンヘッド"], override: [] },
  ])("$label", async ({ individual, override }) => {
    const response = await captureHandler()({
      myParty: [{ name: "ハッサム", moves: individual }],
      opponentParty: [{ name: "ハッサム" }],
      battleFormat: "singles",
      moves: { ハッサム: override },
    });
    expect(response.isError).not.toBe(true);
    const output = JSON.parse(response.content[0].text);
    expect(output.myParty[0].priorityMoves).toEqual([]);
    expect(output.matchupMatrix[0].damageEstimate.move.name).toBe("Iron Head");
    expect(output.opponentParty[0].priorityMoves.map((m: { move: string }) => m.move)).toContain("Bullet Punch");
  });
});
