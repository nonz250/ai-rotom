import { boostsSchema, evsSchema, unusedMovesInputSchema } from "@ai-rotom/shared";
import { z } from "zod";

const ROOT_LABEL = "引数の直下";

/** 引数の直下は空の配列、メンバーの中の evs は ["myParty[]", "evs"] のように表す。 */
type InputPath = readonly string[];

interface InputLocation {
  path: InputPath;
  keys: string[];
  /** 正しい場所として案内してよい項目。 */
  guidableKeys: string[];
}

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
    const fields = Object.entries<z.core.$ZodType>(schema.def.shape);
    const location: InputLocation = {
      path,
      keys: fields.map(([key]) => key),
      // hp や atk だけでは、能力ポイント、ランク補正、残り HP のどれのつもりかを決められない。
      // 違う場所を案内すると、指定が別の意味で計算に反映される。
      guidableKeys: isStatTable(schema)
        ? []
        : fields.filter(([, field]) => field !== unusedMovesInputSchema).map(([key]) => key),
    };
    locations.push(location);
    const shape = Object.fromEntries(
      fields.map(([key, field]) => [key, toStrict(field, [...path, key], locations)]),
    );
    const originalError = schema.def.error as z.core.$ZodErrorMap | undefined;
    return copyWith(schema, {
      ...schema.def,
      shape,
      catchall: z.never(),
      error: (issue: z.core.$ZodRawIssue) =>
        issue.code === "unrecognized_keys"
          ? (originalError?.(issue) ?? unrecognizedKeysMessage(issue.keys, issue.input, location, locations))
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
  unknownKeys: string[],
  input: unknown,
  location: InputLocation,
  locations: InputLocation[],
): string {
  const values = input as Record<string, unknown>;
  const guides = unknownKeys.map(
    (key) => `${key} という項目はありません。${placementGuide(key, values[key], location, locations)}`,
  );
  const usableKeys =
    location.keys.length === 0
      ? "このツールは引数を受け取りません。"
      : `使える項目は ${location.keys.join("、")} です。`;
  return [...guides, usableKeys].join("");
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
  const places = findPlaces(key, location, locations);
  if (places !== undefined) {
    return `${key} は${places}書いてください。`;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "";
  }

  const wrapper: InputLocation = { ...location, path: [...location.path, key] };
  const innerKeysByPlaces = new Map<string, string[]>();
  for (const innerKey of Object.keys(value)) {
    const innerPlaces = findPlaces(innerKey, wrapper, locations);
    if (innerPlaces !== undefined) {
      innerKeysByPlaces.set(innerPlaces, [...(innerKeysByPlaces.get(innerPlaces) ?? []), innerKey]);
    }
  }
  return [...innerKeysByPlaces]
    .map(([innerPlaces, innerKeys]) => `${key} の中の ${innerKeys.join("、")} は${innerPlaces}書いてください。`)
    .join("");
}

/** 項目を受け取る場所のうち、間違えた場所にいちばん近いものを返す。同じ近さの場所が複数あれば、すべて挙げる。 */
function findPlaces(key: string, from: InputLocation, locations: InputLocation[]): string | undefined {
  const candidates = locations.filter(
    (candidate) =>
      candidate.guidableKeys.includes(key) &&
      // boosts.hp に evs を、defender の項目に attacker を案内しないため、同じ形をした別の場所は外す。
      (isNested(candidate.path, from.path) || !candidate.keys.some((name) => from.keys.includes(name))),
  );
  if (candidates.length === 0) {
    return undefined;
  }
  const nearest = Math.min(...candidates.map(({ path }) => distance(path, from.path)));
  const paths = candidates.filter(({ path }) => distance(path, from.path) === nearest).map(({ path }) => path);
  if (paths.some((path) => path.length === 0)) {
    return `${ROOT_LABEL}に`;
  }
  const labels = paths.map((path) => path.join(".")).join("、");
  return paths.length === 1 ? ` ${labels} の中に` : ` ${labels} のどれかの中に`;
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
