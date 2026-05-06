import { describe, it, expect } from "vitest";
import { createLogger } from "../../src/infra/logger.js";

describe("createLogger", () => {
  it("emits JSON lines to the provided stream with ts/level/event", () => {
    const writes: string[] = [];
    const stream = { write: (s: string) => writes.push(s) };
    const logger = createLogger({ stream, now: () => new Date("2026-05-04T10:00:00Z") });

    logger.info("startup", { version: "0.1.0" });

    expect(writes).toHaveLength(1);
    const parsed = JSON.parse(writes[0]!.trim());
    expect(parsed).toEqual({
      ts: "2026-05-04T10:00:00.000Z",
      level: "info",
      event: "startup",
      version: "0.1.0",
    });
  });

  it("supports warn and error levels", () => {
    const writes: string[] = [];
    const stream = { write: (s: string) => writes.push(s) };
    const logger = createLogger({ stream });

    logger.warn("slow", { ms: 1234 });
    logger.error("crash", { reason: "boom" });

    expect(writes).toHaveLength(2);
    expect(JSON.parse(writes[0]!.trim()).level).toBe("warn");
    expect(JSON.parse(writes[1]!.trim()).level).toBe("error");
  });
});
