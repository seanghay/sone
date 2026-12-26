import { describe, expect, test } from "vitest";
import { Span, Text } from "../../src/nodes/index.ts";
import { layoutText } from "../fixtures/paragraph.ts";

const directionOf = async (text: string, direction?: "ltr" | "rtl" | "auto") =>
  (await layoutText([text], Number.NaN, { direction }))[0].paragraph.direction;

// ---------------------------------------------------------------------------
// automatic paragraph direction
// ---------------------------------------------------------------------------
describe("automatic paragraph direction", () => {
  test("returns ltr for empty string", async () => {
    expect(await directionOf("", "auto")).toBe("ltr");
  });

  test("returns ltr for Latin text", async () => {
    expect(await directionOf("Hello World", "auto")).toBe("ltr");
  });

  test("returns ltr for digits-only text", async () => {
    expect(await directionOf("12345", "auto")).toBe("ltr");
  });

  test("returns rtl for Arabic text", async () => {
    expect(await directionOf("مرحبا بالعالم", "auto")).toBe("rtl");
  });

  test("returns rtl for Hebrew text", async () => {
    expect(await directionOf("שלום עולם", "auto")).toBe("rtl");
  });

  test("returns ltr for text starting with LTR before RTL", async () => {
    expect(await directionOf("Hello مرحبا", "auto")).toBe("ltr");
  });

  test("returns rtl for text starting with RTL before LTR", async () => {
    expect(await directionOf("مرحبا Hello", "auto")).toBe("rtl");
  });

  test("returns rtl for Arabic text with embedded numbers", async () => {
    // First strong character is Arabic
    expect(await directionOf("السعر 100 دولار", "auto")).toBe("rtl");
  });

  test("returns rtl for Syriac text", async () => {
    expect(await directionOf("\u0710\u0712\u0713", "auto")).toBe("rtl");
  });

  test("ignores leading digits and punctuation", async () => {
    expect(await directionOf("123 !? שלום", "auto")).toBe("rtl");
  });

  test("returns ltr for CJK text", async () => {
    expect(await directionOf("こんにちは", "auto")).toBe("ltr");
  });

  test("returns ltr for Cyrillic text", async () => {
    expect(await directionOf("Привет", "auto")).toBe("ltr");
  });
});

// ---------------------------------------------------------------------------
// paragraph direction
// ---------------------------------------------------------------------------
describe("paragraph direction", () => {
  test("returns ltr when direction is ltr regardless of text", async () => {
    expect(await directionOf("مرحبا", "ltr")).toBe("ltr");
  });

  test("returns rtl when direction is rtl regardless of text", async () => {
    expect(await directionOf("Hello", "rtl")).toBe("rtl");
  });

  test("auto-detects rtl for Arabic text", async () => {
    expect(await directionOf("مرحبا", "auto")).toBe("rtl");
  });

  test("auto-detects ltr for Latin text", async () => {
    expect(await directionOf("Hello", "auto")).toBe("ltr");
  });

  test("defaults to ltr when direction is undefined", async () => {
    expect(await directionOf("مرحبا", undefined)).toBe("ltr");
  });
});

// ---------------------------------------------------------------------------
// text with direction
// ---------------------------------------------------------------------------
describe("text direction propagation", () => {
  function makeProps(direction?: "ltr" | "rtl" | "auto") {
    return {
      size: 16,
      font: ["NotoSansArabic"],
      color: "black",
      lineHeight: 1.2,
      indentSize: 0,
      hangingIndentSize: 0,
      tabStops: [],
      direction,
    };
  }

  test("paragraph has ltr direction by default", async () => {
    const blocks = await layoutText(["Hello"], 300, makeProps());
    expect(blocks[0].paragraph.direction).toBe("ltr");
  });

  test("paragraph has rtl direction when explicitly set", async () => {
    const blocks = await layoutText(["مرحبا بالعالم"], 300, makeProps("rtl"));
    expect(blocks[0].paragraph.direction).toBe("rtl");
  });

  test("paragraph auto-detects rtl from Arabic text", async () => {
    const blocks = await layoutText(["مرحبا"], 300, makeProps("auto"));
    expect(blocks[0].paragraph.direction).toBe("rtl");
  });

  test("paragraph auto-detects ltr from Latin text", async () => {
    const blocks = await layoutText(["Hello World"], 300, makeProps("auto"));
    expect(blocks[0].paragraph.direction).toBe("ltr");
  });

  test("paragraph overrides auto-detected direction with explicit ltr", async () => {
    const blocks = await layoutText(["مرحبا"], 300, makeProps("ltr"));
    expect(blocks[0].paragraph.direction).toBe("ltr");
  });
});

// ---------------------------------------------------------------------------
// SpanProps.direction builder
// ---------------------------------------------------------------------------
describe("SpanProps.direction builder", () => {
  test("sets direction on span", async () => {
    const span = Span("مرحبا").direction("rtl");
    expect(span.props.direction).toBe("rtl");
  });

  test("sets ltr direction on span", async () => {
    const span = Span("Hello").direction("ltr");
    expect(span.props.direction).toBe("ltr");
  });
});

// ---------------------------------------------------------------------------
// TextProps.direction builder
// ---------------------------------------------------------------------------
describe("TextProps.direction builder", () => {
  test("sets direction on Text node", async () => {
    const node = Text("مرحبا").direction("rtl");
    expect(node.props.direction).toBe("rtl");
  });

  test("sets auto direction on Text node", async () => {
    const node = Text("مرحبا").direction("auto");
    expect(node.props.direction).toBe("auto");
  });
});

// ---------------------------------------------------------------------------
// RTL rendering: segment positions
// ---------------------------------------------------------------------------
describe("RTL segment positioning", () => {
  function makeRTLProps() {
    return {
      size: 20,
      font: ["NotoSansArabic"],
      color: "black",
      lineHeight: 1.2,
      indentSize: 0,
      hangingIndentSize: 0,
      tabStops: [],
      align: "right" as const,
      direction: "rtl" as const,
    };
  }

  test("RTL paragraph has no line wider than paragraph width", async () => {
    const blocks = await layoutText(["مرحبا بالعالم"], 300, makeRTLProps());
    const paragraph = blocks[0].paragraph;
    for (const line of paragraph.lines) {
      expect(line.width).toBeLessThanOrEqual(300);
    }
  });

  test("RTL paragraph produces non-empty lines", async () => {
    const blocks = await layoutText(["مرحبا بالعالم"], 300, makeRTLProps());
    const paragraph = blocks[0].paragraph;
    expect(paragraph.lines.length).toBeGreaterThan(0);
    for (const line of paragraph.lines) {
      expect(line.segments.length).toBeGreaterThan(0);
    }
  });

  test("Hebrew RTL paragraph has rtl direction", async () => {
    const props = { ...makeRTLProps(), font: ["NotoSansHebrew"] };
    const blocks = await layoutText(["שלום עולם"], 300, props);
    expect(blocks[0].paragraph.direction).toBe("rtl");
  });

  test("RTL auto-detection produces rtl paragraph", async () => {
    const props = { ...makeRTLProps(), direction: "auto" as const };
    const blocks = await layoutText(["مرحبا بالعالم"], 300, props);
    expect(blocks[0].paragraph.direction).toBe("rtl");
  });

  test("mixed RTL paragraph with span direction", async () => {
    // A span can declare its own direction for fine-grained control
    const arabicSpan = Span("مرحبا").direction("rtl");
    const props = makeRTLProps();
    const blocks = await layoutText([arabicSpan], 300, props);
    expect(blocks[0].paragraph.lines[0].segments.length).toBeGreaterThan(0);
  });
});
