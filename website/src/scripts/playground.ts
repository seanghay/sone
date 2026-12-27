import { indentWithTab } from "@codemirror/commands";
import { javascript } from "@codemirror/lang-javascript";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { highlight } from "../lib/highlight.ts";
import {
  draw,
  duration,
  type Format,
  prepare,
  type Reply,
  showPages,
} from "./engine.ts";
import { decode, encode } from "./share.ts";

const get = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const samples: Record<string, string> = JSON.parse(
  get("samples").textContent ?? "{}",
);
const picker = get<HTMLSelectElement>("sample");
const status = get("status");
const time = get("time");
const views = {
  image: get("view-image"),
  pdf: get<HTMLIFrameElement>("view-pdf"),
  text: get("view-text"),
};
const runButton = get<HTMLButtonElement>("run");
const download = get<HTMLAnchorElement>("download");

let format: Format = "image";
/** Code from a link runs only when asked, as somebody else wrote it. */
let isTrusted = true;

const color = (name: string) => `var(--syn-${name})`;
const colors = HighlightStyle.define([
  { tag: tags.comment, color: color("comment") },
  { tag: [tags.string, tags.special(tags.string)], color: color("string") },
  {
    tag: [
      tags.keyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
      tags.controlKeyword,
      tags.operatorKeyword,
    ],
    color: color("keyword"),
  },
  { tag: [tags.number, tags.bool, tags.null], color: color("number") },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: color("function"),
  },
  { tag: tags.propertyName, color: color("function") },
  {
    tag: [tags.punctuation, tags.operator, tags.bracket],
    color: color("punctuation"),
  },
]);

const phone = matchMedia("(max-width: 760px)");
const wrapping = new Compartment();
const editor = new EditorView({
  parent: get("editor"),
  state: EditorState.create({
    extensions: [
      basicSetup,
      keymap.of([indentWithTab, { key: "Mod-Enter", run: trust }]),
      javascript(),
      syntaxHighlighting(colors),
      wrapping.of(phone.matches ? EditorView.lineWrapping : []),
      EditorView.contentAttributes.of({ "aria-label": "Code" }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged)
          changed(
            update.transactions.some((transaction) =>
              transaction.isUserEvent("select.sample"),
            ),
          );
      }),
    ],
  }),
});
phone.addEventListener("change", () =>
  editor.dispatch({
    effects: wrapping.reconfigure(phone.matches ? EditorView.lineWrapping : []),
  }),
);

const code = () => editor.state.doc.toString();
let pending: ReturnType<typeof setTimeout>;

function changed(isSample: boolean) {
  if (!isSample && picker.value) picker.value = "";
  clearTimeout(pending);
  pending = setTimeout(render, 120);
}
function trust() {
  isTrusted = true;
  runButton.hidden = true;
  render();
  return true;
}
function say(text: string, state = "") {
  status.textContent = text;
  status.dataset.state = state;
}

let address: string | undefined;
function offer(content: BlobPart, type: string, extension: string) {
  if (address) URL.revokeObjectURL(address);
  address = URL.createObjectURL(new Blob([content], { type }));
  download.href = address;
  download.download = `sone.${extension}`;
  download.removeAttribute("aria-disabled");
  return address;
}

async function show(reply: Reply) {
  if ("error" in reply) return say(reply.error, "error");
  if ("pages" in reply) {
    offer(reply.pages[0].bytes, "image/png", "png");
    await showPages(views.image, reply.pages);
  } else if ("file" in reply) {
    views.pdf.src = offer(reply.file, "application/pdf", "pdf");
  } else {
    offer(
      reply.text,
      format === "svg" ? "image/svg+xml" : "application/json",
      format === "svg" ? "svg" : "json",
    );
    views.text.innerHTML = highlight(
      reply.text,
      format === "metadata" ? "js" : "",
    );
  }
  views.image.hidden = !("pages" in reply);
  views.pdf.hidden = !("file" in reply);
  views.text.hidden = !("text" in reply);
  time.textContent = `Drawn in ${duration(reply.time)}`;
  say(reply.warnings[0] ?? "", reply.warnings.length ? "warning" : "");
}

let isLoaded = false;
async function render() {
  if (!isTrusted) return;
  if (!isLoaded) say("Loading the engine…");
  const reply = await draw(code(), format);
  if (!reply) return;
  isLoaded = true;
  await show(reply);
}

for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-format]",
)) {
  button.addEventListener("click", () => {
    format = button.dataset.format as Format;
    for (const other of document.querySelectorAll<HTMLButtonElement>(
      "[data-format]",
    ))
      other.ariaPressed = `${other === button}`;
    render();
  });
}
for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-panel]",
)) {
  button.addEventListener("click", () => {
    get("playground").dataset.shown = button.dataset.panel;
    for (const other of document.querySelectorAll<HTMLButtonElement>(
      "[data-panel]",
    ))
      other.ariaPressed = `${other === button}`;
  });
}

function open(text: string) {
  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: text },
    userEvent: "select.sample",
  });
}
picker.addEventListener("change", () => {
  if (!picker.value) return;
  history.replaceState(null, "", `#${picker.value}`);
  isTrusted = true;
  runButton.hidden = true;
  open(samples[picker.value]);
});
runButton.addEventListener("click", trust);

const share = get<HTMLButtonElement>("share");
share.addEventListener("click", async () => {
  history.replaceState(null, "", `#code=${await encode(code())}`);
  const label = share.querySelector("span");
  if (!label) return;
  try {
    await navigator.clipboard.writeText(location.href);
    label.textContent = "Copied";
  } catch {
    label.textContent = "In the address bar";
  }
  setTimeout(() => {
    label.textContent = "Share";
  }, 1600);
});

async function start() {
  const hash = location.hash.slice(1);
  if (hash.startsWith("code=")) {
    try {
      const text = await decode(hash.slice(5));
      isTrusted = false;
      picker.value = "";
      runButton.hidden = false;
      open(text);
      say("This code came with the link. Read it, then run it.");
      return;
    } catch {
      say("The code in this link is not complete.", "error");
      return;
    }
  }
  prepare();
  picker.value = hash in samples ? hash : "weather";
  open(samples[picker.value]);
}
addEventListener("hashchange", start);
start();
