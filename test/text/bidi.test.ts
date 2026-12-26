import { describe, expect, test } from "vitest";
import { Span, Text } from "../../src/nodes/index.ts";
import { layoutText } from "../fixtures/paragraph.ts";

const direction = async (text: string, baseDir?: "ltr" | "rtl" | "auto") =>
  (await layoutText([text], Number.NaN, { baseDir }))[0].paragraph.baseDir;

// ---------------------------------------------------------------------------
// automatic paragraph direction
// ---------------------------------------------------------------------------
describe("automatic paragraph direction", () => {
  test("returns ltr for empty string", async () => {
    expect(await direction("", "auto")).toBe("ltr");
  });

  test("returns ltr for Latin text", async () => {
    expect(await direction("Hello World", "auto")).toBe("ltr");
  });

  test("returns ltr for digits-only text", async () => {
    expect(await direction("12345", "auto")).toBe("ltr");
  });

  test("returns rtl for Arabic text", async () => {
    expect(await direction("مرحبا بالعالم", "auto")).toBe("rtl");
  });

  test("returns rtl for Hebrew text", async () => {
    expect(await direction("שלום עולם", "auto")).toBe("rtl");
  });

  test("returns ltr for text starting with LTR before RTL", async () => {
    expect(await direction("Hello مرحبا", "auto")).toBe("ltr");
  });

  test("returns rtl for text starting with RTL before LTR", async () => {
    expect(await direction("مرحبا Hello", "auto")).toBe("rtl");
  });

  test("returns rtl for Arabic text with embedded numbers", async () => {
    // First strong character is Arabic
    expect(await direction("السعر 100 دولار", "auto")).toBe("rtl");
  });

  test("returns rtl for Syriac text", async () => {
    expect(await direction("\u0710\u0712\u0713", "auto")).toBe("rtl");
  });

  test("ignores leading digits and punctuation", async () => {
    expect(await direction("123 !? שלום", "auto")).toBe("rtl");
  });

  test("returns ltr for CJK text", async () => {
    expect(await direction("こんにちは", "auto")).toBe("ltr");
  });

  test("returns ltr for Cyrillic text", async () => {
    expect(await direction("Привет", "auto")).toBe("ltr");
  });
});

// ---------------------------------------------------------------------------
// paragraph direction
// ---------------------------------------------------------------------------
describe("paragraph direction", () => {
  test("returns ltr when baseDir is ltr regardless of text", async () => {
    expect(await direction("مرحبا", "ltr")).toBe("ltr");
  });

  test("returns rtl when baseDir is rtl regardless of text", async () => {
    expect(await direction("Hello", "rtl")).toBe("rtl");
  });

  test("auto-detects rtl for Arabic text", async () => {
    expect(await direction("مرحبا", "auto")).toBe("rtl");
  });

  test("auto-detects ltr for Latin text", async () => {
    expect(await direction("Hello", "auto")).toBe("ltr");
  });

  test("defaults to ltr when baseDir is undefined", async () => {
    expect(await direction("مرحبا", undefined)).toBe("ltr");
  });
});

// ---------------------------------------------------------------------------
// text with baseDir
// ---------------------------------------------------------------------------
describe("text baseDir propagation", () => {
  function makeProps(baseDir?: "ltr" | "rtl" | "auto") {
    return {
      size: 16,
      font: ["NotoSansArabic"],
      color: "black",
      lineHeight: 1.2,
      indentSize: 0,
      hangingIndentSize: 0,
      tabStops: [],
      baseDir,
    };
  }

  test("paragraph has ltr baseDir by default", async () => {
    const blocks = await layoutText(["Hello"], 300, makeProps());
    expect(blocks[0].paragraph.baseDir).toBe("ltr");
  });

  test("paragraph has rtl baseDir when explicitly set", async () => {
    const blocks = await layoutText(["مرحبا بالعالم"], 300, makeProps("rtl"));
    expect(blocks[0].paragraph.baseDir).toBe("rtl");
  });

  test("paragraph auto-detects rtl from Arabic text", async () => {
    const blocks = await layoutText(["مرحبا"], 300, makeProps("auto"));
    expect(blocks[0].paragraph.baseDir).toBe("rtl");
  });

  test("paragraph auto-detects ltr from Latin text", async () => {
    const blocks = await layoutText(["Hello World"], 300, makeProps("auto"));
    expect(blocks[0].paragraph.baseDir).toBe("ltr");
  });

  test("paragraph overrides auto-detected direction with explicit ltr", async () => {
    const blocks = await layoutText(["مرحبا"], 300, makeProps("ltr"));
    expect(blocks[0].paragraph.baseDir).toBe("ltr");
  });
});

// ---------------------------------------------------------------------------
// SpanProps.textDir builder
// ---------------------------------------------------------------------------
describe("SpanProps.textDir builder", () => {
  test("sets textDir on span", async () => {
    const span = Span("مرحبا").textDir("rtl");
    expect(span.props.textDir).toBe("rtl");
  });

  test("sets ltr textDir on span", async () => {
    const span = Span("Hello").textDir("ltr");
    expect(span.props.textDir).toBe("ltr");
  });
});

// ---------------------------------------------------------------------------
// TextProps.baseDir builder
// ---------------------------------------------------------------------------
describe("TextProps.baseDir builder", () => {
  test("sets baseDir on Text node", async () => {
    const node = Text("مرحبا").baseDir("rtl");
    expect(node.props.baseDir).toBe("rtl");
  });

  test("sets auto baseDir on Text node", async () => {
    const node = Text("مرحبا").baseDir("auto");
    expect(node.props.baseDir).toBe("auto");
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
      baseDir: "rtl" as const,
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

  test("Hebrew RTL paragraph has rtl baseDir", async () => {
    const props = { ...makeRTLProps(), font: ["NotoSansHebrew"] };
    const blocks = await layoutText(["שלום עולם"], 300, props);
    expect(blocks[0].paragraph.baseDir).toBe("rtl");
  });

  test("RTL auto-detection produces rtl paragraph", async () => {
    const props = { ...makeRTLProps(), baseDir: "auto" as const };
    const blocks = await layoutText(["مرحبا بالعالم"], 300, props);
    expect(blocks[0].paragraph.baseDir).toBe("rtl");
  });

  test("mixed RTL paragraph with span textDir", async () => {
    // A span can declare its own textDir for fine-grained control
    const arabicSpan = Span("مرحبا").textDir("rtl");
    const props = makeRTLProps();
    const blocks = await layoutText([arabicSpan], 300, props);
    expect(blocks[0].paragraph.lines[0].segments.length).toBeGreaterThan(0);
  });
});
