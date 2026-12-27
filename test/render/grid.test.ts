import { expect, test } from "vitest";
import type { LayoutProps } from "../../src/nodes/index.ts";
import { Column, Grid, Row, Text } from "../../src/nodes/index.ts";
import { TEXT_DEFAULTS } from "../../src/render/metadata.ts";
import { type Metadata, renderExpanded } from "../fixtures/metadata.ts";

function findByTag(node: Metadata, tag: string): Metadata {
  if (node.props.tag === tag) return node;
  if (!Array.isArray(node.children)) {
    throw new Error(`Tag ${tag} not found`);
  }

  for (const child of node.children) {
    if (typeof child === "string") continue;
    const metadata = child as Metadata;
    try {
      return findByTag(metadata, tag);
    } catch {
      //
    }
  }

  throw new Error(`Tag ${tag} not found`);
}

test("Grid builder stores track and placement props", () => {
  const root = Grid(Text("A").gridColumn(2, 2).gridRow(3, 1))
    .columns(120, "1fr")
    .rows("auto", 80)
    .autoRows(40)
    .autoColumns("auto");

  expect(root.type).toBe("grid");
  expect(root.props.columns).toEqual([120, "1fr"]);
  expect(root.props.rows).toEqual(["auto", 80]);
  expect(root.props.autoRows).toEqual([40]);
  expect(root.props.autoColumns).toEqual(["auto"]);
  expect((root.children[0]!.props as LayoutProps).gridColumnStart).toBe(2);
  expect((root.children[0]!.props as LayoutProps).gridColumnSpan).toBe(2);
  expect((root.children[0]!.props as LayoutProps).gridRowStart).toBe(3);
});

test("Grid auto placement creates new rows", async () => {
  const { metadata } = await renderExpanded(
    Grid(
      Column().tag("a").height(20),
      Column().tag("b").height(30),
      Column().tag("c").height(25),
    )
      .columns(100, 100)
      .columnGap(10)
      .rowGap(5),
  );

  const a = findByTag(metadata, "a");
  const b = findByTag(metadata, "b");
  const c = findByTag(metadata, "c");

  expect(a.x).toBe(0);
  expect(a.y).toBe(0);
  expect(a.width).toBe(100);
  expect(a.height).toBe(20);
  expect(b.x).toBe(110);
  expect(b.y).toBe(0);
  expect(b.height).toBe(30);
  expect(c.x).toBe(0);
  expect(c.y).toBe(35);
});

test("Grid explicit placement and spans resolve to expected bounds", async () => {
  const { metadata } = await renderExpanded(
    Grid(
      Column().tag("hero").gridColumn(1, 2).gridRow(1).height(40),
      Column().tag("side").gridColumn(3).gridRow(1, 2),
      Column().tag("footer").gridColumn(1, 2).gridRow(2).height(30),
    )
      .columns(100, 100, 80)
      .columnGap(5)
      .rowGap(10),
  );

  const hero = findByTag(metadata, "hero");
  const side = findByTag(metadata, "side");
  const footer = findByTag(metadata, "footer");

  expect(hero.x).toBe(0);
  expect(hero.y).toBe(0);
  expect(hero.width).toBe(205);
  expect(hero.height).toBe(40);
  expect(side.x).toBe(210);
  expect(side.y).toBe(0);
  expect(side.width).toBe(80);
  expect(side.height).toBe(80);
  expect(footer.x).toBe(0);
  expect(footer.y).toBe(50);
  expect(footer.width).toBe(205);
});

test("Grid distributes fr tracks inside a definite width", async () => {
  const { metadata } = await renderExpanded(
    Grid(Column().tag("fixed").height(20), Column().tag("flex").height(20))
      .columns(100, "1fr")
      .columnGap(20)
      .width(320),
  );

  const fixed = findByTag(metadata, "fixed");
  const flex = findByTag(metadata, "flex");

  expect(metadata.width).toBe(320);
  expect(fixed.width).toBe(100);
  expect(flex.x).toBe(120);
  expect(flex.width).toBe(200);
});

test("Grid rejects invalid placement values", async () => {
  await expect(
    renderExpanded(Grid(Column().gridColumn(0)).columns(100)),
  ).rejects.toThrow("Grid placement values must be greater than 0.");
});

const box = (width: number | undefined, height = 10) => {
  const node = Column().height(height);
  return width == null ? node : node.width(width);
};

/** The boxes of a grid's children. */
async function cells(grid: ReturnType<typeof Grid>) {
  const { metadata } = await renderExpanded(grid);
  return (metadata.children as Metadata[]).map((child) => [
    child.x,
    child.y,
    child.width,
    child.height,
  ]);
}

test("minmax(), percentages and repeat() size columns", async () => {
  const grid = Grid(...Array.from({ length: 4 }, () => box(undefined)))
    .columns("minmax(150px, 1fr) repeat(2, 25%)", 20)
    .width(400);
  expect((await cells(grid)).map(([x, , width]) => [x, width])).toEqual([
    [0, 180],
    [180, 100],
    [280, 100],
    [380, 20],
  ]);
});

test("auto-fill keeps empty columns and auto-fit gives their space away", async () => {
  const grid = (count: string) =>
    Grid(box(undefined), box(undefined))
      .columns(`repeat(${count}, minmax(90px, 1fr))` as "repeat()")
      .gap(10)
      .width(490);
  expect(await cells(grid("auto-fill"))).toEqual([
    [0, 0, 90, 10],
    [100, 0, 90, 10],
  ]);
  expect(await cells(grid("auto-fit"))).toEqual([
    [0, 0, 240, 10],
    [250, 0, 240, 10],
  ]);
});

test("auto-fill in a grid as wide as its content does not overlap", async () => {
  const grid = Grid(box(250), box(250)).columns(
    "repeat(auto-fill, minmax(100px, 1fr))",
  );
  const { metadata } = await renderExpanded(Row(grid).width(400));
  const [first, second] = (metadata.children[0] as Metadata)
    .children as Metadata[];
  expect([first.x, first.y]).toEqual([0, 0]);
  expect([second.x, second.y]).toEqual([0, 10]);
});

test("percentages of a grid without a width are of its content", async () => {
  expect(await cells(Grid(box(100), box(50)).columns("50%", "50%"))).toEqual([
    [0, 0, 100, 10],
    [75, 0, 50, 10],
  ]);
});

test("children go to named areas", async () => {
  const grid = Grid(
    box(undefined).gridArea("main"),
    box(undefined).gridArea("side"),
    box(undefined).gridArea("head"),
  )
    .areas("head head", "side main")
    .columns(100, "1fr")
    .width(300);
  expect(await cells(grid)).toEqual([
    [100, 10, 200, 10],
    [0, 10, 100, 10],
    [0, 0, 300, 10],
  ]);
});

test("an area that is not there is an error with those that are", async () => {
  const grid = (name: string) =>
    Grid(box(10).gridArea(name)).areas("head head", "side main");
  await expect(cells(grid("foot"))).rejects.toThrow(
    'There is no grid area "foot", only head, side, main.',
  );
  await expect(cells(Grid(box(10).gridArea("foot")))).rejects.toThrow(
    "the grid has no areas",
  );
});

test("dense goes back to fill gaps, and the usual flow keeps the order", async () => {
  const grid = () =>
    Grid(
      box(undefined),
      box(undefined).gridColumn(1, 2),
      box(undefined),
    ).columns(50, 50);
  expect((await cells(grid()))[2]).toEqual([0, 20, 50, 10]);
  expect((await cells(grid().autoFlow("dense")))[2]).toEqual([50, 0, 50, 10]);
});

test("autoFlow column fills columns first", async () => {
  const grid = Grid(box(30), box(30), box(30))
    .rows(20, 20)
    .autoFlow("column")
    .autoColumns(40);
  expect((await cells(grid)).map(([x, y]) => [x, y])).toEqual([
    [0, 0],
    [0, 20],
    [40, 0],
  ]);
});

test("children are aligned in their cells", async () => {
  const grid = Grid(
    box(20),
    box(20).justifySelf("end"),
    box(20).alignSelf("start"),
    box(20).justifySelf("start").alignSelf("end"),
  )
    .columns(100, 100)
    .rows(50, 50)
    .justifyItems("center")
    .alignItems("center");
  expect(await cells(grid)).toEqual([
    [40, 20, 20, 10],
    [180, 20, 20, 10],
    [40, 50, 20, 10],
    [100, 90, 20, 10],
  ]);
});

test("the grid is aligned when it leaves space, and mirrored for rtl", async () => {
  const grid = () => Grid(box(undefined), box(undefined)).columns(50, 50);
  const ends = grid().width(300).justifyContent("space-between");
  expect((await cells(ends)).map(([x]) => x)).toEqual([0, 250]);
  const rtl = grid().width(300).direction("rtl");
  expect((await cells(rtl)).map(([x]) => x)).toEqual([250, 200]);
});

test("children can share a cell", async () => {
  const grid = Grid(
    box(undefined, 30).gridColumn(1).gridRow(1),
    box(undefined).gridColumn(1).gridRow(1),
  ).columns(80);
  expect(await cells(grid)).toEqual([
    [0, 0, 80, 30],
    [0, 0, 80, 10],
  ]);
});

test("a child can span columns or rows wherever there is room", async () => {
  const wide = box(undefined).gridColumn("span 2");
  const grid = Grid(box(undefined), wide, box(undefined), box(undefined))
    .columns("repeat(3, 1fr)")
    .width(300);
  expect((await cells(grid)).map(([x, , width]) => [x, width])).toEqual([
    [0, 100],
    [100, 200],
    [0, 100],
    [100, 100],
  ]);

  const tall = Grid(Column().gridRow("span 2"), box(10), box(10))
    .columns("1fr", "1fr")
    .rows(20, 30)
    .width(200);
  expect((await cells(tall)).map(([x, y]) => [x, y])).toEqual([
    [0, 0],
    [100, 0],
    [100, 20],
  ]);
  expect((await cells(tall))[0][3]).toBe(50);

  // The last call counts, whichever form it has.
  const { props } = box(10).gridColumn(2, 3).gridColumn("span 4");
  expect([props.gridColumnStart, props.gridColumnSpan]).toEqual([undefined, 4]);
  for (const value of ["2", "span", "span two", "span 2 / 4", "auto"]) {
    expect(() => box(10).gridColumn(value as "span 2")).toThrow(
      `.gridColumn() takes a number or for example "span 2", not "${value}".`,
    );
  }
  await expect(cells(Grid(box(10).gridRow("span 0")))).rejects.toThrow(
    "must be greater than 0",
  );
});

test("a wide child does not take space from other fr columns", async () => {
  const grid = Grid(box(300), box(undefined)).columns("1fr", "1fr").width(200);
  expect((await cells(grid)).map(([x]) => x)).toEqual([0, 100]);
});

test("text in auto columns wraps to fit the grid", async () => {
  const text = () =>
    Text("a few words that need two lines").font("GeistMono").size(10);
  const grid = Grid(text(), text()).columns("auto", "auto").width(200);
  const [first, second] = await cells(grid);
  expect(first[2]).toBeLessThanOrEqual(100);
  expect(second[0] + second[2]).toBeLessThanOrEqual(200);
  expect(first[3]).toBeGreaterThan(13);
});

test("rem works in tracks", async () => {
  const grid = Grid(box(undefined)).columns("minmax(1rem, 6rem)");
  expect((await cells(grid))[0][2]).toBe(6 * TEXT_DEFAULTS.size);
});

test.each([
  ["columns", "wide", 'Invalid grid track: "wide"'],
  ["columns", "minmax(1fr, 20px)", "Invalid grid track"],
  ["columns", "repeat(auto-fill, 1fr)", "every track needs a size"],
  ["autoRows", "repeat(2, 10px)", "autoRows cannot have a repeat()"],
  ["areas", "a b a", 'The grid area "a" is not a rectangle.'],
  ["autoFlow", "sideways", 'Invalid autoFlow "sideways"'],
  ["justifyItems", "middle", 'Invalid justifyItems "middle"'],
])("%s(%j) is an error that says so", async (method, value, message) => {
  const grid = Grid(box(10)) as never as Record<
    string,
    (value: string) => ReturnType<typeof Grid>
  >;
  await expect(cells(grid[method](value))).rejects.toThrow(message);
});

test("a line fits in an auto column without wrapping", async () => {
  const words = "auto takes the rest";
  for (let size = 10; size < 14; size += 0.1) {
    const cell = Column(Text(words).size(size)).padding(8);
    const [[, , , height]] = await cells(Grid(cell).columns("auto").width(400));
    expect(height).toBeLessThan(size * 2 + 16);
  }
});
