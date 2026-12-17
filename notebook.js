// @ts-check
// Reads a notebook's JSON (nbformat 4, or 3 read as 4) into what the
// view shows.

/**
 * @typedef {{ kind: "text", text: string, tone?: "error" | "muted" }
 *   | { kind: "markdown", text: string }
 *   | { kind: "image", mime: string, data: string }} Part
 * @typedef {{ result: number | null, parts: Part[] }} Output
 *   `result`: the execution count of an `Out [n]:` result, else null.
 * @typedef {{ type: "markdown" | "code" | "raw", source: string, count: number | null, outputs: Output[] }} Cell
 * @typedef {{ language: string | null, cells: Cell[] }} Notebook
 */

/** The most of one text output kept, in characters and lines. */
const MAX_CHARS = 8000;
const MAX_LINES = 80;
/** Image kinds windows draw, best first. */
const IMAGES = ["image/png", "image/jpeg"];

/** @param {string} text @returns {Notebook} */
export function parse(text) {
  let nb = JSON.parse(text);
  if (!nb || typeof nb !== "object") throw new Error("not a notebook");
  if (!Array.isArray(nb.cells) && Array.isArray(nb.worksheets)) nb = fromV3(nb);
  if (!Array.isArray(nb.cells)) throw new Error("no cells: not a notebook Jupyter writes (nbformat 3 or 4)");
  const language = nb.metadata?.language_info?.name ?? nb.metadata?.kernelspec?.language ?? nb.metadata?.language ?? null;
  return {
    language,
    cells: nb.cells.map((/** @type {any} */ c) => ({
      type: c.cell_type === "markdown" || c.cell_type === "raw" ? c.cell_type : "code",
      source: c.cell_type === "markdown" ? headings(joined(c.source)) : joined(c.source),
      count: typeof c.execution_count === "number" ? c.execution_count : null,
      outputs: c.cell_type === "code" && Array.isArray(c.outputs) ? c.outputs.map(output).filter(Boolean) : [],
    })),
  };
}

/** @param {any} o @returns {Output | null} */
function output(o) {
  switch (o?.output_type) {
    case "stream":
      return { result: null, parts: [{ kind: "text", text: clip(plain(joined(o.text))), tone: o.name === "stderr" ? "error" : undefined }] };
    case "error":
      return { result: null, parts: [{ kind: "text", text: clip(plain((o.traceback ?? [`${o.ename}: ${o.evalue}`]).join("\n"))), tone: "error" }] };
    case "execute_result":
    case "display_data": {
      const data = o.data ?? {};
      const result = o.output_type === "execute_result" && typeof o.execution_count === "number" ? o.execution_count : null;
      const image = IMAGES.find((m) => data[m] !== undefined);
      if (image) return { result, parts: [{ kind: "image", mime: image, data: joined(data[image]) }] };
      if (data["text/markdown"] !== undefined) return { result, parts: [{ kind: "markdown", text: joined(data["text/markdown"]) }] };
      if (data["text/plain"] !== undefined) return { result, parts: [{ kind: "text", text: clip(plain(joined(data["text/plain"]))) }] };
      const kinds = Object.keys(data);
      return { result, parts: [{ kind: "text", text: `(${kinds.join(", ") || "an output"}: not shown here)`, tone: "muted" }] };
    }
    default:
      return null;
  }
}

/** nbformat 3 → 4: as Jupyter upgrades it (`nbformat.v4.convert`), for
 * what this view shows. @param {any} nb */
function fromV3(nb) {
  /** Short output keys of v3 → MIME types. */
  /** @type {Record<string, string>} */
  const MIME = { text: "text/plain", html: "text/html", markdown: "text/markdown", latex: "text/latex", png: "image/png", jpeg: "image/jpeg", svg: "image/svg+xml", json: "application/json", javascript: "application/javascript" };
  const data = (/** @type {any} */ o) => Object.fromEntries(Object.entries(o).filter(([k]) => MIME[k]).map(([k, v]) => [MIME[k], v]));
  const output = (/** @type {any} */ o) => {
    switch (o.output_type) {
      case "pyout":
        return { output_type: "execute_result", execution_count: o.prompt_number ?? null, data: data(o) };
      case "pyerr":
        return { output_type: "error", ename: o.ename, evalue: o.evalue, traceback: o.traceback };
      case "stream":
        return { output_type: "stream", name: o.stream ?? o.name ?? "stdout", text: o.text };
      default:
        return { ...o, data: data(o) };
    }
  };
  const cells = (nb.worksheets ?? []).flatMap((/** @type {any} */ w) => w.cells ?? []).map((/** @type {any} */ c) => {
    switch (c.cell_type) {
      case "heading":
        return { cell_type: "markdown", source: `${"#".repeat(Math.min(6, c.level ?? 1))} ${joined(c.source)}` };
      case "code":
        return { cell_type: "code", source: c.input ?? c.source, execution_count: c.prompt_number ?? null, outputs: (c.outputs ?? []).map(output), language: c.language };
      default:
        return c;
    }
  });
  const language = nb.metadata?.language ?? cells.find((/** @type {any} */ c) => c.language)?.language ?? null;
  return { ...nb, cells, metadata: { ...nb.metadata, language } };
}

/** nbformat keeps multiline strings as arrays of lines. @param {unknown} s */
function joined(s) {
  return Array.isArray(s) ? s.join("") : typeof s === "string" ? s : "";
}

/** Jupyter accepts `##Title`; CommonMark wants a space. @param {string} s */
function headings(s) {
  let fenced = false;
  return s
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      return fenced ? line : line.replace(/^(#{1,6})([^#\s])/, "$1 $2");
    })
    .join("\n");
}

/** Without terminal colour codes. @param {string} s */
function plain(s) {
  return s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "");
}

/** @param {string} s */
function clip(s) {
  let out = s.replace(/\n+$/, "");
  const lines = out.split("\n");
  let cut = false;
  if (lines.length > MAX_LINES) {
    out = lines.slice(0, MAX_LINES).join("\n");
    cut = true;
  }
  if (out.length > MAX_CHARS) {
    out = out.slice(0, MAX_CHARS);
    cut = true;
  }
  return cut ? `${out}\n… (cut: open it in Jupyter for the rest)` : out;
}
