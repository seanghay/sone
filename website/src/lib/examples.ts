import { draw } from "./draw.ts";

const sources = import.meta.glob<string>("../examples/*.js", {
  eager: true,
  query: "?raw",
  import: "default",
});
export const source = (name: string) =>
  sources[`../examples/${name}.js`].trim();

export interface Example {
  name: string;
  title: string;
  text: string;
}

export const groups: { slug: string; title: string; examples: Example[] }[] = [
  {
    slug: "text",
    title: "Text",
    examples: [
      {
        name: "styles",
        title: "Styles in one text",
        text: "Spans change part of a text. Its lines still break as one.",
      },
      {
        name: "khmer",
        title: "Khmer",
        text: "Lines end between words, also in languages without spaces.",
      },
      {
        name: "balance",
        title: "Balanced titles",
        text: "`balance` makes the lines of a title about as long as each other.",
      },
      {
        name: "menu",
        title: "Tab stops",
        text: "Tabs line up, with dots or anything else in between.",
      },
      {
        name: "autofit",
        title: "Text that fits",
        text: "Long names become smaller instead of running out of their box.",
      },
      {
        name: "float",
        title: "Text around a picture",
        text: "Anything can float at one side of a text.",
      },
    ],
  },
  {
    slug: "layout",
    title: "Layout",
    examples: [
      {
        name: "grid",
        title: "Grid",
        text: "Named areas and tracks, written as in CSS.",
      },
      {
        name: "columns",
        title: "Newspaper columns",
        text: "Text fills one column and goes on in the next.",
      },
      {
        name: "story",
        title: "Pages",
        text: "Set `page`, and a long text is divided into pages.",
      },
    ],
  },
  {
    slug: "data",
    title: "Data",
    examples: [
      {
        name: "table",
        title: "Table",
        text: "Cells have their own borders, or the table has lines everywhere.",
      },
      {
        name: "chart",
        title: "Chart",
        text: "Bars are boxes with a height from the data.",
      },
      {
        name: "ticket",
        title: "QR code",
        text: "`qrcode()` gives a picture for `Photo`.",
      },
    ],
  },
  {
    slug: "drawing",
    title: "Drawing",
    examples: [
      {
        name: "print",
        title: "Filters and blending",
        text: "They work on photos and on everything else.",
      },
      {
        name: "pattern",
        title: "Paths",
        text: "Any SVG path, with a fill, a stroke or both.",
      },
      {
        name: "gradient",
        title: "Gradients",
        text: "Linear, radial and conic, with every way CSS has to mix colors.",
      },
    ],
  },
];

/** Whole documents, which are in `examples` in the repository. */
export const documents = [
  {
    file: "invoice",
    image: "invoice.png",
    title: "Invoice",
    text: "Khmer and English, a table and a QR code.",
  },
  {
    file: "report",
    image: "report-1.png",
    title: "Report",
    text: "A chart, columns, bookmarks and page numbers.",
  },
  {
    file: "certificate",
    image: "certificate-1.png",
    title: "Certificate",
    text: "One file for each person, and long names that fit.",
  },
  {
    file: "social-image",
    image: "social-image.jpg",
    title: "Social image",
    text: "1200 × 630, with a title of any length.",
  },
];

export const allExamples = [
  "weather",
  ...groups.flatMap((group) => group.examples.map(({ name }) => name)),
];

export const drawExample = (name: string) => draw(source(name));
export const imageHref = (name: string, page: number) =>
  `/drawn/${name}-${page + 1}.webp`;
