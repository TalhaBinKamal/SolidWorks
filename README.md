# SolidCAD

An independent browser-based CAD prototype built with Three.js and three-bvh-csg. Requires WebGL 2 and a desktop browser. No server or login required.

Run `npm ci` and `npm run dev`. Run `npm test` with the dev server running and Chromium installed at /usr/bin/chromium, or set CHROMIUM to its path. Build static files with `npm run build`. GitHub Pages serves the contents of dist from the gh-pages branch.

## First part

1. File → New. Select Front, Top or Right Plane in the tree.
2. Choose Sketch and Rectangle. Click two corners. For Polygon or Line, press Enter to finish or click the first point to close.
3. Smart Dimension edits profile dimensions. Extruded Boss/Base adds depth along the plane normal. To cut, draw a second profile and choose Extruded Cut with an overlapping depth and offset.
4. Double-click a feature to edit. Use Assembly to duplicate bodies or insert another saved project. Move Component accepts millimeters and Euler angles in degrees. Mate places bounding faces or centers along a global axis once.
5. Save downloads an editable .scadweb project. Open replaces the current model. The browser stores only the latest workspace locally. Export STL saves visible solid meshes in a single file.

Drag to rotate, right-drag to pan, scroll to zoom, F to fit. Ctrl+Z and Ctrl+Y undo and redo.

## Scope

This is a mesh-based prototype with independent bodies. It does not implement native SOLIDWORKS formats, parametric constraints, associative mates, technical drawing sheets or manufacturing validation. Intersections and coincident faces may require inspection before printing. Dimensions of the sample features are independent. Use trusted project files.
