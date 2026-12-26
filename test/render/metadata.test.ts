import { expect, test } from "vitest";
import {
  Column,
  Grid,
  Row,
  type SoneMetadataParagraph,
  Span,
  sone,
  Text,
} from "../../src/index.ts";
import { type Metadata, renderExpanded } from "../fixtures/metadata.ts";

function findByTag(node: Metadata, tag: string): Metadata {
  if (node.props.tag === tag) return node;
  if (!Array.isArray(node.children)) {
    throw new Error(`Tag ${tag} not found`);
  }

  for (const child of node.children) {
    if (typeof child === "string") continue;
    try {
      return findByTag(child as Metadata, tag);
    } catch {
      //
    }
  }

  throw new Error(`Tag ${tag} not found`);
}

test("renderExpanded preserves nested positions, padding, and margins", async () => {
  const { metadata } = await renderExpanded(
    Column(
      Row(
        Column()
          .tag("card")
          .width(40)
          .height(20)
          .padding(4)
          .marginTop(3)
          .marginLeft(7),
      ).padding(10),
    ).padding(6),
  );

  const card = findByTag(metadata, "card");

  expect(card.x).toBe(23);
  expect(card.y).toBe(19);
  expect(card.width).toBe(40);
  expect(card.height).toBe(20);
  expect(card.padding.left).toBe(4);
  expect(card.padding.top).toBe(4);
  expect(card.margin.left).toBe(7);
  expect(card.margin.top).toBe(3);
});

test("renderExpanded keeps the text of text nodes as it was given", async () => {
  const { metadata } = await renderExpanded(
    Text("Hello ", Span("World").weight("bold")),
  );

  expect(metadata.type).toBe("text");
  expect(metadata.text).toEqual([
    "Hello ",
    { children: "World", props: expect.objectContaining({ weight: "bold" }) },
  ]);
});

test("renderExpanded recurses through grid children", async () => {
  const { metadata } = await renderExpanded(
    Grid(Column().tag("tile").height(24)).columns(100),
  );

  expect(metadata.type).toBe("grid");
  const tile = findByTag(metadata, "tile");
  expect(tile.x).toBe(0);
  expect(tile.y).toBe(0);
  expect(tile.height).toBe(24);
});

test("metadata repeats nothing and leaves out what is empty", async () => {
  const pay = () => Span("card").color("red").tag("pay");
  const { metadata } = await sone(
    Column(
      Text("Pay by ", pay()).font("GeistMono").size(20).lineHeight(1),
      Text(pay()).font("GeistMono").size(20).lineHeight(1),
    )
      .tag("root")
      .width(200)
      .padding(8, 4),
  ).canvasWithMetadata();

  const [first, second] = metadata.children ?? [];
  expect(metadata).toEqual({
    type: "column",
    tag: "root",
    box: [0, 0, 200, 56],
    padding: [8, 4, 8, 4],
    props: expect.objectContaining({ width: 200 }),
    children: [first, second],
    // Both spans look the same, so there is one style.
    styles: [{ size: 20, font: ["GeistMono"], color: "red", tag: "pay" }],
  });
  expect(first).toEqual({
    type: "text",
    box: [4, 8, 192, 20],
    props: { size: 20, font: ["GeistMono"], lineHeight: 1 },
    text: ["Pay by ", ["card", 0]],
    paragraphs: [[[[expect.any(Array), 132, 20, expect.any(Number)]], 192, 20]],
  });
  const [[[[segments]]]] = first.paragraphs ?? [];
  expect(segments).toEqual([
    ["Pay by ", 4, expect.any(Number), 84, 26, expect.any(Number)],
    ["card", 88, expect.any(Number), 48, 26, expect.any(Number), 0],
  ]);
  expect(second.text).toEqual([["card", 0]]);
});

test("metadata is the same after a round trip through JSON", async () => {
  const { metadata } = await sone(
    Row(
      Text("A\tB\n", Span('"សួស្តី" \u0001').weight("bold"))
        .tabStops(80)
        .tabLeader("."),
      Text("one two three four five").align("justify").width(60),
      Text("مرحبا").direction("rtl"),
    ).bg("linear-gradient(red, blue)"),
  ).canvasWithMetadata();
  expect(JSON.parse(JSON.stringify(metadata))).toEqual(metadata);
});

test("metadata marks tabs, leaders and direction", async () => {
  const { metadata } = await sone(
    Column(
      Text("A\tB").font("GeistMono").tabStops(80).tabLeader("."),
      Text("A\tB").font("GeistMono").tabStops(80),
      Text("مرحبا").direction("rtl"),
    ),
  ).canvasWithMetadata();
  const [leader, plain, rtl] = (metadata.children ?? []).map(
    ({ paragraphs }): SoneMetadataParagraph => paragraphs?.[0] ?? [[], 0, 0],
  );
  const gap = ([[[segments]]]: SoneMetadataParagraph) => segments[1];
  expect(gap(leader)).toHaveLength(8);
  expect(gap(leader)[0]).toBe("");
  expect(gap(leader)[6]).toBe(-1);
  expect(gap(leader)[7]).toMatch(/^\.+$/);
  expect(gap(plain)).toHaveLength(6);
  expect(gap(plain)[0]).toBe("");
  expect(leader).toHaveLength(3);
  expect(rtl[3]).toBe("rtl");
});

test("justified segments include the space they were given", async () => {
  const { metadata } = await sone(
    Text("one two three four five six")
      .font("GeistMono")
      .size(10)
      .align("justify")
      .width(100),
  ).canvasWithMetadata();
  const [[lines, available]] = metadata.paragraphs ?? [];
  const [segments, width, , , spaces] = lines[0];
  expect(spaces).toBeGreaterThan(0);
  expect(width).toBeLessThan(available);
  const drawn = segments.reduce((sum, [, , , width]) => sum + width, 0);
  expect(drawn).toBeCloseTo(available, 3);
});

test("transforms are given apart from the boxes", async () => {
  const { metadata } = await sone(
    Column(Column().size(20, 10).rotate(90).tag("turned"), Column().size(5)),
  ).canvasWithMetadata();
  const [turned, plain] = metadata.children ?? [];
  expect(turned.box).toEqual([0, 0, 20, 10]);
  const [a, b, c, d, e, f] = turned.transform ?? [0, 0, 0, 0, 0, 0];
  // The top left corner goes to the top right, around the middle at (10, 5).
  expect([a, b, c, d].map((n) => Math.round(n) + 0)).toEqual([0, 1, -1, 0]);
  expect([Math.round(e), Math.round(f)]).toEqual([15, -5]);
  expect(plain).not.toHaveProperty("transform");
});
