import type { SalgsoppgaveFindings } from "./types.js";

export type FindingsStore = {
  record: (listingId: string, findings: SalgsoppgaveFindings) => { recordedAt: string };
  get: (listingId: string) => SalgsoppgaveFindings | null;
  all: () => { id: string; findings: SalgsoppgaveFindings; recordedAt: string }[];
};

export function createFindingsStore(): FindingsStore {
  const map = new Map<string, { findings: SalgsoppgaveFindings; recordedAt: string }>();
  return {
    record(id, findings) {
      const recordedAt = new Date().toISOString();
      map.set(id, { findings, recordedAt });
      return { recordedAt };
    },
    get(id) {
      return map.get(id)?.findings ?? null;
    },
    all() {
      return [...map.entries()].map(([id, v]) => ({ id, findings: v.findings, recordedAt: v.recordedAt }));
    },
  };
}
