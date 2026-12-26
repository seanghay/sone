import { toYoloDataset } from "../../../src/dataset.ts";
import {
  Column,
  Row,
  type SoneMetadataNode,
  Span,
  sone,
  Text,
} from "../../../src/index.ts";

import { createOverlay, save } from "../utils.ts";

// ── Palette ───────────────────────────────────────────────────────────────────
const INK = "#0f172a";
const MUTED = "#64748b";
const RULE = "#e2e8f0";
const ACCENT = "#1d4ed8";
const GREEN = "#15803d";
const RED = "#b91c1c";
const HEADER_BG = "#1e3a5f";
const ALT_BG = "#f8fafc";

const T = [340, 460, 560] as const;

const divider = (color = RULE, h = 1) =>
  Row().height(h).bg(color).alignSelf("stretch");

const colHeader = (label: string) =>
  Text(label)
    .size(11)
    .weight("bold")
    .color("white")
    .tabStops(...T)
    .tag("col-header");

const sectionLabel = (label: string) =>
  Text(label)
    .size(12)
    .weight("bold")
    .color(ACCENT)
    .marginTop(10)
    .marginBottom(2)
    .tag("section");

type ChangeStyle = "up" | "down" | "flat";

const row = (
  label: string,
  a: string,
  b: string,
  change: string,
  style: ChangeStyle = "flat",
  bold = false,
  rowTag?: string,
) => {
  const changeColor = style === "up" ? GREEN : style === "down" ? RED : MUTED;
  return Text(
    label,
    "\t",
    a,
    "\t",
    b,
    "\t",
    Span(change)
      .color(changeColor)
      .weight(bold ? "bold" : "normal")
      .tag("change"),
  )
    .tabStops(...T)
    .size(13)
    .color(bold ? INK : "#334155")
    .weight(bold ? "bold" : "normal")
    .tag(rowTag ?? "row");
};

const subtotalRow = (
  label: string,
  a: string,
  b: string,
  change: string,
  style: ChangeStyle = "flat",
) =>
  Column(
    divider("#cbd5e1"),
    row(label, a, b, change, style, true, "subtotal"),
  ).gap(4);

const totalRow = (
  label: string,
  a: string,
  b: string,
  change: string,
  style: ChangeStyle = "flat",
) =>
  Column(
    divider(ACCENT, 2),
    row(label, a, b, change, style, true, "total"),
    divider(ACCENT),
  ).gap(5);

const T2 = [280, 380, 480] as const;

const marginRow = (
  label: string,
  fy23: string,
  fy24: string,
  delta: string,
  up: boolean,
) =>
  Text(
    label,
    "\t",
    fy23,
    "\t",
    fy24,
    "\t",
    Span(delta)
      .color(up ? GREEN : RED)
      .tag("delta"),
  )
    .tabStops(...T2)
    .size(13)
    .color("#334155")
    .tag("margin-row");

// ── Same root as tab-stops-1.ts ───────────────────────────────────────────────
const root = Column(
  Column(
    Text("ATLAS MERIDIAN CORPORATION")
      .size(22)
      .weight("bold")
      .color("white")
      .letterSpacing(1),
    Text("Consolidated Income Statement  ·  Years ended December 31")
      .size(13)
      .color("rgba(255,255,255,0.75)")
      .marginTop(4),
    Text("Amounts in USD thousands  ·  Unaudited")
      .size(11)
      .color("rgba(255,255,255,0.5)")
      .marginTop(2),
  )
    .bg(HEADER_BG)
    .padding(28, 32),

  Column(
    colHeader("Account\tFY 2023\tFY 2024\tYoY Change"),
    divider("rgba(255,255,255,0.25)"),
  )
    .bg(HEADER_BG)
    .padding(6, 32, 8),

  Column(
    sectionLabel("REVENUE"),
    row("  Software subscriptions", "84,210", "103,450", "+22.8%", "up"),
    row("  Professional services", "12,880", " 15,320", "+18.9%", "up"),
    row("  Hardware & other", " 6,740", "  7,090", " +5.2%", "up"),
    row("  Contra revenue / refunds", "(1,205)", "(1,380)", " +14.5%", "down"),
    subtotalRow("Total Revenue", "102,625", "124,480", "+21.3%", "up"),

    sectionLabel("COST OF REVENUE"),
    row("  Cloud infrastructure", "18,320", " 21,900", "+19.5%", "down"),
    row("  Support & operations", " 7,460", "  8,110", " +8.7%", "down"),
    row("  Third-party licenses", " 3,210", "  3,580", "+11.5%", "down"),
    subtotalRow("Total Cost of Revenue", "28,990", "33,590", "+15.9%", "down"),

    Row().height(4),
    totalRow("Gross Profit", " 73,635", " 90,890", "+23.4%", "up"),

    sectionLabel("OPERATING EXPENSES"),
    row("  Sales & marketing", "22,180", " 26,340", "+18.7%", "down"),
    row("  Research & development", "18,950", " 24,610", "+29.9%", "down"),
    row("  General & administrative", " 9,320", " 10,050", " +7.8%", "down"),
    row("  Restructuring charges", "    —", "  1,200", "  n/m", "down"),
    row("  Stock-based compensation", " 6,840", "  8,120", "+18.7%", "down"),
    subtotalRow("Total OpEx", "57,290", " 70,320", "+22.7%", "down"),

    Row().height(4),
    totalRow("Operating Income (EBIT)", "16,345", " 20,570", "+25.9%", "up"),
    row("  D&A add-back", " 4,210", "  5,330", "+26.6%", "up"),
    subtotalRow("EBITDA", "20,555", " 25,900", "+26.0%", "up"),

    sectionLabel("BELOW THE LINE"),
    row("  Interest income", "   620", "  1,140", "+83.9%", "up"),
    row("  Interest expense", "(2,450)", "(2,280)", " −7.3%", "up"),
    row("  FX gain / (loss)", "  (340)", "    280", "n/m", "up"),
    row("  Other income", "   180", "    220", "+22.2%", "up"),

    Row().height(4),
    totalRow("Pre-tax Income", "14,355", " 19,930", "+38.8%", "up"),
    row("  Income tax provision", "(3,230)", "(4,630)", "+43.3%", "down"),
    Row().height(4),
    totalRow("Net Income", "11,125", " 15,300", "+37.5%", "up"),

    Row().height(6),
    sectionLabel("PER SHARE DATA"),
    row("  Basic EPS", "  $2.41", "  $3.29", "+36.5%", "up"),
    row("  Diluted EPS", "  $2.37", "  $3.23", "+36.3%", "up"),
    row("  Weighted avg shares (M)", "  46.2", "  46.5", "+0.6%", "flat"),
  )
    .padding(16, 32, 20)
    .bg("white")
    .gap(3),

  Column(
    Text("KEY MARGIN ANALYSIS")
      .size(11)
      .weight("bold")
      .color("white")
      .letterSpacing(0.5),
    divider("rgba(255,255,255,0.2)"),
    Text("Metric\tFY 2023\tFY 2024\tChange")
      .size(11)
      .weight("bold")
      .color("rgba(255,255,255,0.7)")
      .tabStops(...T2)
      .tag("col-header"),
  )
    .bg("#1e3a5f")
    .padding(12, 32, 8)
    .gap(6),

  Column(
    marginRow("Gross Margin", "71.8%", "73.0%", "+1.2 pp", true),
    marginRow("EBITDA Margin", "20.0%", "20.8%", "+0.8 pp", true),
    marginRow("Operating Margin", "15.9%", "16.5%", "+0.6 pp", true),
    marginRow("Net Margin", "10.8%", "12.3%", "+1.4 pp", true),
    marginRow("R&D as % of Revenue", "18.5%", "19.8%", "+1.3 pp", false),
    marginRow("S&M as % of Revenue", "21.6%", "21.2%", "−0.4 pp", true),
  )
    .padding(10, 32, 16)
    .bg(ALT_BG)
    .gap(5),

  Row(
    Text("This statement is for illustrative purposes only.")
      .size(10)
      .color(MUTED),
    Text("Prepared with Sone canvas engine")
      .size(10)
      .color(MUTED)
      .alignSelf("flex-end"),
  )
    .padding(10, 32)
    .bg("#f1f5f9")
    .justifyContent("space-between")
    .alignItems("center"),
)
  .width(680)
  .bg("white")
  .borderWidth(1)
  .borderColor(RULE)
  .rounded(6)
  .shadow("0 4px 24px rgba(0,0,0,0.10)");

// ── Render + overlay bboxes ───────────────────────────────────────────────────
const { canvas, metadata } = await sone(root).canvasWithMetadata();
const ctx = createOverlay(canvas);

const PALETTE: Record<string, { stroke: string; fill: string }> = {
  "col-header": { stroke: "#06b6d4", fill: "rgba(6,182,212,0.15)" },
  section: { stroke: "#a855f7", fill: "rgba(168,85,247,0.15)" },
  row: { stroke: "#3b82f6", fill: "rgba(59,130,246,0.12)" },
  subtotal: { stroke: "#f59e0b", fill: "rgba(245,158,11,0.15)" },
  total: { stroke: "#ff4040", fill: "rgba(255,64,64,0.15)" },
  "margin-row": { stroke: "#22c55e", fill: "rgba(34,197,94,0.12)" },
  change: { stroke: "#f97316", fill: "rgba(249,115,22,0.20)" },
  delta: { stroke: "#ec4899", fill: "rgba(236,72,153,0.20)" },
};

const DEFAULT_COLOR = { stroke: "#94a3b8", fill: "rgba(148,163,184,0.10)" };

const LABEL_FONT_SIZE = 8;

function drawLabel(text: string, x: number, y: number, color: string) {
  const pad = 2;
  const tw = ctx.measureText(text, LABEL_FONT_SIZE);
  ctx.fillRect(
    x,
    y - LABEL_FONT_SIZE,
    tw + pad * 2,
    LABEL_FONT_SIZE + 1,
    color,
  );
  ctx.fillText(text, x + pad, y - 1, "white", LABEL_FONT_SIZE);
}

function overlayBboxes(node: SoneMetadataNode) {
  const { tag, children = [], paragraphs = [] } = node;
  for (const [segments] of paragraphs.flatMap(([lines]) => lines)) {
    for (const [text, x, y, width, height, , style = -1] of segments) {
      if (width === 0 || text.trim() === "") continue;

      // The span's tag if it has one, or else the node's
      const label = metadata.styles?.[style]?.tag ?? tag;
      const { stroke, fill } =
        PALETTE[label ?? ""] ?? PALETTE[tag ?? ""] ?? DEFAULT_COLOR;

      ctx.fillRect(x, y, width, height, fill);
      ctx.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1, stroke);
      if (label) drawLabel(label, x, y, stroke);
    }
  }
  children.forEach(overlayBboxes);
}

overlayBboxes(metadata);

await ctx.done();
await save(
  "tab-stops-1-bbox.jpg",
  await canvas.toBuffer("jpg", { density: 2 }),
);

// ── YOLO bbox export ──────────────────────────────────────────────────────────
const ds = toYoloDataset(metadata, {
  granularity: "segment",
  include: ["text"],
  catchAllClass: null,
});

await save("tab-stops-1-bbox.txt", ds.toTxt());

const classesLines = [...ds.classes.entries()]
  .sort((a, b) => a[1] - b[1])
  .map(([name, id]) => `${id}: ${name}`)
  .join("\n");

await save("tab-stops-1-bbox.classes.txt", classesLines);
