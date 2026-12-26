import { expect, test } from "vitest";
import { Column, Span, sone, Text, type TextNode } from "../../src/index.ts";
import type { TextProps } from "../../src/nodes/index.ts";
import { type Metadata, renderWithMetadata } from "../fixtures/metadata.ts";
import { layoutNode, layoutText, measureText } from "../fixtures/paragraph.ts";

function textProps(overrides: Partial<TextProps> = {}): TextProps {
  return {
    size: 20,
    font: ["GeistMono"],
    color: "black",
    lineHeight: 1.2,
    indentSize: 0,
    hangingIndentSize: 0,
    tabStops: [],
    ...overrides,
  };
}

function getTextParagraphs(metadata: Metadata) {
  if (metadata.type !== "text") {
    throw new Error(`Expected text metadata, got ${metadata.type}`);
  }

  const { props } = metadata;
  if (props.blocks == null) {
    throw new Error("Expected compiled paragraph blocks");
  }

  return props.blocks;
}

function getLineTexts(paragraph: {
  lines: Array<{ segments: Array<{ text: string }> }>;
}) {
  return paragraph.lines.map((line) =>
    line.segments.map((segment) => segment.text).join(""),
  );
}

function getLineText(line: { segments: Array<{ text: string }> }) {
  return line.segments.map((segment) => segment.text).join("");
}

function getLastRunRight(line: {
  segments: Array<{ run?: { x: number; width: number } }>;
}) {
  const run = line.segments[line.segments.length - 1]?.run;
  if (run == null) throw new Error("Expected run metadata");
  return run.x + run.width;
}

test("create paragraph without max width", async () => {
  const node = Text(
    "លោកសាស្ត្រាចារ្យ ឈាង រ៉ា រដ្ឋមន្ត្រីក្រសួងសុខាភិបាល បានប្រកាសថា ក្រុមគ្រូពេទ្យកម្ពុជាគឺជាលោកសាស្ត្រាចារ្យ",
    Span("ឈាង រ៉ា រដ្ឋមន្ត្រីក្រសួងសុខាភិបាល បានប្រកាសថា ក្រុមគ្រូពេទ្យកម្ពុជាគឺជា").size(32),
    "លោកសាស្ត្រាចារ្យ ឈាង រ៉ា រដ្ឋមន្ត្រីក្រសួងសុខាភិបាល",
    Span("ឈាង រ៉ា រដ្ឋមន្ត្រីក្រសួងសុខាភិបាល បានប្រកាសថា"),
  )
    .font("NotoSansKhmer")
    .size(14);

  const blocks = await layoutText(node.children, Number.NaN, {});

  const paragraph = blocks[0].paragraph;
  expect(Math.round(paragraph.width) > 0).toBe(true);
  expect(Math.round(paragraph.height) > 0).toBe(true);
});

test("an unconstrained paragraph with simple text", async () => {
  const spans = ["Hello World"];
  const paragraph = (
    await layoutText(
      spans,
      Number.POSITIVE_INFINITY,
      textProps({ size: 14, font: ["sans-serif"] }),
    )
  )[0].paragraph;

  expect(paragraph.lines).toHaveLength(1);
  expect(paragraph.lines[0].segments).toHaveLength(1);
  expect(paragraph.lines[0].segments[0].text).toBe("Hello World");
  expect(paragraph.width).toBeGreaterThan(0);
  expect(paragraph.height).toBeGreaterThan(0);
});

test("an unconstrained paragraph with mixed spans", async () => {
  const spans = ["Hello ", Span("World").size(18).color("red"), "!"];

  const paragraph = (
    await layoutText(
      spans,
      Number.POSITIVE_INFINITY,
      textProps({ size: 14, font: ["NotoSansKhmer"] }),
    )
  )[0].paragraph;

  expect(paragraph.lines).toHaveLength(1);
  expect(paragraph.lines[0].segments).toHaveLength(3);
  expect(paragraph.lines[0].segments[0].text).toBe("Hello ");
  expect(paragraph.lines[0].segments[1].text).toBe("World");
  expect(paragraph.lines[0].segments[2].text).toBe("!");
});

test("an unconstrained paragraph with line height multiplier", async () => {
  const spans = ["Test"];
  const normalParagraph = (
    await layoutText(
      spans,
      Number.POSITIVE_INFINITY,
      textProps({ size: 14, font: ["NotoSansKhmer"], lineHeight: 1.0 }),
    )
  )[0].paragraph;
  const largeParagraph = (
    await layoutText(
      spans,
      Number.POSITIVE_INFINITY,
      textProps({ size: 14, font: ["NotoSansKhmer"], lineHeight: 2.0 }),
    )
  )[0].paragraph;

  expect(largeParagraph.height).toBeGreaterThan(normalParagraph.height);
});

test("an unconstrained paragraph with indentation", async () => {
  const spans = ["Test"];
  const noIndentParagraph = (
    await layoutText(
      spans,
      Number.POSITIVE_INFINITY,
      textProps({ size: 14, font: ["NotoSansKhmer"], indentSize: 0 }),
    )
  )[0].paragraph;
  const indentParagraph = (
    await layoutText(
      spans,
      Number.POSITIVE_INFINITY,
      textProps({ size: 14, font: ["NotoSansKhmer"], indentSize: 20 }),
    )
  )[0].paragraph;

  expect(indentParagraph.width).toBe(noIndentParagraph.width + 20);
});

test("an unconstrained paragraph with offsetY variations", async () => {
  const spans = [
    "Normal",
    Span("Raised").offsetY(-5),
    Span("Lowered").offsetY(5),
  ];

  const paragraph = (
    await layoutText(
      spans,
      Number.POSITIVE_INFINITY,
      textProps({ size: 14, font: ["NotoSansKhmer"] }),
    )
  )[0].paragraph;

  expect(paragraph.lines).toHaveLength(1);
  expect(paragraph.lines[0].segments).toHaveLength(3);
  // Height should account for vertical offsets
  expect(paragraph.height).toBeGreaterThan(14); // Should be larger than base font size due to offsets
});

test("explicit newlines split paragraphs and preserve span styling", async () => {
  const span = Span("Gamma\nDelta").weight("bold").color("red");
  const blocks = await layoutText(["Alpha\nBeta", span], Number.NaN);
  const segments = blocks.map(({ paragraph }) =>
    paragraph.lines.flatMap((line) => line.segments),
  );

  expect(segments.map((list) => list.map(({ text }) => text))).toEqual([
    ["Alpha"],
    ["Beta", "Gamma"],
    ["Delta"],
  ]);
  expect(segments[1][1].props.weight).toBe("bold");
  expect(segments[2][0].props.color).toBe("red");
});

test("an unconstrained paragraph trims trailing whitespace from the last segment", async () => {
  const baseProps = textProps();
  const paragraph = (
    await layoutText(
      ["Alpha   ", "Beta   "],
      Number.POSITIVE_INFINITY,
      baseProps,
    )
  )[0].paragraph;

  expect(paragraph.lines).toHaveLength(1);
  expect(getLineText(paragraph.lines[0])).toBe("Alpha   Beta");

  const expectedWidth =
    (await measureText("Alpha   ", baseProps)).width +
    (await measureText("Beta", baseProps)).width;
  expect(paragraph.width).toBeCloseTo(expectedWidth, 3);
});

test("text with constrained width", async () => {
  const node = Text(
    "This is a longer text that should wrap when constrained to a small width",
  );

  // Test with constrained width
  const constrainedBlocks = await layoutText(
    node.children,
    100, // Small width to force wrapping
    {},
  );

  const constrainedParagraph = constrainedBlocks[0].paragraph;

  // Should have multiple lines due to wrapping
  expect(constrainedParagraph.lines.length).toBeGreaterThan(1);
  expect(constrainedParagraph.width).toBeLessThanOrEqual(100);
});

test("text drops leading wrap whitespace on the next line", async () => {
  const node = Text("Alpha Beta").font("GeistMono").size(20);

  const paragraph = (await layoutText(node.children, 71, node.props))[0]
    .paragraph;

  expect(getLineTexts(paragraph)).toEqual(["Alpha", "Beta"]);
  expect(paragraph.lines[0].width).toBeCloseTo(
    (await measureText("Alpha", node.props)).width,
    3,
  );
  expect(paragraph.lines[1].width).toBeCloseTo(
    (await measureText("Beta", node.props)).width,
    3,
  );
});

test("text trims wrap whitespace from remaining text", async () => {
  const node = Text("Alpha $Beta").font("GeistMono").size(20);

  const paragraph = (await layoutText(node.children, 71, node.props))[0]
    .paragraph;

  expect(getLineTexts(paragraph)).toEqual(["Alpha", "$Beta"]);
  expect(getLineText(paragraph.lines[1])).toBe("$Beta");
});

test("text trims wrap whitespace at span boundaries", async () => {
  const node = Text("Alpha", Span(" $Beta").color("red"))
    .font("GeistMono")
    .size(20);

  const paragraph = (await layoutText(node.children, 71, node.props))[0]
    .paragraph;

  expect(getLineTexts(paragraph)).toEqual(["Alpha", "$Beta"]);
  expect(getLineText(paragraph.lines[1])).toBe("$Beta");
});

test("text wraps long unspaced runs at tight widths across scripts", async () => {
  const cases = [
    {
      font: ["GeistMono"],
      size: 20,
      text: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      width: 30,
    },
    {
      font: ["sans-serif"],
      size: 18,
      text: "ກກກກກກກກກກກກກກກກກກກກກກກກ",
      width: 30,
    },
    {
      font: ["NotoSansKhmer"],
      size: 18,
      text: "កកកកកកកកកកកកកកកកកកកកកកកកកកកកកក",
      width: 30,
    },
  ];

  for (const { font, size, text, width } of cases) {
    const paragraph = (
      await layoutText(
        [text],
        width,
        textProps({
          font,
          size,
          lineBreak: "greedy",
        }),
      )
    )[0].paragraph;

    expect(paragraph.lines.length).toBeGreaterThan(1);
    expect(getLineTexts(paragraph).join("")).toBe(text);
    expect(paragraph.lines.every((line) => line.width <= width)).toBe(true);
    expect(getLineTexts(paragraph).every((line) => line.length > 0)).toBe(true);
  }
});

test("text falls back from Knuth-Plass to tight wrapping for long unspaced text", async () => {
  const text = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const width = 30;
  const greedy = (
    await layoutText(
      [text],
      width,
      textProps({
        font: ["GeistMono"],
        size: 20,
        lineBreak: "greedy",
      }),
    )
  )[0].paragraph;
  const knuthPlass = (
    await layoutText(
      [text],
      width,
      textProps({
        font: ["GeistMono"],
        size: 20,
        lineBreak: "knuth-plass",
      }),
    )
  )[0].paragraph;

  expect(getLineTexts(knuthPlass)).toEqual(getLineTexts(greedy));
  expect(knuthPlass.lines.every((line) => line.width <= width)).toBe(true);
});

test("text keeps word-joined spans intact when wrapping", async () => {
  const cases = [
    {
      text: "Alpha\u2060 Beta Gamma",
      firstLine: "Alpha\u2060 Beta",
    },
    {
      text: "Alpha \u2060Beta Gamma",
      firstLine: "Alpha \u2060Beta",
    },
    {
      text: "Alpha \u2060 Beta Gamma",
      firstLine: "Alpha \u2060 Beta",
    },
  ];

  for (const lineBreak of [undefined, "greedy", "knuth-plass"] as const) {
    for (const { text, firstLine } of cases) {
      const props = textProps({
        font: ["GeistMono"],
        lineBreak,
        size: 20,
      });
      const maxWidth = (await measureText(firstLine, props)).width + 1;
      const paragraph = (await layoutText([text], maxWidth, props))[0]
        .paragraph;

      expect(getLineTexts(paragraph)).toEqual([firstLine, "Gamma"]);
    }
  }
});

test("text keeps non-breaking spaces intact when wrapping", async () => {
  const cases = [
    {
      text: "Alpha\u00a0Beta Gamma",
      firstLine: "Alpha\u00a0Beta",
    },
    {
      text: "Alpha\u00a0 Beta Gamma",
      firstLine: "Alpha\u00a0 Beta",
    },
    {
      text: "Alpha \u00a0Beta Gamma",
      firstLine: "Alpha \u00a0Beta",
    },
    {
      text: "Alpha \u00a0 Beta Gamma",
      firstLine: "Alpha \u00a0 Beta",
    },
  ];

  for (const lineBreak of [undefined, "greedy", "knuth-plass"] as const) {
    for (const { text, firstLine } of cases) {
      const props = textProps({
        font: ["GeistMono"],
        lineBreak,
        size: 20,
      });
      const maxWidth = (await measureText(firstLine, props)).width + 1;
      const paragraph = (await layoutText([text], maxWidth, props))[0]
        .paragraph;

      expect(getLineTexts(paragraph)).toEqual([firstLine, "Gamma"]);
    }
  }
});

test("text honors nowrap under constrained width", async () => {
  const blocks = await layoutText(
    ["AAAA AAAA AAAA AAAA"],
    80,
    textProps({ nowrap: true }),
  );

  expect(blocks).toHaveLength(1);
  expect(blocks[0].paragraph.lines).toHaveLength(1);
  expect(blocks[0].paragraph.width).toBeGreaterThan(80);
});

test("text adds ellipsis for nowrap overflow", async () => {
  const props = textProps({
    nowrap: true,
    textOverflow: "ellipsis",
    font: ["GeistMono"],
  });
  const paragraph = (await layoutText(["AAAA AAAA AAAA AAAA"], 80, props))[0]
    .paragraph;

  expect(paragraph.lines).toHaveLength(1);
  expect(getLineText(paragraph.lines[0])).toContain("…");
  expect(paragraph.width).toBeLessThanOrEqual(80);
});

test("text clamps wrapped text to maxLines with ellipsis", async () => {
  const props = textProps({
    font: ["GeistMono"],
    size: 20,
    maxLines: 2,
    textOverflow: "ellipsis",
  });
  const paragraph = (
    await layoutText(
      ["Alpha Beta Gamma Delta Epsilon Zeta Eta Theta"],
      120,
      props,
    )
  )[0].paragraph;

  expect(paragraph.lines).toHaveLength(2);
  expect(getLineText(paragraph.lines[1]).endsWith("…")).toBe(true);
  expect(paragraph.width).toBeLessThanOrEqual(120);
});

test("text does not add ellipsis when content fits", async () => {
  const paragraph = (
    await layoutText(
      ["Hello"],
      200,
      textProps({
        font: ["GeistMono"],
        nowrap: true,
        textOverflow: "ellipsis",
      }),
    )
  )[0].paragraph;

  expect(getLineText(paragraph.lines[0])).toBe("Hello");
});

test("maxLines(1) matches nowrap ellipsis behavior", async () => {
  const text = "AAAA AAAA AAAA AAAA";
  const nowrap = (
    await layoutText(
      [text],
      80,
      textProps({
        font: ["GeistMono"],
        nowrap: true,
        textOverflow: "ellipsis",
      }),
    )
  )[0].paragraph;
  const clamped = (
    await layoutText(
      [text],
      80,
      textProps({
        font: ["GeistMono"],
        maxLines: 1,
        textOverflow: "ellipsis",
      }),
    )
  )[0].paragraph;

  expect(getLineTexts(clamped)).toEqual(getLineTexts(nowrap));
});

test("text preserves tail span styling on ellipsis", async () => {
  const paragraph = (
    await layoutText(
      ["Alpha ", Span("Beta Gamma Delta").color("red")],
      120,
      textProps({
        font: ["GeistMono"],
        size: 20,
        maxLines: 1,
        textOverflow: "ellipsis",
      }),
    )
  )[0].paragraph;
  const tail =
    paragraph.lines[0].segments[paragraph.lines[0].segments.length - 1];

  expect(tail.text.endsWith("…")).toBe(true);
  expect(tail.props.color).toBe("red");
});

test("text trims whitespace before inserting ellipsis", async () => {
  const paragraph = (
    await layoutText(
      ["Alpha Beta     Gamma Delta"],
      120,
      textProps({
        font: ["GeistMono"],
        size: 20,
        maxLines: 1,
        textOverflow: "ellipsis",
      }),
    )
  )[0].paragraph;

  expect(getLineText(paragraph.lines[0])).not.toContain(" …");
  expect(getLineText(paragraph.lines[0]).endsWith("…")).toBe(true);
});

test("a paragraph centers a single line within the layout width", async () => {
  const width = 200;
  const blocks = await layoutNode(
    Text("Alpha").font("GeistMono").size(20).align("center"),
    width,
  );

  const run = blocks[0].paragraph.lines[0].segments[0].run;
  expect(run).toBeDefined();
  expect(run!.x).toBeCloseTo((width - run!.width) / 2, 3);
});

test("a paragraph right-aligns a single line within the layout width", async () => {
  const width = 200;
  const blocks = await layoutNode(
    Text("Alpha").font("GeistMono").size(20).align("right"),
    width,
  );

  const run = blocks[0].paragraph.lines[0].segments[0].run;
  expect(run).toBeDefined();
  expect(run!.x).toBeCloseTo(width - run!.width, 3);
});

test("a paragraph justifies wrapped non-final lines but leaves the final line ragged", async () => {
  const width = 150;
  const blocks = await layoutNode(
    Text("Alpha Beta Gamma Delta").font("GeistMono").size(20).align("justify"),
    width,
  );

  const lines = blocks[0].paragraph.lines;
  expect(getLineTexts(blocks[0].paragraph)).toEqual([
    "Alpha Beta",
    "Gamma Delta",
  ]);
  expect(getLastRunRight(lines[0])).toBeCloseTo(width, 3);
  expect(getLastRunRight(lines[1])).toBeCloseTo(lines[1].width, 3);
  expect(getLastRunRight(lines[1])).toBeLessThan(width);
});

test("a paragraph applies indent to the first line and hanging indent to wrapped lines", async () => {
  const width = 100;
  const blocks = await layoutNode(
    Text("Alpha Beta Gamma")
      .font("GeistMono")
      .size(20)
      .indent(12)
      .hangingIndent(28),
    width,
  );

  const lines = blocks[0].paragraph.lines;
  expect(getLineTexts(blocks[0].paragraph)).toEqual(["Alpha", "Beta", "Gamma"]);
  expect(lines[0].segments[0].run?.x).toBeCloseTo(12, 3);
  expect(lines[1].segments[0].run?.x).toBeCloseTo(28, 3);
  expect(lines[2].segments[0].run?.x).toBeCloseTo(28, 3);
});

test("a paragraph stacks explicit newline paragraphs vertically", async () => {
  const width = 200;
  const blocks = await layoutNode(
    Text("Alpha\nBeta").font("GeistMono").size(20),
    width,
  );

  expect(blocks).toHaveLength(2);

  const firstRun = blocks[0].paragraph.lines[0].segments[0].run;
  const secondRun = blocks[1].paragraph.lines[0].segments[0].run;

  expect(firstRun).toBeDefined();
  expect(secondRun).toBeDefined();
  expect(secondRun!.y).toBeGreaterThan(firstRun!.y);
  expect(secondRun!.y - firstRun!.y).toBeCloseTo(blocks[0].paragraph.height, 3);
});

test("nowrap + autofit shrinks font to fit within width", async () => {
  const containerWidth = 120;
  const { metadata } = await renderWithMetadata(
    Text("AAAA AAAA AAAA AAAA")
      .font("GeistMono")
      .size(20)
      .width(containerWidth)
      .nowrap()
      .autofit(),
  );

  const blocks = getTextParagraphs(metadata as Metadata);
  const paragraph = blocks[0].paragraph;
  const resolvedSize = (metadata as Metadata).props as TextProps;

  expect(paragraph.lines).toHaveLength(1);
  expect(paragraph.width).toBeLessThanOrEqual(containerWidth);
  expect(resolvedSize.size).toBeLessThan(20);
});

test("nowrap + autofit grows font to fill a wide container", async () => {
  const containerWidth = 800;
  const { metadata } = await renderWithMetadata(
    Text("Hello")
      .font("GeistMono")
      .size(20)
      .width(containerWidth)
      .nowrap()
      .autofit(),
  );

  const blocks = getTextParagraphs(metadata as Metadata);
  const paragraph = blocks[0].paragraph;
  const resolvedSize = (metadata as Metadata).props as TextProps;

  expect(paragraph.lines).toHaveLength(1);
  expect(paragraph.width).toBeLessThanOrEqual(containerWidth);
  expect(resolvedSize.size).toBeGreaterThan(20);
});

test("nowrap + autofit always produces a single line", async () => {
  const containerWidth = 300;
  const { metadata } = await renderWithMetadata(
    Text("The quick brown fox jumps over the lazy dog")
      .font("GeistMono")
      .size(20)
      .width(containerWidth)
      .nowrap()
      .autofit(),
  );

  const blocks = getTextParagraphs(metadata as Metadata);
  expect(blocks[0].paragraph.lines).toHaveLength(1);
  expect(blocks[0].paragraph.width).toBeLessThanOrEqual(containerWidth);
});

test("text defaults to greedy line breaking", async () => {
  const text =
    "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor";

  const implicitGreedy = (
    await layoutText([text], 300, textProps({ size: 20 }))
  )[0].paragraph;
  const explicitGreedy = (
    await layoutText([text], 300, textProps({ size: 20, lineBreak: "greedy" }))
  )[0].paragraph;

  expect(getLineTexts(implicitGreedy)).toEqual(getLineTexts(explicitGreedy));
});

test("text supports Knuth-Plass line breaking", async () => {
  const text =
    "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor";

  const greedy = (
    await layoutText([text], 300, textProps({ size: 20, lineBreak: "greedy" }))
  )[0].paragraph;
  const knuthPlass = (
    await layoutText(
      [text],
      300,
      textProps({ size: 20, lineBreak: "knuth-plass" }),
    )
  )[0].paragraph;

  expect(getLineTexts(greedy)).toEqual([
    "lorem ipsum dolor sit",
    "amet consectetur",
    "adipiscing elit sed do",
    "eiusmod tempor",
  ]);
  expect(getLineTexts(knuthPlass)).toEqual([
    "lorem ipsum dolor",
    "sit amet consectetur",
    "adipiscing elit sed do",
    "eiusmod tempor",
  ]);
});

test("text with Knuth-Plass preserves styled spans across lines", async () => {
  const paragraph = (
    await layoutText(
      [
        "lorem ",
        // Size and font are set explicitly because createParagraph is called
        // directly here, bypassing compile(), which is what normally cascades a
        // Text node's props onto its spans.
        Span("ipsum dolor ")
          .color("red")
          .size(18)
          .font("GeistMono"),
        "sit amet consectetur adipiscing",
      ],
      220,
      textProps({ lineBreak: "knuth-plass", size: 18 }),
    )
  )[0].paragraph;

  expect(getLineTexts(paragraph)).toEqual([
    "lorem ipsum dolor",
    "sit amet consectetur",
    "adipiscing",
  ]);
  expect(paragraph.lines[0].segments[1].text).toBe("ipsum dolor");
  expect(paragraph.lines[0].segments[1].props.color).toBe("red");
});

test("text expands tab stops into synthetic segments", async () => {
  const baseProps = textProps({ tabStops: [140, 260] });
  const blocks = await layoutText(
    ["Label\tValue\tTail"],
    Number.POSITIVE_INFINITY,
    baseProps,
  );

  const segments = blocks[0].paragraph.lines[0].segments;
  const labelWidth = (await measureText("Label", baseProps)).width;
  const valueWidth = (await measureText("Value", baseProps)).width;

  expect(segments).toHaveLength(5);
  expect(segments[1].isTab).toBe(true);
  expect(segments[3].isTab).toBe(true);
  expect(segments[1].width).toBeCloseTo(140 - labelWidth, 3);
  expect(segments[3].width).toBeCloseTo(260 - 140 - valueWidth, 3);
});

test("text with Knuth-Plass falls back to greedy for tab stops", async () => {
  const greedy = (
    await layoutText(
      ["Label\tValue\tTail"],
      Number.POSITIVE_INFINITY,
      textProps({ lineBreak: "greedy", tabStops: [140, 260] }),
    )
  )[0].paragraph;
  const knuthPlass = (
    await layoutText(
      ["Label\tValue\tTail"],
      Number.POSITIVE_INFINITY,
      textProps({ lineBreak: "knuth-plass", tabStops: [140, 260] }),
    )
  )[0].paragraph;

  expect(getLineTexts(knuthPlass)).toEqual(getLineTexts(greedy));
  expect(
    knuthPlass.lines
      .flatMap((line) => line.segments)
      .some((segment) => segment.isTab),
  ).toBe(true);
});

test("renderWithMetadata distributes justify spacing on non-final lines only", async () => {
  const { metadata } = await renderWithMetadata(
    Text("aaaa aaaa aaaa aaaa aaaa")
      .font("GeistMono")
      .size(20)
      .width(120)
      .align("justify"),
  );

  const paragraph = getTextParagraphs(metadata as Metadata)[0].paragraph;
  const firstLine = paragraph.lines[0];
  const lastLine = paragraph.lines[paragraph.lines.length - 1];

  const firstRunWidth = firstLine.segments.reduce(
    (width, segment) => width + (segment.run?.width ?? 0),
    0,
  );
  const lastRunWidth = lastLine.segments.reduce(
    (width, segment) => width + (segment.run?.width ?? 0),
    0,
  );

  expect(paragraph.lines.length).toBeGreaterThan(1);
  expect(firstLine.spacesCount).toBeGreaterThan(0);
  expect(firstRunWidth).toBeGreaterThan(firstLine.width);
  expect(firstRunWidth).toBeCloseTo(paragraph.width, 3);
  expect(lastRunWidth).toBeCloseTo(lastLine.width, 3);
});

test("renderWithMetadata keeps truncated final line out of justify expansion", async () => {
  const { metadata } = await renderWithMetadata(
    Text("Alpha Beta Gamma Delta Epsilon Zeta Eta Theta")
      .font("GeistMono")
      .size(20)
      .width(120)
      .align("justify")
      .maxLines(2)
      .textOverflow("ellipsis"),
  );

  const paragraph = getTextParagraphs(metadata as Metadata)[0].paragraph;
  const lastLine = paragraph.lines[paragraph.lines.length - 1];
  const lastRunWidth = lastLine.segments.reduce(
    (width, segment) => width + (segment.run?.width ?? 0),
    0,
  );

  expect(paragraph.lines).toHaveLength(2);
  expect(getLineText(lastLine).endsWith("…")).toBe(true);
  expect(lastRunWidth).toBeCloseTo(lastLine.width, 3);
});

test("renderWithMetadata applies first-line and hanging indents to text runs", async () => {
  const { metadata } = await renderWithMetadata(
    Text("aaaa aaaa aaaa aaaa aaaa")
      .font("GeistMono")
      .size(20)
      .maxWidth(120)
      .indent(18)
      .hangingIndent(36),
  );

  const paragraph = getTextParagraphs(metadata as Metadata)[0].paragraph;

  expect(paragraph.lines.length).toBeGreaterThan(1);
  expect(paragraph.lines[0].segments[0].run?.x).toBe(18);
  expect(paragraph.lines[1].segments[0].run?.x).toBe(36);
});

test("renderWithMetadata swaps text footprint for 270 degree orientation", async () => {
  const { metadata: horizontal } = await renderWithMetadata(
    Text("rotate me").font("GeistMono").size(20),
  );
  const { metadata: rotated } = await renderWithMetadata(
    Text("rotate me").font("GeistMono").size(20).orientation(270),
  );

  expect((rotated as Metadata).width).toBeCloseTo(
    (horizontal as Metadata).height,
    3,
  );
  expect((rotated as Metadata).height).toBeCloseTo(
    (horizontal as Metadata).width,
    3,
  );
});

test("text with different measure modes", async () => {
  const node = Text("Short text");

  // Test different width constraints
  const undefinedBlocks = await layoutText(
    node.children,
    Number.POSITIVE_INFINITY,
    {},
  );

  const constrainedBlocks = await layoutText(node.children, 200, {});

  const undefinedMode = undefinedBlocks[0].paragraph;
  const constrainedMode = constrainedBlocks[0].paragraph;

  expect(undefinedMode.lines).toHaveLength(1); // No wrapping
  expect(constrainedMode.width).toBeLessThanOrEqual(200); // At most the specified width
});

test("text expands tab stops into explicit spacing", async () => {
  const withTabs = Text("Name\tAmount").font("monospace").tabStops(120);
  const withoutTabs = Text("Name Amount").font("monospace");

  const withTabsParagraph = (
    await layoutText(
      withTabs.children,
      Number.POSITIVE_INFINITY,
      withTabs.props,
    )
  )[0].paragraph;

  const withoutTabsParagraph = (
    await layoutText(
      withoutTabs.children,
      Number.POSITIVE_INFINITY,
      withoutTabs.props,
    )
  )[0].paragraph;

  expect(withTabsParagraph.width).toBeGreaterThan(withoutTabsParagraph.width);
  expect(
    withTabsParagraph.lines[0].segments.some((segment) => segment.isTab),
  ).toBe(true);
});

test("autofit fills the width of text that is turned", async () => {
  const node = Text("aaa bbb ccc ddd")
    .font("GeistMono")
    .size(10)
    .lineHeight(1)
    .orientation(90)
    .autofit()
    .size(10);
  const root = Column(node.width(60).height(100)).alignItems("flex-start");
  const { metadata } = await sone(root).canvasWithMetadata();
  const text = metadata.children?.[0];
  expect(text?.box).toEqual([0, 0, 60, 100]);
  // Two lines of seven letters, or three with fewer: as large as fits in both.
  const lines = text?.paragraphs?.[0][0] ?? [];
  const all = lines.reduce((sum, [, , height]) => sum + height, 0);
  expect(all).toBeGreaterThan(45);
  expect(all).toBeLessThanOrEqual(60);
  for (const [, width] of lines) expect(width).toBeLessThanOrEqual(100);
});

test("text orientation swaps the layout footprint at 90 degrees", async () => {
  const normal = await renderWithMetadata(Text("Rotate me").size(24));
  const rotated = await renderWithMetadata(
    Text("Rotate me").size(24).orientation(90),
  );

  expect(Math.round((rotated.metadata as Metadata).width)).toBe(
    Math.round((normal.metadata as Metadata).height),
  );
  expect(Math.round((rotated.metadata as Metadata).height)).toBe(
    Math.round((normal.metadata as Metadata).width),
  );
});

test("justified text distributes extra width across every space", async () => {
  const { metadata } = await renderWithMetadata(
    Text("Alpha  Beta   Gamma Delta").size(20).align("justify").width(140),
  );

  const blocks = getTextParagraphs(metadata as Metadata);
  const line = blocks[0].paragraph.lines[0];
  const runWidth = line.segments.reduce(
    (sum: number, segment) => sum + (segment.run?.width ?? 0),
    0,
  );

  expect(blocks[0].paragraph.lines.length).toBeGreaterThan(1);
  expect(line.spacesCount).toBeGreaterThan(0);
  expect(Math.round(runWidth)).toBe(Math.round(blocks[0].paragraph.width));
});

test("justified wrapped lines trim trailing whitespace before layout", async () => {
  const { metadata } = await renderWithMetadata(
    Text("Alpha Beta Gamma Delta").size(20).align("justify").width(120),
  );

  const firstLine = getTextParagraphs(metadata as Metadata)[0].paragraph
    .lines[0];
  const tail = firstLine.segments[firstLine.segments.length - 1];

  expect(firstLine.segments.length).toBeGreaterThan(0);
  expect(tail.text.endsWith(" ")).toBe(false);
});

test("renderWithMetadata keeps Knuth-Plass output in compiled text props", async () => {
  const text =
    "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor";
  const { metadata } = await renderWithMetadata(
    Text(text).font("GeistMono").size(20).width(300).lineBreak("knuth-plass"),
  );

  const paragraph = getTextParagraphs(metadata as Metadata)[0].paragraph;
  expect(((metadata as Metadata).props as TextProps).lineBreak).toBe(
    "knuth-plass",
  );
  expect(getLineTexts(paragraph)).toEqual([
    "lorem ipsum dolor",
    "sit amet consectetur",
    "adipiscing elit sed do",
    "eiusmod tempor",
  ]);
});

test("text truncates Khmer text with ellipsis", async () => {
  const text =
    "ក្រសួងការពារជាតិកម្ពុជា បានគូសបញ្ជាក់ថា ការប្រើប្រាស់សព្វាវុធធុនធ្ងន់គ្រប់ប្រភេទ និងការដាក់ពង្រាយទាហានយ៉ាងច្រើនលើសលុប";
  const paragraph = (
    await layoutText(
      [text],
      150,
      textProps({
        font: ["NotoSansKhmer"],
        size: 18,
        maxLines: 2,
        textOverflow: "ellipsis",
      }),
    )
  )[0].paragraph;
  const lastLineText = getLineText(paragraph.lines[paragraph.lines.length - 1]);

  expect(paragraph.lines).toHaveLength(2);
  expect(lastLineText.endsWith("…")).toBe(true);
  expect(lastLineText.includes(" …")).toBe(false);
  expect(paragraph.width).toBeLessThanOrEqual(150);
});

test("text wraps Khmer text at word boundaries", async () => {
  const paragraph = (
    await layoutText(
      ["ក្រសួងការពារជាតិ កម្ពុជា ប្រកាសព័ត៌មានថ្មី"],
      120,
      textProps({
        font: ["NotoSansKhmer"],
        size: 18,
        lineHeight: 1.3,
      }),
    )
  )[0].paragraph;

  expect(getLineTexts(paragraph)).toEqual([
    "ក្រសួងការពារជាតិ",
    "កម្ពុជា ប្រកាស",
    "ព័ត៌មានថ្មី",
  ]);
});

test("text keeps Khmer punctuation attached when wrapping", async () => {
  const paragraph = (
    await layoutText(
      ["ក្រសួងការពារជាតិ កម្ពុជា ប្រកាសព័ត៌មានថ្មី។ សូមប្រុងប្រយ័ត្ន"],
      120,
      textProps({
        font: ["NotoSansKhmer"],
        size: 18,
        lineHeight: 1.3,
      }),
    )
  )[0].paragraph;

  expect(getLineTexts(paragraph)).toEqual([
    "ក្រសួងការពារជាតិ",
    "កម្ពុជា ប្រកាស",
    "ព័ត៌មានថ្មី។ សូម",
    "ប្រុងប្រយ័ត្ន",
  ]);
  expect(getLineTexts(paragraph).some((line) => line.startsWith("។"))).toBe(
    false,
  );
});

test("text keeps Khmer currency, percent, and reduplication markers attached", async () => {
  const cases = [
    {
      text: "តម្លៃសំបុត្រ $៥០ ក្នុងម្នាក់",
      width: 95,
      lines: ["តម្លៃសំបុត្រ", "$៥០ ក្នុងម្នាក់"],
    },
    {
      text: "បញ្ចុះតម្លៃ ១០០% សម្រាប់សិស្ស",
      width: 110,
      lines: ["បញ្ចុះតម្លៃ", "១០០% សម្រាប់", "សិស្ស"],
    },
    {
      text: "ឧទាហរណ៍ រៗ បន្ថែម",
      width: 90,
      lines: ["ឧទាហរណ៍", "រៗ បន្ថែម"],
    },
  ];

  for (const { text, width, lines } of cases) {
    const paragraph = (
      await layoutText(
        [text],
        width,
        textProps({
          font: ["NotoSansKhmer"],
          size: 18,
          lineHeight: 1.3,
        }),
      )
    )[0].paragraph;

    expect(getLineTexts(paragraph)).toEqual(lines);
    expect(getLineTexts(paragraph).some((line) => line.startsWith(" "))).toBe(
      false,
    );
  }
});

test("a paragraph centers wrapped Khmer lines within the layout width", async () => {
  const width = 180;
  const blocks = await layoutNode(
    Text("ក្រសួងការពារជាតិ កម្ពុជា ប្រកាសព័ត៌មានថ្មី")
      .font("NotoSansKhmer")
      .size(18)
      .align("center"),
    width,
  );

  for (const line of blocks[0].paragraph.lines) {
    const run = line.segments[0].run;
    expect(run).toBeDefined();
    expect(run!.x).toBeCloseTo((width - line.width) / 2, 3);
  }
});

test("a paragraph justifies wrapped Khmer lines but keeps the final line ragged", async () => {
  const width = 180;
  const blocks = await layoutNode(
    Text("ក្រសួងការពារជាតិ កម្ពុជា ប្រកាសព័ត៌មានថ្មី")
      .font("NotoSansKhmer")
      .size(18)
      .align("justify"),
    width,
  );

  const lines = blocks[0].paragraph.lines;
  expect(getLineTexts(blocks[0].paragraph)).toEqual([
    "ក្រសួងការពារជាតិ កម្ពុជា",
    "ប្រកាសព័ត៌មានថ្មី",
  ]);
  expect(lines[0].spacesCount).toBeGreaterThan(0);
  expect(getLastRunRight(lines[0])).toBeCloseTo(width, 3);
  expect(getLastRunRight(lines[1])).toBeCloseTo(lines[1].width, 3);
  expect(getLastRunRight(lines[1])).toBeLessThan(width);
});

test("text truncates Thai text with ellipsis", async () => {
  const text =
    "กระทรวงสาธารณสุขประกาศมาตรการใหม่เพื่อดูแลประชาชนและเพิ่มความปลอดภัยในการเดินทางช่วงเทศกาล";
  const paragraph = (
    await layoutText(
      [text],
      150,
      textProps({
        font: ["sans-serif"],
        size: 18,
        maxLines: 2,
        textOverflow: "ellipsis",
      }),
    )
  )[0].paragraph;
  const lastLineText = getLineText(paragraph.lines[paragraph.lines.length - 1]);

  expect(paragraph.lines).toHaveLength(2);
  expect(lastLineText.endsWith("…")).toBe(true);
  expect(paragraph.width).toBeLessThanOrEqual(150);
});

test("tab leader segment stores pre-computed leader string", async () => {
  const baseProps = textProps({ tabStops: [200], tabLeader: "." });
  const blocks = await layoutText(
    ["Title\tPage"],
    Number.POSITIVE_INFINITY,
    baseProps,
  );

  const segments = blocks[0].paragraph.lines[0].segments;
  // [Title, <tab>, Page]
  const tabSeg = segments[1];
  expect(tabSeg.isTab).toBe(true);
  expect(typeof tabSeg.tabLeader).toBe("string");
  expect(tabSeg.tabLeader!.length).toBeGreaterThan(0);
  // every character in the leader must be the dot character
  expect([...tabSeg.tabLeader!].every((c) => c === ".")).toBe(true);
});

test("tab leader string fits within tab width", async () => {
  const baseProps = textProps({ tabStops: [200], tabLeader: "." });
  const blocks = await layoutText(
    ["Title\tPage"],
    Number.POSITIVE_INFINITY,
    baseProps,
  );

  const tabSeg = blocks[0].paragraph.lines[0].segments[1];
  const dotWidth = (await measureText(".", baseProps)).width;
  const leaderWidth = dotWidth * tabSeg.tabLeader!.length;
  expect(leaderWidth).toBeLessThanOrEqual(tabSeg.width + 0.01);
});

test("tab segment has no leader when tabLeader is not set", async () => {
  const baseProps = textProps({ tabStops: [200] });
  const blocks = await layoutText(
    ["Title\tPage"],
    Number.POSITIVE_INFINITY,
    baseProps,
  );

  const tabSeg = blocks[0].paragraph.lines[0].segments[1];
  expect(tabSeg.isTab).toBe(true);
  expect(tabSeg.tabLeader).toBeUndefined();
});

test("tab leader works with dash character", async () => {
  const baseProps = textProps({ tabStops: [200], tabLeader: "-" });
  const blocks = await layoutText(
    ["Label\tValue"],
    Number.POSITIVE_INFINITY,
    baseProps,
  );

  const tabSeg = blocks[0].paragraph.lines[0].segments[1];
  expect(tabSeg.isTab).toBe(true);
  expect([...tabSeg.tabLeader!].every((c) => c === "-")).toBe(true);
});

test("multiple tab stops each get their own leader", async () => {
  const baseProps = textProps({ tabStops: [150, 300], tabLeader: "." });
  const blocks = await layoutText(
    ["A\tB\tC"],
    Number.POSITIVE_INFINITY,
    baseProps,
  );

  const segments = blocks[0].paragraph.lines[0].segments;
  // [A, <tab1>, B, <tab2>, C]
  expect(segments[1].isTab).toBe(true);
  expect(segments[3].isTab).toBe(true);
  expect(typeof segments[1].tabLeader).toBe("string");
  expect(typeof segments[3].tabLeader).toBe("string");
});

// ─── textWrap: "balance" ────────────────────────────────────────────────────

test("textWrap balance produces same line count as default", async () => {
  const text =
    "The quick brown fox jumps over the lazy dog near the river bank";

  const maxWidth = 300;
  const defaultParagraph = (
    await layoutText([text], maxWidth, textProps({ size: 20 }))
  )[0].paragraph;

  const balanced = (
    await layoutText(
      [text],
      maxWidth,
      textProps({ size: 20, textWrap: "balance" }),
    )
  )[0].paragraph;

  expect(balanced.lines.length).toBe(defaultParagraph.lines.length);
});

test("textWrap balance makes lines more equal in width", async () => {
  const text =
    "The quick brown fox jumps over the lazy dog near the river bank";

  const maxWidth = 300;
  const greedy = (
    await layoutText([text], maxWidth, textProps({ size: 20 }))
  )[0].paragraph;

  const balanced = (
    await layoutText(
      [text],
      maxWidth,
      textProps({ size: 20, textWrap: "balance" }),
    )
  )[0].paragraph;

  function lineWidthVariance(lines: Array<{ width: number }>): number {
    const widths = lines.map((l) => l.width);
    const mean = widths.reduce((a, b) => a + b, 0) / widths.length;
    return widths.reduce((sum, w) => sum + (w - mean) ** 2, 0) / widths.length;
  }

  const greedyVariance = lineWidthVariance(greedy.lines);
  const balancedVariance = lineWidthVariance(balanced.lines);
  expect(balancedVariance).toBeLessThanOrEqual(greedyVariance);
});

test("textWrap balance on a single-line text is a no-op", async () => {
  const text = "Short";

  const balanced = (
    await layoutText([text], 500, textProps({ size: 20, textWrap: "balance" }))
  )[0].paragraph;

  expect(balanced.lines).toHaveLength(1);
  expect(balanced.lines[0].segments[0].text).toBe("Short");
});

test("textWrap balance respects maxWidth — lines never exceed it", async () => {
  const text =
    "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor";

  const maxWidth = 300;
  const balanced = (
    await layoutText(
      [text],
      maxWidth,
      textProps({ size: 20, textWrap: "balance" }),
    )
  )[0].paragraph;

  for (const line of balanced.lines) {
    expect(line.width).toBeLessThanOrEqual(maxWidth + 1); // +1 for floating-point tolerance
  }
});

test("textWrap balance with styled spans preserves span props", async () => {
  const spans = [
    "Hello ",
    Span("beautiful").color("red"),
    " world, this is a long balanced sentence",
  ];

  const balanced = (
    await layoutText(spans, 250, textProps({ size: 18, textWrap: "balance" }))
  )[0].paragraph;

  expect(balanced.lines.length).toBeGreaterThan(1);

  const redSegment = balanced.lines
    .flatMap((l) => l.segments)
    .find((s) => s.props.color === "red");
  expect(redSegment).toBeDefined();
  expect(redSegment!.text).toBe("beautiful");
});

test("an outline is black unless it has a color", async () => {
  const outlined = () => Text("Hi").size(40).color("white").strokeWidth(4);
  const pixels = (node: TextNode) => sone(node.font("GeistMono")).raw();
  const plain = await pixels(outlined());
  expect(plain).toEqual(await pixels(outlined().strokeColor("black")));
  expect(plain).not.toEqual(await pixels(outlined().strokeWidth(0)));
});
