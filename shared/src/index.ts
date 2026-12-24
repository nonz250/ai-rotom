export { isEnglishName, NameResolver, normalizeName } from "./utils/name-resolver";
export type { NameEntry } from "./utils/name-resolver";
export { UserFacingError } from "./errors/user-facing-error";
export * from "./constants/champions";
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
  TypeName,
} from "./types/pokemon.js";
export { TYPE_NAMES } from "./types/pokemon.js";
export type { Party, PartyMember, PartiesFile } from "./types/party.js";

// ダメージ計算モジュール。
export { isDamageNotRepeatable } from "./calc/hp-based-damage.js";
export { summarizeMoveDamages } from "./calc/formatters/move-damage-summary.js";
export type { MoveDamageSummary } from "./calc/formatters/move-damage-summary.js";
export type {
  DamageCalcInput,
  AllMovesCalcInput,
  DamageCalcResult,
} from "./calc/types.js";
