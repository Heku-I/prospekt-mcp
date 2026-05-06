import { describe, it, expect } from "vitest";
import { z } from "zod";
import { zodToJsonSchema } from "../../src/util/zod-to-json-schema.js";

describe("zodToJsonSchema", () => {
  it("emits object with required and optional properties", () => {
    const schema = z.object({
      name: z.string(),
      age: z.number().int().optional(),
    });
    const out = zodToJsonSchema(schema);
    expect(out).toEqual({
      type: "object",
      properties: {
        name: { type: "string" },
        age: { type: "integer" },
      },
      required: ["name"],
    });
  });

  it("emits enums and arrays", () => {
    const schema = z.object({
      role: z.enum(["admin", "user"]),
      tags: z.array(z.string()),
    });
    const out = zodToJsonSchema(schema) as Record<string, unknown>;
    const props = out["properties"] as Record<string, unknown>;
    expect(props["role"]).toEqual({ type: "string", enum: ["admin", "user"] });
    expect(props["tags"]).toEqual({ type: "array", items: { type: "string" } });
  });

  it("treats default and nullable as optional", () => {
    const schema = z.object({
      verbose: z.boolean().default(false),
    });
    const out = zodToJsonSchema(schema) as Record<string, unknown>;
    expect(out["required"]).toBeUndefined();
  });

  it("emits draft-2020-12-style numeric exclusive bounds (.positive(), .gt, .lt)", () => {
    // Anthropic API rejects draft-4 boolean exclusive bounds; must be numeric.
    const positive = zodToJsonSchema(z.number().int().positive());
    expect(positive).toEqual({ type: "integer", exclusiveMinimum: 0 });

    const ranged = zodToJsonSchema(z.number().gt(5).lt(10));
    expect(ranged).toEqual({ type: "number", exclusiveMinimum: 5, exclusiveMaximum: 10 });

    const inclusive = zodToJsonSchema(z.number().int().min(0).max(100));
    expect(inclusive).toEqual({ type: "integer", minimum: 0, maximum: 100 });

    // Mixed: nonnegative + positive max
    const mixed = zodToJsonSchema(z.number().int().nonnegative().max(20));
    expect(mixed).toEqual({ type: "integer", minimum: 0, maximum: 20 });
  });
});
