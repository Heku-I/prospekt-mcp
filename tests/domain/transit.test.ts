import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTransitStations, transitTagsForCoords } from "../../src/domain/transit.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(here, "..", "fixtures", "transit-stations-sample.json");

async function loadFixture() {
  return loadTransitStations(JSON.parse(await readFile(fixturePath, "utf8")));
}

describe("transit", () => {
  it("loads valid sample", async () => {
    const t = await loadFixture();
    expect(t.stations).toHaveLength(4);
  });

  it("tags coords near a T-bane station", async () => {
    const t = await loadFixture();
    // ~100m from Frogner T-bane
    const tags = transitTagsForCoords(t, { lat: 59.9264, lng: 10.7053 });
    expect(tags).toContain("near_t-bane");
    expect(tags).toContain("near_transit");
  });

  it("does NOT tag coords beyond 500m from T-bane", async () => {
    const t = await loadFixture();
    // ~2km from any T-bane in fixture
    const tags = transitTagsForCoords(t, { lat: 59.9000, lng: 10.6800 });
    expect(tags).not.toContain("near_t-bane");
  });

  it("tags near_train within 800m of Oslo S", async () => {
    const t = await loadFixture();
    // ~200m from Oslo S
    const tags = transitTagsForCoords(t, { lat: 59.9129, lng: 10.7506 });
    expect(tags).toContain("near_train");
    expect(tags).toContain("near_transit");
  });

  it("returns empty array when coords are null", async () => {
    const t = await loadFixture();
    const tags = transitTagsForCoords(t, null);
    expect(tags).toEqual([]);
  });
});
