import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  MAX_PARTY_MEMBERS,
  MIN_PARTY_MEMBERS,
  classifyPokemonTypeMatchups,
  pokemonSchema,
  WEAKNESS_THRESHOLD,
  UserFacingError,
} from "@ai-rotom/shared";
import type { TypeMultiplier } from "@ai-rotom/shared";
import { abilityNameResolver } from "../../name-resolvers.js";
import { pokemonById, toDataId } from "../../data-store.js";
import { resolvePokemonName } from "../../calc/damage-input.js";
import { typeChart } from "../../calc/type-matchup.js";
import { toErrorResponse, withHint } from "../../tool-response-hint.js";

const TOOL_NAME = "analyze_party_weakness";
const TOOL_DESCRIPTION =
  "パーティ各メンバーのタイプ相性データを集計する。どのタイプが何匹の弱点か（teamWeaknesses）、どのタイプに抜群を取れないか（uncoveredTypes）を返す。致命性の判断は AI が文脈で行う前提。ポケモンチャンピオンズ対応。";

const partyAnalysisInputSchema = {
  party: z
    .array(pokemonSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe("パーティメンバー"),
};

interface MemberAnalysis {
  name: string;
  nameJa: string;
  types: string[];
  weaknesses: TypeMultiplier[];
  resistances: TypeMultiplier[];
  immunities: string[];
}

interface TeamWeaknessEntry {
  count: number;
  members: string[];
}

export interface PartyAnalysisOutput {
  members: MemberAnalysis[];
  teamWeaknesses: Record<string, TeamWeaknessEntry>;
  uncoveredTypes: string[];
}

/**
 * 日本語・英語のどちらの名前でも英語名に解決する。
 * 未知の名前は undefined を返し、呼び出し側で silent ignore する。
 */
function resolveOptionalName(
  resolver: typeof abilityNameResolver,
  name: string | undefined,
): string | undefined {
  if (name === undefined) return undefined;
  const english = resolver.toEnglish(name);
  if (english !== undefined) return english;
  if (resolver.hasEnglishName(name)) return name;
  return undefined;
}

/**
 * パーティ全体の攻撃範囲でカバーされていないタイプを判定する。
 * あるタイプに対して、パーティのどのメンバーのタイプからも抜群を取れない場合、
 * そのタイプは uncovered とみなす。
 */
function findUncoveredTypes(memberTypes: readonly (readonly string[])[]): string[] {
  return typeChart.attackTypes.filter(
    (targetType) =>
      !memberTypes.some((types) =>
        types.some(
          (memberType) => typeChart.effectiveness(memberType, [targetType]) >= WEAKNESS_THRESHOLD,
        ),
      ),
  );
}

export function registerPartyAnalysisTool(server: McpServer): void {
  server.tool(
    TOOL_NAME,
    TOOL_DESCRIPTION,
    partyAnalysisInputSchema,
    async (args) => {
      try {
        const members: MemberAnalysis[] = [];
        const teamWeaknesses: Record<string, TeamWeaknessEntry> = {};
        const memberTypesList: string[][] = [];

        for (const member of args.party) {
          const nameEn = resolvePokemonName(member.name);
          const entry = pokemonById.get(toDataId(nameEn));

          if (entry === undefined) {
            throw new UserFacingError(
              `ポケモン「${member.name}」のデータが見つかりません。`,
            );
          }

          const nameJa = entry.nameJa ?? entry.name;
          const types = [...entry.types];
          memberTypesList.push(types);

          const resolvedAbility = resolveOptionalName(
            abilityNameResolver,
            member.ability,
          );

          const { weaknesses, resistances, immunities } =
            classifyPokemonTypeMatchups(types, typeChart, {
              ability: resolvedAbility,
            });

          members.push({
            name: entry.name,
            nameJa,
            types,
            weaknesses,
            resistances,
            immunities,
          });

          // パーティ全体の弱点を集計
          for (const weakness of weaknesses) {
            if (teamWeaknesses[weakness.type] === undefined) {
              teamWeaknesses[weakness.type] = { count: 0, members: [] };
            }
            teamWeaknesses[weakness.type].count += 1;
            teamWeaknesses[weakness.type].members.push(entry.name);
          }
        }

        // 攻撃範囲の穴を分析
        const uncoveredTypes = findUncoveredTypes(memberTypesList);

        const output: PartyAnalysisOutput = {
          members,
          teamWeaknesses,
          uncoveredTypes,
        };

        return withHint({ type: "text" as const, text: JSON.stringify(output) });
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );
}
