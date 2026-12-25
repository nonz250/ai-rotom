import { parse, type PokesolTextParseReult } from "@pokesol/pokesol-text-parser-ts";
import type { EvsInput, PartyMember } from "@ai-rotom/shared";
import { UserFacingError } from "@ai-rotom/shared";
import type { Mega } from "@nonz250/pokemon-damage-calculator";
import {
  getAbilityEntry,
  getPokemonEntry,
  megaEvolutions,
} from "./data-store.js";
import {
  ABILITY_LABEL,
  resolveAbilityId,
  resolvePokemonId,
} from "./name-resolvers.js";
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
const ITEM_MARK = "@";
const EMPTY_NATURE_LINE = "能力補正:";

/**
 * 仮名を含む行は、数字がこの個数以上並ぶときだけ実数値の行とみなす。
 * 技の行の後ろの行はメモのことが多いので、仮名を含まないことも合わせて求める。
 * 実数値の個数の 6 にすると、書き漏らした行を技の誤りとして案内する。
 * 3 まで下げると、日付のメモを実数値の行として案内する。
 */
const MIN_NUMBERS_IN_STATS_LINE = 4;

const KANA = "\\p{Script=Hiragana}\\p{Script=Katakana}";

/**
 * 数字の間の文字は、仮名のほかは何でも認める。
 * 区切りの書き間違いは / や長音記号などさまざまで、記号を挙げると漏れた行を技の誤りとして
 * 案内してしまう。仮名を認めると、数字の入った技名が並ぶ行も当てはまる。
 */
const NUMBER_SEQUENCE = new RegExp(
  `\\d+(?:[^\\d${KANA}]+\\d+){${MIN_NUMBERS_IN_STATS_LINE - 1}}`,
  "u",
);

const NUMBER_WITHOUT_KANA = new RegExp(`^[^${KANA}]*\\d[^${KANA}]*$`, "u");

/**
 * 10万V のように略した技名。
 * 漢字を含む行をすべて除くと、見出しやステータス名を付けた実数値の行まで外れる。
 */
const ABBREVIATED_MOVE = /\d万/;

function looksLikeStats(line: string, isAfterMoves: boolean): boolean {
  // 全角の数字も数えるため、NFKC で半角に直す。
  const normalized = line.normalize("NFKC");
  if (ABBREVIATED_MOVE.test(normalized)) {
    return false;
  }
  const hasNumberSequence = NUMBER_SEQUENCE.test(normalized);
  const hasNumberWithoutKana = NUMBER_WITHOUT_KANA.test(normalized);
  return isAfterMoves
    ? hasNumberSequence && hasNumberWithoutKana
    : hasNumberSequence || hasNumberWithoutKana;
}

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

function rebuildLines(
  result: PokesolTextParseReult,
  hasTerastalLine: boolean,
): { front: string[]; stats: string[]; moves: string[] } {
  const { pokemonName, itemName, actualValue, evs, moveNames } = result;
  const [ability, ...previousAbilities] = result.abilityNames;
  const front = [
    itemName === null ? `${pokemonName}` : `${pokemonName}${ITEM_MARK}${itemName}`,
    ...(hasTerastalLine
      ? [`${TERASTAL_LABEL}:${result.terastalName ?? ""}`]
      : []),
    `特性:${ability ?? ""}${previousAbilities.map((name) => `(${name ?? ""})`).join("")}`,
    `${EMPTY_NATURE_LINE}${result.natureName ?? ""}`,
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
 * ライブラリが読み残した最初の部分を探す。
 *
 * ライブラリは読めない部分に当たると、そこまでの結果を成功として返す。読み残したことも
 * 読み終えた位置も知らせないので、結果から文章を組み立て直して元の文章と比べる。
 */
function findUnreadPart(
  lines: string[],
  result: PokesolTextParseReult,
): UnreadPart | null {
  // 値が空のテラスタイプの行は、解析の結果では行がないときと区別できない。
  const [, lineAfterName] = lines;
  const hasTerastalLine = lineAfterName?.startsWith(TERASTAL_LABEL) ?? false;
  const { front, stats, moves } = rebuildLines(result, hasTerastalLine);
  const readLines = [...front, ...stats, ...moves];

  const unreadIndex = lines.findIndex(
    (line, index) => removeSpaces(line) !== readLines[index],
  );
  if (unreadIndex !== -1 && unreadIndex < front.length) {
    return { kind: "nature", line: lines[unreadIndex]! };
  }

  const lineAfterFront = lines[front.length];
  // 全角の数字を長音記号でつないだ行は、ライブラリが技名として最後まで読む。
  const isStatsReadAsMove =
    stats.length === 0 &&
    lineAfterFront !== undefined &&
    looksLikeStats(lineAfterFront, false);
  if (isStatsReadAsMove) {
    return { kind: "stats", line: lineAfterFront };
  }
  if (unreadIndex === -1) {
    return null;
  }

  const line = lines[unreadIndex]!;
  // 途中まで実数値として読めた行は、後ろに文字が続いていても実数値の行として案内する。
  const isPartlyReadStats = stats.length > 0 && unreadIndex === front.length;
  const isAfterMoves = moves.length > 0 && unreadIndex >= readLines.length;
  if (isPartlyReadStats || looksLikeStats(line, isAfterMoves)) {
    return { kind: "stats", line };
  }
  if (isAfterMoves) {
    return { kind: "afterMoves", lines: lines.slice(unreadIndex) };
  }
  return line.normalize("NFKC").includes(ITEM_MARK)
    ? { kind: "nextPokemon", line }
    : { kind: "moves", line };
}

/**
 * 1 匹の文章から、読めない部分をすべて挙げる。
 *
 * ライブラリは最初の読めない部分で読むのをやめるので、その行を除いて残りを読み直す。
 * 技の行から後ろは、余分な行を技の行と取り違えるので読み直さない。
 */
function findUnreadParts(
  lines: string[],
  result: PokesolTextParseReult,
): UnreadPart[] {
  const part = findUnreadPart(lines, result);
  if (part === null) {
    return [];
  }
  if (part.kind !== "nature" && part.kind !== "stats") {
    return [part];
  }
  // 能力補正の行は省略できないので、除かずに値だけを空にする。
  const replacement = part.kind === "nature" ? [EMPTY_NATURE_LINE] : [];
  const remainingLines = lines.toSpliced(
    lines.lastIndexOf(part.line),
    1,
    ...replacement,
  );
  return [
    part,
    ...findUnreadParts(remainingLines, parse(remainingLines.join("\n"))),
  ];
}

/**
 * 複数ポケモンのポケソルテキストを一括パースする。
 * 読めない部分が 1 つでもあれば、全員分の説明を 1 つのエラーにまとめて throw する。
 * 最初の 1 匹で止めると、同じ書き間違いが続く文章を 1 匹ずつしか直せない。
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
    const unreadParts = findUnreadParts(lines, result);
    if (unreadParts.length > 0) {
      problems.push(
        `ブロック ${blockNumber}（${result.pokemonName}）: ${unreadParts.map(describeUnreadPart).join("\n")}`,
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
 * - ポケモン名がメガシンカ後ならメガシンカ後の特性を、メガシンカ前なら
 *   メガシンカ前の特性を `ability` として保存
 * - `natureName` が null の場合は `DEFAULT_NATURE_NAME` で補完
 * - `terastalName` が存在する場合はポケチャン未対応のため無視
 * - `moveNames` が空配列の場合は `moves` フィールド自体を省く
 *
 * 補完・無視・置き換えを行った場合はブロック番号付きの warnings を返す。
 * ただし、メガシンカ後の特性が書かれていれば、一緒に書かれた特性は警告せずに無視する。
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

  const pokemonId = resolvePokemonId(
    result.pokemonName,
    `ブロック ${blockNumber}: ポケモン名`,
  );
  // 持ち物のメガストーンは見ない。計算のツールは名前だけで姿を決めるので、持ち物で決めると計算と食い違う。
  const megas = megaEvolutions.filter(
    ({ megaPokemonId }) => megaPokemonId === pokemonId,
  );

  const member: PartyMember = { name: result.pokemonName };

  if (result.itemName !== null) {
    member.item = result.itemName;
  }

  const { ability, warning } =
    megas.length > 0
      ? selectMegaAbility(megas, result.pokemonName, result.abilityNames, blockNumber)
      : selectBaseAbility(result.abilityNames, blockNumber);
  if (ability !== undefined) {
    member.ability = ability;
  }
  if (warning !== undefined) {
    warnings.push(warning);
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

interface SelectedAbility {
  ability: string | undefined;
  warning?: string;
}

function quoteNames(names: readonly string[]): string {
  return names.map((name) => `「${name}」`).join("");
}

/**
 * ポケモン名がメガシンカ前のときに、`PartyMember.ability` に保存する特性を選ぶ。
 * `abilityNames` は `[現在の特性, ...括弧内の以前の特性]` の順で、
 * 特性名が省略された位置 (`特性: (さめはだ)` の先頭など) は null になる。
 *
 * - 括弧内に特性があれば、最も元の状態である末尾の特性を採用する
 * - 括弧内が全て空なら現在の特性を採用する
 * - 採用しなかった特性 (重複を除く) は警告で知らせる
 */
function selectBaseAbility(
  abilityNames: PokesolTextParseReult["abilityNames"],
  blockNumber: number,
): SelectedAbility {
  const names = abilityNames.filter((name): name is string => name !== null);
  const [currentAbility, ...previousAbilities] = abilityNames;
  const ability =
    previousAbilities.filter((name): name is string => name !== null).at(-1) ??
    currentAbility ??
    undefined;
  const ignoredAbilities = [...new Set(names)].filter(
    (name) => name !== ability,
  );
  if (ignoredAbilities.length === 0) {
    return { ability };
  }
  return {
    ability,
    warning: `ブロック ${blockNumber}: メガ進化特性${quoteNames(ignoredAbilities)}は無視し、メガ前特性「${ability}」を ability として保存しました。`,
  };
}

function selectMegaAbility(
  megas: readonly Mega[],
  pokemonName: string,
  abilityNames: PokesolTextParseReult["abilityNames"],
  blockNumber: number,
): SelectedAbility {
  const writtenAbilities = [...new Set(abilityNames)]
    .filter((name): name is string => name !== null)
    .map((name) =>
      getAbilityEntry(
        resolveAbilityId(name, `ブロック ${blockNumber}: ${ABILITY_LABEL}`),
      ),
    );
  const megaAbilityId = megas[0]!.abilityId;
  const ability = getAbilityEntry(megaAbilityId).nameJa;

  if (writtenAbilities.length === 0) {
    return {
      ability,
      warning: `ブロック ${blockNumber}: 特性が省略されていたため、「${pokemonName}」の特性「${ability}」を補完しました。`,
    };
  }
  if (writtenAbilities.some(({ id }) => id === megaAbilityId)) {
    return { ability };
  }

  const baseAbilities = new Set(
    megas.flatMap(({ pokemonId }) => getPokemonEntry(pokemonId).abilities),
  );
  const unrelatedAbilities = writtenAbilities.filter(
    ({ name }) => !baseAbilities.has(name),
  );
  // 置き換えて保存しない。ポケモン名と特性のどちらの誤りか決められない。
  if (unrelatedAbilities.length > 0) {
    throw new UserFacingError(
      `ブロック ${blockNumber}: 特性${quoteNames(unrelatedAbilities.map(({ nameJa }) => nameJa))}は、「${pokemonName}」の特性ではありません。メガシンカ後の特性「${ability}」を書くか、ポケモン名を直してください。`,
    );
  }
  return {
    ability,
    warning: `ブロック ${blockNumber}: 「${pokemonName}」はメガシンカ後の名前なので、特性${quoteNames(writtenAbilities.map(({ nameJa }) => nameJa))}をメガシンカ後の特性「${ability}」に置き換えて保存しました。`,
  };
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
