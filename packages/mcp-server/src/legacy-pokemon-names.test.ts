import { getCatalog } from "@nonz250/pokemon-damage-calculator";
import { describe, expect, it } from "vitest";
import { LEGACY_POKEMON_IDS } from "./legacy-pokemon-names";
import { PREVIOUS_ENGLISH_NAMES } from "./legacy-pokemon-names.fixture";

const PREVIOUS_POKEMON_COUNT = 390;

describe("LEGACY_POKEMON_IDS", () => {
  const englishNameById = new Map(getCatalog("pokemon").map((entry) => [entry.id, entry.name.en]));

  it("以前の英語名を 1 件も漏らさずに確かめる", () => {
    expect(new Set(PREVIOUS_ENGLISH_NAMES.map(([previous]) => previous)).size).toBe(PREVIOUS_POKEMON_COUNT);
  });

  it.each(PREVIOUS_ENGLISH_NAMES.filter(([previous, current]) => previous !== current.replaceAll("’", "'")))(
    "以前の英語名 %s は %s を指す",
    (previous, current) => {
      expect(englishNameById.get(LEGACY_POKEMON_IDS.get(previous) ?? "")).toBe(current);
    },
  );
});
