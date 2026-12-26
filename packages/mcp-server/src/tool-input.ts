import { boostsSchema, evsSchema, unusedMovesInputSchema } from "@ai-rotom/shared";
import { z } from "zod";

const ROOT_LABEL = "引数の直下";

const ATTACKING_SIDES: readonly string[] = ["attacker", "myParty[]"];
/** 防御側に張られた壁を表す条件。 */
const DEFENDING_SIDE_WALLS: readonly string[] = ["isReflect", "isLightScreen", "isAuroraVeil"];

/** 引数の直下は空の配列、メンバーの中の evs は ["myParty[]", "evs"] のように表す。 */
type InputPath = readonly string[];

interface InputLocation {
  path: InputPath;
  fields: Readonly<Record<string, z.core.$ZodType>>;
  isStatTable: boolean;
  /** 元のスキーマに付いていた error。以前の項目の書き換え方のような、専用の文を返す。 */
  originalError: z.core.$ZodErrorMap | undefined;
}

type UnrecognizedKeysIssue = z.core.$ZodRawIssue<z.core.$ZodIssueUnrecognizedKeys>;

/**
 * ツールの入力の項目から、知らない項目をエラーにする入力スキーマを作る。
 *
 * 渡されたスキーマを書き換えずに複製するのは、evs などのスキーマを、保存済みのパーティのファイルを読むスキーマと
 * 共有しているため。元を strict にすると、知らない項目がある保存済みのファイルを読めなくなる。
 */
export function toolInput<Shape extends z.ZodRawShape>(shape: Shape): z.ZodObject<Shape> {
  return toStrict(z.object(shape), [], []) as z.ZodObject<Shape>;
}

function toStrict(schema: z.core.$ZodType, path: InputPath, locations: InputLocation[]): z.core.$ZodType {
  if (schema instanceof z.ZodOptional) {
    const innerType = toStrict(schema.def.innerType, path, locations);
    return copyWith(schema, { ...schema.def, innerType });
  }
  if (schema instanceof z.ZodArray) {
    const element = toStrict(schema.def.element, toElementPath(path), locations);
    return copyWith(schema, { ...schema.def, element });
  }
  if (schema instanceof z.ZodObject) {
    const fields: Record<string, z.core.$ZodType> = schema.def.shape;
    const originalError = schema.def.error as z.core.$ZodErrorMap | undefined;
    const location: InputLocation = { path, fields, isStatTable: isStatTable(schema), originalError };
    locations.push(location);
    const shape = Object.fromEntries(
      Object.entries(fields).map(([key, field]) => [key, toStrict(field, [...path, key], locations)]),
    );
    return copyWith(schema, {
      ...schema.def,
      shape,
      catchall: z.never(),
      error: (issue: z.core.$ZodRawIssue) =>
        issue.code === "unrecognized_keys"
          ? unrecognizedKeysMessage(issue, location, locations)
          : originalError?.(issue),
    });
  }
  return schema;
}

function isStatTable(schema: z.core.$ZodType): boolean {
  return schema === evsSchema || schema === boostsSchema;
}

function copyWith<Schema extends z.core.$ZodType>(schema: Schema, def: Schema["_zod"]["def"]): Schema {
  const copy = z.core.clone(schema, def);
  const metadata = z.globalRegistry.get(schema);
  if (metadata !== undefined) {
    // clone の parent で引き継ぐと、tools/list のたびに複製元のスキーマもたどり、CPU 時間が延びる。
    z.globalRegistry.add(copy, metadata);
  }
  return copy;
}

function toElementPath(path: InputPath): InputPath {
  return [...path.slice(0, -1), `${path.at(-1)}[]`];
}

function unrecognizedKeysMessage(
  issue: UnrecognizedKeysIssue,
  location: InputLocation,
  locations: InputLocation[],
): string {
  const dedicatedMessage = (keys: string[]) => {
    // 書いた場所の error だけを使うと、以前の項目を別の場所に書いたときに、書き換え方が伝わらない。
    for (const { originalError } of locations) {
      const message = originalError?.({ ...issue, keys });
      const text = typeof message === "object" ? message?.message : message;
      if (text !== undefined) return text;
    }
    return undefined;
  };
  const dedicatedKeys = issue.keys.filter((key) => dedicatedMessage([key]) !== undefined);
  const otherKeys = issue.keys.filter((key) => !dedicatedKeys.includes(key));
  const dedicated = dedicatedKeys.length === 0 ? "" : (dedicatedMessage(dedicatedKeys) ?? "");
  if (otherKeys.length === 0) {
    return dedicated;
  }

  const values = issue.input as Record<string, unknown>;
  const guides = otherKeys.map(
    (key) => `${key} という項目はありません。${placementGuide(key, values[key], location, locations)}`,
  );
  const keys = Object.keys(location.fields);
  const usableKeys =
    keys.length === 0 ? "このツールは引数を受け取りません。" : `使える項目は ${keys.join("、")} です。`;
  return [dedicated, ...guides, usableKeys].join("");
}

/**
 * 項目名と正しい場所の対応表を持たないのは、同じ項目を受け取る場所がツールによって違うため。
 */
function placementGuide(
  key: string,
  value: unknown,
  location: InputLocation,
  locations: InputLocation[],
): string {
  const places = describePlaces(key, findPlaces(key, value, location, locations));
  if (places !== undefined) {
    return `${key} は${places}書いてください。${wallSideNote(key, value, location)}`;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "";
  }

  const wrapper: InputLocation = { ...location, path: [...location.path, key] };
  const innerKeysByPlaces = new Map<string, string[]>();
  const notes: string[] = [];
  for (const [innerKey, innerValue] of Object.entries(value)) {
    const candidates = findPlaces(innerKey, innerValue, wrapper, locations);
    // 知らない項目がどちらの側のポケモンかはわからない。片方だけを案内すると、相手の技が自分の技として計算される。
    if (candidates.some((candidate) => isUnusedMoves(innerKey, candidate))) continue;
    const innerPlaces = describePlaces(innerKey, candidates);
    if (innerPlaces !== undefined) {
      innerKeysByPlaces.set(innerPlaces, [...(innerKeysByPlaces.get(innerPlaces) ?? []), innerKey]);
      notes.push(wallSideNote(innerKey, innerValue, wrapper));
    }
  }
  return [...innerKeysByPlaces]
    .map(([innerPlaces, innerKeys]) => `${key} の中の ${innerKeys.join("、")} は${innerPlaces}書いてください。`)
    .concat(notes)
    .join("");
}

/** 場所の案内を省かないのは、conditions を書く場所だけを間違えた入力もあるため。 */
function wallSideNote(key: string, value: unknown, from: InputLocation): string {
  const hasWall =
    typeof value === "object" && value !== null && DEFENDING_SIDE_WALLS.some((wall) => Object.hasOwn(value, wall));
  return hasWall && isAttackingSide(from) ? `${key} の壁は、防御側に張られたものとして計算します。` : "";
}

function isAttackingSide({ path }: InputLocation): boolean {
  return path.some((segment) => ATTACKING_SIDES.includes(segment));
}

/** 項目を受け取る場所のうち、間違えた場所にいちばん近いものを返す。同じ近さの場所が複数あれば、すべて返す。 */
function findPlaces(
  key: string,
  value: unknown,
  from: InputLocation,
  locations: InputLocation[],
): InputLocation[] {
  // conditions の壁は防御側のものなので、攻撃側に書いた壁を移すと、反対の側の壁として計算される。
  if (DEFENDING_SIDE_WALLS.includes(key) && isAttackingSide(from)) {
    return [];
  }
  const fromKeys = Object.keys(from.fields);
  const candidates = locations.filter(
    ({ path, fields, isStatTable }) =>
      Object.hasOwn(fields, key) &&
      // hp や atk だけでは、能力ポイント、ランク補正、残り HP のどれのつもりかを決められない。
      // 違う場所を案内すると、指定が別の意味で計算に反映される。
      !isStatTable &&
      !(Array.isArray(value) && isRecord(fields[key])) &&
      // boosts.hp に evs を、defender の項目に attacker を案内しないため、同じ形をした別の場所は外す。
      (isNested(path, from.path) || !fromKeys.some((name) => Object.hasOwn(fields, name))),
  );
  const nearest = Math.min(...candidates.map(({ path }) => distance(path, from.path)));
  return candidates.filter(({ path }) => distance(path, from.path) === nearest);
}

function describePlaces(key: string, places: InputLocation[]): string | undefined {
  // 計算に使わない moves を findPlaces で先に外すと、防御側に書いた moves に、遠い攻撃側を案内してしまう。
  const paths = places.filter((place) => !isUnusedMoves(key, place)).map(({ path }) => path);
  if (paths.length === 0) {
    return undefined;
  }
  if (paths.some((path) => path.length === 0)) {
    return `${ROOT_LABEL}に`;
  }
  const labels = paths.map((path) => path.join(".")).join("、");
  return paths.length === 1 ? ` ${labels} の中に` : ` ${labels} のどれかの中に`;
}

function isUnusedMoves(key: string, { fields }: InputLocation): boolean {
  return fields[key] === unusedMovesInputSchema;
}

function isRecord(schema: z.core.$ZodType | undefined): boolean {
  return schema instanceof z.ZodOptional ? isRecord(schema.def.innerType) : schema instanceof z.ZodRecord;
}

function commonDepth(a: InputPath, b: InputPath): number {
  const firstDifference = a.findIndex((segment, index) => segment !== b[index]);
  return firstDifference === -1 ? a.length : firstDifference;
}

function isNested(a: InputPath, b: InputPath): boolean {
  return commonDepth(a, b) === Math.min(a.length, b.length);
}

function distance(a: InputPath, b: InputPath): number {
  const depth = commonDepth(a, b);
  return a.length - depth + (b.length - depth);
}
