import { describe, it, expect, beforeEach } from "vitest";
import { createFindingsStore } from "../../src/domain/findings-store.js";
import type { SalgsoppgaveFindings } from "../../src/domain/types.js";

const sampleFindings: SalgsoppgaveFindings = {
  reviewed_at: "2026-05-06T12:00:00Z", reviewed_by: "agent",
  tilstandsrapport: { has_tg3: false, tg2_count: 1, affected_areas: ["bad"], estimated_remediation_nok: 50000, summary: "minor" },
  fellesgjeld: null, encumbrances: [], energimerke: null,
  special_clauses: [], red_flags: [], notes: null,
};

describe("findings store", () => {
  let store: ReturnType<typeof createFindingsStore>;
  beforeEach(() => { store = createFindingsStore(); });

  it("returns null for unknown id", () => {
    expect(store.get("x:1")).toBeNull();
  });

  it("stores and retrieves findings", () => {
    store.record("x:1", sampleFindings);
    expect(store.get("x:1")).toEqual(sampleFindings);
  });

  it("overwrites existing findings", () => {
    store.record("x:1", sampleFindings);
    store.record("x:1", { ...sampleFindings, notes: "updated" });
    expect(store.get("x:1")?.notes).toBe("updated");
  });

  it("returns all", () => {
    store.record("x:1", sampleFindings);
    store.record("x:2", sampleFindings);
    expect(store.all().length).toBe(2);
  });

  it("record returns recordedAt timestamp", () => {
    const result = store.record("x:1", sampleFindings);
    expect(result.recordedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
