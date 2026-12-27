import { describe, it, expect, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import { championsPokemon } from "../../data-store";
import { registerLearnsetTool, type LearnsetOutput } from "./learnset";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const { hideLearnsets } = await import("../../learnset.fixture");
  return hideLearnsets(await importOriginal(), ["Pidgeot"]);
});

type ToolHandler = (args: unknown) => Promise<{
  content: { type: string; text: string }[];
  isError?: boolean;
}>;

function captureHandler(): ToolHandler {
  let handler: ToolHandler | undefined;
  const mockServer = {
    registerTool: (_name: string, _config: unknown, h: ToolHandler) => {
      handler = h;
      return {} as never;
    },
  } as unknown as McpServer;
  registerLearnsetTool(mockServer);
  if (handler === undefined) {
    throw new Error("get_learnset handler was not registered.");
  }
  return handler;
}

async function getLearnsetOf(name: string): Promise<LearnsetOutput> {
  const res = await captureHandler()({ name });
  if (res.isError === true) {
    throw new Error(res.content[0].text);
  }
  return JSON.parse(res.content[0].text);
}

async function moveNamesOf(name: string): Promise<string[]> {
  return (await getLearnsetOf(name)).moves.map((move) => move.ja);
}

describe("get_learnset", () => {
  it.each(["リザードン", "Charizard"])("%s の覚える技を、英語名と日本語名の組で返す", async (name) => {
    const output = await getLearnsetOf(name);

    expect(output).toMatchObject({ pokemon: "Charizard", pokemonJa: "リザードン" });
    expect(output.moves).toContainEqual({ en: "Flamethrower", ja: "かえんほうしゃ" });
  });

  it("見つからないポケモンはエラーにする", async () => {
    await expect(getLearnsetOf("ソニック")).rejects.toThrow("ポケモン「ソニック」が見つかりません");
  });

  it.each([
    ["メガリザードンY", "リザードン"],
    ["メガニャオニクス(メス)", "ニャオニクス(メス)"],
  ])("%s は %s と同じ技を返す", async (mega, base) => {
    expect((await getLearnsetOf(mega)).moves).toEqual((await getLearnsetOf(base)).moves);
  });

  it("ウォッシュロトムは、ほかのロトムが覚えないハイドロポンプも返す", async () => {
    expect(await moveNamesOf("ウォッシュロトム")).toEqual(
      expect.arrayContaining(["ハイドロポンプ", "10まんボルト", "ボルトチェンジ", "おにび"]),
    );
    expect(await moveNamesOf("ロトム")).not.toContain("ハイドロポンプ");
  });

  it("覚える技のデータが無いポケモンは、技を覚えないという意味ではないと添えてエラーにする", async () => {
    await expect(getLearnsetOf("ピジョット")).rejects.toThrow(
      "ポケモン「ピジョット」の覚える技のデータがありません。技を覚えないという意味ではありません。",
    );
  });

  it.each(["すいとる", "みねうち"])("チャンピオンズに無い %s は、どのポケモンの結果にも出ない", async (move) => {
    const withLearnset = championsPokemon.filter(({ id }) => getLearnset(id) !== undefined);
    for (const { nameJa } of withLearnset) {
      expect(await moveNamesOf(nameJa), nameJa).not.toContain(move);
    }
  });

  describe("追加したポケモン 26 匹", () => {
    // 件数の固定は、技の抜けと重複を見つけるため
    it.each([
      { pokemonJa: "オリーヴァ", count: 44 },
      { pokemonJa: "セグレイブ", count: 51 },
      { pokemonJa: "エースバーン", count: 64 },
      { pokemonJa: "カモネギ", count: 50 },
      { pokemonJa: "ゴーゴート", count: 54 },
      { pokemonJa: "グソクムシャ", count: 67 },
      { pokemonJa: "オトスパス", count: 49 },
      { pokemonJa: "イエッサン(オス)", count: 46 },
      { pokemonJa: "イエッサン(メス)", count: 45 },
      { pokemonJa: "インテレオン", count: 62 },
      { pokemonJa: "マフィティフ", count: 44 },
      { pokemonJa: "バリヤード", count: 78 },
      { pokemonJa: "パーモット", count: 64 },
      { pokemonJa: "ニャイキング", count: 74 },
      { pokemonJa: "ペルシアン", count: 66 },
      { pokemonJa: "アローラペルシアン", count: 73 },
      { pokemonJa: "バチンウニ", count: 48 },
      { pokemonJa: "ゴリランダー", count: 67 },
      { pokemonJa: "ボーマンダ", count: 62 },
      { pokemonJa: "ネギガナイト", count: 49 },
      { pokemonJa: "イキリンコ(グリーンフェザー)", count: 43 },
      { pokemonJa: "マルノーム", count: 62 },
      { pokemonJa: "フォクスライ", count: 51 },
      { pokemonJa: "ストリンダー(ハイ)", count: 68 },
      { pokemonJa: "ストリンダー(ロー)", count: 68 },
      { pokemonJa: "プクリン", count: 98 },
    ])("$pokemonJa の技は $count 件", async ({ pokemonJa, count }) => {
      expect(await moveNamesOf(pokemonJa)).toHaveLength(count);
    });

    it.each([
      { pokemonJa: "エースバーン", moveJa: "かえんボール" },
      { pokemonJa: "ゴリランダー", moveJa: "ドラムアタック" },
      { pokemonJa: "パーモット", moveJa: "さいきのいのり" },
      { pokemonJa: "インテレオン", moveJa: "ねらいうち" },
      { pokemonJa: "ストリンダー(ロー)", moveJa: "オーバードライブ" },
    ])("$pokemonJa は専用技「$moveJa」を覚える", async ({ pokemonJa, moveJa }) => {
      expect(await moveNamesOf(pokemonJa)).toContain(moveJa);
    });
  });

  describe("レギュレーション M-D の追加ポケモン 23 匹", () => {
    it.each([
      { pokemonJa: "コバルオン", count: 56 },
      { pokemonJa: "フリージオ", count: 46 },
      { pokemonJa: "ヘイラッシャ", count: 40 },
      { pokemonJa: "カラミンゴ", count: 49 },
      { pokemonJa: "フライゴン", count: 78 },
      { pokemonJa: "タギングル", count: 55 },
      { pokemonJa: "ブーピッグ", count: 83 },
      { pokemonJa: "ヒードラン", count: 58 },
      { pokemonJa: "カクレオン", count: 58 },
      { pokemonJa: "ラティアス", count: 81 },
      { pokemonJa: "ラティオス", count: 80 },
      { pokemonJa: "ポリゴンＺ", count: 55 },
      { pokemonJa: "レジアイス", count: 52 },
      { pokemonJa: "レジドラゴ", count: 37 },
      { pokemonJa: "レジエレキ", count: 43 },
      { pokemonJa: "レジギガス", count: 55 },
      { pokemonJa: "レジロック", count: 59 },
      { pokemonJa: "レジスチル", count: 58 },
      { pokemonJa: "ハブネーク", count: 76 },
      { pokemonJa: "シャリタツ(そったすがた)", count: 32 },
      { pokemonJa: "テラキオン", count: 53 },
      { pokemonJa: "ビリジオン", count: 56 },
      { pokemonJa: "ザングース", count: 78 },
    ])("$pokemonJa の技は $count 件", async ({ pokemonJa, count }) => {
      expect(await moveNamesOf(pokemonJa)).toHaveLength(count);
    });

    it.each([
      { pokemonJa: "ヒードラン", moveJa: "マグマストーム" },
      { pokemonJa: "ラティアス", moveJa: "ミストボール" },
      { pokemonJa: "ラティオス", moveJa: "ラスターパージ" },
      { pokemonJa: "レジギガス", moveJa: "にぎりつぶす" },
      { pokemonJa: "レジエレキ", moveJa: "サンダープリズン" },
      { pokemonJa: "レジドラゴ", moveJa: "ドラゴンエナジー" },
      { pokemonJa: "ヘイラッシャ", moveJa: "いっちょうあがり" },
      { pokemonJa: "タギングル", moveJa: "うつしえ" },
      { pokemonJa: "ポリゴンＺ", moveJa: "テクスチャー2" },
    ])("$pokemonJa は専用技「$moveJa」を覚える", async ({ pokemonJa, moveJa }) => {
      expect(await moveNamesOf(pokemonJa)).toContain(moveJa);
    });
  });

  describe("2026 年 12 月 2 日のバランス調整で使えるようになった技", () => {
    it.each([
      { moveJa: "じこあんじ", pokemon: ["フーディン", "スターミー", "バリヤード", "クチート", "チルタリス", "ポワルン", "アブソル", "ロズレイド", "マニューラ", "ロトム", "ヒートロトム", "ウォッシュロトム", "フロストロトム", "スピンロトム", "カットロトム", "レパルダス", "ムシャーナ", "タブンネ", "デスカーン", "ペロリーム", "ジジーロン", "コノヨザル"] },
      { moveJa: "なまける", pokemon: ["エンブオー"] },
      { moveJa: "はねやすめ", pokemon: ["スピアー", "サザンドラ"] },
      { moveJa: "おいかぜ", pokemon: ["エモンガ"] },
      { moveJa: "ワンダールーム", pokemon: ["ブラッキー"] },
      { moveJa: "じゃれつく", pokemon: ["シャワーズ", "サンダース", "ブースター", "エーフィ", "ブラッキー", "リーフィア", "グレイシア"] },
    ])("「$moveJa」を公式お知らせのポケモンすべてが覚える", async ({ moveJa, pokemon }) => {
      for (const pokemonJa of pokemon) {
        expect(await moveNamesOf(pokemonJa), pokemonJa).toContain(moveJa);
      }
    });
  });
});
