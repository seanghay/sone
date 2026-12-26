/** Anything else could run code or open local files. */
const LINK = /^(?:(?:https?:\/\/|mailto:|tel:).|#.)/is;

/** Check where a link leads. The engine checks it again. */
export function checkLink(url: string): string {
  const link = String(url).trim();
  if (LINK.test(link)) return link;
  throw new TypeError(
    `Invalid link ${JSON.stringify(url)}. Links start with http://, https://, mailto:, tel: or #.`,
  );
}
