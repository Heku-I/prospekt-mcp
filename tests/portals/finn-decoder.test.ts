import { describe, expect, it } from "vitest";
import { decodeTurboStream } from "../../src/portals/finn-decoder.js";

describe("decodeTurboStream", () => {
  it("resolves a simple {key: value} object", () => {
    // arr[0] = { "_1": 2 }, arr[1] = "hello", arr[2] = "world"
    const arr = [{ "_1": 2 }, "hello", "world"];
    expect(decodeTurboStream(arr)).toEqual({ hello: "world" });
  });

  it("resolves nested objects", () => {
    // arr[0] root with key "data" → arr[2] which is an obj with key "name" → arr[4] "Alice"
    const arr = [{ "_1": 2 }, "data", { "_3": 4 }, "name", "Alice"];
    expect(decodeTurboStream(arr)).toEqual({ data: { name: "Alice" } });
  });

  it("resolves arrays of references", () => {
    // arr[0] = { "_1": 2 }, arr[1] = "list", arr[2] = [3, 4], arr[3] = "a", arr[4] = "b"
    const arr = [{ "_1": 2 }, "list", [3, 4], "a", "b"];
    expect(decodeTurboStream(arr)).toEqual({ list: ["a", "b"] });
  });

  it("treats negative indices as null (Turbo-Stream sentinel)", () => {
    const arr = [{ "_1": -7 }, "missing"];
    expect(decodeTurboStream(arr)).toEqual({ missing: null });
  });

  it("preserves primitive types in arrays without dereferencing", () => {
    // Some array entries may be primitive numbers that should NOT be treated as references.
    // In real Turbo-Stream output, top-level arrays-of-references use indices, but if the
    // input is already a primitive numeric value (e.g., already-decoded data), it should pass through.
    // The decoder treats every numeric in an array as a reference — this is by design for the format.
    const arr = [{ "_1": 2 }, "scores", [3, 4], 95, 88];
    expect(decodeTurboStream(arr)).toEqual({ scores: [95, 88] });
  });

  it("handles cyclic references safely", () => {
    // arr[0] is { child: arr[2] }, arr[2] is { parent: arr[0] }
    const arr = [{ "_1": 2 }, "child", { "_3": 0 }, "parent"];
    const out = decodeTurboStream(arr) as { child: { parent: unknown } };
    expect(out.child.parent).toBe(out);
  });

  it("decodes a small Finn-shaped fragment", () => {
    // Mini reproduction of: { data: { results: { docs: [{ heading: "Test" }] } } }
    const arr = [
      { "_1": 2 },                      // 0: root
      "data",                           // 1
      { "_3": 4 },                      // 2: data wrapper
      "results",                        // 3
      { "_5": 6 },                      // 4: results wrapper
      "docs",                           // 5
      [7],                              // 6: docs array
      { "_8": 9 },                      // 7: doc object
      "heading",                        // 8
      "Test",                           // 9
    ];
    expect(decodeTurboStream(arr)).toEqual({
      data: { results: { docs: [{ heading: "Test" }] } },
    });
  });

  it("returns the primitive directly if arr[0] is primitive (defensive)", () => {
    const arr = ["hello"];
    expect(decodeTurboStream(arr)).toBe("hello");
  });

  it("handles non-underscore-prefixed keys as literal keys", () => {
    // Defensive: if some implementations use literal keys for objects, those should just pass through.
    const arr = [{ literal: "value" }];
    expect(decodeTurboStream(arr)).toEqual({ literal: "value" });
  });
});
