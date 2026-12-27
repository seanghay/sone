import { Column, Photo, sone, Text } from "sone";
import { drawExample } from "../lib/examples.ts";

export async function GET() {
  // The fonts are loaded with the first example.
  await drawExample("weather");
  const image = Column(
    Photo(`${process.cwd()}/public/sone.svg`).height(96),
    Text("Documents and images from plain functions.")
      .size(92)
      .weight(600)
      .lineHeight(1.02)
      .letterSpacing("-0.035em"),
    Text("Sone, a layout engine for JavaScript").size(30).color("#77756f"),
  )
    .size(1200, 630)
    .padding(72)
    .justifyContent("space-between")
    .bg("#f6f3e8");
  return new Response(new Uint8Array(await sone(image).png()), {
    headers: { "content-type": "image/png" },
  });
}
