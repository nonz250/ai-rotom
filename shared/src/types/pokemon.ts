/** タイプの英語名。data/champions/types.json の name と同じ 18 種類。 */
export const TYPE_NAMES = [
  "Normal",
  "Fire",
  "Water",
  "Electric",
  "Grass",
  "Ice",
  "Fighting",
  "Poison",
  "Ground",
  "Flying",
  "Psychic",
  "Bug",
  "Rock",
  "Ghost",
  "Dragon",
  "Dark",
  "Steel",
  "Fairy",
] as const;

export type TypeName = (typeof TYPE_NAMES)[number];

/**
 * ポケモンの種族値テーブル。
 */
export interface BaseStats {
  hp: number;
  atk: number;
  def: number;
  spa: number;
  spd: number;
  spe: number;
}

/**
 * ポケモンチャンピオンズのポケモンデータ。
 * nameJa は外部 API に登録されていないポケモンの場合 null となる。
 * abilities は通常特性 1〜2 + 隠れ特性の順で並ぶ。
 * baseSpecies はメガ進化等の派生フォームの場合、元ポケモンの英語名が入る。
 */
export interface PokemonEntry {
  id: string;
  name: string;
  nameJa: string | null;
  types: string[];
  baseStats: BaseStats;
  abilities: string[];
  weightkg: number;
  baseSpecies: string | null;
  otherFormes: string[] | null;
}
