import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  MAX_PARTY_MEMBERS,
  MIN_PARTY_MEMBERS,
  pokemonSchema,
} from "@ai-rotom/shared";
import type { TypeId } from "@nonz250/pokemon-damage-calculator";
import { resolvePokemonId } from "../../name-resolvers.js";
import { championsTypes, getPokemonEntry } from "../../data-store.js";
import { unadjustedAbilityNotices } from "../../calc/assumed-ability.js";
import { preMegaAnalysisNotices } from "../../calc/damage-notices.js";
import {
  DEFENSIVE_MATCHUPS_LABEL,
  defensiveMatchups,
  describeDefensiveMatchups,
} from "../../calc/defensive-matchups.js";
import type { DefensiveMatchups } from "../../calc/defensive-matchups.js";
import { typeEffectiveness } from "../../calc/type-matchup.js";
import { toolInput } from "../../tool-input.js";
import { toErrorResponse, withNotices } from "../../tool-response-hint.js";
import { EFFECTIVE_THRESHOLD } from "./party-coverage.js";

const TOOL_NAME = "analyze_party_weakness";
const TOOL_DESCRIPTION =
  "パーティ各メンバーのタイプ相性データを集計する。どのタイプが何匹の弱点か（teamWeaknesses）、どのタイプに抜群を取れないか（uncoveredTypes）を返す。致命性の判断は AI が文脈で行う前提。"
  + describeDefensiveMatchups("members の ability")
  + "uncoveredTypes は各メンバーのタイプだけで判定し、特性を反映しない。"
  + "ポケモンチャンピオンズ対応。";

const partyAnalysisInputSchema = toolInput({
  party: z
    .array(pokemonSchema)
    .min(MIN_PARTY_MEMBERS)
    .max(MAX_PARTY_MEMBERS)
    .describe("パーティメンバー"),
});

interface MemberAnalysis extends DefensiveMatchups {
  name: string;
  nameJa: string;
  types: string[];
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
 * パーティ全体の攻撃範囲でカバーされていないタイプを判定する。
 * あるタイプに対して、パーティのどのメンバーのタイプからも抜群を取れない場合、
 * そのタイプは uncovered とみなす。
 */
function findUncoveredTypes(memberTypes: readonly (readonly TypeId[])[]): string[] {
  return championsTypes
    .filter(
      ({ id: targetType }) =>
        !memberTypes.some((types) =>
          types.some(
            (memberType) => typeEffectiveness(memberType, [targetType]) > EFFECTIVE_THRESHOLD,
          ),
        ),
    )
    .map((type) => type.name);
}

export function registerPartyAnalysisTool(server: McpServer): void {
  server.registerTool(
    TOOL_NAME,
    { description: TOOL_DESCRIPTION, inputSchema: partyAnalysisInputSchema },
    async (args) => {
      try {
        const members: MemberAnalysis[] = [];
        const teamWeaknesses: Record<string, TeamWeaknessEntry> = {};
        const memberTypesList: (readonly TypeId[])[] = [];

        for (const member of args.party) {
          const entry = getPokemonEntry(resolvePokemonId(member.name));
          const matchups = defensiveMatchups(entry.id, member.ability);
          memberTypesList.push(entry.types);

          members.push({
            name: entry.name,
            nameJa: entry.nameJa,
            types: [...entry.types],
            ...matchups,
          });

          // パーティ全体の弱点を集計
          for (const weakness of matchups.weaknesses) {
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

        return withNotices(output, [
          ...preMegaAnalysisNotices(args.party),
          ...unadjustedAbilityNotices(
            members.filter(({ ability }) => ability === null).map(({ nameJa }) => nameJa),
            DEFENSIVE_MATCHUPS_LABEL,
          ),
        ]);
      } catch (error: unknown) {
        return toErrorResponse(error);
      }
    },
  );
}
