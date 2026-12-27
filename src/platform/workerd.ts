/** Cloudflare Workers, which only run WebAssembly that was deployed with them. */
import wasm from "../../prebuilt/sone.wasm";
import { edge } from "./edge.ts";

export const platform = edge(wasm);
