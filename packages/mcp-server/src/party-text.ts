import { parse, type PokesolTextParseReult } from "@pokesol/pokesol-text-parser-ts";
import type { EvsInput, PartyMember } from "@ai-rotom/shared";
import { UserFacingError } from "@ai-rotom/shared";
import {
  buildUnreadableTextMessage,
  describeUnreadHeading,
  describeUnreadPart,
  type UnreadPart,
} from "./party-text-errors.js";

/** ポケソルテキストで性格を省略した場合のデフォルト。 */
export const DEFAULT_NATURE_NAME = "まじめ";

/**
 * ポケソルテキストを空行区切りで個別ブロックに分割する。
 * 改行 (LF / CRLF) のどちらにも対応する。
 * 空白のみのブロックは除外する。
 */
export function splitPokesolTextBlocks(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n");
  return normalized
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);
}

const COMMENT_MARK = "//";
const TERASTAL_LABEL = "テラスタイプ";

/**
 * 全角で書いた行も実数値の行として案内するため、NFKC で半角に直してから照合する。
 * H185-A200 のような書き方も技の誤りとして案内しないように、英字を認める。
 */
const STATS_LIKE_LINE = /^(?=.*\d.*\p{Dash})[\dA-Za-z():\s\p{Dash}]+$/u;

/**
 * 解析のライブラリと同じ前処理をして、行に分ける。
 * 先に済ませておかないと、ライブラリが読み飛ばすコメントを読み残しと取り違える。
 */
function toMeaningfulLines(block: string): string[] {
  return block
    .split("\n")
    .map((line) => line.split(COMMENT_MARK)[0]!.trim())
    .filter((line) => line.length > 0);
}

function removeSpaces(text: string): string {
  return text.replace(/[ \t]/g, "");
}

function rebuildStat(actual: number | null, sp: number): string {
  return sp === 0 ? `${actual}` : `${actual}(${sp})`;
}

/** 解析の結果から、ライブラリが読んだ行を空白なしで組み立て直す。 */
function rebuildLines(
  result: PokesolTextParseReult,
  hasTerastalLine: boolean,
): { front: string[]; stats: string[]; moves: string[] } {
  const { pokemonName, itemName, actualValue, evs, moveNames } = result;
  const [ability, ...previousAbilities] = result.abilityNames;
  const front = [
    itemName === null ? `${pokemonName}` : `${pokemonName}@${itemName}`,
    ...(hasTerastalLine
      ? [`${TERASTAL_LABEL}:${result.terastalName ?? ""}`]
      : []),
    `特性:${ability ?? ""}${previousAbilities.map((name) => `(${name ?? ""})`).join("")}`,
    `能力補正:${result.natureName ?? ""}`,
  ];
  const stats =
    actualValue.hp === null
      ? []
      : [
          [
            rebuildStat(actualValue.hp, evs.hp),
            rebuildStat(actualValue.attack, evs.attack),
            rebuildStat(actualValue.defense, evs.defense),
            rebuildStat(actualValue.specialAttack, evs.specialAttack),
            rebuildStat(actualValue.specialDefense, evs.specialDefense),
            rebuildStat(actualValue.speed, evs.speed),
          ].join("-"),
        ];
  const moves = moveNames.length === 0 ? [] : [moveNames.join("/")];
  return { front, stats, moves };
}

/**
 * ライブラリが読み残した部分を探す。
 *
 * ライブラリは読めない部分に当たると、そこまでの結果を成功として返す。読み残したことも
 * 読み終えた位置も知らせないので、結果から文章を組み立て直して元の文章と比べる。
 */
function findUnreadPart(
  lines: string[],
  result: PokesolTextParseReult,
): UnreadPart | null {
  // 値が空のテラスタイプの行は、解析の結果では行がないときと区別できない。
  const hasTerastalLine = lines[1]?.startsWith(TERASTAL_LABEL) ?? false;
  const { front, stats, moves } = rebuildLines(result, hasTerastalLine);
  const readLines = [...front, ...stats, ...moves];

  const unreadIndex = lines.findIndex(
    (line, index) => removeSpaces(line) !== readLines[index],
  );
  if (unreadIndex === -1) {
    return null;
  }

  const line = lines[unreadIndex]!;
  if (unreadIndex < front.length) {
    return { kind: "nature", line };
  }
  // 途中まで実数値として読めた行は、後ろに文字が続いていても実数値の行として案内する。
  const isPartlyReadStats = stats.length > 0 && unreadIndex === front.length;
  if (isPartlyReadStats || STATS_LIKE_LINE.test(line.normalize("NFKC"))) {
    return { kind: "stats", line };
  }
  if (moves.length > 0 && unreadIndex >= readLines.length) {
    return { kind: "afterMoves", lines: lines.slice(unreadIndex) };
  }
  return { kind: "moves", line };
}

/**
 * 複数ポケモンのポケソルテキストを一括パースする。
 * 読めない部分が 1 つでもあれば、全員分の説明を 1 つのエラーにまとめて throw する
 * (部分成功は許容しない)。最初の 1 匹で止めると、同じ書き間違いが続く文章を
 * 1 匹ずつしか直せない。
 */
export function parsePokesolTextMultiple(
  text: string,
): PokesolTextParseReult[] {
  const results: PokesolTextParseReult[] = [];
  const problems: string[] = [];
  splitPokesolTextBlocks(text).forEach((block, index) => {
    const blockNumber = index + 1;
    const lines = toMeaningfulLines(block);
    let result: PokesolTextParseReult;
    try {
      result = parse(lines.join("\n"));
    } catch {
      // ライブラリの例外の文面は文法の内部の情報で、直し方がわからないので使わない。
      const firstLine = lines[0] ?? block;
      problems.push(
        `ブロック ${blockNumber}: ${describeUnreadHeading(firstLine)}`,
      );
      return;
    }
    const unreadPart = findUnreadPart(lines, result);
    if (unreadPart !== null) {
      problems.push(
        `ブロック ${blockNumber}（${result.pokemonName}）: ${describeUnreadPart(unreadPart)}`,
      );
    }
    results.push(result);
  });
  if (problems.length > 0) {
    throw new UserFacingError(buildUnreadableTextMessage(problems));
  }
  return results;
}

/**
 * パーサー出力 (`PokesolTextParseReult`) を `PartyMember` に変換する。
 * - `abilityNames[1..]` (括弧内のメガ前特性) が存在すれば最も元の状態 (末尾) を
 *   `ability` として保存 (通常状態の特性が基本。メガ進化時の特性変化は計算側の責務)
 * - `natureName` が null の場合は `DEFAULT_NATURE_NAME` で補完
 * - `terastalName` が存在する場合はポケチャン未対応のため無視
 * - `moveNames` が空配列の場合は `moves` フィールド自体を省く
 *
 * 補完・無視を行った場合はブロック番号付きの warnings を返す。
 */
export function mapPokesolResultToPartyMember(
  result: PokesolTextParseReult,
  blockNumber: number,
): { member: PartyMember; warnings: string[] } {
  const warnings: string[] = [];

  if (result.pokemonName === null || result.pokemonName === "") {
    throw new UserFacingError(
      `ブロック ${blockNumber}: ポケモン名が読み取れませんでした。`,
    );
  }

  const member: PartyMember = { name: result.pokemonName };

  if (result.itemName !== null) {
    member.item = result.itemName;
  }

  const { ability, ignoredAbilities } = selectAbility(result.abilityNames);
  if (ability !== undefined) {
    member.ability = ability;
    if (ignoredAbilities.length > 0) {
      const ignored = ignoredAbilities.map((name) => `「${name}」`).join("");
      warnings.push(
        `ブロック ${blockNumber}: メガ進化特性${ignored}は無視し、メガ前特性「${ability}」を ability として保存しました。`,
      );
    }
  }

  if (result.natureName !== null) {
    member.nature = result.natureName;
  } else {
    member.nature = DEFAULT_NATURE_NAME;
    warnings.push(
      `ブロック ${blockNumber}: 性格が省略されていたためデフォルト「${DEFAULT_NATURE_NAME}」を補完しました。`,
    );
  }

  if (result.terastalName !== null && result.terastalName !== "") {
    warnings.push(
      `ブロック ${blockNumber}: テラスタイプ「${result.terastalName}」はポケモンチャンピオンズ未対応のため無視しました。`,
    );
  }

  const evs = buildEvsFromResult(result.evs);
  if (evs !== undefined) {
    member.evs = evs;
  }

  if (result.moveNames.length > 0) {
    member.moves = [...result.moveNames];
  } else {
    warnings.push(
      `ブロック ${blockNumber}: 技行が省略されていたため moves を空で登録しました。`,
    );
  }

  return { member, warnings };
}

/**
 * パーサー出力の `abilityNames` から `PartyMember.ability` に保存する特性を選ぶ。
 * `abilityNames` は `[現在の特性, ...括弧内の以前の特性]` の順で、
 * 特性名が省略された位置 (`特性: (さめはだ)` の先頭など) は null になる。
 *
 * - 括弧内に特性があれば、最も元の状態である末尾の特性を採用する
 * - 括弧内が全て空なら現在の特性を採用する
 * - 採用しなかった特性 (重複を除く) は ignoredAbilities として返す
 */
function selectAbility(abilityNames: PokesolTextParseReult["abilityNames"]): {
  ability: string | undefined;
  ignoredAbilities: string[];
} {
  const names = abilityNames.filter((name): name is string => name !== null);
  const [currentAbility, ...previousAbilities] = abilityNames;
  const ability =
    previousAbilities.filter((name): name is string => name !== null).at(-1) ??
    currentAbility ??
    undefined;
  const ignoredAbilities = [...new Set(names)].filter(
    (name) => name !== ability,
  );
  return { ability, ignoredAbilities };
}

/**
 * パーサー出力の SP (努力値フィールド) を `EvsInput` に変換する。
 * 全て 0 の場合は undefined を返し、`PartyMember.evs` を省く。
 */
function buildEvsFromResult(
  parserEvs: PokesolTextParseReult["evs"],
): EvsInput | undefined {
  const mapped: EvsInput = {
    hp: parserEvs.hp,
    atk: parserEvs.attack,
    def: parserEvs.defense,
    spa: parserEvs.specialAttack,
    spd: parserEvs.specialDefense,
    spe: parserEvs.speed,
  };
  const hasAny = Object.values(mapped).some(
    (value) => value !== undefined && value !== 0,
  );
  return hasAny ? mapped : undefined;
}
