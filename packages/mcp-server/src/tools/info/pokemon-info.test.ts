import { describe, it, expect, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import { championsPokemon, megaPokemonIds } from "../../data-store";
import { PREVIOUS_ENGLISH_NAMES } from "../../legacy-pokemon-names.fixture";
import { TOOL_RESPONSE_HINT_TEXT } from "../../tool-response-hint";
import { registerPokemonInfoTools } from "./pokemon-info";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const { hideLearnsets } = await import("../../learnset.fixture");
  return hideLearnsets(await importOriginal(), ["Espeon"]);
});

type ToolHandler = (args: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>;

function captureHandler(toolName: string): ToolHandler {
  const handlers = new Map<string, ToolHandler>();
  const mockServer = {
    registerTool: (name: string, _config: unknown, h: ToolHandler) => {
      handlers.set(name, h);
      return {} as never;
    },
  } as unknown as McpServer;
  registerPokemonInfoTools(mockServer);
  return handlers.get(toolName)!;
}

async function getInfo(name: string) {
  const { content, isError } = await captureHandler("get_pokemon_info")({ name });
  if (isError === true) {
    throw new Error(content[0]!.text);
  }
  return JSON.parse(content[0]!.text);
}

const CHARIZARD_BST = 534;
const STARMIE_MEGA_ATK = 100;
const MEGA_POKEMON_COUNT = 86;

describe("get_pokemon_info", () => {
  it.each(["リザードン", "Charizard"])("%s の情報を、特性の日本語名と種族値の合計を付けて返す", async (name) => {
    expect(await getInfo(name)).toEqual({
      name: "Charizard",
      nameJa: "リザードン",
      types: ["Fire", "Flying"],
      baseStats: { hp: 78, atk: 84, def: 78, spa: 109, spd: 85, spe: 100 },
      bst: CHARIZARD_BST,
      abilities: ["Blaze", "Solar Power"],
      abilitiesJa: ["もうか", "サンパワー"],
      weightkg: 90.5,
      learnableMoveCount: expect.any(Number),
    });
  });

  it.each(PREVIOUS_ENGLISH_NAMES)(
    "以前の英語名 %s で引いても、今の英語名 %s を返す",
    async (previous, current) => {
      expect((await getInfo(previous)).name).toBe(current);
    },
  );

  it("メガスターミーの攻撃の種族値は 100 で、特性はちからもち", async () => {
    const info = await getInfo("メガスターミー");
    expect(info.baseStats.atk).toBe(STARMIE_MEGA_ATK);
    expect(info.abilities).toEqual(["Huge Power"]);
  });

  it("見つからないポケモンは、似た名前を添えてエラーにする", async () => {
    await expect(getInfo("リザード")).rejects.toThrow(
      /ポケモン「リザード」が見つかりません。 もしかして: .*リザードン/,
    );
  });

  describe("learnableMoveCount", () => {
    it("メガシンカ後のポケモンも、覚える技の数を返す", async () => {
      expect(megaPokemonIds.size).toBe(MEGA_POKEMON_COUNT);
      for (const { nameJa } of championsPokemon.filter(({ id }) => megaPokemonIds.has(id))) {
        expect((await getInfo(nameJa)).learnableMoveCount, nameJa).toBeGreaterThan(0);
      }
      expect((await getInfo("メガリザードンY")).learnableMoveCount).toBe(
        (await getInfo("リザードン")).learnableMoveCount,
      );
    });

    it("null になるのは、覚える技のデータが無いポケモンだけ", async () => {
      expect(championsPokemon.filter(({ id }) => getLearnset(id) === undefined).map((p) => p.nameJa)).toEqual([
        "エーフィ",
      ]);
      expect((await getInfo("エーフィ")).learnableMoveCount).toBeNull();
    });
  });

  describe("メガシンカ後の姿と追加ポケモン", () => {
    it.each([
      {
        nameJa: "メガルカリオZ",
        name: "Mega Lucario Z",
        types: ["Fighting", "Steel"],
        baseStats: { hp: 70, atk: 100, def: 70, spa: 164, spd: 70, spe: 151 },
        weightkg: 49.4,
        abilities: ["Aura Guard"],
      },
      {
        nameJa: "メガガブリアスZ",
        name: "Mega Garchomp Z",
        types: ["Dragon"],
        baseStats: { hp: 108, atk: 130, def: 85, spa: 141, spd: 85, spe: 151 },
        weightkg: 99,
        abilities: ["Levitate"],
      },
      {
        nameJa: "メガアブソルZ",
        name: "Mega Absol Z",
        types: ["Dark", "Ghost"],
        baseStats: { hp: 65, atk: 154, def: 60, spa: 75, spd: 60, spe: 151 },
        weightkg: 49,
        abilities: ["Sharpness"],
      },
      {
        nameJa: "ゴリランダー",
        name: "Rillaboom",
        types: ["Grass"],
        baseStats: { hp: 100, atk: 125, def: 90, spa: 60, spd: 70, spe: 85 },
        weightkg: 90,
        abilities: ["Overgrow", "Grassy Surge"],
      },
      {
        nameJa: "セグレイブ",
        name: "Baxcalibur",
        types: ["Dragon", "Ice"],
        baseStats: { hp: 115, atk: 145, def: 92, spa: 75, spd: 86, spe: 87 },
        weightkg: 210,
        abilities: ["Thermal Exchange", "Ice Body"],
      },
      {
        nameJa: "ボーマンダ",
        name: "Salamence",
        types: ["Dragon", "Flying"],
        baseStats: { hp: 95, atk: 135, def: 80, spa: 110, spd: 80, spe: 100 },
        weightkg: 102.6,
        abilities: ["Intimidate", "Moxie"],
      },
      {
        nameJa: "メガボーマンダ",
        name: "Mega Salamence",
        types: ["Dragon", "Flying"],
        baseStats: { hp: 95, atk: 145, def: 130, spa: 120, spd: 90, spe: 120 },
        weightkg: 112.6,
        abilities: ["Aerilate"],
      },
      {
        nameJa: "グソクムシャ",
        name: "Golisopod",
        types: ["Bug", "Water"],
        baseStats: { hp: 75, atk: 125, def: 140, spa: 60, spd: 90, spe: 40 },
        weightkg: 108,
        abilities: ["Emergency Exit"],
      },
    ])(
      "$nameJa（$name）の種族値・タイプ・特性・体重を返す",
      async ({ nameJa, name, types, baseStats, weightkg, abilities }) => {
        expect(await getInfo(nameJa)).toMatchObject({
          name,
          nameJa,
          types,
          baseStats,
          weightkg,
          abilities,
        });
      },
    );
  });

  describe("追加ポケモン 27 種", () => {
    it.each([
      {
        nameJa: "プクリン",
        name: "Wigglytuff",
        types: ["Normal", "Fairy"],
        baseStats: { hp: 140, atk: 70, def: 45, spa: 85, spd: 50, spe: 45 },
        weightkg: 12,
        abilities: ["Cute Charm", "Competitive", "Frisk"],
      },
      {
        nameJa: "ペルシアン",
        name: "Persian",
        types: ["Normal"],
        baseStats: { hp: 65, atk: 70, def: 60, spa: 65, spd: 65, spe: 115 },
        weightkg: 32,
        abilities: ["Limber", "Technician", "Unnerve"],
      },
      {
        nameJa: "アローラペルシアン",
        name: "Alolan Persian",
        types: ["Dark"],
        baseStats: { hp: 65, atk: 60, def: 60, spa: 75, spd: 65, spe: 115 },
        weightkg: 33,
        abilities: ["Fur Coat", "Technician", "Rattled"],
      },
      {
        nameJa: "カモネギ",
        name: "Farfetch’d",
        types: ["Normal", "Flying"],
        baseStats: { hp: 52, atk: 90, def: 55, spa: 58, spd: 62, spe: 60 },
        weightkg: 15,
        abilities: ["Keen Eye", "Inner Focus", "Defiant"],
      },
      {
        nameJa: "バリヤード",
        name: "Mr. Mime",
        types: ["Psychic", "Fairy"],
        baseStats: { hp: 40, atk: 45, def: 65, spa: 100, spd: 120, spe: 90 },
        weightkg: 54.5,
        abilities: ["Soundproof", "Filter", "Technician"],
      },
      {
        nameJa: "マルノーム",
        name: "Swalot",
        types: ["Poison"],
        baseStats: { hp: 100, atk: 73, def: 83, spa: 73, spd: 83, spe: 55 },
        weightkg: 80,
        abilities: ["Liquid Ooze", "Sticky Hold", "Gluttony"],
      },
      {
        nameJa: "ゴーゴート",
        name: "Gogoat",
        types: ["Grass"],
        baseStats: { hp: 123, atk: 100, def: 62, spa: 97, spd: 81, spe: 68 },
        weightkg: 91,
        abilities: ["Sap Sipper", "Grass Pelt"],
      },
      {
        nameJa: "エースバーン",
        name: "Cinderace",
        types: ["Fire"],
        baseStats: { hp: 80, atk: 116, def: 75, spa: 65, spd: 75, spe: 119 },
        weightkg: 33,
        abilities: ["Blaze", "Libero"],
      },
      {
        nameJa: "インテレオン",
        name: "Inteleon",
        types: ["Water"],
        baseStats: { hp: 70, atk: 85, def: 65, spa: 125, spd: 65, spe: 120 },
        weightkg: 45.2,
        abilities: ["Torrent", "Sniper"],
      },
      {
        nameJa: "フォクスライ",
        name: "Thievul",
        types: ["Dark"],
        baseStats: { hp: 70, atk: 58, def: 58, spa: 87, spd: 92, spe: 90 },
        weightkg: 19.9,
        abilities: ["Run Away", "Unburden", "Stakeout"],
      },
      {
        nameJa: "ストリンダー(ハイ)",
        name: "Toxtricity (Amped Form)",
        types: ["Electric", "Poison"],
        baseStats: { hp: 75, atk: 98, def: 70, spa: 114, spd: 70, spe: 75 },
        weightkg: 40,
        abilities: ["Punk Rock", "Plus", "Technician"],
      },
      {
        nameJa: "ストリンダー(ロー)",
        name: "Low Key Toxtricity",
        types: ["Electric", "Poison"],
        baseStats: { hp: 75, atk: 98, def: 70, spa: 114, spd: 70, spe: 75 },
        weightkg: 40,
        abilities: ["Punk Rock", "Minus", "Technician"],
      },
      {
        nameJa: "オトスパス",
        name: "Grapploct",
        types: ["Fighting"],
        baseStats: { hp: 80, atk: 118, def: 90, spa: 70, spd: 80, spe: 42 },
        weightkg: 39,
        abilities: ["Limber", "Technician"],
      },
      {
        nameJa: "ニャイキング",
        name: "Perrserker",
        types: ["Steel"],
        baseStats: { hp: 70, atk: 110, def: 100, spa: 50, spd: 60, spe: 50 },
        weightkg: 28,
        abilities: ["Battle Armor", "Tough Claws", "Steely Spirit"],
      },
      {
        nameJa: "ネギガナイト",
        name: "Sirfetch’d",
        types: ["Fighting"],
        baseStats: { hp: 62, atk: 135, def: 95, spa: 68, spd: 82, spe: 65 },
        weightkg: 117,
        abilities: ["Steadfast", "Scrappy"],
      },
      {
        nameJa: "バチンウニ",
        name: "Pincurchin",
        types: ["Electric"],
        baseStats: { hp: 48, atk: 101, def: 95, spa: 91, spd: 85, spe: 15 },
        weightkg: 1,
        abilities: ["Lightning Rod", "Electric Surge"],
      },
      {
        nameJa: "イエッサン(オス)",
        name: "Indeedee",
        types: ["Psychic", "Normal"],
        baseStats: { hp: 60, atk: 65, def: 55, spa: 105, spd: 95, spe: 95 },
        weightkg: 28,
        abilities: ["Inner Focus", "Synchronize", "Psychic Surge"],
      },
      {
        nameJa: "イエッサン(メス)",
        name: "Female Indeedee",
        types: ["Psychic", "Normal"],
        baseStats: { hp: 70, atk: 55, def: 65, spa: 95, spd: 105, spe: 85 },
        weightkg: 28,
        abilities: ["Own Tempo", "Synchronize", "Psychic Surge"],
      },
      {
        nameJa: "パーモット",
        name: "Pawmot",
        types: ["Electric", "Fighting"],
        baseStats: { hp: 70, atk: 115, def: 70, spa: 70, spd: 60, spe: 105 },
        weightkg: 41,
        abilities: ["Volt Absorb", "Natural Cure", "Iron Fist"],
      },
      {
        nameJa: "オリーヴァ",
        name: "Arboliva",
        types: ["Grass", "Normal"],
        baseStats: { hp: 78, atk: 69, def: 90, spa: 125, spd: 109, spe: 39 },
        weightkg: 48.2,
        abilities: ["Seed Sower", "Harvest"],
      },
      {
        nameJa: "イキリンコ(グリーンフェザー)",
        name: "Squawkabilly (Green Plumage)",
        types: ["Normal", "Flying"],
        baseStats: { hp: 82, atk: 96, def: 51, spa: 45, spd: 51, spe: 92 },
        weightkg: 2.4,
        abilities: ["Intimidate", "Hustle", "Guts"],
      },
      {
        nameJa: "イキリンコ(ブルーフェザー)",
        name: "Squawkabilly (Blue Plumage)",
        types: ["Normal", "Flying"],
        baseStats: { hp: 82, atk: 96, def: 51, spa: 45, spd: 51, spe: 92 },
        weightkg: 2.4,
        abilities: ["Intimidate", "Hustle", "Guts"],
      },
      {
        nameJa: "イキリンコ(イエローフェザー)",
        name: "Squawkabilly (Yellow Plumage)",
        types: ["Normal", "Flying"],
        baseStats: { hp: 82, atk: 96, def: 51, spa: 45, spd: 51, spe: 92 },
        weightkg: 2.4,
        abilities: ["Intimidate", "Hustle", "Sheer Force"],
      },
      {
        nameJa: "イキリンコ(ホワイトフェザー)",
        name: "Squawkabilly (White Plumage)",
        types: ["Normal", "Flying"],
        baseStats: { hp: 82, atk: 96, def: 51, spa: 45, spd: 51, spe: 92 },
        weightkg: 2.4,
        abilities: ["Intimidate", "Hustle", "Sheer Force"],
      },
      {
        nameJa: "マフィティフ",
        name: "Mabosstiff",
        types: ["Dark"],
        baseStats: { hp: 80, atk: 120, def: 90, spa: 60, spd: 70, spe: 85 },
        weightkg: 61,
        abilities: ["Intimidate", "Guard Dog", "Stakeout"],
      },
      {
        nameJa: "メガグソクムシャ",
        name: "Mega Golisopod",
        types: ["Bug", "Steel"],
        baseStats: { hp: 75, atk: 150, def: 175, spa: 70, spd: 120, spe: 40 },
        weightkg: 148,
        abilities: ["Tough Claws"],
      },
      {
        nameJa: "メガセグレイブ",
        name: "Mega Baxcalibur",
        baseStats: {
          hp: 115,
          atk: 175,
          def: 117,
          spa: 105,
          spd: 101,
          spe: 87,
        },
        types: ["Dragon", "Ice"],
        weightkg: 315,
        abilities: ["Thermal Exchange"],
      },
    ])(
      "$nameJa（$name）の種族値・タイプ・特性・体重を返す",
      async ({ nameJa, name, types, baseStats, weightkg, abilities }) => {
        expect(await getInfo(nameJa)).toMatchObject({
          name,
          nameJa,
          types,
          baseStats,
          weightkg,
          abilities,
        });
      },
    );
  });

  describe("レギュレーション M-D の追加ポケモンとメガシンカ", () => {
    it.each([
      {
        nameJa: "ブーピッグ",
        name: "Grumpig",
        types: ["Psychic"],
        baseStats: { hp: 80, atk: 45, def: 65, spa: 90, spd: 110, spe: 80 },
        weightkg: 71.5,
        abilities: ["Thick Fat", "Own Tempo", "Gluttony"],
      },
      {
        nameJa: "フライゴン",
        name: "Flygon",
        types: ["Ground", "Dragon"],
        baseStats: { hp: 80, atk: 100, def: 80, spa: 80, spd: 80, spe: 100 },
        weightkg: 82,
        abilities: ["Levitate"],
      },
      {
        nameJa: "ザングース",
        name: "Zangoose",
        types: ["Normal"],
        baseStats: { hp: 73, atk: 115, def: 60, spa: 60, spd: 60, spe: 90 },
        weightkg: 40.3,
        abilities: ["Immunity", "Toxic Boost"],
      },
      {
        nameJa: "ハブネーク",
        name: "Seviper",
        types: ["Poison"],
        baseStats: { hp: 73, atk: 100, def: 60, spa: 100, spd: 60, spe: 65 },
        weightkg: 52.5,
        abilities: ["Shed Skin", "Infiltrator"],
      },
      {
        nameJa: "カクレオン",
        name: "Kecleon",
        types: ["Normal"],
        baseStats: { hp: 60, atk: 90, def: 70, spa: 60, spd: 120, spe: 40 },
        weightkg: 22,
        abilities: ["Color Change", "Protean"],
      },
      {
        nameJa: "レジロック",
        name: "Regirock",
        types: ["Rock"],
        baseStats: { hp: 80, atk: 100, def: 200, spa: 50, spd: 100, spe: 50 },
        weightkg: 230,
        abilities: ["Clear Body", "Sturdy"],
      },
      {
        nameJa: "レジアイス",
        name: "Regice",
        types: ["Ice"],
        baseStats: { hp: 80, atk: 50, def: 100, spa: 100, spd: 200, spe: 50 },
        weightkg: 175,
        abilities: ["Clear Body", "Ice Body"],
      },
      {
        nameJa: "レジスチル",
        name: "Registeel",
        types: ["Steel"],
        baseStats: { hp: 80, atk: 75, def: 150, spa: 75, spd: 150, spe: 50 },
        weightkg: 205,
        abilities: ["Clear Body", "Light Metal"],
      },
      {
        nameJa: "ラティアス",
        name: "Latias",
        types: ["Dragon", "Psychic"],
        baseStats: { hp: 80, atk: 80, def: 90, spa: 110, spd: 130, spe: 110 },
        weightkg: 40,
        abilities: ["Levitate"],
      },
      {
        nameJa: "メガラティアス",
        name: "Mega Latias",
        types: ["Dragon", "Psychic"],
        baseStats: { hp: 80, atk: 100, def: 120, spa: 140, spd: 150, spe: 110 },
        weightkg: 52,
        abilities: ["Levitate"],
      },
      {
        nameJa: "ラティオス",
        name: "Latios",
        types: ["Dragon", "Psychic"],
        baseStats: { hp: 80, atk: 90, def: 80, spa: 130, spd: 110, spe: 110 },
        weightkg: 60,
        abilities: ["Levitate"],
      },
      {
        nameJa: "メガラティオス",
        name: "Mega Latios",
        types: ["Dragon", "Psychic"],
        baseStats: { hp: 80, atk: 130, def: 100, spa: 160, spd: 120, spe: 110 },
        weightkg: 70,
        abilities: ["Levitate"],
      },
      {
        nameJa: "ポリゴンＺ",
        name: "Porygon-Z",
        types: ["Normal"],
        baseStats: { hp: 85, atk: 80, def: 70, spa: 135, spd: 75, spe: 90 },
        weightkg: 34,
        abilities: ["Adaptability", "Download", "Analytic"],
      },
      {
        nameJa: "ヒードラン",
        name: "Heatran",
        types: ["Fire", "Steel"],
        baseStats: { hp: 91, atk: 90, def: 106, spa: 130, spd: 106, spe: 77 },
        weightkg: 430,
        abilities: ["Flash Fire", "Flame Body"],
      },
      {
        nameJa: "メガヒードラン",
        name: "Mega Heatran",
        types: ["Fire", "Steel"],
        baseStats: { hp: 91, atk: 120, def: 106, spa: 175, spd: 141, spe: 67 },
        weightkg: 570,
        abilities: ["Water Compaction"],
      },
      {
        nameJa: "レジギガス",
        name: "Regigigas",
        types: ["Normal"],
        baseStats: { hp: 110, atk: 160, def: 110, spa: 80, spd: 110, spe: 100 },
        weightkg: 420,
        abilities: ["Slow Start"],
      },
      {
        nameJa: "フリージオ",
        name: "Cryogonal",
        types: ["Ice"],
        baseStats: { hp: 80, atk: 50, def: 50, spa: 95, spd: 135, spe: 105 },
        weightkg: 148,
        abilities: ["Levitate"],
      },
      {
        nameJa: "コバルオン",
        name: "Cobalion",
        types: ["Steel", "Fighting"],
        baseStats: { hp: 91, atk: 90, def: 129, spa: 90, spd: 72, spe: 108 },
        weightkg: 250,
        abilities: ["Justified"],
      },
      {
        nameJa: "テラキオン",
        name: "Terrakion",
        types: ["Rock", "Fighting"],
        baseStats: { hp: 91, atk: 129, def: 90, spa: 72, spd: 90, spe: 108 },
        weightkg: 260,
        abilities: ["Justified"],
      },
      {
        nameJa: "ビリジオン",
        name: "Virizion",
        types: ["Grass", "Fighting"],
        baseStats: { hp: 91, atk: 90, def: 72, spa: 90, spd: 129, spe: 108 },
        weightkg: 200,
        abilities: ["Justified"],
      },
      {
        nameJa: "ゲッコウガ(きずなへんげ)",
        name: "Greninja (Battle Bond)",
        types: ["Water", "Dark"],
        baseStats: { hp: 72, atk: 95, def: 67, spa: 103, spd: 71, spe: 122 },
        weightkg: 40,
        abilities: ["Battle Bond"],
      },
      {
        nameJa: "レジエレキ",
        name: "Regieleki",
        types: ["Electric"],
        baseStats: { hp: 80, atk: 100, def: 50, spa: 100, spd: 50, spe: 200 },
        weightkg: 145,
        abilities: ["Transistor"],
      },
      {
        nameJa: "レジドラゴ",
        name: "Regidrago",
        types: ["Dragon"],
        baseStats: { hp: 200, atk: 100, def: 50, spa: 100, spd: 50, spe: 80 },
        weightkg: 200,
        abilities: ["Dragon’s Maw"],
      },
      {
        nameJa: "タギングル",
        name: "Grafaiai",
        types: ["Poison", "Normal"],
        baseStats: { hp: 63, atk: 95, def: 65, spa: 80, spd: 72, spe: 110 },
        weightkg: 27.2,
        abilities: ["Unburden", "Poison Touch", "Prankster"],
      },
      {
        nameJa: "カラミンゴ",
        name: "Flamigo",
        types: ["Flying", "Fighting"],
        baseStats: { hp: 82, atk: 115, def: 74, spa: 75, spd: 64, spe: 90 },
        weightkg: 37,
        abilities: ["Scrappy", "Tangled Feet", "Costar"],
      },
      {
        nameJa: "ヘイラッシャ",
        name: "Dondozo",
        types: ["Water"],
        baseStats: { hp: 150, atk: 100, def: 115, spa: 65, spd: 65, spe: 35 },
        weightkg: 220,
        abilities: ["Unaware", "Oblivious", "Water Veil"],
      },
      {
        nameJa: "シャリタツ(そったすがた)",
        name: "Tatsugiri (Curly Form)",
        types: ["Dragon", "Water"],
        baseStats: { hp: 68, atk: 50, def: 60, spa: 120, spd: 95, spe: 82 },
        weightkg: 8,
        abilities: ["Commander", "Storm Drain"],
      },
      {
        nameJa: "シャリタツ(たれたすがた)",
        name: "Tatsugiri (Droopy Form)",
        types: ["Dragon", "Water"],
        baseStats: { hp: 68, atk: 50, def: 60, spa: 120, spd: 95, spe: 82 },
        weightkg: 8,
        abilities: ["Commander", "Storm Drain"],
      },
      {
        nameJa: "シャリタツ(のびたすがた)",
        name: "Tatsugiri (Stretchy Form)",
        types: ["Dragon", "Water"],
        baseStats: { hp: 68, atk: 50, def: 60, spa: 120, spd: 95, spe: 82 },
        weightkg: 8,
        abilities: ["Commander", "Storm Drain"],
      },
      {
        nameJa: "メガシャリタツ",
        name: "Mega Tatsugiri",
        types: ["Dragon", "Water"],
        baseStats: { hp: 68, atk: 65, def: 90, spa: 135, spd: 125, spe: 92 },
        weightkg: 24,
        abilities: ["Special Order"],
      },
    ])(
      "$nameJa（$name）の種族値・タイプ・特性・体重を返す",
      async ({ nameJa, name, types, baseStats, weightkg, abilities }) => {
        expect(await getInfo(nameJa)).toMatchObject({
          name,
          nameJa,
          types,
          baseStats,
          weightkg,
          abilities,
        });
      },
    );
  });
});

describe("search_pokemon", () => {
  describe("タイプでの絞り込み", () => {
    it("Fire タイプのポケモンだけが返される", () => {
      const results = championsPokemon.filter((p) =>
        p.types.includes("Fire"),
      );
      expect(results.length).toBeGreaterThan(0);
      for (const entry of results) {
        expect(entry.types).toContain("Fire");
      }
    });

    it("Dragon タイプのポケモンが検索できる", () => {
      const results = championsPokemon
        .filter((p) => p.types.includes("Dragon"))
        .map((p) => p.name);
      expect(results.length).toBeGreaterThan(0);
      expect(results).toContain("Garchomp");
      expect(results).toContain("Dragonite");
    });
  });

  describe("種族値の下限での絞り込み", () => {
    it("攻撃力 130 以上のポケモンだけが返される", () => {
      const MIN_ATK = 130;
      const results = championsPokemon.filter(
        (p) => p.baseStats.atk >= MIN_ATK,
      );
      expect(results.length).toBeGreaterThan(0);
      for (const r of results) {
        expect(r.baseStats.atk).toBeGreaterThanOrEqual(MIN_ATK);
      }
    });

    it("素早さ 120 以上のポケモンだけが返される", () => {
      const MIN_SPE = 120;
      const results = championsPokemon.filter(
        (p) => p.baseStats.spe >= MIN_SPE,
      );
      expect(results.length).toBeGreaterThan(0);
      for (const r of results) {
        expect(r.baseStats.spe).toBeGreaterThanOrEqual(MIN_SPE);
      }
    });

    it("複数の種族値条件で絞り込める", () => {
      const MIN_ATK = 100;
      const MIN_SPE = 100;
      const results = championsPokemon
        .filter(
          (p) =>
            p.baseStats.atk >= MIN_ATK && p.baseStats.spe >= MIN_SPE,
        )
        .map((p) => p.name);
      expect(results.length).toBeGreaterThan(0);
      // Garchomp (atk:130, spe:102) が含まれるはず
      expect(results).toContain("Garchomp");
    });
  });

  describe("条件なしの検索", () => {
    it("ポケモンが 1 匹以上いる", () => {
      expect(championsPokemon.length).toBeGreaterThan(0);
    });
  });
});

async function search(args: unknown) {
  const { content } = await captureHandler("search_pokemon")(args);
  const texts = content.map((item) => item.text);
  return {
    names: (JSON.parse(texts[0]!) as { name: string }[]).map((result) => result.name),
    followingTexts: texts.slice(1),
  };
}

describe("search_pokemon の打ち切りの注意書き", () => {
  const DEFAULT_LIMIT = 20;
  const WATER_NAMES = championsPokemon
    .filter((entry) => entry.types.includes("Water"))
    .map((entry) => entry.name);
  const WATER_COUNT = WATER_NAMES.length;

  function truncatedTexts(returned: number): string[] {
    return [
      `注意\n- 条件に合うポケモンは ${WATER_COUNT} 匹で、そのうち ${returned} 匹を返しました。limit を ${WATER_COUNT} にすると全件を返します。`,
      TOOL_RESPONSE_HINT_TEXT,
    ];
  }

  it("limit を省略して打ち切ったら、全体の件数と返した件数を知らせる", async () => {
    expect(WATER_COUNT).toBeGreaterThan(DEFAULT_LIMIT);

    const { names, followingTexts } = await search({ type: "みず" });

    expect(names).toEqual(WATER_NAMES.slice(0, DEFAULT_LIMIT));
    expect(followingTexts).toEqual(truncatedTexts(DEFAULT_LIMIT));
  });

  it("limit が全体の件数より 1 少なければ知らせる", async () => {
    const limit = WATER_COUNT - 1;

    const { names, followingTexts } = await search({ type: "みず", limit });

    expect(names).toEqual(WATER_NAMES.slice(0, limit));
    expect(followingTexts).toEqual(truncatedTexts(limit));
  });

  it.each([
    ["同じ", WATER_COUNT],
    ["1 多い", WATER_COUNT + 1],
  ])("limit が全体の件数と比べて%sなら、全件を返して知らせない", async (_label, limit) => {
    const { names, followingTexts } = await search({ type: "みず", limit });

    expect(names).toEqual(WATER_NAMES);
    expect(followingTexts).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });

  it("条件に合うポケモンがいなければ、空の配列を返して知らせない", async () => {
    const UNREACHABLE_STAT = 1000;

    const { names, followingTexts } = await search({ minStat: { hp: UNREACHABLE_STAT } });

    expect(names).toEqual([]);
    expect(followingTexts).toEqual([TOOL_RESPONSE_HINT_TEXT]);
  });

  it.each([
    { limit: 0, returned: 1 },
    { limit: -1, returned: 1 },
    { limit: 2.5, returned: 3 },
  ])("limit が $limit なら $returned 匹を返し、知らせる件数も同じにする", async ({ limit, returned }) => {
    const { names, followingTexts } = await search({ type: "みず", limit });

    expect(names).toEqual(WATER_NAMES.slice(0, returned));
    expect(followingTexts).toEqual(truncatedTexts(returned));
  });

  it("タイプ名の誤りでエラーにするときは、注意書きを付けない", async () => {
    const { content, isError } = await captureHandler("search_pokemon")({ type: "みずず" });

    expect(isError).toBe(true);
    expect(content).toHaveLength(1);
  });
});
