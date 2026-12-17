// @ts-check
// Draws a notebook's cells the way Jupyter does: markdown as text, code in
// a highlighted box with `In [n]:` in the margin, outputs under it.
import { ui } from "atelier";

/** The most image data on one page: a whole view may be 8 MiB. */
const IMAGE_BUDGET = 6 * 1024 * 1024;

/**
 * @param {import("./notebook.js").Cell[]} cells
 * @param {string | null} language
 * @returns {import("atelier").Child[]}
 */
export function cellNodes(cells, language) {
  let budget = IMAGE_BUDGET;
  return cells.map((cell) => {
    if (cell.type === "markdown") return ui.labeled("", ui.markdown(cell.source));
    if (cell.type === "raw") return ui.labeled("", ui.text(cell.source, { mono: true, tone: "muted" }));
    return [
      ui.labeled(`In [${cell.count ?? " "}]:`, ui.code(cell.source, { language: language ?? undefined })),
      cell.outputs.map((out) =>
        ui.labeled(
          out.result === null ? "" : { text: `Out[${out.result}]:`, tone: "error" },
          out.parts.map((part) => {
            switch (part.kind) {
              case "markdown":
                return ui.markdown(part.text);
              case "image":
                if (part.data.length > budget) return ui.text("(an image: too much for one page; see the next page or Jupyter)", { tone: "muted" });
                budget -= part.data.length;
                return ui.image(part.mime, part.data);
              default:
                return ui.text(part.text, { mono: true, tone: part.tone });
            }
          }),
        ),
      ),
    ];
  });
}
