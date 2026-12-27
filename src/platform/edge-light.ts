/** The Edge Runtime of Next.js and Vercel, where `?module` compiles the file. */
import wasm from "../../prebuilt/sone.wasm?module";
import { edge } from "./edge.ts";

export const platform = edge(wasm);
