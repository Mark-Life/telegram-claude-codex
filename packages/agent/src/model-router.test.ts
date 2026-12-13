import { describe, expect, test } from "bun:test";

import {
  DEFAULT_MIN_TIER,
  parseMinTier,
  pickFor,
  ROUTER_FALLBACK,
  withMinTier,
} from "./model-router";
import type { RouteScores } from "./model-router";

/** A confident one-step request that writes something: everyday work. */
const EVERYDAY: RouteScores = {
  costOfError: 1,
  depthConfidence: 0.9,
  isSmallTalk: 0.05,
  needsCodeChanges: 0.05,
  needsHeavyConnector: 0.05,
  proseQualityMatters: 0.05,
  reasoningDepth: 1,
  workSize: 1,
};

const scores = (overrides: Partial<RouteScores>) => ({
  ...EVERYDAY,
  ...overrides,
});

/** The policy table as it reads with no floor: `min_model` set to Luna. */
const policyPick = (input: RouteScores) => pickFor(input, "luna");

describe("pickFor with no floor (min_model luna)", () => {
  test("small talk runs on Luna at low effort", () => {
    expect(
      policyPick(scores({ isSmallTalk: 0.9, reasoningDepth: 0.2 }))
    ).toEqual({
      effort: "low",
      tier: "luna",
    });
  });

  test("a read-only lookup runs on Luna", () => {
    expect(policyPick(scores({ costOfError: 0.2 })).tier).toBe("luna");
  });

  test("everyday work runs on Terra", () => {
    expect(policyPick(EVERYDAY).tier).toBe("terra");
  });

  test("work past the second level of depth runs on Sol", () => {
    expect(policyPick(scores({ reasoningDepth: 2.6 }))).toEqual({
      effort: "medium",
      tier: "sol",
    });
  });

  test("the database and code changes raise a pick to Sol", () => {
    expect(policyPick(scores({ needsHeavyConnector: 0.9 })).tier).toBe("sol");
    expect(policyPick(scores({ needsCodeChanges: 0.8 })).tier).toBe("sol");
  });

  test("prose the owner signs runs on Astra", () => {
    expect(policyPick(scores({ proseQualityMatters: 0.8 })).tier).toBe("astra");
  });

  test("an unsure depth steps one tier up and stops at Sol", () => {
    expect(
      policyPick(scores({ costOfError: 0.2, depthConfidence: 0.3 })).tier
    ).toBe("terra");
    expect(policyPick(scores({ depthConfidence: 0.3 })).tier).toBe("sol");
    expect(
      policyPick(scores({ depthConfidence: 0.3, reasoningDepth: 2.6 })).tier
    ).toBe("sol");
  });

  test("an irreversible step is never answered at low effort", () => {
    expect(policyPick(scores({ costOfError: 0.2 })).effort).toBe("low");
    expect(policyPick(scores({ costOfError: 1.8 })).effort).toBe("medium");
  });
});

describe("pickFor with the default floor", () => {
  test("the default floor is Terra", () => {
    expect(DEFAULT_MIN_TIER).toBe("terra");
  });

  test("small talk runs on Terra, still at low effort", () => {
    expect(pickFor(scores({ isSmallTalk: 0.9, reasoningDepth: 0.2 }))).toEqual({
      effort: "low",
      tier: "terra",
    });
  });

  test("a read-only lookup runs on Terra", () => {
    expect(pickFor(scores({ costOfError: 0.2 }))).toEqual({
      effort: "low",
      tier: "terra",
    });
  });

  test("no pick is ever Luna", () => {
    const grid = [0, 0.5, 1, 1.5, 2, 2.5, 3].flatMap((depth) =>
      [0, 0.3, 1, 1.8].flatMap((cost) =>
        [0.05, 0.9].flatMap((talk) =>
          [0.2, 0.9].map((confidence) =>
            scores({
              costOfError: cost,
              depthConfidence: confidence,
              isSmallTalk: talk,
              reasoningDepth: depth,
            })
          )
        )
      )
    );
    expect(grid.map((each) => pickFor(each).tier)).not.toContain("luna");
  });

  test("a stronger pick is left as it is", () => {
    expect(pickFor(scores({ reasoningDepth: 2.6 })).tier).toBe("sol");
    expect(pickFor(scores({ proseQualityMatters: 0.8 })).tier).toBe("astra");
  });
});

describe("pickFor with a Sol floor", () => {
  test("raises chat and everyday work to Sol and keeps Astra", () => {
    expect(
      pickFor(scores({ isSmallTalk: 0.9, reasoningDepth: 0.2 }), "sol")
    ).toEqual({ effort: "low", tier: "sol" });
    expect(pickFor(EVERYDAY, "sol").tier).toBe("sol");
    expect(pickFor(scores({ proseQualityMatters: 0.8 }), "sol").tier).toBe(
      "astra"
    );
  });
});

describe("parseMinTier", () => {
  test("reads each offered tier and defaults the rest to Terra", () => {
    expect(parseMinTier("luna")).toBe("luna");
    expect(parseMinTier("sol")).toBe("sol");
    expect(parseMinTier()).toBe("terra");
    expect(parseMinTier("astra")).toBe("terra");
    expect(parseMinTier("junk")).toBe("terra");
  });
});

describe("withMinTier", () => {
  test("raises the router's fallback under a Sol floor", () => {
    expect(withMinTier(ROUTER_FALLBACK, "sol")).toEqual({
      effort: "medium",
      tier: "sol",
    });
    expect(withMinTier(ROUTER_FALLBACK, "luna")).toEqual(ROUTER_FALLBACK);
  });
});

describe("ROUTER_FALLBACK", () => {
  test("is Terra at medium effort", () => {
    expect(ROUTER_FALLBACK).toEqual({ effort: "medium", tier: "terra" });
  });
});
