import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  MAX_MOVES_PER_MEMBER,
  MAX_NAME_LENGTH,
  MAX_PARTY_MEMBERS,
  MAX_PARTY_NAME_LENGTH,
} from "@ai-rotom/shared";
import { createCoreServer, MAX_TOOL_INPUT_ELEMENTS } from "./core-server";
import { CORE_INSTRUCTIONS } from "./instructions";
import packageJson from "../package.json";

const INPUT_VALIDATION_ERROR = "Input validation error";

const NAME_AT_LIMIT = "あ".repeat(MAX_NAME_LENGTH);
const NAME_OVER_LIMIT = "あ".repeat(MAX_NAME_LENGTH + 1);
const LABEL_AT_LIMIT = "あ".repeat(MAX_PARTY_NAME_LENGTH);
const LABEL_OVER_LIMIT = "あ".repeat(MAX_PARTY_NAME_LENGTH + 1);

interface ToolCallOutcome {
  isError: boolean;
  text: string;
}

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

async function callTool(name: string, args: Record<string, unknown>): Promise<ToolCallOutcome> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text: string }[];
  return { isError: result.isError === true, text: content[0]?.text ?? "" };
}

const ATTACKER = { name: "ガブリアス" };
const DEFENDER = { name: "サーフゴー" };

const NAME_ARGUMENTS: [string, string, Record<string, unknown>][] = [
  ["get_pokemon_info", "name", {}],
  ["get_pokemon_summary", "name", {}],
  ["get_move_info", "name", {}],
  ["get_nature_info", "name", {}],
  ["get_type_info", "type", {}],
  ["get_learnset", "name", {}],
  ["search_pokemon", "type", {}],
  ["search_pokemon_by_move", "moveName", {}],
  ["search_pokemon_by_ability", "abilityName", {}],
  ["search_pokemon_by_type_effectiveness", "resistsType", {}],
  ["search_pokemon_by_type_effectiveness", "immuneToType", {}],
  ["search_pokemon_by_type_effectiveness", "weakToType", {}],
  ["search_pokemon_by_type_effectiveness", "hasAttackingType", {}],
  ["calculate_stats", "name", {}],
  ["calculate_stats", "nature", { name: "ガブリアス" }],
  ["list_speed_tiers", "around", {}],
  ["calculate_damage_single", "moveName", { attacker: ATTACKER, defender: DEFENDER }],
  ["analyze_damage_range", "moveName", { attacker: ATTACKER, defender: DEFENDER }],
];

describe("createCoreServer のサーバー情報", () => {
  it("初期化で返す版が npm に公開する package.json の版と一致する", () => {
    expect(client.getServerVersion()?.version).toBe(packageJson.version);
  });
});

describe("createCoreServer の名前の入力", () => {
  it.each(NAME_ARGUMENTS)("%s の %s は最大文字数まで入力検証を通る", async (tool, field, rest) => {
    const outcome = await callTool(tool, { ...rest, [field]: NAME_AT_LIMIT });
    expect(outcome.text).not.toContain(INPUT_VALIDATION_ERROR);
  });

  it.each(NAME_ARGUMENTS)("%s の %s は最大文字数を超えると入力検証で拒否する", async (tool, field, rest) => {
    const outcome = await callTool(tool, { ...rest, [field]: NAME_OVER_LIMIT });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });
});

describe("compare_parties の labels", () => {
  const parties = { partyA: [ATTACKER], partyB: [DEFENDER] };

  it.each(["partyA", "partyB"])("%s はパーティ名の最大文字数まで受け付ける", async (label) => {
    const outcome = await callTool("compare_parties", { ...parties, labels: { [label]: LABEL_AT_LIMIT } });
    expect(outcome.isError).toBe(false);
  });

  it.each(["partyA", "partyB"])("%s はパーティ名の最大文字数を超えると入力検証で拒否する", async (label) => {
    const outcome = await callTool("compare_parties", { ...parties, labels: { [label]: LABEL_OVER_LIMIT } });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });
});

const ATTACKER_WITH_MOVES = { name: "ガブリアス", moves: ["じしん", "げきりん", "ストーンエッジ", "つるぎのまい"] };

function party(member: Record<string, unknown>, size: number): Record<string, unknown>[] {
  return Array.from({ length: size }, () => member);
}

const PARTY_ARGUMENTS: [string, string, Record<string, unknown>, Record<string, unknown>][] = [
  ["calculate_damage_party_matchup", "myParty", ATTACKER_WITH_MOVES, { opponentParty: [DEFENDER] }],
  ["calculate_damage_party_matchup", "opponentParty", DEFENDER, { myParty: [ATTACKER_WITH_MOVES] }],
  ["analyze_selection", "myParty", ATTACKER_WITH_MOVES, { opponentParty: [DEFENDER], battleFormat: "singles" }],
  [
    "analyze_selection",
    "opponentParty",
    DEFENDER,
    { myParty: [ATTACKER_WITH_MOVES], battleFormat: "singles" },
  ],
  ["analyze_party_weakness", "party", ATTACKER, {}],
  ["analyze_party_coverage", "myParty", ATTACKER, {}],
  ["compare_parties", "partyA", ATTACKER, { partyB: [DEFENDER] }],
  ["compare_parties", "partyB", DEFENDER, { partyA: [ATTACKER] }],
];

describe("createCoreServer のパーティの人数", () => {
  it.each(PARTY_ARGUMENTS)("%s の %s は 6 匹まで受け付ける", async (tool, field, member, rest) => {
    const outcome = await callTool(tool, { ...rest, [field]: party(member, MAX_PARTY_MEMBERS) });
    expect(outcome.isError).toBe(false);
  });

  it.each(PARTY_ARGUMENTS)("%s の %s は 7 匹以上を入力検証で拒否する", async (tool, field, member, rest) => {
    const outcome = await callTool(tool, { ...rest, [field]: party(member, MAX_PARTY_MEMBERS + 1) });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it.each(PARTY_ARGUMENTS)("%s の %s は空のパーティを入力検証で拒否する", async (tool, field, _member, rest) => {
    const outcome = await callTool(tool, { ...rest, [field]: [] });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });
});

const MOVE_NAMES = ["じしん", "げきりん", "ストーンエッジ", "つるぎのまい", "ほのおのキバ"];

function movesForPokemonCount(count: number): Record<string, string[]> {
  return Object.fromEntries(Array.from({ length: count }, (_, index) => [`ポケモン${index}`, ["じしん"]]));
}

const MOVES_MAP_ARGUMENTS: [string, Record<string, unknown>][] = [
  ["analyze_selection", { myParty: [ATTACKER], opponentParty: [DEFENDER], battleFormat: "singles" }],
  ["analyze_party_coverage", { myParty: [ATTACKER] }],
];

describe("createCoreServer のポケモンごとの技指定", () => {
  it.each(MOVES_MAP_ARGUMENTS)("%s は 1 匹あたり 4 個までの技を受け付ける", async (tool, rest) => {
    const moves = { ガブリアス: MOVE_NAMES.slice(0, MAX_MOVES_PER_MEMBER) };
    const outcome = await callTool(tool, { ...rest, moves });
    expect(outcome.isError).toBe(false);
  });

  it.each(MOVES_MAP_ARGUMENTS)("%s は技構成を必須にしない設定でも 5 個以上の技を入力検証で拒否する", async (tool, rest) => {
    const moves = { ガブリアス: MOVE_NAMES.slice(0, MAX_MOVES_PER_MEMBER + 1) };
    const outcome = await callTool(tool, { ...rest, moves });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it.each(MOVES_MAP_ARGUMENTS)("%s は 6 匹分までの技指定を入力検証で通す", async (tool, rest) => {
    const outcome = await callTool(tool, { ...rest, moves: movesForPokemonCount(MAX_PARTY_MEMBERS) });
    expect(outcome.text).not.toContain(INPUT_VALIDATION_ERROR);
  });

  it.each(MOVES_MAP_ARGUMENTS)("%s は 7 匹分以上の技指定を入力検証で拒否する", async (tool, rest) => {
    const outcome = await callTool(tool, { ...rest, moves: movesForPokemonCount(MAX_PARTY_MEMBERS + 1) });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it.each(MOVES_MAP_ARGUMENTS)("%s は最大文字数を超えるポケモン名のキーを入力検証で拒否する", async (tool, rest) => {
    const outcome = await callTool(tool, { ...rest, moves: { [NAME_OVER_LIMIT]: ["じしん"] } });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it.each(MOVES_MAP_ARGUMENTS)("%s は最大文字数を超える技名を入力検証で拒否する", async (tool, rest) => {
    const outcome = await callTool(tool, { ...rest, moves: { ガブリアス: [NAME_OVER_LIMIT] } });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });
});

const MEMBER_MOVES_ARGUMENTS: [string, string, Record<string, unknown>][] = [
  ["analyze_party_coverage", "myParty", {}],
  ["compare_parties", "partyA", { partyB: [DEFENDER] }],
  ["compare_parties", "partyB", { partyA: [ATTACKER] }],
];

describe("createCoreServer の攻撃範囲を調べるメンバーの技", () => {
  it.each(MEMBER_MOVES_ARGUMENTS)("%s の %s は 1 匹あたり 4 個までの技を受け付ける", async (tool, field, rest) => {
    const moves = MOVE_NAMES.slice(0, MAX_MOVES_PER_MEMBER);
    const outcome = await callTool(tool, { ...rest, [field]: [{ ...ATTACKER, moves }] });
    expect(outcome.isError).toBe(false);
  });

  it.each(MEMBER_MOVES_ARGUMENTS)("%s の %s は 5 個以上の技を入力検証で拒否する", async (tool, field, rest) => {
    const moves = MOVE_NAMES.slice(0, MAX_MOVES_PER_MEMBER + 1);
    const outcome = await callTool(tool, { ...rest, [field]: [{ ...ATTACKER, moves }] });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it.each(MEMBER_MOVES_ARGUMENTS)("%s の %s の技名は最大文字数まで入力検証を通る", async (tool, field, rest) => {
    const outcome = await callTool(tool, { ...rest, [field]: [{ ...ATTACKER, moves: [NAME_AT_LIMIT] }] });
    expect(outcome.text).not.toContain(INPUT_VALIDATION_ERROR);
  });

  it.each(MEMBER_MOVES_ARGUMENTS)("%s の %s の技名は最大文字数を超えると入力検証で拒否する", async (tool, field, rest) => {
    const outcome = await callTool(tool, { ...rest, [field]: [{ ...ATTACKER, moves: [NAME_OVER_LIMIT] }] });
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });
});

const FULL_BUILD_STATS = { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 };
const NEUTRAL_BOOSTS = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };

const FULL_BUILD_MEMBERS: [string, string, string[]][] = [
  ["ガブリアス", "すながくれ", ["ギガインパクト", "はかいこうせん", "りゅうせいぐん", "すてみタックル"]],
  ["サーフゴー", "おうごんのからだ", ["きあいパンチ", "ギガインパクト", "はかいこうせん", "てっていこうせん"]],
  ["カイリュー", "せいしんりょく", ["きあいパンチ", "ギガインパクト", "はかいこうせん", "りゅうせいぐん"]],
  ["ドドゲザン", "まけんき", ["ギガインパクト", "はかいこうせん", "てっていこうせん", "きあいだま"]],
  ["アーマーガア", "プレッシャー", ["ギガインパクト", "はかいこうせん", "ゴッドバード", "てっていこうせん"]],
  ["リザードン", "もうか", ["ブラストバーン", "きあいパンチ", "ギガインパクト", "はかいこうせん"]],
];

function fullBuild(name: string, ability: string): Record<string, unknown> {
  return {
    name,
    nature: "いじっぱり",
    evs: FULL_BUILD_STATS,
    ability,
    item: "いのちのたま",
    boosts: NEUTRAL_BOOSTS,
    status: "",
    slowStartEnded: false,
  };
}

function paddedTypeInfoArgs(elementCount: number): Record<string, unknown> {
  const args: Record<string, unknown> = { type: "ほのお", padding: [] };
  args.padding = Array.from({ length: elementCount - Object.keys(args).length }, () => 0);
  return args;
}

describe("createCoreServer の引数の要素数", () => {
  it("全項目を指定した 6v6 の選出分析は要素数の上限に掛からない", async () => {
    const outcome = await callTool("analyze_selection", {
      myParty: FULL_BUILD_MEMBERS.map(([name, ability, moves]) => ({ ...fullBuild(name, ability), moves })),
      opponentParty: FULL_BUILD_MEMBERS.map(([name, ability]) => fullBuild(name, ability)),
      battleFormat: "singles",
      moves: Object.fromEntries(FULL_BUILD_MEMBERS.map(([name, , moves]) => [name, moves])),
      includeResidualDamage: true,
      turnOrder: { isAttackerMovingAfterDefender: true, isAttackerMovingLast: true },
    });
    expect(outcome.isError).toBe(false);
  });

  it("要素数が上限ちょうどの引数は受け付ける", async () => {
    const outcome = await callTool("get_type_info", paddedTypeInfoArgs(MAX_TOOL_INPUT_ELEMENTS));
    expect(outcome.isError).toBe(false);
  });

  it("要素数が上限を超える引数は拒否する", async () => {
    const outcome = await callTool("get_type_info", paddedTypeInfoArgs(MAX_TOOL_INPUT_ELEMENTS + 1));
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(`more than the maximum of ${MAX_TOOL_INPUT_ELEMENTS} elements`);
  });
});

const REGIGIGAS = { name: "レジギガス", moves: ["のしかかり"] };
const SNORLAX = { name: "カビゴン" };
// レジギガスのタイプ一致ののしかかりは、こうげきが半分の 90 なら最大 61、180 なら最大 121 で、HP 235 のカビゴンの 26% と 51.5%。
const BODY_SLAM_HALVED_MAX = 61;
const BODY_SLAM_FULL_MAX = 121;
const BODY_SLAM_HALVED_MAX_PERCENT = 26;
const BODY_SLAM_FULL_MAX_PERCENT = 51.5;

type MaxDamageOf = (output: any) => number;

const DAMAGE_TOOL_ARGUMENTS: [string, (attacker: Record<string, unknown>) => Record<string, unknown>, MaxDamageOf, number, number][] = [
  [
    "calculate_damage_single",
    (attacker) => ({ attacker, defender: SNORLAX, moveName: "のしかかり" }),
    (output) => output.max,
    BODY_SLAM_HALVED_MAX,
    BODY_SLAM_FULL_MAX,
  ],
  [
    "analyze_damage_range",
    (attacker) => ({ attacker, defender: SNORLAX, moveName: "のしかかり" }),
    (output) => output.damage.max,
    BODY_SLAM_HALVED_MAX,
    BODY_SLAM_FULL_MAX,
  ],
  [
    "calculate_damage_all_moves",
    (attacker) => ({ attacker, defender: SNORLAX }),
    (output) => output.results[0].maxPercent,
    BODY_SLAM_HALVED_MAX_PERCENT,
    BODY_SLAM_FULL_MAX_PERCENT,
  ],
  [
    "calculate_damage_party_matchup",
    (attacker) => ({ myParty: [attacker], opponentParty: [SNORLAX] }),
    (output) => output.matchups[0].results[0].maxDamagePercent,
    BODY_SLAM_HALVED_MAX_PERCENT,
    BODY_SLAM_FULL_MAX_PERCENT,
  ],
  [
    "analyze_matchup",
    (attacker) => ({ pokemon1: attacker, pokemon2: SNORLAX }),
    (output) => output.pokemon1Attacks[0].maxPercent,
    BODY_SLAM_HALVED_MAX_PERCENT,
    BODY_SLAM_FULL_MAX_PERCENT,
  ],
  [
    "analyze_selection",
    (attacker) => ({ myParty: [attacker], opponentParty: [SNORLAX], battleFormat: "singles" }),
    (output) => output.matchupMatrix[0].damageEstimate.max,
    BODY_SLAM_HALVED_MAX_PERCENT,
    BODY_SLAM_FULL_MAX_PERCENT,
  ],
];

describe("createCoreServer のダメージ計算のポケモンの状態", () => {
  it.each(DAMAGE_TOOL_ARGUMENTS)(
    "%s はスロースタートの解除を入力検証で落とさず計算に渡す",
    async (tool, argsOf, maxDamageOf, halved, full) => {
      const withoutEnded = await callTool(tool, argsOf(REGIGIGAS));
      const withEnded = await callTool(tool, argsOf({ ...REGIGIGAS, slowStartEnded: true }));

      expect(maxDamageOf(JSON.parse(withoutEnded.text))).toBe(halved);
      expect(maxDamageOf(JSON.parse(withEnded.text))).toBe(full);
    },
  );
});

const EARTHQUAKE_ATTACK_STAT_POINT = 26;
const EARTHQUAKE_ATTACKER = { name: "ガブリアス", evs: { atk: EARTHQUAKE_ATTACK_STAT_POINT }, moves: ["じしん"] };
const LEFTOVERS_SNORLAX = { name: "カビゴン", item: "たべのこし" };
// こうげきに 26 振ったガブリアスのじしんは HP 235 のカビゴンを 2 回で必ず倒せるが、たべのこしの回復を含めると 3 回になる。
const KO_WITHOUT_RESIDUAL = "確定 2 発";
const KO_WITH_LEFTOVERS = "確定 3 発 / 乱数 2 発 (76.6%)";
const RESIDUAL_CONDITIONS = { includeResidualDamage: true };

type KoChanceOf = (output: any) => string;

const RESIDUAL_TOOL_ARGUMENTS: [string, (includes: boolean) => Record<string, unknown>, KoChanceOf][] = [
  [
    "calculate_damage_single",
    (includes) => ({
      attacker: EARTHQUAKE_ATTACKER,
      defender: LEFTOVERS_SNORLAX,
      moveName: "じしん",
      ...(includes ? { conditions: RESIDUAL_CONDITIONS } : {}),
    }),
    (output) => output.koChance,
  ],
  [
    "analyze_damage_range",
    (includes) => ({
      attacker: EARTHQUAKE_ATTACKER,
      defender: LEFTOVERS_SNORLAX,
      moveName: "じしん",
      ...(includes ? { conditions: RESIDUAL_CONDITIONS } : {}),
    }),
    (output) => output.baseResult.koChance,
  ],
  [
    "calculate_damage_all_moves",
    (includes) => ({
      attacker: EARTHQUAKE_ATTACKER,
      defender: LEFTOVERS_SNORLAX,
      ...(includes ? { conditions: RESIDUAL_CONDITIONS } : {}),
    }),
    (output) => output.results[0].koChance,
  ],
  [
    "calculate_damage_party_matchup",
    (includes) => ({
      myParty: [EARTHQUAKE_ATTACKER],
      opponentParty: [LEFTOVERS_SNORLAX],
      ...(includes ? { conditions: RESIDUAL_CONDITIONS } : {}),
    }),
    (output) => output.matchups[0].results[0].koChance,
  ],
  [
    "analyze_matchup",
    (includes) => ({
      pokemon1: EARTHQUAKE_ATTACKER,
      pokemon2: LEFTOVERS_SNORLAX,
      ...(includes ? { conditions: RESIDUAL_CONDITIONS } : {}),
    }),
    (output) => output.pokemon1Attacks[0].koChance,
  ],
  [
    "analyze_selection",
    (includes) => ({
      myParty: [EARTHQUAKE_ATTACKER],
      opponentParty: [LEFTOVERS_SNORLAX],
      battleFormat: "singles",
      ...(includes ? RESIDUAL_CONDITIONS : {}),
    }),
    (output) => output.matchupMatrix[0].damageEstimate.ohkoChance,
  ],
];

describe("createCoreServer のターン経過の増減", () => {
  it.each(RESIDUAL_TOOL_ARGUMENTS)(
    "%s はターン経過の増減を含める指定を入力検証で落とさず確定数に渡す",
    async (tool, argsOf, koChanceOf) => {
      const without = await callTool(tool, argsOf(false));
      const withResidual = await callTool(tool, argsOf(true));

      expect(koChanceOf(JSON.parse(without.text))).toBe(KO_WITHOUT_RESIDUAL);
      expect(koChanceOf(JSON.parse(withResidual.text))).toBe(KO_WITH_LEFTOVERS);
    },
  );
});

const PAYBACK_ATTACKER = { name: "ガブリアス", moves: ["しっぺがえし"] };
const PAYBACK_DEFENDER = { name: "カビゴン" };
const MOVING_AFTER = { isAttackerMovingAfterDefender: true };
// ガブリアスのしっぺがえしは、HP 235 のカビゴンに威力 50 なら最大 40 の 17%、2 倍の 100 なら最大 79 の 33.6%。
const PAYBACK_FIRST_MAX = 40;
const PAYBACK_DOUBLED_MAX = 79;
const PAYBACK_FIRST_MAX_PERCENT = 17;
const PAYBACK_DOUBLED_MAX_PERCENT = 33.6;

const TURN_ORDER_TOOL_ARGUMENTS: [string, (isAfter: boolean) => Record<string, unknown>, MaxDamageOf, number, number][] = [
  [
    "calculate_damage_single",
    (isAfter) => ({
      attacker: PAYBACK_ATTACKER,
      defender: PAYBACK_DEFENDER,
      moveName: "しっぺがえし",
      ...(isAfter ? { turnOrder: MOVING_AFTER } : {}),
    }),
    (output) => output.max,
    PAYBACK_FIRST_MAX,
    PAYBACK_DOUBLED_MAX,
  ],
  [
    "analyze_damage_range",
    (isAfter) => ({
      attacker: PAYBACK_ATTACKER,
      defender: PAYBACK_DEFENDER,
      moveName: "しっぺがえし",
      ...(isAfter ? { turnOrder: MOVING_AFTER } : {}),
    }),
    (output) => output.damage.max,
    PAYBACK_FIRST_MAX,
    PAYBACK_DOUBLED_MAX,
  ],
  [
    "calculate_damage_all_moves",
    (isAfter) => ({
      attacker: PAYBACK_ATTACKER,
      defender: PAYBACK_DEFENDER,
      ...(isAfter ? { turnOrder: MOVING_AFTER } : {}),
    }),
    (output) => output.results[0].maxPercent,
    PAYBACK_FIRST_MAX_PERCENT,
    PAYBACK_DOUBLED_MAX_PERCENT,
  ],
  [
    "calculate_damage_party_matchup",
    (isAfter) => ({
      myParty: [PAYBACK_ATTACKER],
      opponentParty: [PAYBACK_DEFENDER],
      ...(isAfter ? { turnOrder: MOVING_AFTER } : {}),
    }),
    (output) => output.matchups[0].results[0].maxDamagePercent,
    PAYBACK_FIRST_MAX_PERCENT,
    PAYBACK_DOUBLED_MAX_PERCENT,
  ],
  [
    "analyze_matchup",
    (isAfter) => ({
      pokemon1: PAYBACK_ATTACKER,
      pokemon2: PAYBACK_DEFENDER,
      ...(isAfter ? { turnOrder: { laterPokemon: "pokemon1" } } : {}),
    }),
    (output) => output.pokemon1Attacks[0].maxPercent,
    PAYBACK_FIRST_MAX_PERCENT,
    PAYBACK_DOUBLED_MAX_PERCENT,
  ],
  [
    "analyze_selection",
    (isAfter) => ({
      myParty: [PAYBACK_ATTACKER],
      opponentParty: [PAYBACK_DEFENDER],
      battleFormat: "singles",
      ...(isAfter ? { turnOrder: MOVING_AFTER } : {}),
    }),
    (output) => output.matchupMatrix[0].damageEstimate.max,
    PAYBACK_FIRST_MAX_PERCENT,
    PAYBACK_DOUBLED_MAX_PERCENT,
  ],
];

describe("createCoreServer の行動順", () => {
  it.each(TURN_ORDER_TOOL_ARGUMENTS)(
    "%s は相手より後に動く指定を入力検証で落とさず計算に渡す",
    async (tool, argsOf, maxDamageOf, first, doubled) => {
      const withoutOrder = await callTool(tool, argsOf(false));
      const movingAfter = await callTool(tool, argsOf(true));

      expect(maxDamageOf(JSON.parse(withoutOrder.text))).toBe(first);
      expect(maxDamageOf(JSON.parse(movingAfter.text))).toBe(doubled);
    },
  );

  it("analyze_matchup は後に動くポケモンを指定せずに場で最後に動くとだけ指定すると、入力検証で拒否する", async () => {
    const outcome = await callTool("analyze_matchup", {
      pokemon1: PAYBACK_ATTACKER,
      pokemon2: PAYBACK_DEFENDER,
      turnOrder: { isLaterPokemonMovingLast: true },
    });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it("analyze_matchup はほかのツールの形の行動順を、黙って取り除かずに入力検証で拒否する", async () => {
    const outcome = await callTool("analyze_matchup", {
      pokemon1: PAYBACK_ATTACKER,
      pokemon2: PAYBACK_DEFENDER,
      turnOrder: { laterPokemon: "pokemon1", ...MOVING_AFTER },
    });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it("calculate_damage_single は analyze_matchup の形の行動順を、黙って取り除かずに入力検証で拒否する", async () => {
    const outcome = await callTool("calculate_damage_single", {
      attacker: PAYBACK_ATTACKER,
      defender: PAYBACK_DEFENDER,
      moveName: "しっぺがえし",
      turnOrder: { laterPokemon: "pokemon1" },
    });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it("analyze_matchup は pokemon1 と pokemon2 のどちらでもない後に動くポケモンを、入力検証で拒否する", async () => {
    const outcome = await callTool("analyze_matchup", {
      pokemon1: PAYBACK_ATTACKER,
      pokemon2: PAYBACK_DEFENDER,
      turnOrder: { laterPokemon: "pokemon3" },
    });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });
});
