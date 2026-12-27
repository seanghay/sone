import { describe, expect, test } from "vitest";
import { Column, Row, Span, sone, Text } from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const HEIGHT = 120;

/** The lowest row with ink between two columns. */
async function foot(
  node: Parameters<typeof sone>[0],
  from: number,
  to: number,
) {
  const { height } = await sone(node).canvas();
  const at = await pixelsOf(sone(node, { background: "white" }));
  for (let y = height - 1; y >= 0; y--) {
    for (let x = from; x < to; x++) if (at(x, y)[0] < 128) return y;
  }
  throw new Error("There is nothing there.");
}

const heightOf = async (node: Parameters<typeof sone>[0]) =>
  (await sone(node).canvas()).height;

describe("a second font for letters that the first does not have", () => {
  // Neither of these letters goes below the baseline.
  const line = (...texts: (string | ReturnType<typeof Span>)[]) =>
    Column(
      Text(...texts)
        .font("GeistMono", "NotoSansKhmer")
        .size(50),
    ).size(300, HEIGHT);

  test("has the same baseline", async () => {
    const [latin, khmer] = [
      await foot(line("H"), 0, 30),
      await foot(line("Hក"), 32, 90),
    ];
    const together = await foot(line("Hក"), 0, 30);
    expect(Math.abs(together - khmer)).toBeLessThanOrEqual(1);
    expect(latin).toBeLessThanOrEqual(together);
  });

  test("has it between justified words too", async () => {
    const text = Text("H ក H ក H ក H ក").font("GeistMono", "NotoSansKhmer");
    const node = Column(text.size(50).align("justify").width(170)).height(70);
    const [latin, khmer] = [await foot(node, 0, 30), await foot(node, 65, 105)];
    expect(Math.abs(latin - khmer)).toBeLessThanOrEqual(1);
  });

  test("has it in rows of texts with a line height", async () => {
    const text = (letters: string) =>
      Text(letters).font("GeistMono", "NotoSansKhmer").size(50).lineHeight(2);
    const node = Row(text("H"), text("ក")).size(300, HEIGHT);
    expect(
      Math.abs((await foot(node, 0, 30)) - (await foot(node, 32, 90))),
    ).toBeLessThanOrEqual(1);
  });

  test("makes lines high enough for it", async () => {
    const text = (letters: string, ...families: string[]) =>
      Text(letters)
        .font(...families)
        .size(50);
    const khmer = await heightOf(text("ក", "NotoSansKhmer"));
    expect(khmer).toBeGreaterThan(await heightOf(text("H", "GeistMono")));
    expect(await heightOf(text("ក", "GeistMono", "NotoSansKhmer"))).toBe(khmer);
    expect(await heightOf(text("H", "GeistMono", "NotoSansKhmer"))).toBe(
      await heightOf(text("H", "GeistMono")),
    );
    const given = text("Hក", "GeistMono", "NotoSansKhmer").lineHeight(1);
    expect(await heightOf(given)).toBe(50);
  });
});

test("letter spacing counts once where the script or font changes", async () => {
  const width = async (spacing: number) =>
    (
      await sone(
        Text("កខ 12 AB កខ 12 AB")
          .font("GeistMono", "NotoSansKhmer")
          .size(50)
          .letterSpacing(spacing)
          .textWrap("nowrap"),
      ).canvas()
    ).width;
  // There are 17 letters.
  expect((await width(10)) - (await width(0))).toBeCloseTo(170, -0.5);
  expect((await width(-2)) - (await width(0))).toBeCloseTo(-34, -0.5);
});
