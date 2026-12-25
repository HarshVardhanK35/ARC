import { loadRelease, type LoadOptions, type LoadResult, type Snapshot } from "./loader";

// Holds the live catalog snapshot. A reload builds and validates a complete new snapshot first and swaps only on success,
// so a failed import can never leave a partially updated catalog.
export interface CatalogStore {
  reload(): LoadResult;
  snapshot(): Snapshot;
}

export function createCatalogStore(dir: string, options: LoadOptions = {}): CatalogStore {
  let current: Snapshot | null = null;
  return {
    reload() {
      const result = loadRelease(dir, options);
      if (result.ok && result.snapshot) current = result.snapshot;
      return result;
    },
    snapshot() {
      if (!current) throw new Error("Content catalog is not loaded");
      return current;
    },
  };
}
