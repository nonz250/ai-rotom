import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  MAX_MOVES_PER_MEMBER,
  MAX_NAME_LENGTH,
  MAX_PARTY_MEMBERS,
  MAX_PARTY_NAME_LENGTH,
  MAX_STAT_POINT_PER_STAT,
} from "@ai-rotom/shared";
import { createCoreServer, MAX_TOOL_INPUT_ELEMENTS } from "./core-server";
import { CORE_INSTRUCTIONS } from "./instructions";
import packageJson from "../package.json";

vi.mock("@nonz250/pokemon-damage-calculator", async (importOriginal) => {
  const { hideLearnsets } = await import("./learnset.fixture");
  return hideLearnsets(await importOriginal(), ["Espeon"]);
});

const INPUT_VALIDATION_ERROR = "Input validation error";

const NAME_AT_LIMIT = "あ".repeat(MAX_NAME_LENGTH);
const NAME_OVER_LIMIT = "あ".repeat(MAX_NAME_LENGTH + 1);
const LABEL_AT_LIMIT = "あ".repeat(MAX_PARTY_NAME_LENGTH);
const LABEL_OVER_LIMIT = "あ".repeat(MAX_PARTY_NAME_LENGTH + 1);

interface ToolCallOutcome {
  isError: boolean;
  text: string;
  texts: string[];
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
  const texts = content.map(({ text }) => text);
  return { isError: result.isError === true, text: texts[0] ?? "", texts };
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
  ["analyze_selection", "opponentParty", { myParty: [ATTACKER], battleFormat: "singles" }],
];

describe("createCoreServer のメンバーごとの技", () => {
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

const SCIZOR = { name: "ハッサム" };
const ESPEON = { name: "エーフィ" };
const BULLET_PUNCH = "バレットパンチ";
const SWORDS_DANCE = "つるぎのまい";
const UNKNOWN_MOVE = "ばれっと";
const SCIZOR_PRIORITY_MOVES = [
  "てだすけ",
  "こらえる",
  "まもる",
  "ファストガード",
  "フェイント",
  BULLET_PUNCH,
  "でんこうせっか",
  "しんくうは",
];
const EMPTY_PRIORITY_MOVES_NOTICE = "先制技の一覧を空にしています";

function selectAgainst(opponentParty: Record<string, unknown>[]): Promise<ToolCallOutcome> {
  return callTool("analyze_selection", {
    myParty: [ATTACKER_WITH_MOVES],
    opponentParty,
    battleFormat: "singles",
  });
}

function opponentPriorityMoves(outcome: ToolCallOutcome): string[][] {
  expect(outcome.isError).toBe(false);
  const { opponentParty } = JSON.parse(outcome.text) as {
    opponentParty: { priorityMoves: { moveJa: string }[] }[];
  };
  return opponentParty.map(({ priorityMoves }) => priorityMoves.map(({ moveJa }) => moveJa));
}

describe("analyze_selection の相手の技", () => {
  it("相手の技に先制技がなければ、相手の先制技の一覧を空にする", async () => {
    const outcome = await selectAgainst([{ ...SCIZOR, moves: [SWORDS_DANCE] }]);

    expect(opponentPriorityMoves(outcome)).toEqual([[]]);
  });

  it("相手の技に先制技があれば、その先制技だけを一覧に載せる", async () => {
    const outcome = await selectAgainst([{ ...SCIZOR, moves: [BULLET_PUNCH, SWORDS_DANCE] }]);

    expect(opponentPriorityMoves(outcome)).toEqual([[BULLET_PUNCH]]);
  });

  it.each([
    ["省く", SCIZOR],
    ["空の配列にする", { ...SCIZOR, moves: [] }],
  ])("相手の技を%sと、覚える先制技をすべて優先度の高い順に載せる", async (_label, opponent) => {
    const outcome = await selectAgainst([opponent]);

    expect(opponentPriorityMoves(outcome)).toEqual([SCIZOR_PRIORITY_MOVES]);
  });

  it("相手に同じポケモンが 2 匹いて片方だけに技を書くと、書いたほうの一覧だけを絞る", async () => {
    const outcome = await selectAgainst([{ ...SCIZOR, moves: [BULLET_PUNCH] }, SCIZOR]);

    expect(opponentPriorityMoves(outcome)).toEqual([[BULLET_PUNCH], SCIZOR_PRIORITY_MOVES]);
  });

  it("保存したパーティのメンバーの形で相手を渡しても、書いた技だけを一覧に反映する", async () => {
    const savedMember = {
      ...SCIZOR,
      nature: "いじっぱり",
      ability: "テクニシャン",
      item: "いのちのたま",
      evs: { hp: MAX_STAT_POINT_PER_STAT, atk: MAX_STAT_POINT_PER_STAT },
      moves: [BULLET_PUNCH, SWORDS_DANCE],
    };
    const outcome = await selectAgainst([savedMember]);

    expect(opponentPriorityMoves(outcome)).toEqual([[BULLET_PUNCH]]);
  });

  it("相手の技の名前が見つからなければ、自分のパーティの技と同じエラーにする", async () => {
    const memberWithUnknownMove = { ...SCIZOR, moves: [UNKNOWN_MOVE] };
    const opponentOutcome = await selectAgainst([memberWithUnknownMove]);
    const myOutcome = await callTool("analyze_selection", {
      myParty: [memberWithUnknownMove],
      opponentParty: [SCIZOR],
      battleFormat: "singles",
    });

    expect(opponentOutcome.isError).toBe(true);
    expect(opponentOutcome.text).toContain(`技「${UNKNOWN_MOVE}」が見つかりません。`);
    expect(opponentOutcome).toEqual(myOutcome);
  });

  it("空文字の技名を入力検証で拒否する", async () => {
    const outcome = await selectAgainst([{ ...SCIZOR, moves: [""] }]);

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it("覚える技のデータがない相手に技を書くと、先制技の一覧を空にしたという注意書きを出さない", async () => {
    const withoutMoves = await selectAgainst([ESPEON]);
    const withMoves = await selectAgainst([{ ...ESPEON, moves: ["サイコキネシス"] }]);

    expect(withoutMoves.texts.join("\n")).toContain(EMPTY_PRIORITY_MOVES_NOTICE);
    expect(opponentPriorityMoves(withMoves)).toEqual([[]]);
    expect(withMoves.texts.join("\n")).not.toContain(EMPTY_PRIORITY_MOVES_NOTICE);
  });

  it("相手の技を書いても、対面のマトリクスは技を省いたときと変わらない", async () => {
    const withoutMoves = await selectAgainst([SCIZOR]);
    const withMoves = await selectAgainst([{ ...SCIZOR, moves: [BULLET_PUNCH, SWORDS_DANCE] }]);

    expect(withMoves.isError).toBe(false);
    expect(JSON.parse(withMoves.text).matchupMatrix).toEqual(JSON.parse(withoutMoves.text).matchupMatrix);
  });
});

const FULL_BUILD_STATS = { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 };
const NEUTRAL_BOOSTS = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };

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

const TOO_MANY_ELEMENTS_ERROR = `more than the maximum of ${MAX_TOOL_INPUT_ELEMENTS} elements`;

function paddedTypeInfoArgs(elementCount: number): Record<string, unknown> {
  const args: Record<string, unknown> = { type: "ほのお", padding: [] };
  args.padding = Array.from({ length: elementCount - Object.keys(args).length }, () => 0);
  return args;
}

describe("createCoreServer の引数の要素数", () => {
  it("全項目を指定した 6v6 の選出分析は要素数の上限に掛からない", async () => {
    const outcome = await callTool("analyze_selection", {
      myParty: FULL_BUILD_MEMBERS.map(([name, ability, moves]) => ({ ...fullBuild(name, ability), moves })),
      opponentParty: FULL_BUILD_MEMBERS.map(([name, ability, moves]) => ({ ...fullBuild(name, ability), moves })),
      battleFormat: "singles",
      moves: Object.fromEntries(FULL_BUILD_MEMBERS.map(([name, , moves]) => [name, moves])),
      includeResidualDamage: true,
      turnOrder: { isAttackerMovingAfterDefender: true, isAttackerMovingLast: true },
    });
    expect(outcome.isError).toBe(false);
  });

  it("要素数が上限ちょうどの引数は、要素数のエラーにしない", async () => {
    const outcome = await callTool("get_type_info", paddedTypeInfoArgs(MAX_TOOL_INPUT_ELEMENTS));
    expect(outcome.text).toContain("padding という項目はありません。");
    expect(outcome.text).not.toContain(TOO_MANY_ELEMENTS_ERROR);
  });

  it("要素数が上限を超える引数は拒否する", async () => {
    const outcome = await callTool("get_type_info", paddedTypeInfoArgs(MAX_TOOL_INPUT_ELEMENTS + 1));
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(TOO_MANY_ELEMENTS_ERROR);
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

const ROCK_BLAST_ATTACKER = {
  name: "メガヘラクロス",
  ability: "スキルリンク",
  nature: "いじっぱり",
  evs: { atk: MAX_STAT_POINT_PER_STAT },
  moves: ["ロックブラスト"],
};
const ROCK_BLAST_DEFENDER = { name: "テラキオン" };
// ロックブラスト 5 発は 55 - 70。HP 166 を 3 回で倒せないのは、15 発すべてが最小のダメージになるときだけ。
const NEAR_CERTAIN_KO = "確定 4 発 / 乱数 3 発 (99.9% 超)";

const NEAR_CERTAIN_KO_TOOL_ARGUMENTS: [string, Record<string, unknown>, KoChanceOf][] = [
  [
    "calculate_damage_single",
    { attacker: ROCK_BLAST_ATTACKER, defender: ROCK_BLAST_DEFENDER, moveName: "ロックブラスト" },
    (output) => output.koChance,
  ],
  [
    "analyze_damage_range",
    { attacker: ROCK_BLAST_ATTACKER, defender: ROCK_BLAST_DEFENDER, moveName: "ロックブラスト" },
    (output) => output.baseResult.koChance,
  ],
  [
    "calculate_damage_all_moves",
    { attacker: ROCK_BLAST_ATTACKER, defender: ROCK_BLAST_DEFENDER },
    (output) => output.results[0].koChance,
  ],
  [
    "calculate_damage_party_matchup",
    { myParty: [ROCK_BLAST_ATTACKER], opponentParty: [ROCK_BLAST_DEFENDER] },
    (output) => output.matchups[0].results[0].koChance,
  ],
  [
    "analyze_matchup",
    { pokemon1: ROCK_BLAST_ATTACKER, pokemon2: ROCK_BLAST_DEFENDER },
    (output) => output.pokemon1Attacks[0].koChance,
  ],
  [
    "analyze_selection",
    { myParty: [ROCK_BLAST_ATTACKER], opponentParty: [ROCK_BLAST_DEFENDER], battleFormat: "singles" },
    (output) => output.matchupMatrix[0].damageEstimate.ohkoChance,
  ],
];

describe("createCoreServer の倒せる確率がほぼ 100% の回数", () => {
  it.each(NEAR_CERTAIN_KO_TOOL_ARGUMENTS)(
    "%s は、必ず倒せる回数に、ほぼ確実に倒せる回数を添えて返す",
    async (tool, args, koChanceOf) => {
      const { text } = await callTool(tool, args);

      expect(koChanceOf(JSON.parse(text))).toBe(NEAR_CERTAIN_KO);
    },
  );
});

const MEGA_CHARIZARD_X = { name: "メガリザードンX", moves: ["アクロバット"] };
const VENUSAUR = { name: "フシギバナ", ability: "しんりょく" };
const MIMIKYU = { name: "ミミッキュ", moves: ["ポルターガイスト"] };
const MEGA_ALAKAZAM = { name: "メガフーディン" };

const OMITTED_MEGA_STONE_MATCHUPS = [
  {
    label: "攻撃側のメガリザードンX のアクロバット",
    attacker: MEGA_CHARIZARD_X,
    defender: VENUSAUR,
    moveName: "アクロバット",
    koChance: "確定 2 発",
  },
  {
    label: "防御側のメガフーディンへのポルターガイスト",
    attacker: MIMIKYU,
    defender: MEGA_ALAKAZAM,
    moveName: "ポルターガイスト",
    koChance: "確定 1 発",
  },
];

type Matchup = (typeof OMITTED_MEGA_STONE_MATCHUPS)[number];

const OMITTED_MEGA_STONE_TOOL_ARGUMENTS: [string, (matchup: Matchup) => Record<string, unknown>, KoChanceOf][] = [
  [
    "calculate_damage_single",
    ({ attacker, defender, moveName }) => ({ attacker, defender, moveName }),
    (output) => output.koChance,
  ],
  [
    "analyze_damage_range",
    ({ attacker, defender, moveName }) => ({ attacker, defender, moveName }),
    (output) => output.baseResult.koChance,
  ],
  [
    "calculate_damage_all_moves",
    ({ attacker, defender }) => ({ attacker, defender }),
    (output) => output.results[0].koChance,
  ],
  [
    "calculate_damage_party_matchup",
    ({ attacker, defender }) => ({ myParty: [attacker], opponentParty: [defender] }),
    (output) => output.matchups[0].results[0].koChance,
  ],
  [
    "analyze_matchup",
    ({ attacker, defender }) => ({ pokemon1: attacker, pokemon2: defender }),
    (output) => output.pokemon1Attacks[0].koChance,
  ],
  [
    "analyze_selection",
    ({ attacker, defender }) => ({ myParty: [attacker], opponentParty: [defender], battleFormat: "singles" }),
    (output) => output.matchupMatrix[0].damageEstimate.ohkoChance,
  ],
];

describe("createCoreServer のメガシンカ後の名前で省略した持ち物", () => {
  it.each(
    OMITTED_MEGA_STONE_TOOL_ARGUMENTS.flatMap(([tool, argsOf, koChanceOf]) =>
      OMITTED_MEGA_STONE_MATCHUPS.map((matchup) => ({ tool, argsOf, koChanceOf, matchup, ...matchup })),
    ),
  )(
    "$tool は、$label を、メガストーンを持つものとして「$koChance」で返す",
    async ({ tool, argsOf, koChanceOf, matchup, koChance }) => {
      const { text } = await callTool(tool, argsOf(matchup));

      expect(koChanceOf(JSON.parse(text))).toBe(koChance);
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

const SCREEN_ATTACKER = { name: "ガブリアス", ability: "さめはだ", moves: ["じしん", "りゅうせいぐん"] };
const SCREEN_DEFENDER = { name: "メタグロス", ability: "クリアボディ" };
// じしんは HP 155 のメタグロスに最大 138、リフレクターで 69、急所で 206。りゅうせいぐんは最大 40、ひかりのかべで 20、急所で 60。
const EARTHQUAKE_PLAIN = 89;
const EARTHQUAKE_SCREENED = 44.5;
const EARTHQUAKE_CRITICAL = 132.9;
const DRACO_METEOR_PLAIN = 25.8;
const DRACO_METEOR_SCREENED = 12.9;
const DRACO_METEOR_CRITICAL = 38.7;

function matchupWith(conditions: Record<string, unknown>): Promise<ToolCallOutcome> {
  return callTool("analyze_matchup", { pokemon1: SCREEN_ATTACKER, pokemon2: SCREEN_DEFENDER, conditions });
}

const LEGACY_CONDITIONS = [
  { legacy: "isReflect", replacement: "reflectSides" },
  { legacy: "isLightScreen", replacement: "lightScreenSides" },
  { legacy: "isAuroraVeil", replacement: "auroraVeilSides" },
  { legacy: "isCriticalHit", replacement: "criticalHitAttackers" },
];
const REPLACEMENT_CONDITIONS = LEGACY_CONDITIONS.map(({ replacement }) => replacement);

describe("analyze_matchup の壁と急所の入力", () => {
  it.each([
    ["reflectSides", ["pokemon2"], EARTHQUAKE_SCREENED, DRACO_METEOR_PLAIN],
    ["lightScreenSides", ["pokemon2"], EARTHQUAKE_PLAIN, DRACO_METEOR_SCREENED],
    ["auroraVeilSides", ["pokemon2"], EARTHQUAKE_SCREENED, DRACO_METEOR_SCREENED],
    ["criticalHitAttackers", ["pokemon1"], EARTHQUAKE_CRITICAL, DRACO_METEOR_CRITICAL],
    ["reflectSides", ["pokemon1", "pokemon2"], EARTHQUAKE_SCREENED, DRACO_METEOR_PLAIN],
  ])("%s の %j を入力検証で落とさず計算に渡す", async (field, sides, earthquake, dracoMeteor) => {
    const outcome = await matchupWith({ [field]: sides });

    expect(outcome.isError).toBe(false);
    const { pokemon1Attacks } = JSON.parse(outcome.text) as {
      pokemon1Attacks: { moveJa: string; maxPercent: number }[];
    };
    expect(Object.fromEntries(pokemon1Attacks.map(({ moveJa, maxPercent }) => [moveJa, maxPercent]))).toEqual({
      じしん: earthquake,
      りゅうせいぐん: dracoMeteor,
    });
  });

  it.each(LEGACY_CONDITIONS.flatMap((condition) => [true, false].map((value) => ({ ...condition, value }))))(
    "以前の書き方の $legacy は $value でも拒否し、$replacement に書き直すよう伝える",
    async ({ legacy, replacement, value }) => {
      const outcome = await matchupWith({ [legacy]: value });

      expect(outcome.isError).toBe(true);
      expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
      expect(outcome.text).toContain(legacy);
      expect(outcome.text).toContain(replacement);
    },
  );

  it("壁も急所もないことを以前の書き方の false で渡すと、項目を省略するよう伝える", async () => {
    const { isError, text } = await matchupWith({ isReflect: false, isCriticalHit: false });

    expect(isError).toBe(true);
    expect(text).toContain("壁や急所がないなら、項目を書かずに省略してください。");
  });

  it("以前の書き方の 2 項目を一緒に渡すと、両方の書き直し方だけを伝える", async () => {
    const { isError, text } = await matchupWith({ isReflect: true, isCriticalHit: true });

    expect(isError).toBe(true);
    for (const name of ["isReflect", "reflectSides", "isCriticalHit", "criticalHitAttackers"]) {
      expect(text).toContain(name);
    }
    expect(text).not.toContain("lightScreenSides");
    expect(text).not.toContain("auroraVeilSides");
  });

  it("以前の書き方と知らない項目を一緒に渡すと、どちらの名前も伝える", async () => {
    const { isError, text } = await matchupWith({ isReflect: true, isTailwind: true });

    expect(isError).toBe(true);
    expect(text).toContain("isReflect");
    expect(text).toContain("reflectSides");
    expect(text).toContain("isTailwind");
  });

  it("以前の書き方と書く場所の間違いを一緒に渡すと、どちらの直し方も伝える", async () => {
    const { isError, text } = await matchupWith({ isReflect: false, laterPokemon: "pokemon1" });

    expect(isError).toBe(true);
    expect(text).toContain("isReflect の代わりに、reflectSides に");
    expect(text).not.toContain("isReflect という項目はありません。");
    expect(text).toContain(
      "laterPokemon という項目はありません。laterPokemon は turnOrder の中に書いてください。使える項目は weather、",
    );
  });

  it.each(
    LEGACY_CONDITIONS.flatMap(({ legacy, replacement }) => [
      { legacy, replacement, place: "引数の直下", args: { [legacy]: true } },
      { legacy, replacement, place: "pokemon1", args: { pokemon1: { ...SCREEN_ATTACKER, [legacy]: true } } },
    ]),
  )("以前の書き方の $legacy を $place に書くと、conditions の $replacement に書き直すよう伝える", async ({
    legacy,
    replacement,
    args,
  }) => {
    const { isError, text } = await callTool("analyze_matchup", {
      pokemon1: SCREEN_ATTACKER,
      pokemon2: SCREEN_DEFENDER,
      ...args,
    });

    expect(isError).toBe(true);
    expect(text).toContain("conditions の中で、どちらのポケモンかを指定します。");
    expect(text).toContain(`${legacy} の代わりに、${replacement} に`);
  });

  it("知らない項目だけを渡すと、その名前を伝えて拒否する", async () => {
    const { isError, text } = await matchupWith({ isTailwind: true });

    expect(isError).toBe(true);
    expect(text).toContain(INPUT_VALIDATION_ERROR);
    expect(text).toContain("isTailwind という項目はありません。使える項目は");
  });

  it.each(
    REPLACEMENT_CONDITIONS.flatMap((field) => [
      { field, label: "どちらでもないポケモン", value: ["pokemon3"] },
      { field, label: "3 要素の配列", value: ["pokemon1", "pokemon2", "pokemon1"] },
      { field, label: "配列でない値", value: "pokemon1" },
    ]),
  )("$field は$labelを入力検証で拒否する", async ({ field, value }) => {
    const outcome = await matchupWith({ [field]: value });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it("公開する入力スキーマに、新しい 4 項目があり、以前の 4 項目がない", async () => {
    const { tools } = await client.listTools();
    const conditions = tools.find(({ name }) => name === "analyze_matchup")?.inputSchema.properties?.conditions as {
      properties: Record<string, unknown>;
    };
    const fields = Object.keys(conditions.properties);

    expect(fields).toEqual(expect.arrayContaining(REPLACEMENT_CONDITIONS));
    for (const { legacy } of LEGACY_CONDITIONS) {
      expect(fields).not.toContain(legacy);
    }
  });

  it.each([
    ["isReflect", "じしん", EARTHQUAKE_SCREENED],
    ["isLightScreen", "りゅうせいぐん", DRACO_METEOR_SCREENED],
    ["isAuroraVeil", "じしん", EARTHQUAKE_SCREENED],
    ["isCriticalHit", "じしん", EARTHQUAKE_CRITICAL],
  ])("calculate_damage_single は %s を真偽値で受け取り、%sの計算に反映する", async (field, moveName, expected) => {
    const outcome = await callTool("calculate_damage_single", {
      attacker: SCREEN_ATTACKER,
      defender: SCREEN_DEFENDER,
      moveName,
      conditions: { [field]: true },
    });

    expect(JSON.parse(outcome.text).maxPercent).toBe(expected);
  });
});

const EARTHQUAKE = { attacker: ATTACKER, defender: DEFENDER, moveName: "じしん" };
const ONE_ON_ONE_PARTIES = { myParty: [ATTACKER], opponentParty: [DEFENDER] };

const UNKNOWN_KEY_ARGUMENTS: [string, string, Record<string, unknown>, string][] = [
  [
    "引数の直下の battleFormat",
    "calculate_damage_single",
    { ...EARTHQUAKE, battleFormat: "doubles" },
    "battleFormat という項目はありません。battleFormat は conditions の中に書いてください。使える項目は attacker、defender、moveName、hits、isPowerDoubled、conditions、turnOrder です。",
  ],
  [
    "引数の直下の weather",
    "calculate_damage_single",
    { ...EARTHQUAKE, weather: "Sun" },
    "weather という項目はありません。weather は conditions の中に書いてください。",
  ],
  [
    "attacker の weather",
    "calculate_damage_single",
    { ...EARTHQUAKE, attacker: { ...ATTACKER, weather: "Sun" } },
    "weather という項目はありません。weather は conditions の中に書いてください。",
  ],
  [
    "attacker の sp",
    "calculate_damage_single",
    { ...EARTHQUAKE, attacker: { ...ATTACKER, sp: { atk: MAX_STAT_POINT_PER_STAT } } },
    "sp という項目はありません。使える項目は name、",
  ],
  [
    "attacker の hp",
    "calculate_damage_single",
    { ...EARTHQUAKE, attacker: { ...ATTACKER, hp: MAX_STAT_POINT_PER_STAT } },
    "hp という項目はありません。使える項目は name、",
  ],
  [
    "evs の attack",
    "calculate_damage_single",
    { ...EARTHQUAKE, attacker: { ...ATTACKER, evs: { attack: MAX_STAT_POINT_PER_STAT } } },
    "attack という項目はありません。使える項目は hp、atk、def、spa、spd、spe です。 at attacker.evs",
  ],
  [
    "boosts の defense",
    "calculate_damage_single",
    { ...EARTHQUAKE, defender: { ...DEFENDER, boosts: { defense: 1 } } },
    "defense という項目はありません。使える項目は atk、def、spa、spd、spe です。 at defender.boosts",
  ],
  [
    "conditions の isHelpingHand",
    "calculate_damage_single",
    { ...EARTHQUAKE, conditions: { isHelpingHand: true } },
    "isHelpingHand という項目はありません。使える項目は weather、",
  ],
  [
    "引数の直下の moves",
    "calculate_damage_party_matchup",
    { ...ONE_ON_ONE_PARTIES, moves: { ガブリアス: ["じしん"] } },
    "moves という項目はありません。moves は myParty[] の中に書いてください。使える項目は myParty、opponentParty、conditions、turnOrder です。",
  ],
  [
    "引数の直下の moves",
    "calculate_damage_all_moves",
    { attacker: ATTACKER, defender: DEFENDER, moves: ["じしん"] },
    "moves という項目はありません。moves は attacker の中に書いてください。",
  ],
  [
    "conditions",
    "analyze_selection",
    { ...ONE_ON_ONE_PARTIES, battleFormat: "singles", conditions: { battleFormat: "doubles" } },
    "conditions という項目はありません。conditions の中の battleFormat は引数の直下に書いてください。使える項目は myParty、opponentParty、battleFormat、includeResidualDamage、turnOrder、moves です。",
  ],
  ["pokemon", "get_pokemon_info", { name: "ガブリアス", pokemon: "カビゴン" }, "pokemon という項目はありません。使える項目は name です。"],
  ["minStat の speed", "search_pokemon", { minStat: { speed: 1 } }, "speed という項目はありません。"],
  ["range の minimum", "list_speed_tiers", { range: { minimum: 1 } }, "minimum という項目はありません。"],
  [
    "labels の a",
    "compare_parties",
    { partyA: [ATTACKER], partyB: [DEFENDER], labels: { a: "自分" } },
    "a という項目はありません。使える項目は partyA、partyB です。 at labels",
  ],
  [
    "turnOrder の laterPokemon",
    "calculate_damage_single",
    { ...EARTHQUAKE, turnOrder: { laterPokemon: "pokemon1" } },
    "laterPokemon という項目はありません。使える項目は isAttackerMovingAfterDefender、isAttackerMovingLast です。 at turnOrder",
  ],
];

describe("createCoreServer の知らない項目", () => {
  it.each(UNKNOWN_KEY_ARGUMENTS)("%s を %s に渡すと、直し方を伝えるエラーにする", async (_label, tool, args, message) => {
    const outcome = await callTool(tool, args);

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
    expect(outcome.text).toContain(message);
  });

  it("calculate_damage_single の引数の直下に moves を書いても、計算に使わない場所を案内しない", async () => {
    const outcome = await callTool("calculate_damage_single", { ...EARTHQUAKE, moves: ["じしん"] });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("moves という項目はありません。使える項目は");
  });

  it.each<[string, string, Record<string, unknown>, string]>([
    ["上限", "search_pokemon", { maxStat: { spe: 50 } }, "maxStat"],
    ["除外", "search_pokemon", { exclude: { type: "はがね" } }, "exclude"],
    ["除外", "list_speed_tiers", { exclude: { min: 100 } }, "exclude"],
  ])("%sのつもりの指定を %s に渡しても、意味の違う絞り込みに書くとは案内しない", async (_label, tool, args, unknownKey) => {
    const outcome = await callTool(tool, args);

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(`${unknownKey} という項目はありません。使える項目は`);
  });

  it("search_pokemon の引数の直下に書いた spe には、minStat を案内する", async () => {
    const outcome = await callTool("search_pokemon", { spe: 100 });

    expect(outcome.text).toContain("spe という項目はありません。spe は minStat の中に書いてください。");
  });

  it("analyze_matchup に attacker を渡しても、受け取らない壁の計算のしかたを伝えない", async () => {
    const outcome = await callTool("analyze_matchup", { attacker: { ...ATTACKER, conditions: { isReflect: true } } });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("attacker という項目はありません。使える項目は");
    expect(outcome.text).not.toContain("防御側に張られたもの");
  });

  const OPPONENT_WITH_MOVES = { ...DEFENDER, moves: ["のしかかり"] };

  it.each<[string, string, Record<string, unknown>, string]>([
    ["target", "calculate_damage_all_moves", { attacker: ATTACKER, target: OPPONENT_WITH_MOVES }, "target"],
    [
      "defender の evs",
      "calculate_damage_all_moves",
      { attacker: ATTACKER, defender: { ...DEFENDER, evs: { moves: ["のしかかり"] } } },
      "moves",
    ],
    ["opponent", "calculate_damage_party_matchup", { myParty: [ATTACKER], opponent: OPPONENT_WITH_MOVES }, "opponent"],
    [
      "opponentParty の evs",
      "calculate_damage_party_matchup",
      { myParty: [ATTACKER], opponentParty: [{ ...DEFENDER, evs: { moves: ["のしかかり"] } }] },
      "moves",
    ],
    [
      "opponent",
      "analyze_selection",
      { myParty: [ATTACKER], opponent: OPPONENT_WITH_MOVES, battleFormat: "singles" },
      "opponent",
    ],
  ])("相手の技を %s に書いて %s に渡しても、自分の側に書くとは案内しない", async (_label, tool, args, unknownKey) => {
    const outcome = await callTool(tool, args);

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(`${unknownKey} という項目はありません。`);
    expect(outcome.text).not.toMatch(/moves は[^。]*書いてください/);
  });

  it.each<[string, string, Record<string, unknown>]>([
    ["attacker", "calculate_damage_single", { ...EARTHQUAKE, attacker: { ...ATTACKER, isReflect: true } }],
    [
      "myParty",
      "calculate_damage_party_matchup",
      { ...ONE_ON_ONE_PARTIES, myParty: [{ ...ATTACKER, isReflect: true }] },
    ],
  ])("自分の側の壁を %s に書いて %s に渡しても、相手の壁を書く場所を案内しない", async (_label, tool, args) => {
    const outcome = await callTool(tool, args);

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("isReflect という項目はありません。使える項目は");
  });

  it.each<[string, string, Record<string, unknown>]>([
    [
      "attacker",
      "calculate_damage_single",
      { ...EARTHQUAKE, attacker: { ...ATTACKER, conditions: { isReflect: true } } },
    ],
    [
      "myParty",
      "calculate_damage_party_matchup",
      { ...ONE_ON_ONE_PARTIES, myParty: [{ ...ATTACKER, conditions: { isAuroraVeil: true } }] },
    ],
  ])("自分の側の壁を %s の conditions に書いて %s に渡すと、防御側の壁になることを伝える", async (_label, tool, args) => {
    const outcome = await callTool(tool, args);

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(
      "conditions は引数の直下に書いてください。conditions の壁は、防御側に張られたものとして計算します。",
    );
  });

  it("analyze_selection は、引数の直下の battleFormat、includeResidualDamage、moves を受け取る", async () => {
    const outcome = await callTool("analyze_selection", {
      ...ONE_ON_ONE_PARTIES,
      battleFormat: "doubles",
      includeResidualDamage: true,
      moves: { ガブリアス: ["じしん"] },
    });

    expect(outcome.isError).toBe(false);
  });
});

const SCALE_SHOT = { attacker: ATTACKER, defender: { name: "ドラパルト" }, moveName: "スケイルショット" };
const SCALE_SHOT_MIN_HITS = 2;
const SCALE_SHOT_MAX_HITS = 5;
const SCALE_SHOT_HIT_MAX_DAMAGE = 56;
const NO_HIT = 0;
const NEGATIVE_HITS = -1;
const FRACTIONAL_HITS = 2.5;
const INVALID_SCALE_SHOT_HITS = [
  SCALE_SHOT_MIN_HITS - 1,
  SCALE_SHOT_MAX_HITS + 1,
  NO_HIT,
  NEGATIVE_HITS,
  FRACTIONAL_HITS,
];
const TOOLS_WITH_HITS = ["calculate_damage_single", "analyze_damage_range"];
const DAMAGE_TOOLS_WITHOUT_HITS: [string, Record<string, unknown>][] = [
  ["calculate_damage_all_moves", { attacker: ATTACKER_WITH_MOVES, defender: DEFENDER }],
  ["calculate_damage_party_matchup", ONE_ON_ONE_PARTIES],
  ["analyze_matchup", { pokemon1: ATTACKER_WITH_MOVES, pokemon2: DEFENDER }],
  ["analyze_selection", { ...ONE_ON_ONE_PARTIES, battleFormat: "singles" }],
];

describe("createCoreServer の連続技の当たる回数", () => {
  it("公開する入力スキーマで hits を受け取るのは、技を 1 つ指定する 2 つのツールだけである", async () => {
    const { tools } = await client.listTools();
    const names = tools
      .filter(({ inputSchema }) => Object.hasOwn(inputSchema.properties ?? {}, "hits"))
      .map(({ name }) => name);

    expect(names.toSorted()).toEqual(TOOLS_WITH_HITS.toSorted());
  });

  it.each(TOOLS_WITH_HITS)("%s の hits の説明に、おやこあいの 2 発目を回数に数えないと書く", async (toolName) => {
    const { tools } = await client.listTools();
    const tool = tools.find(({ name }) => name === toolName);

    expect(tool?.inputSchema.properties).toMatchObject({
      hits: {
        description: expect.stringContaining(
          "おやこあいの 2 発目は回数に数えないので、1 を指定しても 2 発目を足して計算する。",
        ),
      },
    });
  });

  it.each(TOOLS_WITH_HITS)("%s の hits の説明に、トリプルアクセルを省略時に 3 回で計算すると書く", async (toolName) => {
    const { tools } = await client.listTools();
    const tool = tools.find(({ name }) => name === toolName);

    expect(tool?.inputSchema.properties).toMatchObject({
      hits: {
        description: expect.stringContaining(
          "トリプルアクセルは、省略すると 3 回とも当たる前提で計算する。",
        ),
      },
    });
  });

  it.each(TOOLS_WITH_HITS)("%s は指定できる回数を計算に渡し、結果を返す", async (tool) => {
    const outcome = await callTool(tool, { ...SCALE_SHOT, hits: SCALE_SHOT_MAX_HITS });

    expect(outcome.isError).toBe(false);
    expect(outcome.text).toContain(`"max":${SCALE_SHOT_HIT_MAX_DAMAGE * SCALE_SHOT_MAX_HITS},`);
  });

  it.each(
    TOOLS_WITH_HITS.flatMap((tool) =>
      INVALID_SCALE_SHOT_HITS.map((hits) => ({ tool, hits })),
    ),
  )("$tool に指定できない $hits 回を渡すと、入力検証ではなく、指定できる回数を伝えるエラーにする", async ({ tool, hits }) => {
    const outcome = await callTool(tool, { ...SCALE_SHOT, hits });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).not.toContain(INPUT_VALIDATION_ERROR);
    expect(outcome.text).toContain(`${hits} は指定できません。指定できる回数は 2、3、4、5 です。`);
  });

  it.each(TOOLS_WITH_HITS)("%s は数値でない回数を入力検証で拒否する", async (tool) => {
    const outcome = await callTool(tool, { ...SCALE_SHOT, hits: String(SCALE_SHOT_MAX_HITS) });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it.each(
    TOOLS_WITH_HITS.flatMap((tool) => [
      { tool, place: "conditions", args: { conditions: { hits: SCALE_SHOT_MAX_HITS } } },
      { tool, place: "attacker", args: { attacker: { ...ATTACKER, hits: SCALE_SHOT_MAX_HITS } } },
      { tool, place: "turnOrder", args: { turnOrder: { hits: SCALE_SHOT_MAX_HITS } } },
    ]),
  )("$tool の $place の中に hits を書くと、引数の直下に書くよう案内する", async ({ tool, args }) => {
    const outcome = await callTool(tool, { ...SCALE_SHOT, ...args });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("hits という項目はありません。hits は引数の直下に書いてください。");
  });

  it.each(DAMAGE_TOOLS_WITHOUT_HITS)("%s に hits を渡すと、無視せずにエラーにする", async (tool, args) => {
    const outcome = await callTool(tool, { ...args, hits: SCALE_SHOT_MAX_HITS });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("hits という項目はありません。使える項目は");
  });

  it("ダメージを計算する 6 つのツールの説明で、hits を受け取るツールを案内する", async () => {
    const { tools } = await client.listTools();
    const names = tools
      .filter(({ description }) =>
        description?.includes("回数を変えるには calculate_damage_single か analyze_damage_range の hits で指定する。"),
      )
      .map(({ name }) => name);

    expect(names.toSorted()).toEqual(
      [...TOOLS_WITH_HITS, ...DAMAGE_TOOLS_WITHOUT_HITS.map(([tool]) => tool)].toSorted(),
    );
  });
});

describe("createCoreServer のダメージ計算の前提", () => {
  const SNORE = "いびき";
  const BODY_SLAM = "のしかかり";

  async function toolNamesDescribing(text: string): Promise<string[]> {
    const { tools } = await client.listTools();
    return tools.filter(({ description }) => description?.includes(text)).map(({ name }) => name);
  }

  it.each([
    "トリプルアクセルは 3 回とも当たる前提で出す。",
    "いびきは攻撃側の status が slp でなければ、タイプ相性に関係なく失敗して 0 ダメージになる。",
    "ゲップはきのみを食べたあと、とっておきはほかの技を使ったあととみなして出す。",
    "ばけのかわが働く相手へのダメージは皮が剥がれたあとの値、確定数は皮がある前提の値を出す。",
    "きあいのタスキ・きあいのハチマキ・がんじょう・オボンのみ・オレンのみは、includeResidualDamage を省略しても含める。",
    "次の攻撃までの増減だけを数え、最後の攻撃のあとにどくなどで倒れることは数えない。",
  ])("ダメージを計算する 6 つのツールの説明に「%s」と書く", async (assumption) => {
    const names = await toolNamesDescribing(assumption);

    expect(names.toSorted()).toEqual(
      [...TOOLS_WITH_HITS, ...DAMAGE_TOOLS_WITHOUT_HITS.map(([tool]) => tool)].toSorted(),
    );
  });

  it("hasNoEffect を返す 2 つのツールの説明に、技の失敗でも true になることを書く", async () => {
    const names = await toolNamesDescribing(
      "hasNoEffect が true で typeMultiplier が 0 のときは、タイプ相性の無効のほかに、いびきのような技の失敗もある。",
    );

    expect(names.toSorted()).toEqual(["analyze_damage_range", "calculate_damage_single"]);
  });

  it.each([
    { label: "省略すると、失敗するいびきを外す", status: undefined, expected: [BODY_SLAM] },
    { label: "ねむりにすると、いびきも載せる", status: "slp", expected: [BODY_SLAM, SNORE] },
  ])("calculate_damage_all_moves は攻撃側の状態異常を$label", async ({ status, expected }) => {
    const outcome = await callTool("calculate_damage_all_moves", {
      attacker: { ...SNORLAX, status, moves: [SNORE, BODY_SLAM] },
      defender: { name: "ピクシー" },
    });

    expect(outcome.isError).toBe(false);
    const { results } = JSON.parse(outcome.text) as { results: { moveJa: string }[] };
    expect(results.map(({ moveJa }) => moveJa)).toEqual(expected);
  });
});

describe("calculate_damage_party_matchup の conditions", () => {
  it("すべての対面に同じ指定を使うことを、入力の説明で伝える", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find(({ name }) => name === "calculate_damage_party_matchup");

    expect(tool?.inputSchema.properties).toMatchObject({
      conditions: { description: "バトル条件。すべての対面に同じ指定を使う。" },
    });
  });
});

describe("createCoreServer の boosts", () => {
  it.each([1, 0, -1])("hp に %i を渡すと、evs に書くとは案内せずにエラーにする", async (hp) => {
    const outcome = await callTool("calculate_damage_single", {
      ...EARTHQUAKE,
      defender: { ...DEFENDER, boosts: { hp } },
    });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(
      "hp という項目はありません。使える項目は atk、def、spa、spd、spe です。 at defender.boosts",
    );
  });

  it.each(["atk", "def", "spa", "spd", "spe"])("%s は受け取る", async (stat) => {
    const outcome = await callTool("calculate_damage_single", {
      ...EARTHQUAKE,
      defender: { ...DEFENDER, boosts: { [stat]: 1 } },
    });

    expect(outcome.isError).toBe(false);
  });
});

const FICKLE_BEAM = {
  attacker: { name: "カミツオロチ", nature: "ひかえめ", evs: { hp: MAX_STAT_POINT_PER_STAT, spa: MAX_STAT_POINT_PER_STAT } },
  defender: { name: "ガブリアス", evs: { atk: MAX_STAT_POINT_PER_STAT, spe: MAX_STAT_POINT_PER_STAT } },
  moveName: "きまぐレーザー",
};
const FICKLE_BEAM_MAX_DAMAGE = 194;
const DOUBLED_FICKLE_BEAM_MAX_DAMAGE = 384;
const TOOLS_WITH_POWER_DOUBLED = TOOLS_WITH_HITS;
const DAMAGE_TOOLS_WITHOUT_POWER_DOUBLED = DAMAGE_TOOLS_WITHOUT_HITS;

describe("createCoreServer の確率で威力が 2 倍になる技の指定", () => {
  it("公開する入力スキーマで isPowerDoubled を受け取るのは、技を 1 つ指定する 2 つのツールだけである", async () => {
    const { tools } = await client.listTools();
    const names = tools
      .filter(({ inputSchema }) => Object.hasOwn(inputSchema.properties ?? {}, "isPowerDoubled"))
      .map(({ name }) => name);

    expect(names.toSorted()).toEqual(TOOLS_WITH_POWER_DOUBLED.toSorted());
  });

  it.each(TOOLS_WITH_POWER_DOUBLED)(
    "%s の isPowerDoubled の説明に、省略時は威力 80 で、true なら確定数を 2 回目以降も 2 倍で数えると書く",
    async (toolName) => {
      const { tools } = await client.listTools();
      const tool = tools.find(({ name }) => name === toolName);

      expect(tool?.inputSchema.properties).toMatchObject({
        isPowerDoubled: {
          description: expect.stringContaining(
            "省略すると威力 80 で計算する。true にすると、確定数は 2 回目以降の使用も 2 倍になるものとして数える。",
          ),
        },
      });
    },
  );

  it.each(
    TOOLS_WITH_POWER_DOUBLED.flatMap((tool) => [
      { tool, label: "省略すると威力 80", args: {}, max: FICKLE_BEAM_MAX_DAMAGE },
      { tool, label: "true にすると 2 倍の威力", args: { isPowerDoubled: true }, max: DOUBLED_FICKLE_BEAM_MAX_DAMAGE },
    ]),
  )("$tool は isPowerDoubled を$label で計算する", async ({ tool, args, max }) => {
    const outcome = await callTool(tool, { ...FICKLE_BEAM, ...args });

    expect(outcome.isError).toBe(false);
    expect(outcome.text).toContain(`"max":${max},`);
  });

  it.each(TOOLS_WITH_POWER_DOUBLED)("%s は、じしんに isPowerDoubled: true を渡すと、省略するよう伝えるエラーにする", async (tool) => {
    const outcome = await callTool(tool, { ...EARTHQUAKE, isPowerDoubled: true });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("isPowerDoubled を省略して呼び直してください。");
  });

  it.each(TOOLS_WITH_POWER_DOUBLED)("%s は、真偽値でない isPowerDoubled を入力検証のエラーにする", async (tool) => {
    const outcome = await callTool(tool, { ...FICKLE_BEAM, isPowerDoubled: "true" });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(INPUT_VALIDATION_ERROR);
  });

  it.each(
    TOOLS_WITH_POWER_DOUBLED.flatMap((tool) => [
      { tool, place: "conditions", args: { conditions: { isPowerDoubled: true } } },
      { tool, place: "attacker", args: { attacker: { ...FICKLE_BEAM.attacker, isPowerDoubled: true } } },
      { tool, place: "turnOrder", args: { turnOrder: { isPowerDoubled: true } } },
    ]),
  )("$tool の $place の中に isPowerDoubled を書くと、引数の直下に書くよう案内する", async ({ tool, args }) => {
    const outcome = await callTool(tool, { ...FICKLE_BEAM, ...args });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain(
      "isPowerDoubled という項目はありません。isPowerDoubled は引数の直下に書いてください。",
    );
  });

  it.each(DAMAGE_TOOLS_WITHOUT_POWER_DOUBLED)("%s に isPowerDoubled を渡すと、無視せずにエラーにする", async (tool, args) => {
    const outcome = await callTool(tool, { ...args, isPowerDoubled: true });

    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("isPowerDoubled という項目はありません。使える項目は");
  });

  it("ダメージを計算する 6 つのツールの説明で、省略時の威力と、isPowerDoubled を受け取るツールを案内する", async () => {
    const { tools } = await client.listTools();
    const names = tools
      .filter(({ description }) =>
        description?.includes(
          "analyze_damage_range の hits で指定する。きまぐレーザーは威力 80 で出し、30% の確率で 2 倍になったときの値は、同じ 2 つのツールの isPowerDoubled で調べる。",
        ),
      )
      .map(({ name }) => name);

    expect(names.toSorted()).toEqual(
      [...TOOLS_WITH_POWER_DOUBLED, ...DAMAGE_TOOLS_WITHOUT_POWER_DOUBLED.map(([tool]) => tool)].toSorted(),
    );
  });
});
