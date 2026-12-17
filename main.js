// @ts-check
// Shows a Jupyter notebook (.ipynb), read-only, the way Jupyter does:
// markdown, highlighted code cells, and their outputs (text, markdown and
// images; HTML outputs show their plain-text form). A pane opened on a file
// shows that notebook; one opened without lists the worktree's notebooks,
// and picking one opens it in a tab of its own.
import { ui, exec, readText, openView } from "atelier";
import { parse } from "./notebook.js";
import { cellNodes } from "./render.js";

/** Cells per page: a view holds at most 5000 elements and 8 MiB. */
const PAGE = 40;

/**
 * @typedef {{ files: string[], file: string | null, notebook: import("./notebook.js").Notebook | null,
 *   problem: string | null, page: number, old: boolean }} State
 */

/** @type {{ notebook: import("atelier").View<State> }} */
export const views = {
  notebook: {
    init(ctx) {
      // A service without `ctx.file` doesn't give its panes files.
      const old = tooOld() || !("file" in ctx);
      const state = { files: [], file: old ? null : ctx.file, notebook: null, problem: null, page: 0, old };
      if (old) return state;
      return ctx.file ? load(state, ctx.file) : { ...state, files: find(ctx.folder) };
    },
    render(state, ctx) {
      if (state.old || tooOld()) {
        return ui.text("This Atelier service is too old for this plugin: it lacks what the plugin needs. Update Atelier and restart its service.", { tone: "error" });
      }
      if (state.file === null) return picker(state);
      const nb = state.notebook;
      const pages = nb ? Math.max(1, Math.ceil(nb.cells.length / PAGE)) : 1;
      const start = state.page * PAGE;
      // The pane's title names the file; the bar shows its folder and the rest.
      const at = shown(state.file, ctx.folder);
      const folder = at.includes("/") ? at.slice(0, at.lastIndexOf("/")) : null;
      return ui.column(
        toolbar(
          folder && ui.text(folder, { tone: "muted", mono: true }),
          nb?.language && ui.badge(nb.language, { tone: "accent" }),
          nb && ui.badge(`${nb.cells.length} cells`, { tone: "muted" }),
          ui.button("reload", "Reload"),
        ),
        state.problem && ui.text(state.problem, { tone: "error" }),
        nb && cellNodes(nb.cells.slice(start, start + PAGE), nb.language),
        pages > 1 && ui.row(
          state.page > 0 && ui.button("previous", "Previous"),
          ui.text(`Page ${state.page + 1} of ${pages}`, { tone: "muted" }),
          state.page + 1 < pages && ui.button("next", "Next"),
        ),
      );
    },
    on(event, state, ctx) {
      // The notebook changed on disk: read it again, on the same page.
      if (event.type === "file") return reload(state);
      if (event.type !== "click") return;
      switch (event.id) {
        case "files":
          if (event.item && ctx.worktree && !ctx.checking) {
            try {
              openView("notebook", { worktree: ctx.worktree, file: event.item });
              return { ...state, problem: null };
            } catch (e) {
              return { ...state, problem: `Can't open ${event.item}: ${e instanceof Error ? e.message : e}` };
            }
          }
          break;
        case "rescan":
          return { ...state, files: find(ctx.folder), problem: null };
        case "reload":
          return reload(state);
        case "next":
          return { ...state, page: state.page + 1 };
        case "previous":
          return { ...state, page: Math.max(0, state.page - 1) };
      }
    },
  },
};

/** The plugin's files may be newer than the Atelier service running them
 * (a linked folder, a service started before an update). */
function tooOld() {
  return [ui.markdown, ui.labeled, ui.image].some((f) => typeof f !== "function");
}

/** A toolbar for the pane's title bar, or a row on a service without them.
 * @param {...import("atelier").Child} children */
function toolbar(...children) {
  return (ui.toolbar ?? ui.row)(...children);
}

/** @param {State} state */
function picker(state) {
  return ui.column(
    toolbar(ui.badge(String(state.files.length), { tone: "accent" }), ui.button("rescan", "Scan again")),
    state.problem && ui.text(state.problem, { tone: "error" }),
    state.files.length === 0 && ui.text("No .ipynb files in this worktree.", { tone: "muted" }),
    state.files.length > 500 && ui.text(`The first 500 of ${state.files.length}.`, { tone: "muted" }),
    ui.list("files", state.files.slice(0, 500).map((f) => {
      const slash = f.lastIndexOf("/");
      return { id: f, title: f.slice(slash + 1), detail: slash > 0 ? f.slice(0, slash) : undefined };
    })),
  );
}

/** The notebook read again, on the same page where it still has one.
 * @param {State} state @returns {State | undefined} */
function reload(state) {
  if (!state.file) return;
  const again = load(state, state.file);
  const pages = again.notebook ? Math.ceil(again.notebook.cells.length / PAGE) : 1;
  return { ...again, page: Math.min(state.page, Math.max(0, pages - 1)) };
}

/**
 * Read and parse the notebook at `file` (a full path).
 * @param {State} state @param {string} file
 * @returns {State}
 */
function load(state, file) {
  const base = { ...state, file, page: 0, notebook: null, problem: null };
  try {
    return { ...base, notebook: parse(readText(file)) };
  } catch (e) {
    return { ...base, problem: `Can't show ${file}: ${e instanceof Error ? e.message : e}` };
  }
}

/** `file` relative to the worktree's folder when it's in it, else its name.
 * @param {string} file @param {string | null} folder */
function shown(file, folder) {
  return folder && file.startsWith(`${folder}/`) ? file.slice(folder.length + 1) : file.slice(file.lastIndexOf("/") + 1);
}

/**
 * The notebooks under `folder`: git's tracked and untracked (not ignored)
 * files, or a bounded `find` outside a repository.
 * @param {string | null} folder
 * @returns {string[]}
 */
function find(folder) {
  if (!folder) return [];
  // NUL-separated: names as they are, not quoted.
  // Any case: Atelier opens `.IPYNB` with this plugin too.
  const git = exec("git", ["ls-files", "-z", "-co", "--exclude-standard", "--", ":(icase)*.ipynb"], { cwd: folder, timeout: 10000 });
  let names = git.stdout.split("\0");
  if (git.status !== 0) {
    const found = exec("find", [".", "-maxdepth", "6", "-iname", "*.ipynb", "-not", "-path", "*/.*", "-print0"], { cwd: folder, timeout: 10000 });
    names = found.stdout.split("\0").map((l) => l.replace(/^\.\//, ""));
  }
  return names.filter((f) => f && !f.includes(".ipynb_checkpoints/")).sort();
}
