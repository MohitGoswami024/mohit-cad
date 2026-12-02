# Fieldline

Fieldline is a small 3D CAD app that runs in the browser. You draw a flat shape, called a sketch, and extrude it into a solid part. Several parts can sit in the same scene.

This repository is `mohit-cad`. The program itself is called Fieldline so the screens and the code have one short name. It is an original app: the workflow (sketch, then a solid) is a common way to learn CAD, and the buttons, colours, and names are Fieldline's own.

Everything is in millimetres. **Z points up.** X is red, Y is green, Z is blue, same as the little legend in the status bar.

## What you can do in v1

- Start a sketch on the **XY** plane (the ground), the **YZ** plane (the right side), or the **XZ** plane (the front).
- Draw **lines**, **polylines**, **rectangles**, and **circles** with the mouse.
- Snap to a grid (1 mm, 5 mm, or 10 mm) and type sizes such as width, height, radius, or length.
- See when a shape is a **closed profile** (it has an inside, so it can become a solid). A rectangle and a circle always are. A polyline is closed when you click back on its first point. Four lines become one profile when their ends meet and there is no extra branch.
- **Extrude** a closed profile by a depth in millimetres. Positive depth follows the plane normal (on XY, that is up). You can keep several solids in one scene.
- Orbit, pan, and zoom. Fit the model in view. Jump to front, top, right, or isometric.
- Turn the grid and the coloured axes on in the 3D view, and highlight whatever you select.
- Use the feature tree on the left to select a sketch or a solid, rename it, delete it, or edit an extrusion's depth. Double-click a sketch to edit it.
- Undo and redo.
- Measure the distance between two points.
- Save the project as a JSON file and open it again.
- Download the solids as an STL file.

## How to use each tool

The status bar under the view always tells you what the current tool expects. These are the same steps in a bit more detail.

**Sketch.** Click **Sketch**, then pick a plane. XY is the easiest place to start. The view turns flat onto that plane and a grid appears. **Finish sketch** (top right) drops you back into 3D.

**Select (V).** Click a shape to select it. Click inside a closed profile to select that profile (this is what Extrude uses when a sketch has more than one). Click a solid in the 3D view, or its row in the tree.

**Line (L).** Click the start, then the end. Or type a **Length** and press **Apply** — with no click yet, the line starts at the sketch origin and runs along the sketch's X axis. Hold **Shift** while you click the end to keep the line horizontal or vertical.

**Polyline (P).** Click each corner. Click the first point again to close the loop. Press **Enter** to keep the chain open. **Backspace** removes the last point.

**Rectangle (R).** Click two opposite corners. Or type **Width** and **Height** and press **Apply**. A typed rectangle starts at the origin, (0, 0) on the sketch. Hold **Shift** for a square. Width runs along the plane's horizontal axis, height along its vertical axis. A negative number flips that direction.

**Circle (C).** Click the centre, then a point on the edge. Or type a **Radius** and press **Apply**. A typed circle is centred at the origin.

**Extrude (E).** Needs one closed profile. If the sketch has several, click the one you want first. Type a depth and click **Create solid**. **Flip direction** makes the depth negative. After the solid is created you leave the sketch so you can orbit it. Change the depth later from the properties panel on the right: type a new number and press Enter, or click **Update depth**.

**Measure (M).** Click two points. Corners of sketches and solids snap when the cursor is close. The distance is shown in millimetres. **Escape** clears it.

**Views.** Left-drag orbits. Right-drag pans. The scroll wheel zooms. **Fit (F)** frames everything. **Front (1)**, **Top (2)**, **Right (3)**, and **Iso (4)** are the standard views. Those four are available once you are out of a sketch; Fit still works while you are sketching.

**Feature tree.** Click a row to select it. Double-click a sketch to edit it, or a solid to frame the model. The **×** deletes that feature (sketches take their solids with them). Rename from the **Name** box in the properties panel. **Delete** on the keyboard deletes the selection. **Ctrl+Z** brings it back.

**Files.** **New** clears the scene (you can still undo). **Open (Ctrl+O)** reads a Fieldline JSON file. **Save (Ctrl+S)** downloads `fieldline-project.json`. **STL** downloads every solid. The properties panel can also download just the selected solid. STL is a triangle file that many 3D viewers and printers can open. The numbers in the file are millimetres.

| Key | Action |
| --- | --- |
| V, L, P, R, C, M | Select, line, polyline, rectangle, circle, measure |
| E | Extrude |
| N | New sketch |
| Ctrl+Z | Undo |
| Ctrl+Y or Ctrl+Shift+Z | Redo |
| Ctrl+S / Ctrl+O | Save / open |
| F, 1, 2, 3, 4 | Fit, front, top, right, iso |
| Shift | Lock a line to an axis, or force a square |
| Escape | Cancel the shape, dialog, or tool |
| Delete | Delete the selection |

## Run it on Windows

You need [Node.js LTS](https://nodejs.org/) (the button that says LTS). Installing Node also installs npm, which downloads the libraries this project uses. You also need [Git for Windows](https://git-scm.com/download/win) if `git` is not already installed.

Open **PowerShell** and run these commands one at a time. The last one starts a local web server and leaves that window busy, which is what you want. Leave it open while you use the app.

```powershell
git clone https://github.com/MohitGoswami024/mohit-cad.git
cd mohit-cad
npm install
npm run dev
```

When the terminal prints a local address, open this URL in **Chrome** or **Edge**:

[http://localhost:5173/mohit-cad/](http://localhost:5173/mohit-cad/)

The `/mohit-cad/` part matters. It is the same path the public site will use. Opening `http://localhost:5173/` by itself redirects there.

Stop the server with **Ctrl+C** in that PowerShell window.

To check the project on your machine:

```powershell
npm test
npm run build
```

`npm test` runs the geometry checks (snap, closed profiles, extrude, save files, STL). `npm run build` makes the `dist/` folder that GitHub Pages serves.

## How the code is organised

The app is plain TypeScript. There is no React and no server. A good way to read it is from the outside in.

| File | What it is |
| --- | --- |
| `index.html` | The empty page. Vite loads `src/main.ts` into it. |
| `src/main.ts` | Starts the app. |
| `src/app.ts` | Connects the mouse, keyboard, and buttons to the document. This is the traffic controller. |
| `src/style.css` | The layout and colours. |
| `src/types.ts` | The nouns: sketch, line, rectangle, circle, extrusion, selection. |
| `src/document.ts` | Creates, renames, and deletes those nouns. It does not know about 3D graphics. |
| `src/history.ts` | Undo and redo. Each step keeps a copy of the document. |
| `src/solids.ts` | Turns one extrusion back into a triangle mesh. |
| `src/geometry/` | Millimetre math only: vectors, planes, snapping, closed profiles, extrusion. No browser code, which is why the tests can run it directly. |
| `src/kernel/kernel.ts` | The seam where a real CAD kernel can be plugged in later. |
| `src/sketch/session.ts` | The drawing tools (click-click, Shift, typed sizes), tested without a canvas. |
| `src/viewer/viewer.ts` | The only file that uses [Three.js](https://threejs.org/). It draws whatever the document says. |
| `src/ui/` | The toolbar, feature tree, and properties panel. |
| `src/io/` | JSON save/load and binary STL. |
| `tests/` | Unit tests for the math and the file formats. |

A CAD program usually keeps two different things apart:

1. The **model** — sketches and features, stored as numbers. Fieldline's model is the `CadDocument` in `src/types.ts`.
2. The **picture** — triangles on the screen. Those are rebuilt whenever the model changes. They are not what gets saved.

That split is why editing a depth, or undoing, just changes numbers and then asks the viewer to draw again.

`src/kernel/kernel.ts` is the door for a future geometry kernel such as [replicad](https://github.com/sgenoud/replicad) (OpenCascade compiled to WebAssembly) or [manifold-3d](https://github.com/elalish/manifold). Version 1 builds meshes itself, which is enough for extrude, selection, and STL, and it does not depend on a large WASM download. A later kernel can take the same profile and plane and return a mesh. The tree and the viewer would stay.

## GitHub Pages

The site is meant to be opened at:

[https://mohitgoswami024.github.io/mohit-cad/](https://mohitgoswami024.github.io/mohit-cad/)

`.github/workflows/pages.yml` builds the app and uploads `dist/` whenever `main` changes. Vite is configured with `base: '/mohit-cad/'` so the JavaScript and CSS load from that address.

Turn the site on once, in the GitHub repo:

1. **Settings → Pages**
2. Under **Build and deployment**, set **Source** to **GitHub Actions**

The next push to `main` (or the **Deploy to GitHub Pages** workflow, run by hand from the Actions tab) publishes the site. The workflow also runs `npm test` first, so a broken geometry helper does not get deployed.

## Roadmap

Version 1 already includes a simple measure tool, JSON save/load, and STL export. The next versions go further:

- **v2:** richer measurements (angles, and distances that stay on the model), more complete project files, and STL options such as one file per part.
- **Later:** cut and pocket, fillet, holes, revolve, assemblies, and text or voice commands that create parts.

Cuts, fillets, and holes are the reason the kernel seam exists. They need real solid booleans, not just a pushed profile.
