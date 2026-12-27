/** Copy buttons, the sidebar, tabs and search. */
import { checkIcon, copyIcon } from "../lib/icons.ts";
import { type SearchItem, search } from "../lib/search.ts";

const $ = <T extends Element>(selector: string, root: ParentNode = document) =>
  root.querySelector<T>(selector);
const $$ = <T extends Element>(
  selector: string,
  root: ParentNode = document,
) => [...root.querySelectorAll<T>(selector)];

async function copy(button: HTMLElement, text: string | Promise<string>) {
  const svg = $("svg", button);
  if (!svg) return;
  try {
    // Safari allows this only while the click is handled, so the text comes later.
    const blob = Promise.resolve(text).then(
      (text) => new Blob([text], { type: "text/plain" }),
    );
    await navigator.clipboard.write([
      new ClipboardItem({ "text/plain": blob }),
    ]);
    svg.outerHTML = checkIcon;
    button.dataset.copied = "";
  } catch {
    return;
  }
  setTimeout(() => {
    const svg = $("svg", button);
    if (svg) svg.outerHTML = copyIcon;
    delete button.dataset.copied;
  }, 1600);
}

document.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLElement>(
    "[data-copy], [data-copy-page]",
  );
  if (!button) return;
  const page = button.dataset.copyPage;
  if (page)
    copy(
      button,
      fetch(page).then((response) => response.text()),
    );
  else
    copy(
      button,
      $("code", button.closest("[data-code]") ?? document)?.textContent ?? "",
    );
});

for (const tabs of $$("[data-tabs]")) {
  const buttons = $$<HTMLButtonElement>("button", tabs);
  const panels = [
    ...(tabs.nextElementSibling?.children ?? []),
  ] as HTMLElement[];
  for (const [index, button] of buttons.entries()) {
    button.addEventListener("click", () => {
      for (const [i, other] of buttons.entries())
        other.ariaPressed = `${i === index}`;
      for (const [i, panel] of panels.entries()) panel.hidden = i !== index;
    });
  }
}

/** Marks the section being read. */
function followOutline() {
  const links = $$<HTMLAnchorElement>(".outline a");
  const headings = [
    ...new Set(links.map((link) => link.hash.slice(1))),
  ].flatMap((id) => document.getElementById(decodeURIComponent(id)) ?? []);
  if (!headings.length) return;
  let current: string | undefined;
  const update = () => {
    const line = innerHeight * 0.2;
    const isAtEnd =
      scrollY > 0 &&
      scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    const heading = isAtEnd
      ? headings.at(-1)
      : headings.findLast(
          (heading) => heading.getBoundingClientRect().top <= line,
        );
    if (heading?.id === current) return;
    current = heading?.id;
    for (const link of links) {
      if (decodeURIComponent(link.hash.slice(1)) === current) {
        link.setAttribute("aria-current", "location");
        // Only the sidebar scrolls, not the page.
        const bar = link.closest<HTMLElement>(".sidebar");
        if (bar) bar.scrollTop = link.offsetTop - bar.clientHeight / 2;
      } else link.removeAttribute("aria-current");
    }
  };
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
  update();
}
followOutline();

const menu = $<HTMLElement>("#menu");
menu?.addEventListener("click", (event) => {
  if ((event.target as Element).closest("a")) menu.hidePopover();
});

function setUpSearch() {
  const dialog = $<HTMLDialogElement>("[data-search]");
  const input = dialog && $<HTMLInputElement>("input", dialog);
  const list = dialog && $<HTMLElement>(".search-results", dialog);
  if (!dialog || !input || !list) return;
  let items: Promise<SearchItem[]> | undefined;
  let active = 0;

  const select = (index: number, isKey = false) => {
    const options = [...list.children] as HTMLElement[];
    active = Math.max(0, Math.min(index, options.length - 1));
    for (const [i, option] of options.entries())
      option.ariaSelected = `${i === active}`;
    input.setAttribute("aria-activedescendant", options[active]?.id ?? "");
    if (isKey) options[active]?.scrollIntoView({ block: "nearest" });
  };
  const update = async () => {
    items ??= fetch("/search.json").then((response) => response.json());
    const results = search(await items, input.value);
    list.replaceChildren(
      ...results.map((item, i) => {
        const link = document.createElement("a");
        link.id = `result-${i}`;
        link.href = item.href;
        link.role = "option";
        link.tabIndex = -1;
        for (const [name, text] of [
          ["title", item.title],
          ["summary", item.summary],
          ["category", item.category],
        ]) {
          const part = document.createElement("span");
          part.className = `search-${name}`;
          part.textContent = text;
          link.append(part);
        }
        return link;
      }),
    );
    if (!results.length) list.textContent = `Nothing matches “${input.value}”.`;
    select(0);
  };
  const open = () => {
    if (dialog.open) return;
    input.value = "";
    dialog.showModal();
    update();
  };
  const button = $<HTMLElement>("[data-search-open]");
  button?.addEventListener("click", open);
  if (button && !/Mac|iPhone|iPad/.test(navigator.platform)) {
    const kbd = $("kbd", button);
    if (kbd) kbd.textContent = "Ctrl K";
  }
  $("[data-search-close]", dialog)?.addEventListener("click", () =>
    dialog.close(),
  );
  dialog.addEventListener("click", (event) => {
    // The dialog itself is only hit outside of what is in it.
    if (event.target === dialog || (event.target as Element).closest("a"))
      dialog.close();
  });
  input.addEventListener("input", update);
  list.addEventListener("mousemove", (event) => {
    const option = (event.target as Element).closest("a");
    if (option) select([...list.children].indexOf(option));
  });
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      select(active + (event.key === "ArrowDown" ? 1 : -1), true);
    } else if (event.key === "Enter") {
      event.preventDefault();
      (list.children[active] as HTMLElement | undefined)?.click();
    }
  });
  // Before an editor sees the key.
  addEventListener(
    "keydown",
    (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k")
        return;
      event.preventDefault();
      event.stopPropagation();
      open();
    },
    true,
  );
}
setUpSearch();
