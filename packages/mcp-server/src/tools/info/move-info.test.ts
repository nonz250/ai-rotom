import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { championsMoves, movesById, toDataId } from "../../data-store";
import { moveNameResolver } from "../../name-resolvers";
import { registerMoveInfoTool, type MoveInfoOutput } from "./move-info";

const FLAMETHROWER_BASE_POWER = 90;
const FLAMETHROWER_ACCURACY = 100;
const MAKE_IT_RAIN_ACCURACY = 95;
const ROCK_SLIDE_BASE_POWER = 75;
const NORMAL_PRIORITY = 0;
const ACCELEROCK_PRIORITY = 1;
const UNFIXED_BASE_POWER = 0;
const ICICLE_SPEAR_BASE_POWER_PER_HIT = 25;
const TRIPLE_AXEL_FIRST_HIT_BASE_POWER = 20;
const WATER_SPOUT_FULL_HP_BASE_POWER = 150;
const STORED_POWER_UNBOOSTED_BASE_POWER = 20;

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureTool(): { description: string; handler: ToolHandler } {
  let description = "";
  let handler: ToolHandler | undefined;
  const mockServer = {
    tool: (_name: string, d: string, _schema: unknown, h: ToolHandler) => {
      description = d;
      handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerMoveInfoTool(mockServer);
  if (handler === undefined) {
    throw new Error("get_move_info handler was not registered.");
  }
  return { description, handler };
}

async function getMoveInfo(name: string): Promise<MoveInfoOutput> {
  const res = await captureTool().handler({ name });
  if (res.isError === true) {
    throw new Error(res.content[0].text);
  }
  return JSON.parse(res.content[0].text);
}

describe("get_move_info の結果", () => {
  it.each(["かえんほうしゃ", "Flamethrower"])(
    "%s の名前・タイプ・分類・威力・命中・優先度・対象・性質だけを返す",
    async (name) => {
      const info = await getMoveInfo(name);

      expect(info).toEqual({
        name: "Flamethrower",
        nameJa: "かえんほうしゃ",
        type: "Fire",
        category: "Special",
        basePower: FLAMETHROWER_BASE_POWER,
        accuracy: FLAMETHROWER_ACCURACY,
        priority: NORMAL_PRIORITY,
        target: "normal",
        flags: ["metronome", "mirror", "protect"],
      });
    },
  );

  it("変化技の威力は null、必中技の命中は true にする", async () => {
    const info = await getMoveInfo("とける");

    expect(info.basePower).toBeNull();
    expect(info.accuracy).toBe(true);
  });

  it("先制技の優先度を返す", async () => {
    expect((await getMoveInfo("アクセルロック")).priority).toBe(ACCELEROCK_PRIORITY);
  });

  it("知らない技はエラーにする", async () => {
    const res = await captureTool().handler({ name: "ないわざ" });

    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("技「ないわざ」が見つかりません");
  });
});

describe("get_move_info の威力の読み方", () => {
  const ZERO_BASE_POWER_MOVES = {
    威力が条件で決まる技: [
      "ふくろだたき", "エレキボール", "じたばた", "なげつける", "くさむすび", "ジャイロボール", "ハードプレス",
      "ヒートスタンプ", "ヘビーボンバー", "けたぐり", "きしかいせい", "はきだす", "にぎりつぶす",
    ],
    固定ダメージの技: ["ナイトヘッド", "ちきゅうなげ"],
    "受けたダメージや HP でダメージが決まる技": [
      "カウンター", "ミラーコート", "メタルバースト", "ほうふく", "がむしゃら", "いのちがけ", "いかりのまえば",
    ],
    一撃必殺の技: ["じわれ", "ハサミギロチン", "つのドリル", "ぜったいれいど"],
  };

  it("威力 0 で返る攻撃技は、ツールの説明に挙げた種類のどれかに当てはまる", () => {
    const zeroBasePowerMoves = championsMoves
      .filter((move) => move.category !== "Status" && move.basePower === UNFIXED_BASE_POWER)
      .map((move) => move.nameJa);

    expect(zeroBasePowerMoves.sort()).toEqual(Object.values(ZERO_BASE_POWER_MOVES).flat().sort());
    const { description } = captureTool();
    for (const kind of Object.keys(ZERO_BASE_POWER_MOVES)) {
      expect(description).toContain(kind);
    }
    expect(description).toContain("ダメージが無いという意味ではない");
  });

  it("威力が条件で決まる攻撃技は、変化技の null と区別して 0 を返す", async () => {
    expect((await getMoveInfo("けたぐり")).basePower).toBe(UNFIXED_BASE_POWER);
  });

  it.each([
    ["つららばり", ICICLE_SPEAR_BASE_POWER_PER_HIT],
    ["トリプルアクセル", TRIPLE_AXEL_FIRST_HIT_BASE_POWER],
  ])("連続技の %s は、合計ではなく 1 発分の威力 %i を返す", async (name, basePower) => {
    expect((await getMoveInfo(name)).basePower).toBe(basePower);
  });

  it.each([
    ["しおふき", WATER_SPOUT_FULL_HP_BASE_POWER],
    ["アシストパワー", STORED_POWER_UNBOOSTED_BASE_POWER],
  ])("条件で威力が変わる %s は %i を返し、変わる技があることをツールの説明に書く", async (name, basePower) => {
    expect((await getMoveInfo(name)).basePower).toBe(basePower);

    const { description } = captureTool();
    expect(description).toContain(name);
    expect(description).toContain("条件で威力が変わる技があり、変わるかどうかは返さない");
  });

  it("連続技の威力が 1 発分で、回数を返さないことをツールの説明に書く", () => {
    const { description } = captureTool();

    expect(description).toContain("連続技の basePower は 1 発分の威力");
    expect(description).toContain("連続技かどうかと攻撃の回数は返さない");
  });
});

describe("get_move_info logic", () => {
  describe("データ取得", () => {
    it("英語名から技データが取得できる", () => {
      const entry = movesById.get(toDataId("Flamethrower"));
      expect(entry).toBeDefined();
      expect(entry!.name).toBe("Flamethrower");
      expect(entry!.type).toBe("Fire");
      expect(entry!.category).toBe("Special");
      expect(entry!.basePower).toBe(FLAMETHROWER_BASE_POWER);
      expect(entry!.accuracy).toBe(FLAMETHROWER_ACCURACY);
    });

    it("日本語名から英語名に解決できる", () => {
      const englishName = moveNameResolver.toEnglish("かえんほうしゃ");
      expect(englishName).toBe("Flamethrower");

      const entry = movesById.get(toDataId(englishName!));
      expect(entry).toBeDefined();
      expect(entry!.name).toBe("Flamethrower");
    });

    it("英語名から日本語名に逆引きできる", () => {
      const jaName = moveNameResolver.toJapanese("Flamethrower");
      expect(jaName).toBe("かえんほうしゃ");
    });

    it("必中技（accuracy: true）が保持される", () => {
      // 「とける」 (Acid Armor) は変化技で必中
      const entry = movesById.get(toDataId("Acid Armor"));
      expect(entry).toBeDefined();
      expect(entry!.category).toBe("Status");
      expect(entry!.accuracy).toBe(true);
    });
  });

  describe("存在しない技", () => {
    it("toEnglish で存在しない日本語名は undefined を返す", () => {
      const result = moveNameResolver.toEnglish("ないわざ");
      expect(result).toBeUndefined();
    });

    it("toDataId で存在しない ID は Map に無い", () => {
      const entry = movesById.get(toDataId("NoSuchMove"));
      expect(entry).toBeUndefined();
    });
  });

  describe("特殊ケース", () => {
    it("変化技は basePower が 0 のデータ構造になっている", () => {
      const entry = movesById.get(toDataId("Acid Armor"));
      expect(entry!.basePower).toBe(0);
      // 出力変換で null に変える前提
    });

    it("physical 技は basePower が正の値を持つ", () => {
      const entry = movesById.get(toDataId("Accelerock"));
      expect(entry!.category).toBe("Physical");
      expect(entry!.basePower).toBeGreaterThan(0);
    });
  });

  describe("チャンピオンズで仕様が変わった技", () => {
    it("ゴールドラッシュは命中 95 になっている", () => {
      const englishName = moveNameResolver.toEnglish("ゴールドラッシュ");
      expect(englishName).toBe("Make It Rain");

      const entry = movesById.get(toDataId(englishName!));
      expect(entry).toBeDefined();
      expect(entry!.accuracy).toBe(MAKE_IT_RAIN_ACCURACY);
    });
  });

  describe("レギュレーション M-D で追加した技 10 件", () => {
    it.each([
      { nameJa: "テクスチャー", name: "Conversion", type: "Normal", category: "Status", basePower: 0, accuracy: true },
      { nameJa: "テクスチャー２", name: "Conversion 2", type: "Normal", category: "Status", basePower: 0, accuracy: true },
      { nameJa: "にぎりつぶす", name: "Crush Grip", type: "Normal", category: "Physical", basePower: 0, accuracy: 100 },
      { nameJa: "うつしえ", name: "Doodle", type: "Normal", category: "Status", basePower: 0, accuracy: 100 },
      { nameJa: "ドラゴンエナジー", name: "Dragon Energy", type: "Dragon", category: "Special", basePower: 150, accuracy: 100 },
      { nameJa: "ラスターパージ", name: "Luster Purge", type: "Psychic", category: "Special", basePower: 95, accuracy: 100 },
      { nameJa: "マグマストーム", name: "Magma Storm", type: "Fire", category: "Special", basePower: 100, accuracy: 75 },
      { nameJa: "ミストボール", name: "Mist Ball", type: "Psychic", category: "Special", basePower: 95, accuracy: 100 },
      { nameJa: "いっちょうあがり", name: "Order Up", type: "Dragon", category: "Physical", basePower: 80, accuracy: 100 },
      { nameJa: "サンダープリズン", name: "Thunder Cage", type: "Electric", category: "Special", basePower: 80, accuracy: 90 },
    ])(
      "$nameJa（$name）が日英双方向で解決でき、type / category / basePower / accuracy が取得できる",
      ({ nameJa, name, type, category, basePower, accuracy }) => {
        expect(moveNameResolver.toEnglish(nameJa)).toBe(name);
        expect(moveNameResolver.toJapanese(name)).toBe(nameJa);

        const entry = movesById.get(toDataId(name));
        expect(entry!.type).toBe(type);
        expect(entry!.category).toBe(category);
        expect(entry!.basePower).toBe(basePower);
        expect(entry!.accuracy).toBe(accuracy);
      },
    );
  });

  describe("2026 年 12 月 2 日のバランス調整", () => {
    it.each([
      { nameJa: "いやなおと", accuracy: 100 },
      { nameJa: "いわなだれ", accuracy: 95 },
      { nameJa: "はがねのつばさ", accuracy: 100 },
      { nameJa: "きんぞくおん", accuracy: 100 },
      { nameJa: "こおりのいぶき", accuracy: 100 },
    ])("$nameJa の命中は $accuracy になっている", ({ nameJa, accuracy }) => {
      const entry = movesById.get(toDataId(moveNameResolver.toEnglish(nameJa)!));
      expect(entry!.accuracy).toBe(accuracy);
    });

    it("いわなだれは威力 75 のままになっている", () => {
      const entry = movesById.get(toDataId("Rock Slide"));
      expect(entry!.basePower).toBe(ROCK_SLIDE_BASE_POWER);
    });
  });

  describe("追加した専用技 13 件", () => {
    // 件数が多いため table-driven に統一する
    it.each([
      { nameJa: "コートチェンジ", name: "Court Change", type: "Normal", category: "Status", basePower: 0, accuracy: 100 },
      { nameJa: "でんこうそうげき", name: "Double Shock", type: "Electric", category: "Physical", basePower: 120, accuracy: 100 },
      { nameJa: "ドラムアタック", name: "Drum Beating", type: "Grass", category: "Physical", basePower: 80, accuracy: 100 },
      { nameJa: "きょけんとつげき", name: "Glaive Rush", type: "Dragon", category: "Physical", basePower: 120, accuracy: 100 },
      { nameJa: "くらいつく", name: "Jaw Lock", type: "Dark", category: "Physical", basePower: 80, accuracy: 100 },
      { nameJa: "たこがため", name: "Octolock", type: "Fighting", category: "Status", basePower: 0, accuracy: 100 },
      { nameJa: "オーバードライブ", name: "Overdrive", type: "Electric", category: "Special", basePower: 80, accuracy: 100 },
      { nameJa: "かえんボール", name: "Pyro Ball", type: "Fire", category: "Physical", basePower: 120, accuracy: 90 },
      { nameJa: "さいきのいのり", name: "Revival Blessing", type: "Normal", category: "Status", basePower: 0, accuracy: true },
      { nameJa: "ギアチェンジ", name: "Shift Gear", type: "Steel", category: "Status", basePower: 0, accuracy: true },
      { nameJa: "きりさく", name: "Slash", type: "Normal", category: "Physical", basePower: 80, accuracy: 100 },
      { nameJa: "ねらいうち", name: "Snipe Shot", type: "Water", category: "Special", basePower: 85, accuracy: 100 },
      { nameJa: "びりびりちくちく", name: "Zing Zap", type: "Electric", category: "Physical", basePower: 80, accuracy: 100 },
    ])(
      "$nameJa（$name）が日英双方向で解決でき、type / category / basePower / accuracy が取得できる",
      ({ nameJa, name, type, category, basePower, accuracy }) => {
        expect(moveNameResolver.toEnglish(nameJa)).toBe(name);
        expect(moveNameResolver.toJapanese(name)).toBe(nameJa);

        const entry = movesById.get(toDataId(name));
        expect(entry).toBeDefined();
        expect(entry!.type).toBe(type);
        expect(entry!.category).toBe(category);
        expect(entry!.basePower).toBe(basePower);
        expect(entry!.accuracy).toBe(accuracy);
      },
    );
  });

  describe("チャンピオンズで技の分類が変わった技", () => {
    it.each([
      { nameJa: "シャドークロー", flag: "slicing" },
      { nameJa: "ドラゴンクロー", flag: "slicing" },
      { nameJa: "ブレイククロー", flag: "slicing" },
      { nameJa: "フェイタルクロー", flag: "slicing" },
      { nameJa: "ドラゴンエール", flag: "sound" },
    ])("$nameJa は $flag フラグを持つ", ({ nameJa, flag }) => {
      const englishName = moveNameResolver.toEnglish(nameJa);
      expect(englishName).toBeDefined();

      const entry = movesById.get(toDataId(englishName!));
      expect(entry).toBeDefined();
      expect(entry!.flags).toContain(flag);
    });
  });
});
