import { searchIndex } from "../lib/search-index.ts";

export const GET = () => Response.json(searchIndex());
