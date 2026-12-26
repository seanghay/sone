import { expect, test } from "vitest";
import { Column, Font, Span, sone, Text } from "../../src/index.ts";

test("generate a simple jpeg buffer", async () => {
  function Document() {
    return Column(
      Text("Hello, ", Span("World").color("blue").weight("bold"))
        .size(44)
        .color("black")
        .font("NotoSansKhmer"),
    )
      .padding(24)
      .bg("white");
  }

  // save as buffer
  if (!Font.has("NotoSansKhmer")) {
    await Font.load("NotoSansKhmer", "test/fixtures/fonts/NotoSansKhmer.ttf");
  }
  const buffer = await sone(Document()).jpg();
  expect(buffer).toBeDefined();
});

test("nothing to draw is still a file in every format", async () => {
  for (const [width, height] of [
    [0, 0],
    [0, 10],
    [10, 0],
  ]) {
    const empty = sone(Column().size(width, height));
    for (const format of ["png", "jpg", "webp", "svg", "pdf"] as const) {
      expect((await empty[format]()).length).toBeGreaterThan(50);
    }
  }
});
