# Flashy Blueprint Studio

A static GitHub Pages blueprint viewer for Industrialist. It accepts legacy Industrialist blueprint data and the `IND-` v2 code exported by `premium.txt`, parses blueprint data in the browser, and draws an interactive approximate 3D layout. Blueprint files are `.txt` only and are parsed as data, never executed.

## Features

- Paste a code or open/drop a `.txt` blueprint file.
- Interactive 3D-style preview with orbit, zoom, selectable item highlighting, item-name-based size estimates, a 2-stud grid for smaller builds, wire hints, and a searchable item list.
- Public gallery reads `Industrialist/gallery.json` and fetches blueprint files only when selected.
- Upload a blueprint and update the gallery using a fine-grained GitHub token. The token is held in the page and cleared after upload; it is not saved in browser storage or sent to a site backend.
- Static HTML, CSS, and JavaScript; no build step, server, or third-party JavaScript dependencies.

## Publish with GitHub Pages

1. Create a public repository under `Flashy-Studios` named `Industrialist-Blueprint-Studio`.
2. Add the contents of this folder to the repository root.
3. In repository **Settings → Pages**, deploy from the `main` branch and `/ (root)`.
4. Wait for Pages to publish the site. The expected URL is `https://flashy-studios.github.io/Industrialist-Blueprint-Studio/`.

The first upload creates `Industrialist/gallery.json` if it does not exist and writes blueprint files to `Industrialist/blueprints/`.

## Upload permissions

For uploads, use a fine-grained token restricted to this one repository with **Contents: Read and write**. Do not embed a shared token in this public site. The token field is only for a contributor's own token; collaborators need write access to the repository. Public repositories expose uploaded blueprint data to everyone.

## Preview limits

Blueprint data provides item paths and placement transforms, but not the game models or their bounds. The preview uses saved positions and rotations, with rough size estimates inferred from item names and category-colored shapes; it is not an exact render. Click an item row to highlight those placements. Prices are not encoded, so they are reported as unavailable. No game placement is performed.

