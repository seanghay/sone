/** What `scripts/test-runtimes.mjs` draws in each runtime. */
import { Column, Font, Photo, sone, Text } from "sone";
import { qrcode } from "sone/qrcode";

const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0"));

export async function draw(font) {
  await Font.load("Khmer", new Uint8Array(font));
  const document = sone(
    Column(
      Text("ភាសាខ្មែរ and English")
        .font("Khmer")
        .size(32)
        .color("oklch(60% 0.2 250)"),
      Photo(qrcode("https://example.com")).size(80),
    )
      .padding(20)
      .gap(12)
      .rounded(16)
      .bg("linear-gradient(45deg, white, gold)"),
  );
  const pixels = await document.raw();
  const start = async (output) =>
    String.fromCharCode(...(await output).subarray(0, 5));
  return {
    pixels: hex(await crypto.subtle.digest("SHA-256", pixels)).join(""),
    png: await start(document.png()),
    pdf: await start(document.pdf()),
    svg: await start(document.svg()),
  };
}
