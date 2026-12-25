import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getLearnset } from "@nonz250/pokemon-damage-calculator";
import { championsPokemon, getMoveEntry } from "../../data-store";
import {
  registerSearchByTypeEffectivenessTool,
  type SearchByTypeEffectivenessOutput,
} from "./search-by-type-effectiveness";

const IMMUNE = 0;
const QUARTER = 0.25;
const HALF = 0.5;
const SUPER_EFFECTIVE = 2;
const DOUBLE_SUPER_EFFECTIVE = 4;
/** ハードロックが 4 倍の弱点に 0.75 を掛けた倍率 */
const SOLID_ROCK_DOUBLE_SUPER_EFFECTIVE = 3;
const NO_POKEMON = 0;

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
  registerSearchByTypeEffectivenessTool(mockServer);
  if (handler === undefined) {
    throw new Error("search_pokemon_by_type_effectiveness handler was not registered.");
  }
  return { description, handler };
}

async function search(args: Record<string, string>): Promise<SearchByTypeEffectivenessOutput> {
  const res = await captureTool().handler(args);
  if (res.isError === true) {
    throw new Error(res.content[0].text);
  }
  return JSON.parse(res.content[0].text);
}

/** 添えられた特性の日本語名と、条件ごとの倍率。結果に出ないポケモンは undefined */
async function matchedAbilitiesOf(
  args: Record<string, string>,
  name: string,
): Promise<Record<string, Record<string, number>> | undefined> {
  const { pokemon } = await search(args);
  const matchedAbilities = pokemon.find((p) => p.name === name)?.matchedAbilities;
  return (
    matchedAbilities &&
    Object.fromEntries(matchedAbilities.map(({ nameJa, multipliers }) => [nameJa, multipliers]))
  );
}

async function namesOf(args: Record<string, string>): Promise<string[]> {
  const { pokemon } = await search(args);
  return pokemon.map((p) => p.name);
}

describe("search_pokemon_by_type_effectiveness", () => {
  describe("resistsType (0.5 倍以下で受ける)", () => {
    it.each([
      ["Charizard", "もうか", HALF],
      ["Blastoise", "げきりゅう", HALF],
      ["Ninetales", "ひでり", HALF],
      ["Mega Charizard X", "かたいツメ", QUARTER],
    ])("ほのおを %s は %s のとき %s 倍で受けるので含める", async (name, ability, expected) => {
      expect(await matchedAbilitiesOf({ resistsType: "ほのお" }, name)).toMatchObject({
        [ability]: { resistsType: expected },
      });
    });

    it("ほのおを、カビゴンはあついしぼうのときだけ 0.5 倍で受ける", async () => {
      expect(await matchedAbilitiesOf({ resistsType: "ほのお" }, "Snorlax")).toEqual({
        あついしぼう: { resistsType: HALF },
      });
    });

    it("じめんを無効にするリザードンも半減以下として含める", async () => {
      expect(await matchedAbilitiesOf({ resistsType: "じめん" }, "Charizard")).toMatchObject({
        もうか: { resistsType: IMMUNE },
      });
    });

    it("ほのおを 2 倍で受けるフシギバナは含めない", async () => {
      expect(await namesOf({ resistsType: "ほのお" })).not.toContain("Venusaur");
    });

    it("ほのおをどの特性でも等倍で受けるピカチュウは含めない", async () => {
      expect(await namesOf({ resistsType: "ほのお" })).not.toContain("Pikachu");
    });
  });

  describe("immuneToType (0 倍)", () => {
    it.each([
      ["でんき", "Garchomp", "すながくれ"],
      ["ノーマル", "Gengar", "のろわれボディ"],
      ["ドラゴン", "Clefable", "メロメロボディ"],
      ["どく", "Corviknight", "プレッシャー"],
    ])("%s を %s は %s のとき無効にするので 0 倍で含める", async (type, name, ability) => {
      expect(await matchedAbilitiesOf({ immuneToType: type }, name)).toMatchObject({
        [ability]: { immuneToType: IMMUNE },
      });
    });

    it.each([
      ["Wash Rotom", "ふゆう"],
      ["Orthworm", "どしょく"],
    ])("じめんを、%s は %s のときだけ無効にする", async (name, ability) => {
      expect(await matchedAbilitiesOf({ immuneToType: "じめん" }, name)).toEqual({
        [ability]: { immuneToType: IMMUNE },
      });
    });

    it("ひこうタイプのポケモンはすべて、持てる特性をすべて添えて、じめんを無効にする検索に出る", async () => {
      const { pokemon } = await search({ immuneToType: "じめん" });
      const flyingNames = championsPokemon
        .filter(({ types }) => types.includes("Flying"))
        .map(({ name }) => name);
      const foundFlying = pokemon.filter(({ types }) => types.includes("Flying"));

      expect(flyingNames.length).toBeGreaterThan(NO_POKEMON);
      expect(foundFlying.map(({ name }) => name).sort()).toEqual([...flyingNames].sort());
      for (const { abilities, matchedAbilities } of foundFlying) {
        expect(matchedAbilities?.map(({ name }) => name)).toEqual(abilities);
      }
    });

    it("でんきを半減するだけのせいでんきは、ひらいしんのピカチュウに添えない", async () => {
      expect(await matchedAbilitiesOf({ resistsType: "でんき" }, "Pikachu")).toEqual({
        せいでんき: { resistsType: HALF },
        ひらいしん: { resistsType: IMMUNE },
      });
      expect(await matchedAbilitiesOf({ immuneToType: "でんき" }, "Pikachu")).toEqual({
        ひらいしん: { immuneToType: IMMUNE },
      });
    });
  });

  describe("weakToType (2 倍以上で受ける)", () => {
    it.each([
      ["Garchomp", "すながくれ", DOUBLE_SUPER_EFFECTIVE],
      ["Venusaur", "しんりょく", SUPER_EFFECTIVE],
    ])("こおりを %s は %s のとき %s 倍で受けるので含める", async (name, ability, expected) => {
      expect(await matchedAbilitiesOf({ weakToType: "こおり" }, name)).toMatchObject({
        [ability]: { weakToType: expected },
      });
    });

    it("こおりがほのおで半減、ひこうで 2 倍になり等倍のリザードンは含めない", async () => {
      expect(await namesOf({ weakToType: "こおり" })).not.toContain("Charizard");
    });

    it("じめんを、ふゆうで無効にするウォッシュロトムは含めない", async () => {
      expect(await namesOf({ weakToType: "じめん" })).not.toContain("Wash Rotom");
    });

    it("じめんを、ミミズズはどしょく以外の特性のときだけ 2 倍で受ける", async () => {
      expect(await matchedAbilitiesOf({ weakToType: "じめん" }, "Orthworm")).toEqual({
        すながくれ: { weakToType: SUPER_EFFECTIVE },
      });
    });

    it("フィルターでじめんが 1.5 倍になるメガボスゴドラは含めない", async () => {
      expect(await namesOf({ weakToType: "じめん" })).not.toContain("Mega Aggron");
    });

    it("じめんが 1.5 倍になるハードロックは、バクーダに添えない", async () => {
      expect(await matchedAbilitiesOf({ weakToType: "じめん" }, "Camerupt")).toEqual({
        マグマのよろい: { weakToType: SUPER_EFFECTIVE },
        いかりのつぼ: { weakToType: SUPER_EFFECTIVE },
      });
    });

    it("みずが 3 倍になるハードロックは、バクーダに添える", async () => {
      expect(await matchedAbilitiesOf({ weakToType: "みず" }, "Camerupt")).toMatchObject({
        ハードロック: { weakToType: SOLID_ROCK_DOUBLE_SUPER_EFFECTIVE },
      });
    });

    it("かんそうはだでほのおが 1.25 倍になるドクロッグは含めない", async () => {
      expect(await namesOf({ weakToType: "ほのお" })).not.toContain("Toxicroak");
    });
  });

  describe("複合条件 (AND)", () => {
    it("ほのお半減かつじめん弱点のポケモンに絞り、特性ごとに両方の条件の倍率を返す", async () => {
      const args = { resistsType: "ほのお", weakToType: "じめん" };

      expect(await matchedAbilitiesOf(args, "Arcanine")).toEqual({
        いかく: { resistsType: HALF, weakToType: SUPER_EFFECTIVE },
        もらいび: { resistsType: IMMUNE, weakToType: SUPER_EFFECTIVE },
        せいぎのこころ: { resistsType: HALF, weakToType: SUPER_EFFECTIVE },
      });
      expect(await namesOf(args)).not.toContain("Garchomp");
    });

    it("こおり半減とほのお弱点を別々の特性でしか満たせないマンムーは含めない", async () => {
      expect(await matchedAbilitiesOf({ resistsType: "こおり" }, "Mamoswine")).toEqual({
        あついしぼう: { resistsType: HALF },
      });
      expect(await matchedAbilitiesOf({ weakToType: "ほのお" }, "Mamoswine")).toEqual({
        どんかん: { weakToType: SUPER_EFFECTIVE },
        ゆきがくれ: { weakToType: SUPER_EFFECTIVE },
      });
      expect(await namesOf({ resistsType: "こおり", weakToType: "ほのお" })).not.toContain(
        "Mamoswine",
      );
    });

    it("ほのお半減とみず攻撃技持ちの両方に合うポケモンだけを、合う特性を添えて返す", async () => {
      const args = { resistsType: "ほのお", hasAttackingType: "みず" };
      const resists = await namesOf({ resistsType: "ほのお" });
      const attackers = await namesOf({ hasAttackingType: "みず" });

      expect(await namesOf(args)).toEqual(resists.filter((name) => attackers.includes(name)));
      expect(await matchedAbilitiesOf(args, "Blastoise")).toMatchObject({
        げきりゅう: { resistsType: HALF },
      });
      expect(await matchedAbilitiesOf(args, "Snorlax")).toEqual({
        あついしぼう: { resistsType: HALF },
      });
    });
  });

  describe("名前の解決と結果の形", () => {
    it("英語名と日本語名で同じ結果を返し、条件は英語名で返す", async () => {
      const ja = await search({ resistsType: "ほのお" });
      const en = await search({ resistsType: "fire" });
      expect(en.pokemon).toEqual(ja.pokemon);
      expect(ja.conditions).toEqual({
        resistsType: "Fire",
        immuneToType: null,
        weakToType: null,
        hasAttackingType: null,
      });
    });

    it("結果は英語名の昇順に並ぶ", async () => {
      const names = await namesOf({ immuneToType: "でんき" });
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    });

    it("hasAttackingType だけのときは、そのタイプの攻撃技を覚えるポケモンをすべて返し、matchedAbilities を付けない", async () => {
      const { pokemon } = await search({ hasAttackingType: "ドラゴン" });
      const dragonAttackers = championsPokemon
        .filter(({ id }) =>
          (getLearnset(id) ?? [])
            .map(getMoveEntry)
            .some(({ category, type }) => category !== "Status" && type === "Dragon"),
        )
        .map(({ name }) => name);

      expect(dragonAttackers).toContain("Garchomp");
      expect(pokemon.map(({ name }) => name).sort()).toEqual([...dragonAttackers].sort());
      for (const found of pokemon) {
        expect(found).not.toHaveProperty("matchedAbilities");
      }
    });

    it("条件がないときはエラーにする", async () => {
      await expect(search({})).rejects.toThrow("少なくとも 1 つの条件");
    });

    it("知らないタイプ名はエラーにする", async () => {
      await expect(search({ resistsType: "ステラ" })).rejects.toThrow(
        "タイプ「ステラ」が見つかりません。",
      );
    });
  });

  describe("hasAttackingType (指定タイプの攻撃技を覚える)", () => {
    it("みずの技が変化技のあまごいだけのアブソルは含めず、みずの攻撃技を覚えるカメックスは含める", async () => {
      expect(getMoveEntry("Rain-Dance")).toMatchObject({ category: "Status", type: "Water" });
      expect(getLearnset("Absol")).toContain("Rain-Dance");

      const names = await namesOf({ hasAttackingType: "みず" });
      expect(names).not.toContain("Absol");
      expect(names).toContain("Blastoise");
    });

    it.each([
      ["ドラゴン", "Garchomp"],
      ["こおり", "Weavile"],
      ["ほのお", "Cinderace"],
      ["みず", "Mega Starmie"],
      ["みず", "Wash Rotom"],
    ])("%s の攻撃技を覚える %s を含める", async (type, name) => {
      expect(await namesOf({ hasAttackingType: type })).toContain(name);
    });
  });

  describe("ツールの説明", () => {
    const { description } = captureTool();

    it("特性を見ないとは書かず、持てる特性ごとに判定することを書く", () => {
      expect(description).not.toContain("特性・持ち物・技の仕様は見ない");
      expect(description).toContain(
        "ポケモンが持てる特性ごとに判定し、どれか 1 つの特性で条件に合えば結果に出す",
      );
      expect(description).toContain("matchedAbilities に返す");
      expect(description).toContain("同じ 1 つの特性ですべての条件に合うポケモンだけを出す");
    });

    it("倍率に含めない効果を書く", () => {
      expect(description).toContain("持ち物・天候・フィールド・攻撃側の特性");
      expect(description).toContain("マルチスケイル");
      expect(description).toContain("含めない");
    });

    it("倍率に技の仕様を反映しないことを書く", () => {
      expect(description).toContain("フリーズドライのような技の仕様は反映しない");
    });

    it("弱点の基準が、弱点を調べるツールと違うことを書く", () => {
      expect(description).toContain("ハードロックなどで 1.5 倍になる特性は条件に合わない");
      expect(description).toContain("弱点を調べるツールは 1 倍より大きければ弱点に数える");
    });
  });
});
