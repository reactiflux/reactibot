import { describe, expect, it } from "vitest";
import {
  StageSession,
  stageJoin,
  stageLeave,
  stageReport,
} from "./stage-stats";

const M = 60_000;

describe("stageReport", () => {
  it("computes stats across rejoins and open spans", () => {
    const s: StageSession = {
      topic: "Office hours",
      start: 0,
      listeners: new Map(),
    };
    stageJoin(s, "a", "alice", 0);
    stageJoin(s, "b", "bob", 10 * M);
    stageLeave(s, "a", 20 * M);
    stageJoin(s, "a", "alice", 30 * M);
    stageJoin(s, "c", "carol", 15 * M);
    stageLeave(s, "c", 25 * M);
    const report = stageReport(s, 40 * M).join("\n");
    // alice 20+10=30, bob 30, carol 10; peak 3 between 15-20m
    expect(report).toContain(
      "3 listeners · peak 3 at +15m · avg 23m · median 30m · 2 stayed to the end",
    );
    expect(report).toMatch(/alice\s+█{20}·{10}█{10} 30m/);
  });

  it("stays under Discord's limit at 250 concurrent with churn", () => {
    const s: StageSession = {
      topic: "Big one",
      start: 0,
      listeners: new Map(),
    };
    for (let i = 0; i < 400; i++) {
      const join = (i * 7919) % (90 * M);
      stageJoin(s, `${i}`, `listener_with_long_name_${i}`, join);
      if (i % 3) stageLeave(s, `${i}`, join + ((i * 104729) % (60 * M)));
    }
    const msgs = stageReport(s, 120 * M);
    for (const m of msgs) {
      expect(`[STAGE] ${m}`.length).toBeLessThan(2000);
      expect(m).not.toContain("undefined");
    }
  });

  it("handles empty stages", () => {
    const s: StageSession = { topic: "t", start: 0, listeners: new Map() };
    expect(stageReport(s, M)[0]).toContain("No listeners.");
  });
});
