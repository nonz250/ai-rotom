import { z } from "zod";
import {
  evsSchema,
  boostsSchema,
  type BoostsInput,
  type EvsInput,
} from "./stats.js";
import { MAX_MOVES_PER_MEMBER, MAX_NAME_LENGTH, MAX_PARTY_MEMBERS } from "./party.js";

/**
 * ポケモン入力の型。各ツールの入力で共通利用する。
 */
export type PokemonInput = {
  name: string;
  nature?: string;
  evs?: EvsInput;
  ability?: string;
  item?: string;
  boosts?: BoostsInput;
  status?: string;
  currentHp?: number;
  moves?: string[];
  slowStartEnded?: boolean;
};

/**
 * バトル条件の入力型。
 */
export type ConditionsInput = {
  weather?: string;
  terrain?: string;
  battleFormat?: "singles" | "doubles";
  isReflect?: boolean;
  isLightScreen?: boolean;
  isAuroraVeil?: boolean;
  isCriticalHit?: boolean;
  includeResidualDamage?: boolean;
};

export type TurnOrderInput = {
  isAttackerMovingAfterDefender?: boolean;
  isAttackerMovingLast?: boolean;
};

/**
 * ポケモン名・技名・タイプ名などの名前の入力スキーマ。
 */
export const nameInputSchema = z.string().max(MAX_NAME_LENGTH);

const moveNameInputSchema = z.string().min(1).max(MAX_NAME_LENGTH);

/** 残り HP の下限。0 は瀕死で技を受けられないので受け付けない。 */
export const MIN_CURRENT_HP = 1;

/**
 * 1 匹分の技構成の入力スキーマ。
 */
const movesInputSchema = z.array(moveNameInputSchema).max(MAX_MOVES_PER_MEMBER, {
  message: `技は ${MAX_MOVES_PER_MEMBER} 個までです。`,
});

/**
 * ポケモン名をキーに技構成を値とする入力スキーマ。
 */
export const movesByPokemonSchema = z
  .record(nameInputSchema, z.array(moveNameInputSchema))
  .refine((movesByPokemon) => Object.keys(movesByPokemon).length <= MAX_PARTY_MEMBERS, {
    message: `技を指定できるポケモンは ${MAX_PARTY_MEMBERS} 匹までです。`,
  })
  // 値の配列に max を掛けず全体で見るのは、どのポケモンの指定が多すぎるかをメッセージで示すため。
  .superRefine((movesByPokemon, ctx) => {
    const exceeded = Object.entries(movesByPokemon)
      .filter(([, moves]) => moves.length > MAX_MOVES_PER_MEMBER)
      .map(([pokemonName]) => pokemonName);
    if (exceeded.length === 0) {
      return;
    }
    ctx.addIssue({
      code: "custom",
      message: `技は 1 体につき ${MAX_MOVES_PER_MEMBER} つまで指定できます。moves 引数の ${exceeded.join("、")} の技を ${MAX_MOVES_PER_MEMBER} つ以内にして呼び直してください。`,
    });
  });

const pokemonFields = {
  name: nameInputSchema.describe("ポケモン名（日本語 or 英語）"),
  nature: nameInputSchema.optional().describe("性格名（省略時: まじめ）"),
  evs: evsSchema
    .optional()
    .describe("能力ポイント(SP)。各ステ 0-32、合計 0-66。省略時は全 0 (無振り)。"),
  ability: nameInputSchema.optional().describe("特性名"),
  item: nameInputSchema.optional().describe("持ち物名"),
  boosts: boostsSchema
    .optional()
    .describe("ランク補正 (-6〜+6 の整数)。省略時は全 0。いかく・ちからをつける等の変動を表現する。"),
  status: nameInputSchema.optional().describe("状態異常（brn, psn, tox, par, slp, frz）"),
  currentHp: z
    .number()
    .int()
    .min(MIN_CURRENT_HP)
    .optional()
    .describe("残り HP の実数値。省略時は満タン。最大 HP を超えるとエラーになる。"),
};

/**
 * 技構成を計算に使わないポケモンの moves の入力スキーマ。
 * 項目を外さないのは、保存したパーティのメンバーを、moves を除かずにそのまま渡せるようにするため。
 */
export const unusedMovesInputSchema = movesInputSchema
  .optional()
  .describe("技構成。このツールの計算には使わない。");

/** ダメージの計算にだけ効く、対戦中のポケモンの状態。 */
const damageStateFields = {
  slowStartEnded: z
    .boolean()
    .optional()
    .describe(
      "スロースタートの 5 ターンが過ぎて、こうげきと素早さの半減が解けているか。省略時は半減したまま計算する。特性がスロースタートでないポケモンに true を指定してもエラーにせず、結果は変わらない。",
    ),
};

/**
 * ダメージも攻撃範囲も計算しない、技構成を使わないツール向けのポケモン入力スキーマ。
 * ダメージの計算にだけ効く状態を受け付けると、AI が指定を反映されたものと誤解するため、項目自体を持たない。
 */
export const pokemonSchema: z.ZodType<PokemonInput> = z.object({
  ...pokemonFields,
  moves: unusedMovesInputSchema,
});

/**
 * ダメージを計算するツールで、技構成を使わないポケモンの入力スキーマ。
 */
export const damagePokemonSchema: z.ZodType<PokemonInput> = z.object({
  ...pokemonFields,
  ...damageStateFields,
  moves: unusedMovesInputSchema,
});

/**
 * 攻撃側として全技ダメ計を行うツール向けのポケモン入力スキーマ。
 */
export const pokemonWithMovesSchema: z.ZodType<PokemonInput> = z.object({
  ...pokemonFields,
  ...damageStateFields,
  moves: movesInputSchema
    .optional()
    .describe(
      "技構成（日本語 or 英語、最大 4）。攻撃側として全技計算するときは指定した技だけを計算する。省略時は習得技すべてで計算する。",
    ),
});

/**
 * ダメージを計算するツールで、技構成を先制技の一覧にだけ使うポケモンの入力スキーマ。
 * pokemonWithMovesSchema を使わないのは、技の説明が攻撃側の計算のためのもので、AI が相手から受けるダメージも計算されると誤解するため。
 */
export const pokemonWithPriorityMovesSchema: z.ZodType<PokemonInput> = z.object({
  ...pokemonFields,
  ...damageStateFields,
  moves: movesInputSchema
    .optional()
    .describe(
      "技構成（日本語 or 英語、最大 4）。priorityMoves を、指定した技の中の先制技だけにする。ダメージの計算には使わない。省略するか空にすると、覚える先制技をすべて載せる。",
    ),
});

/**
 * 攻撃範囲を調べるツール向けのポケモン入力スキーマ。
 * pokemonWithMovesSchema を使わないのは、スロースタートの解除を受け付けると、AI が指定を反映されたものと誤解するため。
 */
export const coveragePokemonSchema: z.ZodType<PokemonInput> = z.object({
  ...pokemonFields,
  moves: movesInputSchema
    .optional()
    .describe(
      "攻撃範囲を調べる技（日本語 or 英語、最大 4）。指定した技だけで調べる。省略するか空にすると、覚える攻撃技すべてで調べる。",
    ),
});

/**
 * 連続技の当たる回数の入力スキーマ。
 * 整数や範囲に制限しないのは、指定できる回数を計算機に判断させ、エラーで伝えるため。
 */
export const hitsSchema = z
  .number()
  .optional()
  .describe(
    "連続技を 1 回使ったときに当たる回数。整数で指定する。省略すると、ダメージと確定数を最小の回数で計算する。トリプルアクセルは、省略すると 3 回とも当たる前提で計算する。攻撃側の特性がスキルリンクなら、省略しても少ない回数を指定しても、最大の回数で計算する。ドラゴンアローは、ダブルで省略すると 1 匹に 1 発で計算し、2 発とも同じ相手に当たるなら 2 を指定する。おやこあいの 2 発目は回数に数えないので、1 を指定しても 2 発目を足して計算する。計算できない回数を指定するとエラーになり、指定できる回数をエラーで知らせる。",
  );

/**
 * 確率で威力が 2 倍になる技の、2 倍になったときを計算するかの入力スキーマ。指定できない技の判定は、技のデータを持つ計算側で行う。
 */
export const isPowerDoubledSchema = z
  .boolean()
  .optional()
  .describe(
    "きまぐレーザーの威力が 2 倍になったときの値で計算するか。省略すると威力 80 で計算する。true にすると、確定数は 2 回目以降の使用も 2 倍になるものとして数える。2 倍になる確率の 30% は、どちらの確定数と確率にも含めない。確率で威力が 2 倍になる技でないのに true を指定すると、エラーになる。",
  );

/**
 * 攻撃側の行動順の入力スキーマ。省略した項目は、攻撃側が先に動く前提にする。
 */
export const turnOrderSchema: z.ZodType<TurnOrderInput> = z.object({
  isAttackerMovingAfterDefender: z
    .boolean()
    .optional()
    .describe("攻撃側が相手より後に動くか。true でしっぺがえしの威力が 2 倍になる。省略時は先に動く前提。"),
  isAttackerMovingLast: z
    .boolean()
    .optional()
    .describe(
      "シングルで相手より後に動くなら、isAttackerMovingAfterDefender と一緒に true にする。攻撃側がそのターンに場の全員の中で最後に動くか。true でアナライズの威力が 1.3 倍になる。ダブルで相手より後でも、ほかのポケモンがさらに後に動くなら false にする。省略時は false。",
    ),
});

/**
 * 確定数にターンの経過での HP の増減を含めるかの入力スキーマ。条件をまとめて受けないツールでも同じ説明で受ける。
 */
export const includeResidualDamageSchema = z
  .boolean()
  .optional()
  .describe(
    "確定数に、天候・グラスフィールド・状態異常・持ち物・特性によるターンの経過での HP の増減を含めるか。省略時は含めない。いのちのたまの反動やゴツゴツメットのように、防御側が攻撃したときの増減は含めない。雨のうるおいボディの相手のどく・もうどく・やけども含めない。ダメージの乱数は変わらない。",
  );

export const fieldConditionFields = {
  weather: nameInputSchema.optional().describe("天候（Sun, Rain, Sand, Snow）"),
  terrain: nameInputSchema.optional().describe("フィールド（Electric, Grassy, Misty, Psychic）"),
  battleFormat: z
    .enum(["singles", "doubles"])
    .optional()
    .describe(
      "対戦形式（シングル: singles / ダブル: doubles）。省略時は singles。doubles 指定時は全体攻撃技 (じしん/ねっぷう等) の威力が ×0.75 され、壁系の軽減率が約 0.667 倍に変わる。",
    ),
};

export const conditionsSchema: z.ZodType<ConditionsInput> = z.object({
  ...fieldConditionFields,
  isReflect: z.boolean().optional().describe("リフレクター"),
  isLightScreen: z.boolean().optional().describe("ひかりのかべ"),
  isAuroraVeil: z.boolean().optional().describe("オーロラベール"),
  isCriticalHit: z.boolean().optional().describe("急所"),
  includeResidualDamage: includeResidualDamageSchema,
});
