export { NameResolver } from "./utils/name-resolver";
export type { NameEntry } from "./utils/name-resolver";
export { UserFacingError } from "./errors/user-facing-error";
export * from "./constants/champions";
export * from "./analysis/type-matchup";
export * from "./analysis/stat-calculator";
export * from "./analysis/speed-comparator";
export * from "./analysis/priority-moves";
export * from "./analysis/party-stats";
export * from "./analysis/defensive-ability-overrides";
export * from "./analysis/offensive-ability-overrides";
export * from "./schemas/pokemon-input";
export * from "./schemas/stats";
export * from "./schemas/party";
export type {
  BaseStats,
  PokemonEntry,
  LearnsetProvider,
} from "./types/pokemon.js";
export type { Party, PartyMember, PartiesFile } from "./types/party.js";

// ダメージ計算モジュール。
// calc/types.ts の PokemonInput / ConditionsInput は
// schemas/pokemon-input.ts の同名型と衝突するため export しない。
// 呼び出し側は @ai-rotom/shared のスキーマ由来 PokemonInput / ConditionsInput を使うこと。
export { isDamageNotRepeatable } from "./calc/hp-based-damage.js";
export { summarizeMoveDamages } from "./calc/formatters/move-damage-summary.js";
export type { MoveDamageSummary } from "./calc/formatters/move-damage-summary.js";
export type {
  StatsInput,
  DamageCalcInput,
  AllMovesCalcInput,
  DamageCalcResult,
} from "./calc/types.js";
