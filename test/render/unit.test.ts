import { describe, expect, test } from "vitest";
import {
  ClipGroup,
  Column,
  Grid,
  List,
  ListItem,
  Path,
  Photo,
  Row,
  type SoneNode,
  type SoneRenderConfig,
  Span,
  sone,
  Table,
  TableCell,
  TableRow,
  Text,
  TextDefault,
  type Unit,
} from "../../src/index.ts";
import { metadataOf } from "../fixtures/metadata.ts";
import { readPdf } from "../fixtures/pdf.ts";

/** Everything that takes a plain number, `u` of which are written out. */
const page = (u: (value: number) => number | string): SoneNode => {
  // biome-ignore lint/suspicious/noExplicitAny: lengths of every kind
  const l = (value: number) => u(value) as any;
  return Column(
    Row(
      Column().size(l(30), l(20)).bg("red").rounded(l(4)),
      Column().flex(1).minHeight(l(10)).bg("blue").borderWidth(l(1.5)),
      Column()
        .position("absolute")
        .top(l(3))
        .right(l(5))
        .size(l(9))
        .bg("lime")
        .rotate(20)
        .translateX(l(2)),
    )
      .gap(l(6))
      .padding(l(4), l(8)),
    TextDefault(
      Text(
        "Some words that wrap ",
        Span("larger").size(l(14)).letterSpacing(l(1)),
        " and end",
      )
        .size(l(10))
        .indent(l(12))
        .tabStops(l(50)),
      Text("Inherited").marginTop(l(2)).maxWidth(l(90)),
      Text("Of\tits own").lineHeight(1.4).strokeWidth(l(0.5)).paddingLeft(l(3)),
    ).size(l(12)),
    Grid(Column().height(l(8)).bg("gray"), Column().bg("silver"))
      .columns(l(40), "1fr")
      .gap(l(3)),
    Table(TableRow(TableCell(Text("a").size(l(9))).padding(l(2)))).cellSpacing(
      l(2),
    ),
    List(ListItem(Text("One").size(l(9))))
      .listStyle("disc")
      .markerGap(l(5)),
    ClipGroup("circle(40%)", Column().size(l(20)).bg("orange")),
    Column()
      .size(l(20))
      .bg("purple")
      .clipPath("polygon(0 0, 100% 0, 50% 100%)"),
  )
    .width(l(200))
    .padding(l(10))
    .rowGap(l(5))
    .bg("white");
};

describe("unit", () => {
  test("points are the same as writing them out", async () => {
    for (const [unit, name] of [
      ["pt", "pt"],
      ["mm", "mm"],
      [96 / 300, "px"],
      [2, "px"],
    ] as const) {
      const scale = typeof unit === "number" ? unit : 1;
      const plain = page((value) => value);
      const typed = page((value) => `${value * scale}${name}`);
      const config = unit === "mm" ? { width: 200 } : {};
      const [a, b] = [
        await metadataOf(plain, { ...config, unit }),
        await metadataOf(typed, { width: config.width && "200mm" }),
      ];
      const boxes = (node: typeof a): unknown[] => [
        node.box,
        node.margin,
        node.padding,
        ...(node.children ?? []).map((child) => boxes(child as typeof a)),
      ];
      expect(boxes(a)).toEqual(boxes(b));
      if (unit === "mm") continue;
      const png = await sone(plain, { unit }).raw();
      expect(Buffer.compare(png, await sone(typed).raw())).toBe(0);
    }
  });

  test("the default is pixels", async () => {
    const usual = await sone(page((value) => value)).raw();
    for (const unit of [undefined, "px", 1] as const) {
      const same = await sone(
        page((value) => value),
        { unit },
      ).raw();
      expect(Buffer.compare(usual, same)).toBe(0);
    }
  });

  test("the page is in it too", async () => {
    const node = Column(
      ...Array.from({ length: 4 }, () => Column().height(100).bg("red")),
    );
    const config: SoneRenderConfig = {
      unit: "pt",
      page: { width: 200, height: 300 },
      margin: { top: 50, bottom: 50, left: 20 },
      header: Text("Top").size(10).height(20),
    };
    const pages = await sone(node, config).pages();
    expect(pages).toHaveLength(4);
    // In whole pixels: 266.67 are not possible.
    expect([pages[0].width, pages[0].height]).toEqual([267, 400]);

    const fixed = await sone(Column(), { unit: "pt", width: 72, height: 36 });
    const canvas = await fixed.canvas();
    expect([canvas.width, canvas.height]).toEqual([96, 48]);
    const papers = await sone(node, { unit: "pt", page: "A4" }).pages();
    expect(papers[0].width).toBe(794);
  });

  test("a PDF of points has them", async () => {
    for (const [width, height] of [
      [595, 842],
      [595.276, 841.89],
      [612, 792],
      [100.5, 33.3],
    ]) {
      const node = Column().size(width, height).bg("red");
      const bytes = await sone(node, { unit: "pt" }).pdf();
      const [, , w, h] = readPdf(bytes)
        .text.match(/\/MediaBox\s*\[([^\]]+)\]/)?.[1]
        .trim()
        .split(/\s+/)
        .map(Number) as number[];
      expect(Math.abs(w - width)).toBeLessThan(0.01);
      expect(Math.abs(h - height)).toBeLessThan(0.01);
    }
  });

  test("lengths with a unit and shares are left alone", async () => {
    const { children = [] } = await metadataOf(
      Column(
        Column().size("1in", 10),
        Column().size("50%", "2em"),
        Column().size("calc(10px + 1pt)", 9),
      ).width(300),
      { unit: "pt" },
    );
    expect(children.map(({ box }) => box.slice(2))).toEqual([
      [96, 13.333],
      [200, 22],
      [11.333, 12],
    ]);
  });

  test("defaults stay as they are", async () => {
    const size = async (node: SoneNode, unit: Unit) =>
      (await metadataOf(Column(node).alignItems("flex-start"), { unit }))
        .children?.[0].box;
    // Text without a size, and a photo as large as its file.
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"/>',
    );
    const list = () => List(ListItem(Text("a"))).listStyle("disc");
    for (const node of [() => Text("Hello"), () => Photo(svg), list]) {
      expect(await size(node(), "mm")).toEqual(await size(node(), "px"));
    }
  });

  test("paths grow as a whole", async () => {
    const path = () =>
      Path("M2 2 L18 2 L18 12 Z").fill("red").stroke("black").strokeWidth(2);
    const scaled = await sone(path().strokeDashArray(3, 2), { unit: 3 }).raw();
    const own = await sone(path().strokeDashArray(3, 2).scalePath(3)).raw();
    expect(Buffer.compare(scaled, own)).toBe(0);
    const twice = await sone(path().scalePath(2), { unit: 2 }).raw();
    expect(Buffer.compare(twice, await sone(path().scalePath(4)).raw())).toBe(
      0,
    );
  });

  test("so do clip paths, blurs and places", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: lengths of every kind
    const node = (u: (value: number) => any, clip: string) =>
      Column(
        Column().size(u(20)).bg("red").clipPath(clip),
        Column().size(u(20)).bg("red").blur(u(2)),
        Column()
          .size(u(20))
          .bg("red")
          .rotate(30)
          .transformOrigin(u(4), "bottom"),
        Column()
          .size(u(20))
          .bg("red")
          .transformOrigin(u(-1.5), u(3))
          .scale(0.5),
        Column()
          .size(u(20))
          .shadow(u(1) === 1 ? "1px 1px 0 red" : "1px 1px 0 red"),
      ).padding(u(5));
    const plain = node((value) => value, 'path("M0 0 L20 0 L0 20 Z")');
    const typed = node((value) => `${value * 2}px`, "M0 0 L40 0 L0 40 Z");
    const a = await sone(plain, { unit: 2 }).raw();
    expect(Buffer.compare(a, await sone(typed).raw())).toBe(0);
  });

  test("a node can be used with several units", async () => {
    const node = page((value) => value);
    const first = await sone(node, { unit: "pt" }).raw();
    await sone(node, { unit: "mm", width: 100 }).raw();
    const again = await sone(node, { unit: "pt" }).raw();
    expect(Buffer.compare(first, again)).toBe(0);
  });

  test("other units are refused", async () => {
    for (const unit of ["em", "%", "point", 0, -1, Number.NaN, null]) {
      const rendering = sone(Column(), { unit: unit as Unit });
      if (unit === null) continue;
      await expect(rendering.png()).rejects.toThrow(/^Invalid unit/);
    }
  });
});
