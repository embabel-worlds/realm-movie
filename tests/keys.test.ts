/**
 * The world sets some fields on nodes itself, to say whose they are, and answers no graph read from a
 * realm's functions while any of the realm's types is keyed by one of them, stored types included.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

/** The `- name:` entries of every YAML file in `folder`, with comments dropped. */
function entriesIn(folder: string): { name: string; text: string }[] {
  const root = new URL(`../${folder}/`, import.meta.url);
  return readdirSync(root).filter((file) => /\.ya?ml$/.test(file)).flatMap((file) =>
    readFileSync(new URL(file, root), "utf8").replace(/^\s*#.*\n/gm, "").split(/^- (?=name:)/m).slice(1)
      .map((text) => ({ name: /^name: (\S+)/.exec(text)![1], text })));
}

const reserved = (key: string) => ["userId", "worldId", "workspaceId", "visibleTo"].includes(key) || key.startsWith("__vc");

const types = entriesIn("types").map(({ name, text }) =>
  ({ name, text, keys: [...text.matchAll(/^    (\S+):\n(?:      .*\n)*?      identity: true$/gm)].map(([, key]) => key) }));
const producers = entriesIn("producers").map(({ name, text }) =>
  ({ name, text, keys: [...text.matchAll(/\bidentityField: *["']?([\w$]+)/g)].map(([, key]) => key) }));

describe("the realm's keys", () => {
  it.each(types)("$name has one key, and not a field the world sets", ({ keys }) => {
    expect(keys).toHaveLength(1);
    expect(keys.filter(reserved)).toEqual([]);
  });

  it.each(producers)("$name writes no key the world sets", ({ keys }) => {
    expect(keys.filter(reserved)).toEqual([]);
  });

  it("read every type and producer", () => {
    expect(types).toHaveLength(8);
    expect(producers.filter(({ keys }) => keys.length).map(({ name }) => name)).toContain("movieTasteSummary");
  });
});

describe("the taste summary", () => {
  const summary = types.find(({ name }) => name === "MovieTasteSummary")!;
  const field = (text: string, name: string) => new RegExp(`^ *${name}: (\\w+)`, "m").exec(text)?.[1];

  /** The join `relationship` as [keyField, recordKeyField, producer]. */
  function join(relationship: string) {
    const text = types.flatMap((type) => type.text.split(/^    - (?=anchorLabel:)/m).slice(1))
      .find((each) => field(each, "relationship") === relationship)!;
    return { keyField: field(text, "keyField"), recordKeyField: field(text, "recordKeyField"), producer: field(text, "producer")! };
  }

  it("is written under the key its type declares, so there is one for each user", () => {
    const producer = producers.find(({ name }) => name === join("HAS_MOVIE_TASTE_SUMMARY").producer)!;
    expect(producer.keys).toEqual(summary.keys);
  });

  it.each(["HAS_MOVIE_TASTE_SUMMARY", "SUGGESTS", "SUGGESTS_NEW"])("%s links by the field its producer fills", (relationship) => {
    const { recordKeyField, producer } = join(relationship);
    expect(field(producers.find(({ name }) => name === producer)!.text, "anchorKeyField")).toBe(recordKeyField);
  });

  it.each(["SUGGESTS", "SUGGESTS_NEW"])("%s starts from a field the summary has", (relationship) => {
    expect(summary.text).toContain(`\n    ${join(relationship).keyField}:\n`);
  });
});

describe("The Picture Palace", () => {
  it("saves the streaming country under the key its type declares", () => {
    const app = readFileSync(new URL("../apps/the-picture-palace.html", import.meta.url), "utf8");
    const saved = /createEntry\(\{type:'MovieStreamingPreferences',data:\{\s*(\w+):me\.id/.exec(app)?.[1];
    expect(types.find(({ name }) => name === "MovieStreamingPreferences")!.keys).toEqual([saved]);
  });

  it("runs its queries through the gateway script the server provides", () => {
    const app = readFileSync(new URL("../apps/the-picture-palace.html", import.meta.url), "utf8");
    expect(app).toContain('<script src="/api/v1/apps-runtime/gateway.js"></script>');
    expect(app).not.toContain("/api/v1/tools/");
  });
});
