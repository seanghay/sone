import type { APIRoute } from "astro";
import { docs, getDoc } from "../lib/docs.ts";
import type { PageId } from "../lib/site.ts";

export const getStaticPaths = () =>
  docs.map(({ id }) => ({ params: { page: id } }));

export const GET: APIRoute = ({ params }) =>
  new Response(getDoc(params.page as PageId).text, {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
