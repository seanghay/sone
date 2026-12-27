import type { APIRoute } from "astro";
import { allExamples, drawExample } from "../../lib/examples.ts";

export async function getStaticPaths() {
  const pages = await Promise.all(
    allExamples.map(async (name) =>
      (await drawExample(name)).map((_, i) => ({
        params: { file: `${name}-${i + 1}` },
        props: { name, i },
      })),
    ),
  );
  return pages.flat();
}

export const GET: APIRoute = async ({ props }) =>
  new Response(new Uint8Array((await drawExample(props.name))[props.i].bytes), {
    headers: { "content-type": "image/webp" },
  });
