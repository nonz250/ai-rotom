import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { getCatalog, getMega, isItemId } from "@nonz250/pokemon-damage-calculator";
import type { ConditionsInput, PokemonInput } from "@ai-rotom/shared";
import { createCoreServer } from "../core-server";
import { championsPokemon } from "../data-store";
import { CORE_INSTRUCTIONS } from "../instructions";
import { TOOL_RESPONSE_HINT_TEXT } from "../tool-response-hint";
import { describeDamageAssumptions } from "./damage-assumptions";
import { findEnginePokemonId, resolveConditions, resolvePokemon } from "./damage-input";
import { damageNotices } from "./damage-notices";

const MOVE_NAME = "かえんほうしゃ";
const OPPONENT: PokemonInput = { name: "ガブリアス", ability: "さめはだ" };
const CHARIZARD_WITH_STONE_Y: PokemonInput = { name: "リザードン", item: "リザードナイトＹ" };
const CHARIZARD_Y_NOTICE =
  "リザードンはリザードナイトYを持っていますが、メガシンカ前の能力で計算しています。メガシンカ後は、name に「メガリザードンY」、ability に「ひでり」を指定すると計算できます。";

const TORKOAL: PokemonInput = { name: "コータス", ability: "ひでり" };
const TORKOAL_NOTICE =
  "コータスの特性「ひでり」で変わる天候は、結果に入っていません。conditions.weather に Sun を指定すると計算に入ります。conditions は、1 回の呼び出しで計算するすべての対面に掛かります。";
const TORKOAL_UNSUPPORTED_NOTICE =
  "コータスの特性「ひでり」で変わる天候は、このツールでは反映できません。calculate_damage_all_moves などで conditions.weather に Sun を指定すると、天候を入れたダメージを計算できます。ダブルでは conditions.battleFormat に doubles も指定します。";

function noticesOf(inputs: readonly PokemonInput[], conditions?: ConditionsInput): string[] {
  return damageNotices(inputs, { conditions, acceptsFieldConditions: true });
}

function namesInNotice(notice: string): string[] {
  const [beforeAbility] = notice.split("、ability に");
  return [...beforeAbility!.matchAll(/「(.+?)」/g)].map((match) => match[1]!.normalize("NFKC"));
}

function abilityInNotice(notice: string): string | undefined {
  return /ability に「(.+?)」/.exec(notice)?.[1];
}

describe("damageNotices のメガシンカの注意書き", () => {
  it.each([
    { item: "リザードナイトＹ", megaName: "メガリザードンY" },
    { item: "リザードナイトX", megaName: "メガリザードンX" },
    { item: "Charizardite X", megaName: "メガリザードンX" },
  ])("リザードンに $item を持たせると、$megaName だけを示す", ({ item, megaName }) => {
    const notices = noticesOf([{ name: "リザードン", item }]);

    expect(notices.map(namesInNotice)).toEqual([[megaName]]);
  });

  it("メガシンカ前の計算であることと、メガシンカ後を計算する指定を知らせる", () => {
    expect(noticesOf([CHARIZARD_WITH_STONE_Y])).toEqual([CHARIZARD_Y_NOTICE]);
  });

  it("姿ごとにメガシンカ後の名前が分かれるシャリタツでは、すべての名前を示す", () => {
    const [notice] = noticesOf([{ name: "シャリタツ(そったすがた)", item: "シャリタツナイト" }]);

    expect(namesInNotice(notice!)).toEqual(
      championsPokemon
        .filter((entry) => /^Tatsugiri-.+-Mega$/.test(entry.name))
        .map((entry) => entry.nameJa!.normalize("NFKC")),
    );
  });

  const MEGA_STONES = getCatalog("item")
    .filter(({ id }) => isItemId(id) && getMega(id) !== undefined)
    .map(({ name }) => name.ja);

  it("計算エンジンがメガストーンを 1 つ以上持つ", () => {
    expect(MEGA_STONES.length).toBeGreaterThan(0);
  });

  it.each(MEGA_STONES)(
    "%s を対応するポケモンに持たせると、メガシンカ後のポケモンとして計算できる名前と特性を示す",
    (item) => {
      const megas = getMega(resolvePokemon({ ...OPPONENT, item }).build.itemId!) ?? [];
      const holders = championsPokemon.flatMap((entry) => {
        const engineId = findEnginePokemonId(entry.name);
        const mega = megas.find(({ pokemonId }) => pokemonId === engineId);
        return mega === undefined ? [] : [{ name: entry.name, mega }];
      });
      expect(holders).not.toEqual([]);

      for (const { name, mega } of holders) {
        const notice = noticesOf([{ name, item }]).find((text) => text.includes("メガシンカ前"));
        const megaNames = namesInNotice(notice ?? "");
        const ability = abilityInNotice(notice ?? "");
        expect(ability).toBeDefined();
        expect(megaNames).not.toEqual([]);
        for (const megaName of megaNames) {
          expect(resolvePokemon({ name: megaName, ability }).build).toMatchObject({
            pokemonId: mega.megaPokemonId,
            abilityId: mega.abilityId,
          });
        }
      }
    },
  );

  it.each<[string, PokemonInput]>([
    ["メガシンカ後の名前を渡した", { name: "メガリザードンＹ", item: "リザードナイトＹ" }],
    ["ほかのポケモンのメガストーンを持たせた", { ...OPPONENT, item: "リザードナイトＹ" }],
    ["メガストーンでない持ち物を持たせた", { name: "リザードン", item: "こだわりメガネ" }],
    ["持ち物を省略した", { name: "リザードン" }],
  ])("%sときは知らせない", (_label, input) => {
    const notices = noticesOf([input]);

    expect(notices.filter((notice) => notice.includes("メガシンカ"))).toEqual([]);
  });
});

const FIELD_CHANGES = [
  { ability: "ひでり", condition: "weather", value: "Sun" },
  { ability: "あめふらし", condition: "weather", value: "Rain" },
  { ability: "すなおこし", condition: "weather", value: "Sand" },
  { ability: "ゆきふらし", condition: "weather", value: "Snow" },
  { ability: "エレキメイカー", condition: "terrain", value: "Electric" },
  { ability: "グラスメイカー", condition: "terrain", value: "Grassy" },
  { ability: "サイコメイカー", condition: "terrain", value: "Psychic" },
] as const;

describe("damageNotices の天候とフィールドの注意書き", () => {
  it.each(FIELD_CHANGES)(
    "$ability は conditions.$condition に $value を示し、指定すると知らせない",
    ({ ability, condition, value }) => {
      const input = { ...OPPONENT, ability };

      const notices = noticesOf([input]);

      expect(notices).toEqual([expect.stringContaining(`特性「${ability}」`)]);
      expect(notices).toEqual([
        expect.stringContaining(`conditions.${condition} に ${value} を指定`),
      ]);
      expect(() => resolveConditions({ [condition]: value })).not.toThrow();
      expect(noticesOf([input], { [condition]: value })).toEqual([]);
    },
  );

  it.each<[string, ConditionsInput | undefined]>([
    ["バトル条件を省略した", undefined],
    ["天候を空文字にした", { weather: "" }],
    ["フィールドだけを指定した", { terrain: "Grassy" }],
  ])("%sときは、天候が結果に入っていないことを知らせる", (_label, conditions) => {
    expect(noticesOf([TORKOAL], conditions)).toEqual([TORKOAL_NOTICE]);
  });

  it("違う天候に変えるポケモンが複数いると、どの文でも conditions がすべての対面に掛かることを知らせる", () => {
    const inputs = [TORKOAL, { name: "バンギラス", ability: "すなおこし" }];

    const notices = noticesOf(inputs);

    expect(notices).toEqual([TORKOAL_NOTICE, expect.stringContaining("weather に Sand を指定")]);
    expect(notices).toEqual(
      inputs.map(() => expect.stringContaining("計算するすべての対面に掛かります。")),
    );
  });

  it.each(["Sun", "はれ", "Rain"])("天候に %s を指定すると知らせない", (weather) => {
    expect(noticesOf([TORKOAL], { weather })).toEqual([]);
  });

  it("天候だけを指定しても、フィールドが結果に入っていないことを知らせる", () => {
    const input = { ...OPPONENT, ability: "エレキメイカー" };

    expect(noticesOf([input], { weather: "Sun" })).toEqual([
      expect.stringContaining("変わるフィールドは、結果に入っていません"),
    ]);
  });

  it("特性を省略したポケモンは、計算に使う特性で知らせる", () => {
    expect(noticesOf([{ name: "バンギラス" }])).toEqual([
      expect.stringContaining("特性「すなおこし」"),
    ]);
  });

  it.each(["すなはき", "こぼれダネ", "さめはだ"])(
    "場に出ても天候やフィールドを変えない%sでは知らせない",
    (ability) => {
      expect(noticesOf([{ ...OPPONENT, ability }])).toEqual([]);
    },
  );

  it("メガシンカと天候の両方に当てはまるポケモンでは、両方を知らせる", () => {
    expect(noticesOf([{ ...CHARIZARD_WITH_STONE_Y, ability: "ひでり" }])).toEqual([
      CHARIZARD_Y_NOTICE,
      expect.stringContaining("特性「ひでり」"),
    ]);
  });

  it.each(FIELD_CHANGES)(
    "天候とフィールドを受け取らないツールでは、$ability を反映できないと知らせる",
    ({ ability, condition, value }) => {
      const notices = damageNotices([{ ...OPPONENT, ability }], { acceptsFieldConditions: false });

      expect(notices).toEqual([expect.stringContaining("このツールでは反映できません")]);
      expect(notices).toEqual([
        expect.stringContaining(
          `calculate_damage_all_moves などで conditions.${condition} に ${value} を指定`,
        ),
      ]);
    },
  );
});

type Side = "attacker" | "defender";

interface ToolCall {
  name: string;
  argumentsOf: (attacker: PokemonInput, defender: PokemonInput) => Record<string, unknown>;
}

const SELECTION_TOOL_NAME = "analyze_selection";

const DAMAGE_TOOLS: ToolCall[] = [
  {
    name: "calculate_damage_single",
    argumentsOf: (attacker, defender) => ({ attacker, defender, moveName: MOVE_NAME }),
  },
  {
    name: "calculate_damage_all_moves",
    argumentsOf: (attacker, defender) => ({
      attacker: { ...attacker, moves: [MOVE_NAME] },
      defender,
    }),
  },
  {
    name: "calculate_damage_party_matchup",
    argumentsOf: (attacker, defender) => ({
      myParty: [{ ...attacker, moves: [MOVE_NAME] }],
      opponentParty: [defender],
    }),
  },
  {
    name: "analyze_damage_range",
    argumentsOf: (attacker, defender) => ({ attacker, defender, moveName: MOVE_NAME }),
  },
  {
    name: "analyze_matchup",
    argumentsOf: (attacker, defender) => ({
      pokemon1: { ...attacker, moves: [MOVE_NAME] },
      pokemon2: { ...defender, moves: [MOVE_NAME] },
    }),
  },
  {
    name: SELECTION_TOOL_NAME,
    argumentsOf: (attacker, defender) => ({
      myParty: [{ ...attacker, moves: [MOVE_NAME] }],
      opponentParty: [defender],
      battleFormat: "singles",
    }),
  },
];

const SIDES: Side[] = ["attacker", "defender"];
const TOOL_SIDES = DAMAGE_TOOLS.flatMap((tool) =>
  SIDES.map((side) => ({ tool, toolName: tool.name, side })),
);

describe("ダメージを計算するツールの注意書き", () => {
  let client: Client;

  beforeAll(async () => {
    const server = createCoreServer(CORE_INSTRUCTIONS);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  });

  afterAll(async () => {
    await client.close();
  });

  async function callTool(name: string, args: Record<string, unknown>) {
    const result = await client.callTool({ name, arguments: args });
    const content = result.content as { text: string }[];
    return { isError: result.isError === true, texts: content.map((item) => item.text) };
  }

  function argumentsWith(tool: ToolCall, side: Side, input: PokemonInput) {
    return side === "attacker"
      ? tool.argumentsOf(input, OPPONENT)
      : tool.argumentsOf(OPPONENT, input);
  }

  it("ダメージの前提を説明に持つツールは、ここで確かめるツールと一致する", async () => {
    const field = "damage";
    const sharedAssumptions = describeDamageAssumptions(field).split(field).at(-1)!;
    const { tools } = await client.listTools();

    const damageToolNames = tools
      .filter((tool) => tool.description?.includes(sharedAssumptions))
      .map((tool) => tool.name);

    expect(damageToolNames.sort()).toEqual(DAMAGE_TOOLS.map((tool) => tool.name).sort());
  });

  it.each(TOOL_SIDES)(
    "$toolName は $side のメガストーンを、結果の JSON を変えずに同じ文で知らせる",
    async ({ tool, side }) => {
      const withStone = await callTool(
        tool.name,
        argumentsWith(tool, side, CHARIZARD_WITH_STONE_Y),
      );
      const withoutItem = await callTool(
        tool.name,
        argumentsWith(tool, side, { name: CHARIZARD_WITH_STONE_Y.name }),
      );

      expect(withoutItem.isError).toBe(false);
      expect(withoutItem.texts).toEqual([withoutItem.texts[0], TOOL_RESPONSE_HINT_TEXT]);
      expect(withStone.texts).toEqual([
        withoutItem.texts[0],
        `注意\n- ${CHARIZARD_Y_NOTICE}`,
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    },
  );

  it.each(TOOL_SIDES)(
    "$toolName は $side の特性で変わる天候が、結果に入っていないことを知らせる",
    async ({ tool, side }) => {
      const { texts } = await callTool(tool.name, argumentsWith(tool, side, TORKOAL));

      const notice =
        tool.name === SELECTION_TOOL_NAME ? TORKOAL_UNSUPPORTED_NOTICE : TORKOAL_NOTICE;
      expect(texts.slice(1)).toEqual([`注意\n- ${notice}`, TOOL_RESPONSE_HINT_TEXT]);
    },
  );

  it.each(TOOL_SIDES.filter(({ toolName }) => toolName !== SELECTION_TOOL_NAME))(
    "$toolName は $side の特性で変わる天候を指定すると知らせない",
    async ({ tool, side }) => {
      const { isError, texts } = await callTool(tool.name, {
        ...argumentsWith(tool, side, TORKOAL),
        conditions: { weather: "Sun" },
      });

      expect(isError).toBe(false);
      expect(texts.slice(1)).toEqual([TOOL_RESPONSE_HINT_TEXT]);
    },
  );

  it.each(["singles", "doubles"])(
    "analyze_selection は battleFormat が %s でも、ダブルで足す指定を含む同じ文で知らせる",
    async (battleFormat) => {
      const { isError, texts } = await callTool(SELECTION_TOOL_NAME, {
        myParty: [{ ...TORKOAL, moves: [MOVE_NAME] }],
        opponentParty: [OPPONENT],
        battleFormat,
      });

      expect(isError).toBe(false);
      expect(texts.slice(1)).toEqual([
        `注意\n- ${TORKOAL_UNSUPPORTED_NOTICE}`,
        TOOL_RESPONSE_HINT_TEXT,
      ]);
    },
  );

  it.each(["calculate_damage_party_matchup", SELECTION_TOOL_NAME])(
    "%s は両方のパーティに同じポケモンがいても、同じ注意書きを 1 回だけ出す",
    async (toolName) => {
      const tool = DAMAGE_TOOLS.find(({ name }) => name === toolName)!;

      const { texts } = await callTool(
        toolName,
        tool.argumentsOf(CHARIZARD_WITH_STONE_Y, CHARIZARD_WITH_STONE_Y),
      );

      expect(texts[1]).toBe(`注意\n- ${CHARIZARD_Y_NOTICE}`);
    },
  );

  it("変化技の指定でエラーになるときは、注意書きを付けない", async () => {
    const { isError, texts } = await callTool("calculate_damage_single", {
      attacker: CHARIZARD_WITH_STONE_Y,
      defender: OPPONENT,
      moveName: "おにび",
    });

    expect(isError).toBe(true);
    expect(texts).toEqual([expect.stringContaining("変化技")]);
  });
});
