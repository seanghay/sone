/**
 * Makes the examples on the home page editable. They come drawn: the engine is
 * only loaded when someone goes to the code.
 */
import { highlight } from "../lib/highlight.ts";
import { encode } from "./share.ts";

const engine = () => import("./engine.ts");

for (const live of document.querySelectorAll<HTMLElement>("[data-live]")) {
  const code = live.querySelector("code");
  const figure = live.querySelector<HTMLElement>(".live-figure");
  const status = live.querySelector<HTMLElement>(".live-status");
  const time = live.querySelector<HTMLElement>(".live-time");
  const link = live.querySelector<HTMLAnchorElement>("[data-playground]");
  if (!code || !figure || !status || !time || !link) continue;

  // A field with invisible text over the colored code, which follows it.
  const field = document.createElement("textarea");
  field.value = code.textContent ?? "";
  field.spellcheck = false;
  field.autocapitalize = "off";
  field.autocomplete = "off";
  field.ariaLabel = "Code of the example";
  code.parentElement?.append(field);

  live.addEventListener(
    "pointerenter",
    () => engine().then(({ prepare }) => prepare()),
    { once: true },
  );
  field.addEventListener(
    "focus",
    () => engine().then(({ prepare }) => prepare()),
    { once: true },
  );

  field.addEventListener("input", async () => {
    // A line at the end that is empty has no height otherwise.
    code.innerHTML = `${highlight(field.value, "js")}\n`;
    const { draw, duration, showPages } = await engine();
    const reply = await draw(field.value);
    if (!reply) return;
    const isError = "error" in reply;
    live.toggleAttribute("data-error", isError);
    status.textContent = isError ? reply.error : (reply.warnings[0] ?? "");
    if ("pages" in reply) {
      await showPages(figure, reply.pages);
      time.textContent = duration(reply.time);
    }
    link.href = `/playground#code=${await encode(field.value)}`;
  });
  field.addEventListener("keydown", (event) => {
    if (
      event.key !== "Enter" ||
      event.isComposing ||
      event.metaKey ||
      event.ctrlKey
    )
      return;
    const before = field.value.slice(0, field.selectionStart);
    const indent = /[ \t]*/.exec(
      before.slice(before.lastIndexOf("\n") + 1),
    )?.[0];
    if (!indent) return;
    event.preventDefault();
    // Unlike a new value, this can be undone.
    document.execCommand("insertText", false, `\n${indent}`);
  });
}
