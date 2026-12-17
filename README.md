# Notebook

A read-only Jupyter notebook viewer for Atelier. It displays Markdown, highlighted code, and saved outputs, including PNG and JPEG plots. HTML and SVG outputs use plain text when the notebook provides it.

## Install

In Atelier, go to **Settings → Plugins** and find **Notebook** under **Browse**, or use **Install from git** with `https://github.com/BafS/atelier-notebook`. Enable the plugin after installing it.

## Open a notebook

Choose **Jupyter notebook** from the command palette to browse notebooks in the current worktree. To open a specific notebook, right-click its `.ipynb` file in **Files** and choose **Open with Jupyter notebook**.

## Development

From the repository root, link and check the plugin.

```sh
ln -s "$PWD" "$(atelier plugin dir)/notebook"
atelier plugin check notebook
```
