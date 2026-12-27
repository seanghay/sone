export interface SearchItem {
  title: string;
  category: string;
  summary: string;
  href: string;
  /** Only found by typing: there are too many to list. */
  isDetail?: boolean;
  terms?: string;
}

export function search(items: SearchItem[], input: string, limit = 12) {
  const query = input.trim().toLowerCase();
  if (!query) return items.filter((item) => !item.isDetail).slice(0, limit);
  const words = query.split(/\s+/);
  return items
    .flatMap((item, index) => {
      const title = item.title.toLowerCase();
      const readable = title.replace(/^\./, "").replace(/\(.*$/, "");
      const text =
        `${title} ${item.title.replace(/([a-z])([A-Z])/g, "$1 $2")} ${item.category} ${item.summary} ${item.terms ?? ""}`.toLowerCase();
      if (!words.every((word) => text.includes(word))) return [];
      const score =
        readable === query
          ? 0
          : readable.startsWith(query)
            ? 1
            : title.includes(query)
              ? 2
              : item.isDetail
                ? 4
                : 3;
      return [{ item, score, index }];
    })
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, limit)
    .map(({ item }) => item);
}
