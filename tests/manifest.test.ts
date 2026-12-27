/**
 * `dist/manifest.json` is written by hand and names every method the realm offers. These tests hold
 * it to the classes in `wasm/handlers.ts`, so a method can't be added, renamed or dropped in one alone.
 */
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import * as handlers from "../wasm/handlers";
import { Entity } from "./realm-types";

interface Entry { namespace: string; name: string; onType: string; className: string }

const { entries } = JSON.parse(readFileSync(new URL("../dist/manifest.json", import.meta.url), "utf8")) as { entries: Entry[] };
const classes = Object.entries(handlers).filter(([, value]) => value.prototype instanceof Entity);

/** What a TypeScript `private` method leaves no trace of at run time. */
const PRIVATE = new Set(["constructor", "api", "currentUser"]);

describe("dist/manifest.json", () => {
  it.each(classes)("lists every method of %s, and no other", (name, type) => {
    const own = Object.getOwnPropertyNames(type.prototype).filter((method) => !PRIVATE.has(method));
    const listed = entries.filter((entry) => entry.onType === name).map((entry) => entry.name);
    expect(listed.sort()).toEqual([...own, "neighbors"].sort());
  });

  it("names only exported classes, all in the movie namespace", () => {
    const names = classes.map(([name]) => name);
    for (const entry of entries) {
      expect(names).toContain(entry.onType);
      expect(entry.className).toBe(entry.onType);
      expect(entry.namespace).toBe("movie");
    }
  });
});
