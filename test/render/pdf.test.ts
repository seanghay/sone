import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  Column,
  Link,
  List,
  ListItem,
  Path,
  type PdfOptions,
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
} from "../../src/index.ts";
import { field, pdfString, readPdf, tagTree } from "../fixtures/pdf.ts";

const image = (name: string) =>
  fileURLToPath(new URL(`../fixtures/images/${name}`, import.meta.url));

const pdf = (
  node: SoneNode,
  options?: PdfOptions,
  config: SoneRenderConfig = {},
) => sone(node, config).pdf(options);

const tags = async (node: SoneNode) =>
  tagTree(await pdf(node, { tagged: true })).slice(1);

const links = (bytes: Uint8Array) =>
  readPdf(bytes)
    .find(/\/Subtype\s*\/Link/)
    .map(({ source }) => ({
      url: field(source.replace("/S /URI", ""), "URI"),
      dest: field(source, "Dest"),
      rect: (field(source, "Rect")?.match(/-?[\d.]+/g) ?? []).map(Number),
    }));

/** What the glyphs of a document stand for, as far as fonts say so. */
const unicode = (bytes: Uint8Array) => {
  const { objects } = readPdf(bytes);
  const streams = objects.map(({ stream }) => stream ?? "");
  const mapped = streams
    .filter((stream) => stream.includes("begincmap"))
    .flatMap((stream) => [...stream.matchAll(/^<\w+> (<\w+>)$/gm)])
    .map((match) => pdfString(`<FEFF${match[1].slice(1)}`));
  const replaced = streams
    .flatMap((stream) => [
      ...stream.matchAll(/ActualText (<[^>]*>|\([^)]*\))/g),
    ])
    .map((match) => pdfString(match[1].replaceAll(" ", "")));
  return { mapped, replaced };
};

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

test("writes facts about the document", async () => {
  const options: PdfOptions = {
    title: "របាយការណ៍ (2026)",
    author: "Someone",
    subject: "Money",
    keywords: ["a", "b"],
    lang: "km",
    created: new Date("2026-01-02T03:04:05Z"),
    modified: new Date("2026-02-03T04:05:06Z"),
  };
  for (const config of [{}, { pageHeight: 50 }]) {
    const { find } = readPdf(await pdf(Text("Hi"), options, config));
    const [{ source }] = find(/\/Title/);
    const text = (key: string) => pdfString(field(source, key) as string);
    expect(text("Title")).toBe("របាយការណ៍ (2026)");
    expect(text("Author")).toBe("Someone");
    expect(text("Subject")).toBe("Money");
    expect(text("Keywords")).toBe("a, b");
    expect(text("CreationDate")).toMatch(/^D:20260102030405/);
    expect(text("ModDate")).toMatch(/^D:20260203040506/);
    expect(field(find(/\/Type\s*\/Catalog/)[0].source, "Lang")).toBe("(km)");
  }
});

test("writes the same file each time", async () => {
  const bytes = await pdf(Text("Hi"));
  expect(readPdf(bytes).text).not.toContain("CreationDate");
  expect(Buffer.from(await pdf(Text("Hi"))).equals(bytes)).toBe(true);
});

test("refuses dates that are none", async () => {
  await expect(pdf(Text("Hi"), { created: new Date("?") })).rejects.toThrow(
    "The created date of a PDF must be a valid Date.",
  );
});

test("quality makes photos smaller, on one page or several", async () => {
  const photo = () => Photo(image("kouprey.jpg")).size(200, 150);
  for (const config of [{}, { pageHeight: 200 }]) {
    const full = await pdf(photo(), {}, config);
    expect(await pdf(photo(), { quality: 1 }, config)).toHaveLength(
      full.length,
    );
    const small = await pdf(photo(), { quality: 0.4 }, config);
    expect(small.length).toBeLessThan(full.length / 3);
    expect(readPdf(small).text).toContain("/DCTDecode");
  }
});

const size = (bytes: Uint8Array) => {
  const [{ source }] = readPdf(bytes).find(/\/Type\s*\/Page\b(?!s)/);
  const box = field(source, "MediaBox")
    ?.match(/[\d.]+/g)
    ?.map(Number);
  return box?.slice(2);
};

test("a pixel is 0.75 points, so A4 is as large as A4", async () => {
  const node = () => Column(Text("Hi")).size(794, 1123);
  expect(size(await pdf(node()))).toEqual([595.5, 842.25]);
  const pages = { width: 816, pageHeight: 1056 };
  const long = Column().height(3000).bg("red");
  expect(size(await pdf(long, {}, pages))).toEqual([612, 792]);
  // The same with sharper shadows, and for something small.
  expect(size(await pdf(node(), { density: 3 }))).toEqual([595.5, 842.25]);
  expect(size(await pdf(Column().size(10, 4)))).toEqual([7.5, 3]);
  const canvas = await sone(node()).canvas();
  expect(size(canvas.toBuffer("pdf"))).toEqual([595.5, 842.25]);
});

test("density is for what becomes pixels", async () => {
  const node = () => Column().size(100).bg("red").blur(8);
  const once = await pdf(node());
  const twice = await pdf(node(), { density: 3 });
  const width = (bytes: Uint8Array) =>
    Math.max(
      ...readPdf(bytes)
        .find(/\/Subtype\s*\/Image/)
        .map(({ source }) => Number(field(source, "Width"))),
    );
  expect(width(twice) / width(once)).toBeCloseTo(3, 0);
});

test("canvases take the options too, but have no tags", async () => {
  const canvas = await sone(Text("Hi")).canvas();
  for (const bytes of [
    canvas.toBuffer("pdf", { title: "Mine" }),
    await canvas.toBufferAsync("pdf", { title: "Mine" }),
  ]) {
    expect(readPdf(bytes).text).toContain("/Title (Mine)");
  }
  expect(() => canvas.toBuffer("pdf", { tagged: true })).toThrow(
    "Use sone(node).pdf()",
  );
});

test("text can be read, whatever its glyphs look like", async () => {
  const latin = unicode(await pdf(Text("Office").font("GoogleSans")));
  expect(latin.mapped).toContain("ffi");
  const caps = unicode(await pdf(Text("Caps").smallCaps().font("GoogleSans")));
  expect(caps.mapped).toEqual(expect.arrayContaining(["a", "p", "s"]));
  const khmer = unicode(await pdf(Text("ព្រះ").font("NotoSansKhmer")));
  expect(khmer.replaced).toContain("ព្រ");
  const gradient = Text("Office").font("GoogleSans").textScale(0.8);
  gradient.color("linear-gradient(red, blue)");
  expect(unicode(await pdf(gradient)).mapped).toContain("ffi");
});

test("Arabic letters keep their shapes, which readers understand", async () => {
  const text = Text("العالم").font("NotoSansArabic").direction("rtl");
  const { mapped, replaced } = unicode(await pdf(text));
  expect(replaced).toEqual([]);
  const word = "ﺎﻟﻌﺎﻟﻢ";
  expect(mapped).toEqual(expect.arrayContaining([...new Set(word)]));
});

test("words stay apart where a line ends", async () => {
  const text = Text("aaaa bbbb").font("GeistMono").size(10).width(30);
  const { mapped } = unicode(await pdf(text));
  expect(mapped).toContain(" ");
  // There is nothing to keep apart here.
  const single = unicode(await pdf(Text("aaaa").font("GeistMono")));
  expect(single.mapped).not.toContain(" ");
});

test("links have a rectangle for each line", async () => {
  const text = Text("aa ", Link("bb cc", "https://a.com/?b=1&c"), " dd");
  const one = links(await pdf(text.font("GeistMono").size(10)));
  expect(one).toHaveLength(1);
  expect(one[0].url).toBe("(https://a.com/?b=1&c)");
  // Letters are 6 pixels wide.
  const [left, bottom, right, top] = one[0].rect;
  expect(left).toBeCloseTo(18 * 0.75, 0);
  expect(right).toBeCloseTo(48 * 0.75, 0);
  expect(top - bottom).toBeGreaterThan(9 * 0.75);

  const wrapped = Text("aa ", Link("bb cc", "https://a.com"), " dd");
  const two = links(await pdf(wrapped.font("GeistMono").size(10).width(33)));
  expect(two).toHaveLength(2);
  expect(two[0].rect[0]).toBeCloseTo(18 * 0.75, 0);
  expect(two[1].rect[0]).toBeCloseTo(0, 0);
});

test("links next to each other stay apart", async () => {
  const text = Text(Link("a", "https://a.com"), Link("b", "https://a.com"));
  expect(links(await pdf(text.font("GeistMono")))).toHaveLength(2);
});

test("any node can be a link, where it is drawn", async () => {
  const node = Column(
    Column().size(20, 10).link("mailto:me@a.com").translateX(30),
    Photo(image("check.svg")).size(10).link("tel:+85512"),
    Text("Hi").link("https://a.com"),
  ).alignItems("flex-start");
  const [box, photo, text] = links(await pdf(node, {}, { width: 100 }));
  expect(box.url).toBe("(mailto:me@a.com)");
  expect(box.rect[0]).toBeCloseTo(30 * 0.75);
  expect(box.rect[2]).toBeCloseTo(50 * 0.75);
  expect(photo.url).toBe("(tel:+85512)");
  expect(text.url).toBe("(https://a.com)");
});

test("links are only on the page their text is on", async () => {
  const line = (n: number) =>
    Text(Link(`Line ${n}`, `https://a.com/${n}`))
      .size(10)
      .height(40);
  const node = () => Column(...Array.from({ length: 6 }, (_, i) => line(i)));
  for (const margin of [0, 10]) {
    const config = { width: 100, pageHeight: 80 + margin * 2, margin };
    const found = links(await pdf(node(), {}, config));
    expect(found).toHaveLength(6);
  }
});

test("links lead to places in the document", async () => {
  const node = () =>
    Column(
      Text("See ", Link("the end", "#The end (2)")).height(100),
      Column(Text("Go")).height(70).link("#The end (2)"),
      Text("End").height(50).anchor("The end (2)"),
    );
  const config = { width: 100, pageHeight: 100 };
  const { find } = readPdf(await pdf(node(), {}, config));
  const found = links(await pdf(node(), {}, config));
  expect(found).toHaveLength(2);
  for (const { dest } of found) expect(dest).toMatch(/^\/The#20end/);
  const [{ source }] = find(/\/The#20end.*XYZ/s);
  // It is on the last of two pages.
  const pages = find(/\/Type\s*\/Page\b(?!s)/);
  const page = source.match(/\[\s*(\d+) 0 R\s*\/XYZ/)?.[1];
  expect(pages.map(({ id }) => id).indexOf(Number(page))).toBe(1);

  const header = Text(Link("Top", "#The end (2)"));
  const all = links(
    await pdf(node(), {}, { ...config, pageHeight: 120, header }),
  );
  expect(all.length).toBeGreaterThan(3);
});

test("says when a link leads nowhere", async () => {
  await expect(pdf(Text(Link("a", "#gone")))).rejects.toThrow(
    'There is a link to "#gone", but nothing has .anchor("gone").',
  );
  await expect(sone(Column().link("#gone")).png()).rejects.toThrow("#gone");
  const twice = Column(Text("a").anchor("x"), Text("b").anchor("x"));
  await expect(pdf(twice)).rejects.toThrow('Two nodes have .anchor("x").');
  const header = Text("a").anchor("x");
  await expect(
    pdf(Text("Hi"), {}, { pageHeight: 100, header }),
  ).rejects.toThrow("in a header or footer");
  expect(() => Column().anchor("")).toThrow("An anchor needs a name.");
});

test("refuses links that could run or open something", async () => {
  for (const url of [
    "javascript:alert(1)",
    " JavaScript:alert(1)",
    "java\nscript:alert(1)",
    "data:text/html,a",
    "file:///etc/passwd",
    "/etc/passwd",
    "example.com",
    "sone:0001:00",
    "https://",
    "#",
    "",
  ]) {
    expect(() => Link("a", url)).toThrow("Links start with");
    expect(() => Column().link(url)).toThrow("Links start with");
    // Nor by way of the props.
    const node = Column().size(10);
    Object.assign(node.props, { link: url });
    await expect(pdf(node), url).rejects.toThrow();
  }
  const [{ url }] = links(await pdf(Text(Link("a", "https://a.com/é) <b>"))));
  expect(url).toBe("(https://a.com/%C3%A9\\)%20%3Cb%3E)");
});

test("SVGs have links as well", async () => {
  const node = () =>
    Column(
      Text(Link("a", 'https://a.com/?a=1&b="')),
      Text(Link("b", "#x<y")),
      Column().size(10).bg("red").anchor("x<y").opacity(0.5),
    );
  const svg = Buffer.from(await sone(node()).svg()).toString();
  expect(svg).toContain('<a xlink:href="https://a.com/?a=1&amp;b=%22">');
  expect(svg).toContain('<a xlink:href="#x&lt;y">');
  expect(svg).toMatch(/<g id="x&lt;y">\s*<g opacity="0.5">/);
  expect(svg.match(/<g\b/g)?.length).toBe(svg.match(/<\/g>/g)?.length);
  expect(svg).not.toContain("sone:");
});

test("images are the same with links, anchors and alternative texts", async () => {
  const plain = Column(Text("Hello ", Span("you")), Column().size(9).bg("red"));
  const marked = Column(
    Text("Hello ", Link("you", "https://a.com")).heading(1).anchor("a"),
    Column().size(9).bg("red").alt("A box").link("#a"),
  );
  const raw = async (node: SoneNode) => Buffer.from(await sone(node).raw());
  expect((await raw(marked)).equals(await raw(plain))).toBe(true);
});

test("tags say what the parts are", async () => {
  const [column] = [
    Column(
      Text("Title").heading(1),
      Row(Text("One"), Column(Text("Two"))),
      List(ListItem(Text("a")), ListItem(Text("b"), List(ListItem(Text("c"))))),
      Table(
        TableRow(TableCell(Text("h")).header(), TableCell(Text("i")).header()),
        TableRow(TableCell(Text("j")), TableCell()),
      ),
      Photo(image("check.svg")).size(10).alt("Done"),
      Column(Text("Not read out")).alt("A chart"),
      Column(Text("Decoration")).alt(""),
      Path("M0 0L9 9Z").fill("red"),
      Text("See ", Link("this", "https://a.com"), "."),
      Text("Key ", Column(Text("Ctrl")), "."),
      Text("Whole").link("https://a.com"),
    ),
  ];
  expect(await tags(column)).toEqual([
    ["H1"],
    ["P"],
    ["P"],
    [
      "L",
      ["LI", ["Lbl"], ["LBody", ["P"]]],
      [
        "LI",
        ["Lbl"],
        ["LBody", ["P"], ["L", ["LI", ["Lbl"], ["LBody", ["P"]]]]],
      ],
    ],
    [
      "Table",
      ["TR", ["TH", ["P"]], ["TH", ["P"]]],
      // An empty cell still takes its place.
      ["TR", ["TD", ["P"]], ["TD"]],
    ],
    ["Figure"],
    ["Figure"],
    ["P", ["Link"]],
    ["P", ["Span"]],
    ["P", ["Link", ["Span"]]],
  ]);
  expect(warn).not.toHaveBeenCalled();
});

test("tags have what goes with them", async () => {
  const table = Table(
    TableRow(TableCell(Text("a")).header("row").colspan(2).rowspan(3)),
  );
  const node = Column(table, Path("M0 0L9 9Z").fill("red").alt("(A) line"));
  const { find } = readPdf(await pdf(node, { tagged: true }));
  const [{ source: cell }] = find(/\/S\s*\/TH/);
  expect(cell).toMatch(/\/ColSpan\s+2/);
  expect(cell).toMatch(/\/RowSpan\s+3/);
  expect(cell).toMatch(/\/Scope\s*\/Row/);
  const [{ source: figure }] = find(/\/S\s*\/Figure/);
  expect(pdfString(field(figure, "Alt") as string)).toBe("(A) line");
});

test("tags are only there when asked for", async () => {
  const node = () => Text("Title").heading(1);
  const plain = readPdf(await pdf(node())).text;
  expect(plain).not.toContain("StructTreeRoot");
  expect(plain).not.toContain("Outlines");
});

test("paragraphs on two pages have one tag, and bands have none", async () => {
  const text = Column(Text("word ".repeat(60)).size(10)).width(100);
  const band = () => Text("Band").size(10);
  const config = { pageHeight: 80, header: band, footer: band };
  const bytes = await pdf(text, { tagged: true }, config);
  expect(tagTree(bytes)).toEqual(["Document", ["P"]]);
  const [{ source }] = readPdf(bytes).find(/\/S\s*\/P\b/);
  expect(source).toContain("/MCR");
});

test("warns about photos without a description", async () => {
  await pdf(Photo(image("check.svg")).size(10), { tagged: true });
  expect(warn).toHaveBeenCalledWith(
    expect.stringContaining("A photo has no .alt() text"),
  );
});

test("headings become bookmarks", async () => {
  const node = Column(
    Text("One ", Link("two", "https://a.com"), " three").heading(1),
    Text("Nested").heading(2),
    Text("ចុងក្រោយ").font("NotoSansKhmer").heading(1),
  );
  const { find } = readPdf(await pdf(node, { bookmarks: true }));
  const titles = find(/\/Dest\s*\[[\s\S]*\/Title|\/Title[\s\S]*\/Dest/)
    .filter(({ source }) => source.includes("/Parent"))
    .map(({ source }) => pdfString(field(source, "Title") as string));
  expect(titles.sort()).toEqual(["Nested", "One two three", "ចុងក្រោយ"]);

  await pdf(Text("Hi"), { bookmarks: true });
  expect(warn).toHaveBeenCalledWith(
    expect.stringContaining("There are no bookmarks"),
  );
  expect(() => Text("a").heading(7 as 1)).toThrow("level of 1 to 6");
});

test("PDF/A has its metadata", async () => {
  const options = { pdfA: true, title: "Mine", created: new Date(0) };
  const { objects, find } = readPdf(await pdf(Text("Hi"), options));
  const xml = objects.map(({ stream }) => stream ?? "").join();
  expect(xml).toMatch(/pdfaid:part(="|>)2/);
  expect(xml).toMatch(/pdfaid:conformance(="|>)B/);
  expect(find(/\/OutputIntents/)).toHaveLength(1);
});

test("SVG photos stay shapes, unless they have hard edges", async () => {
  const photo = () => Photo(image("check.svg")).size(300);
  const images = async (node: SoneNode) =>
    readPdf(await pdf(node)).find(/\/Subtype\s*\/Image/).length;
  expect(await images(photo())).toBe(0);
  expect(await images(Column().size(300).bg(photo()))).toBe(0);
  expect(await images(photo().imageRendering("pixelated"))).toBeGreaterThan(0);
  const jpg = Photo(await readFile(image("kouprey.jpg"))).size(30);
  expect(await images(jpg)).toBeGreaterThan(0);
});

test("text defaults keep links out of it", async () => {
  const node = TextDefault(Text(Link("a", "https://a.com"), "b"), Text("c"));
  expect(links(await pdf(node.size(20)))).toHaveLength(1);
});

test("pages are as large as they should be, whatever the density", async () => {
  const sizeOf = async (width: number, height: number, options: PdfOptions) => {
    const [{ source }] = readPdf(
      await pdf(Column().size(width, height).bg("red"), options),
    ).find(/\/Type\s*\/Page\b(?!s)/);
    return field(source, "MediaBox")
      ?.match(/[\d.]+/g)
      ?.slice(2)
      .map(Number);
  };
  for (const density of [1, 1.5, 2, 3]) {
    for (const [width, height] of [
      [100, 50],
      [793.701, 1122.52],
      [100.4, 33.3],
      [0.5, 2000.7],
    ]) {
      const [w, h] = (await sizeOf(width, height, { density })) ?? [];
      // Nothing is smaller than a pixel.
      expect(Math.abs(w - Math.max(width, 1) * 0.75)).toBeLessThan(0.02);
      expect(Math.abs(h - height * 0.75)).toBeLessThan(0.02);
    }
  }
});

test("text that cannot be seen cannot be read either", async () => {
  const words = async (color: string) => {
    const { mapped, replaced } = unicode(
      await pdf(Column(Text("Seen"), Text("hidZQ").color(color))),
    );
    return [...mapped, ...replaced].join("");
  };
  expect(await words("black")).toContain("Z");
  for (const color of ["transparent", "rgba(255, 0, 0, 0)", "#ff000000"]) {
    expect(await words(color)).not.toContain("Z");
  }
  // What is only faint is still there.
  expect(await words("rgba(0, 0, 0, 0.02)")).toContain("Z");
  // An outline can be seen, even if the inside cannot.
  const outlined = Text("Z").color("transparent").strokeColor("red");
  const { mapped } = unicode(await pdf(outlined.strokeWidth(1)));
  expect(mapped).toContain("Z");
});

test("transparent text still takes its room", async () => {
  const width = async (color: string) =>
    (await sone(Text("Hello").color(color)).canvas()).width;
  expect(await width("transparent")).toBe(await width("black"));
});

test("justified letters can be read as before", async () => {
  const khmer = "ព្រះរាជាណាចក្រកម្ពុជាជាប្រទេសមួយស្ថិតនៅអាស៊ីអាគ្នេយ៍មាន";
  const text = () =>
    Text(khmer).font("NotoSansKhmer").size(16).width(300).align("justify");
  const letters = async (node: SoneNode) => {
    const { mapped, replaced } = unicode(await pdf(node));
    return new Set([...mapped, ...replaced].join(""));
  };
  const spread = await letters(text().textJustify("inter-character"));
  expect(spread).toEqual(await letters(text()));
  expect(spread.size).toBeGreaterThan(20);
});
