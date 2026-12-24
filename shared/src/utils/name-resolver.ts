import { MAX_NAME_LENGTH } from "../schemas/party.js";

export interface NameEntry<Id extends string = string> {
  id: Id;
  ja: string;
  en: string;
  /** 似た名前の候補にだけ加える、ほかの英語名。 */
  otherEn?: readonly string[];
}

const DEFAULT_MAX_SUGGESTIONS = 3;

// Pyroar ♂ のように、ASCII にない性別の記号を含む英語名がある。
const ENGLISH_NAME = /^[ -~♂♀]+$/;

export function isEnglishName(name: string): boolean {
  return ENGLISH_NAME.test(name);
}

/**
 * 名前を照合するときの表記。データの名前には ’ があり、入力は ' のことが多い。
 * 日本語名の数字と英字も、データと入力で全角と半角が食い違う。
 */
export function normalizeName(name: string): string {
  return name.normalize("NFKC").replaceAll("’", "'");
}

export class NameResolver<Id extends string = string> {
  private readonly idByName: ReadonlyMap<string, Id>;
  private readonly jaByEn: ReadonlyMap<string, string>;
  private readonly entries: readonly NameEntry<Id>[];

  constructor(entries: readonly NameEntry<Id>[]) {
    this.entries = entries;
    this.idByName = new Map(
      entries.flatMap(({ id, ja, en }): [string, Id][] => [
        [normalizeName(ja), id],
        [normalizeName(en), id],
      ]),
    );
    this.jaByEn = new Map(entries.map(({ ja, en }) => [en, ja]));
  }

  /** 日本語名か英語名から ID を引く。 */
  findId(name: string): Id | undefined {
    return this.idByName.get(normalizeName(name));
  }

  toJapanese(enName: string): string | undefined {
    return this.jaByEn.get(enName);
  }

  /** 英字の入力には英語名を、それ以外の入力には日本語名を、近い順に返す。 */
  suggestSimilar(name: string, maxResults: number = DEFAULT_MAX_SUGGESTIONS): string[] {
    const normalizedInput = normalizeName(name);
    // NFKC で文字数が増える入力があるため、比較に使う正規化後の長さで判定する。
    if (normalizedInput.length > MAX_NAME_LENGTH) {
      return [];
    }

    const isEnglish = isEnglishName(normalizedInput);
    const comparedInput = normalizedInput.toLowerCase();

    // 同じ近さなら前にあるものが先に残る。以前の英語名 Pyroar はオスを指すので、Pyroar♀ には今の英語名を先に示す。
    const candidates = isEnglish
      ? [...this.entries.map(({ en }) => en), ...this.entries.flatMap(({ otherEn = [] }) => otherEn)]
      : this.entries.map(({ ja }) => ja);

    return candidates
      .map((candidate) => ({
        name: candidate,
        distance: levenshteinDistance(comparedInput, normalizeName(candidate).toLowerCase()),
      }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, maxResults)
      .filter((candidate) => candidate.distance <= Math.ceil(name.length / 2))
      .map((candidate) => candidate.name);
  }
}

function levenshteinDistance(a: string, b: string): number {
  const matrix: number[][] = [];

  for (let i = 0; i <= a.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= b.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }

  return matrix[a.length][b.length];
}
