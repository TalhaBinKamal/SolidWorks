# SOLIDWORKS 2014 Web Workspace

[![CAD checks](https://github.com/TalhaBinKamal/SolidWorks/actions/workflows/cad-checks.yml/badge.svg?branch=main)](https://github.com/TalhaBinKamal/SolidWorks/actions/workflows/cad-checks.yml)

An interactive browser-based 3D CAD application styled and organized like **SOLIDWORKS 2014**, built with Three.js and `three-bvh-csg`. Requires WebGL 2 and a modern desktop browser. No server or login required.

Use Node.js 22.13+ or 24+. Run `npm ci` and `npm run dev`. Run `npm test` to build and check the app with Chromium or Chrome. Build static files with `npm run build`.

## Working with multiple designs

- The app starts with **New SOLIDWORKS Document**. Choose a template, open a file, or select a design from **Recent Files**. Refreshing the page leaves designs closed.
- Use **+** or **File → New** for another document or the recent list. **Open** accepts multiple independent files. Keep an assembly and its referenced parts together when importing them. **Insert Part** adds components to the active model.
- Select a document tab above the mode buttons to switch designs. Each has its own undo history and view while open. Finish or cancel an active edit first. Use **×** on a tab or **File → Close** to close it.
- Recent Files stores up to 15 local project copies in this browser on this device. Opening a recent entry already in a tab activates that tab. To free browser storage, close the design tab, open **File → New**, then click **Delete** beside the recent file and confirm. Geometry shared with other saved designs is kept. Use **File → Save** to download a portable backup. The original files on disk are unchanged.

## SOLIDWORKS 2014 Interface & Features

- **Startup New SOLIDWORKS Document Dialog**: Just like SOLIDWORKS 2014, launching the app (or choosing `File → New`) presents the 3 document templates — **Part** (`.SLDPRT`), **Assembly** (`.SLDASM`), and **Drawing** (`.SLDDRW` standalone 2D engineering drawing with sheet size selection).
- **Standalone 2D Engineering Drawing Workspace (`.SLDDRW`)**: Full 2D drafting & detailing directly on ISO/ANSI sheets (`A4`, `A3`, `A2`, `ANSI-A`, `ANSI-B`) with double borders, zone grids, third-angle projection symbol, and editable title blocks. Includes `View Layout`, `Annotation`, and `Sketch` ribbons with Line, Hidden Line, Centerline, Corner/Center Rectangle, Circle (with auto center marks), 3-Point Arc, Straight Slot, Polygon, ANSI31 Area Hatch, Trim Entities, Smart Dimension (linear, aligned, angular, diameter and radius), and PNG/SVG export. Model views are vector linework at a true scale. See [Drawing views and annotations](#drawing-views-and-annotations).
- **Menu Bar & Standard Toolbar**: Classic Windows 7 metallic chrome with pinnable `File / Edit / View / Insert / Tools / Window / Help` menus, Quick Access icons (New, Open, Save, Print, Undo, Redo, Select, traffic-light Rebuild, File Properties, Options), Search Commands box, and Help button.
- **CommandManager & Tabs**: Full-color shaded 2014-style icons across `Features`, `Sketch`, `Evaluate`, `Sheet Metal`, `Surfaces`, `Mold Tools`, `Structure System`, `Weldments`, `DimXpert`, `Assembly`, `Drawing`, and `View`.
- **FeatureManager Design Tree**: 5 manager tabs (`FeatureManager`, `PropertyManager`, `ConfigurationManager`, `DimXpertManager`, `DisplayManager`), expandable **Display Pane (`>>`)** for per-feature visibility/wireframe/color/transparency, tree filter, collapsible splitter (`F9`), and interactive **Blue Rollback Bar** (`▲`/`▼`) to step through feature history.
- **Docked PropertyManager & Flyout Tree**: Non-modal left-pane PropertyManager with classic blue group headers, live translucent yellow 3D previews, Confirmation Corner (`✔` / `✖`), and transparent Flyout FeatureManager tree.
- **Heads-Up View Toolbar & View Selector Cube**: Zoom to Fit (`F`), interactive Zoom to Area box drag, Previous View, multi-plane **Section View**, View Orientation + **Spacebar View Selector Cube**, 5 **Display Styles** (Shaded With Edges, Shaded, Hidden Lines Removed, Hidden Lines Visible, Wireframe), Hide/Show Items (3D Planes, Origin, Sketches), Appearances, Studio Scenes (`3 Point Faded`, `Plain White`, `Studio Room`, `Soft Spotlight`, `Dark Gradient`), and View Settings (RealView, Floor Shadows, Zebra Stripes).
- **Parametric 2D Sketcher & Smart Dimension**: Persistent multi-entity **Edit Sketch Mode** (`Line`, `Centerline`, `Rectangle`, `Center Rectangle`, `Straight Slot`, `Circle`, `3 Point Arc`, `Polygon`, `Sketch Fillet`, Power `Trim Entities`, `Offset Entities`, `Mirror Entities`, `Add Relation`) with red 2D Origin, `H`/`V`/`●` snap inference badges, green geometric relation icons, live entity dragging, **Blue (`Under Defined`) / Black (`Fully Defined`)** status solving, and clickable **Smart Dimensions** with the floating **SolidWorks `Modify` box** (math expressions & units like `60+10`, `2in`, plus thumbwheel slider).
- **3D Modeling & Evaluation**: Multi-contour `Extruded Boss/Base` & `Extruded Cut` (auto-punched inner holes, nine end conditions, start offsets, draft, a second direction and **Thin Feature**), `Revolved Boss/Base` & `Revolved Cut` (auto-Centerline axis, custom angle, live preview), `Swept Boss/Base`, `Lofted Boss/Base`, `Hole Wizard` (metric `M1.6–M36` and inch `#4–1"` sizes, clearance fits, counterbore, countersink, tapped and pipe tap holes), `Fillet`, `Chamfer`, `Shell`, `Linear & Circular Patterns`, `Mirror`, `Reference Planes`, `Edit Sketch` on existing features, `Combine/Subtract`, Assembly `Mate` & `Exploded View`, **Material Library** with exact mesh **Mass Properties**, STL export, and ANSI/ISO A3 Engineering Drawings.
- **Task Pane, S-Key Shortcut Bar & Context Menu**: Slide-out right Task Pane (Resources & Sample Parts, Design Library, File Explorer, View Palette, Appearances/Scenes, Custom Properties), `S` key contextual Shortcut Bar, right-click Context Toolbar + Menu, bottom `Model / 3D Views / Motion Study 1` strip, live `X/Y/Z` coordinates, and clickable `MMGS / IPS / CGS / MKS` unit switcher.

## Part modeling in Features and Sketch

The part CommandManager uses stacked tools and split buttons. Click the small arrow beside a tool for related commands, or type a command name in **Search Commands**. On narrow screens swipe the ribbon horizontally. The separate drawing document has its own drafting tools.

### Sketch workflows

- Clicks that land on an endpoint, midpoint, center, curve or the origin add the matching relation. Tangent arcs add a Tangent relation. Hold Alt while clicking to skip relations and snapping.
- In **Select**, drag an endpoint, a rectangle side or a circle rim to reshape one entity. Drag elsewhere on it to move it. Connected geometry follows its relations, and fully defined geometry stays put.
- Blue geometry can still move, black geometry is fully defined, and red marks dimensions and relations that conflict. A conflicting edit leaves the geometry as it was.
- In **Select**, drag a window from left to right for enclosed entities or from right to left to include crossing entities. Drag a selected group to move it. Double-click an entity to change its coordinates, radius or control points. Driving dimensions and fixed relations can restrict those edits.
- Start a line, centerline, circle or rectangle, place its first point and type a number. Use Tab to move between length and angle or width and height. A circle takes a diameter. Enter accepts the final value. Esc discards the input.
- Use **Convert Selected Edges** on a face sketch to project a subset of its boundary. Mirror about a sketch line or coordinate axis. Mirrored copies follow the originals through Symmetric relations. Offset follows connected lines and arcs as one contour. Offsetting a spline or ellipse creates an independent fitted spline. Use Reverse direction to change sides or Bi-directional to preview both. Reduce the distance if the inside curve folds over itself.

- **Line**, **Rectangle**, **Circle**, **Slot**, **Arc** and **Polygon** have dropdowns. For a straight slot, pick two points on the centerline, then pick a third point to set the half-width. For an arc slot, set the arc first, then pick its width. Centerpoint arcs use the shorter sweep. Use **3 Point Arc** for a longer sweep.
- **Ellipse** uses a center, the end of one radius and a point defining the perpendicular radius. For **Spline**, click through the fit points and press Enter or double-click to finish. Click the first point to close a loop. Connected lines, arcs and splines can form an extrusion profile.
- **Smart Dimension** can size a straight slot across its sides or along the centerline. Pick the ellipse center and a radius handle to set that radius. Use **Sketch Text** to place letters as outline polygons. Glyphs use a Latin subset of DejaVu Sans, with licensing in [sketch-glyphs.txt](public/licenses/sketch-glyphs.txt).
- **Ellipse** has **Partial Ellipse**, **Parabola** and **Conic** in its dropdown. **Spline** has **Equation Driven Curve**, explicit or parametric, with angles in radians. A trimmed or extended spline keeps its points and shows handles when selected. Drag a point or a handle to reshape it.
- **Jog Line**, in the **Trim Entities** dropdown, steps a line sideways. Click the line, then the opposite corner of the step.
- Lines draw by clicking a chain or by pressing and dragging one line at a time. In a chain, press **A**, or move back to the last point and away again, for a tangent arc. Without a chain, **A** steps through the styles of the tool. Hold **Ctrl** to draw without snapping or relations. Right-click for **End Chain** and **Select**. **Enter** repeats the last tool.
- In **Select**, drag an end onto another point to join them. Ctrl + drag copies shapes, and Ctrl+C and Ctrl+V copy and paste them. Right-click a shape for **Select Chain**. Double-click empty space to exit the sketch. **Grid Snap** is off until you turn it on.
- In **Select**, use Ctrl or Shift to build a selection before editing. With no selection, Move, Copy, Rotate, Scale, Mirror, Offset and sketch patterns initially use the entire sketch. Click the original geometry while the panel is open to narrow that selection. Pick more entities to add them or click a selected row to remove it. **Move Entities** and **Linear Sketch Pattern** have dropdowns. Review the preview and choose OK or Cancel. **Construction Geometry** excludes selected geometry from solid contours.
- **Trim Entities** removes a picked interval between intersections, including on slots and rounded rectangles. Its dropdown has **Extend Entities** for lines, arcs and open splines. A spline continues straight from its end to the boundary and **Split Entities**. Start **Sketch Fillet** or **Sketch Chamfer**, then pick a vertex or two adjoining straight sides. Rectangles, polygons and connected lines support multiple corners in one operation. Change the radius or distance to preview all selected corners. Fillets create three-point arcs. Fillets stay tangent and share one radius dimension. Trimming, filleting and splitting keep relations and rectangle sizes that still apply. Line lengths on cut lines are removed. Ellipses and splines can be trimmed and split too. Their pieces become fitted curves that move, turn and scale as one shape.
- Open **Add Relation** and click lines, curves, endpoints, centers, rectangle sides or the origin. Select two items and a centerline for **Symmetric**. Equal, Parallel, Collinear, Concentric and Coradial accept several items. The list updates with compatible relations. Choose one to preview the change, then accept or cancel. **Display/Delete Relations** manages existing constraints. **Check Sketch for Feature** reports contours, holes, open endpoints, branches, crossings and overlaps. It checks sampled geometry and can miss small intersections or constraint conflicts.

### Features workflows

- **Extruded Boss/Base** and **Extruded Cut** start from the sketch plane, a face, a vertex or an offset. End conditions are Blind, Through All, Through All - Both, Up to Next, Up to Vertex, Up to Surface, Offset from Surface, Up to Body and Mid Plane. Sketches, holes, planes and picked ends stay attached to their face when it moves.
- Right-click a feature in the tree to edit, suppress, rename, move or delete it. A feature that cannot rebuild keeps the rest of the part and shows a warning. **What's Wrong?** lists each problem.
- Patterns and **Mirror** repeat selected features or the whole body. Click an instance in the list to skip it. **Fill Pattern** fills a closed sketch.
- **Fillet** has constant, multiple radius, variable and full round types. **Chamfer** has angle distance, distance distance and vertex types. Both follow tangent edges.
- **Shell** accepts several removed faces and separate wall thicknesses. **Draft** works from a neutral plane.
- **Combine** adds, subtracts or keeps the common volume of several bodies.

- Press **=** in a numeric PropertyManager field or click the adjacent **=** button to calculate a value. Length fields accept expressions such as `(5+1)cm`. The field stores the evaluated result.
- Edit a primitive, shell or grouped Hole Wizard positions from the feature tree. New through cuts adjust to changes in body depth. Review the preview and accept or cancel the edit.

- Start a feature before selecting geometry, or preselect its input. Click in the graphics area or expand the flyout tree for commands that accept bodies and sketches. With several bodies visible, select the body to modify first. Middle-drag to rotate without adding a selection. Use **Esc** to discard a preview.
- **Extruded Boss/Base**, **Extruded Cut**, **Revolved Boss/Base** and **Revolved Cut** can start from an existing sketch in the tree. For separate closed regions, use **Selected Contours** to pick inside the sketch or toggle individual contours. A nested hole stays with its outer contour. Clear **Pick in view** to pick a target body under the profile.
- For **Up to Surface** or **Offset from Surface**, click a planar face parallel to the sketch. The extrusion follows the direction of the picked face and stores its position at selection time. Set a positive clearance to stop short of the face, or negative to extend past it. Reselect the end face if you move the reference body.
- **Reference Plane** previews an offset from a principal plane or a picked planar face. Select the saved plane in the tree to sketch on it. **Reference Axis** and **Reference Point** offer the desktop types, such as two planes, two points, center of face, intersection, projection and a position along an edge.

- **Revolved Boss/Base** and **Revolved Cut** accept a horizontal, vertical or sketched centerline axis. Set a partial or full turn and optionally reverse it or center it on the sketch plane. A partial turn has closed ends. Use **Edit Feature** to change the axis or angle.
- For **Swept Boss/Base** or **Swept Cut**, draw an open path and optionally a separate closed profile. The sweep centers its section normal to the path and interpolates through the path points. With no path sketch, use the spline controls or enable **Helical path** to set pitch, radius, turns and handedness.
- **Loft** and **Boundary** bosses and cuts join two single closed profiles on parallel planes. One sketch creates a scaled end section at the specified separation. Boundary defaults to normal end transitions. These tools do not implement guide curves or a two-direction boundary network.
- **3D Sketch**, on the Sketch tab, draws lines and splines in space by clicking or by typing coordinates. Press Tab to change the sketch plane. Lines can stay along an axis, take a length, and have filleted corners. Use the result as a sweep path, a pattern curve or the lines of structural members.
- **Helix and Spiral** makes a curve from a sketch with one circle, by pitch, height and revolutions, with taper or a changing pitch. **Projected Curve** puts a sketch onto faces, or combines two sketches into one 3D curve. Both work as sweep paths and follow their sketches.
- **Split Line** divides faces by a projected sketch, a silhouette or a plane. The solid keeps its volume and each part of a face can be picked on its own.
- **Flex** bends, twists, tapers or stretches the body between two trim planes. **Deform** pulls a picked point, moves one sketched curve onto another, or presses a tool body in. **Indent** forms a wall, or cuts a pocket, around a tool body. **Fillet → Face fillet** rounds between two faces, also across a bevel or step between them.
- **Rib** builds a web from a single line or a triangular gusset. **Draft** tapers the whole body from a bounding plane. Click a principal face to choose the neutral end. In **Dome**, pick a convex planar face without holes while the panel is open. **Wrap** embosses or debosses a closed sketch on a straight cylinder. Sketch X follows the circumference. **Intersect** keeps the shared volume. **Split** creates two bodies along a principal plane.
- Open **Fillet** or **Chamfer** and click a sharp edge or complete circular rim. A click inside a face selects its sharp perimeter edges. You can also preselect an edge or face. Click additional edges to add them, click again to remove them, and middle-drag to rotate the model. **Clear selections** lets you start over or switch bodies.
- Adjust the radius or equal distance, then choose **OK** or press **Esc** to cancel. Click the new Fillet or Chamfer entry under the body in the feature tree to change the size or selection later. The optional block preset dropdown retains the older single-edge and all-edge parameters.
- Edge picking supports straight edges and complete rims of straight cylinders on one body at a time. Arbitrary curved edges, variable radii and complex corner transitions have limited support. Large trims can overlap. Changes to the original topology can invalidate saved edge references.
- Use **Shell** on a block, cylinder, sphere or convex extrusion. Click the block face or extrusion end to remove, or choose **Closed**. **Hole Wizard** supports an included countersink angle and multiple positions with **Keep previous positions** on a planar face.
- Use **Linear Pattern** for a grid. Pick an edge or face normal for each direction. Use **Circular Pattern** with a selected rim, edge, face normal or datum axis. **Mirror** accepts a flat face or a reference plane. A sketch-driven pattern places body centers at sketch points or circle centers. A curve-driven pattern spaces centers along a connected path. **Reference Plane** also offers reference points and axes for circular patterns. Edit those references from the tree.

- **Block**, **Cylinder** and **Sphere** preview at the origin or at a clicked face location. Use **Move/Copy** to preview a body and its cuts in a new pose. **Combine** and **Subtract** take a main body and a tool body. Select **Keep tool body** to retain the original tool.
- **Mate** keeps its relationship. Pick faces, edges, axes, points or planes on two components and choose a standard, advanced or mechanical mate. Mates are listed in the tree, hold while you drag components, and can be edited, flipped, suppressed or deleted. The first component is fixed. **Path** holds a vertex on a sketch or edge and can turn the component along it. **Cam** keeps a face, roller or vertex on a smooth closed wall. **Slot** guides a pin along a straight slot, freely, centered or at a distance. **Universal Joint** drives one shaft from another at an angle.
- Drag a component to move it within its free directions. **Fix** and **Float** are in the right-click menu. **Exploded View** stores steps. **Motion Study** runs rotary and linear motors through the mates.

This is a mesh-based implementation. Save a `.scadweb` project to keep editable parameters. New linked pattern and mirror instances follow edits to the seed body. Editing an individual instance detaches it. Supported derived features track their source sketches or bodies when rebuilt. Sketch copies, reference placements and older projects can still contain independent snapshots. Check wall thickness, clearance, self-intersections and exported geometry before manufacturing. The software does not implement the complete desktop SOLIDWORKS constraint solver or Parasolid modeling kernel.

## Sheet metal, surfaces, molds and structural parts

Open a **Part** and use the CommandManager tabs above the viewport. For worked examples, choose **SOLIDWORKS Resources → Sample Parts Library** on the right and open **Sheet Metal Tray**, **Lofted Surface**, **Split Mold** or **Welded Frame**. Save your current work before opening a sample.

The PropertyManager previews changes before you accept them. Use **Esc** to cancel, **Ctrl+Z** to undo, and **Edit Feature** to change parameters. Save a `.scadweb` project to reopen editable features. Features in the Features tab follow their source sketches and bodies. Surfaces, mold tools and members follow their source sketches too. Sheet metal follows its base sketch, converted block, bend lines and miter profiles. If an edit removes what a bend needs, the last shape stays and **What's Wrong?** says why.

### Sheet Metal

1. Select a closed sketch and choose **Base Flange/Tab**, or start with a dimensioned rectangle. **Convert to Sheet Metal** uses the thinnest direction of a plain block.
2. Choose **Edge Flange** or **Hem** and pick a straight side. Set the length from the outer or inner virtual sharp, the flange position, an angle up to 179°, offsets with reliefs for a partial flange, and the hem type. Use the children in the feature tree to edit or remove a bend.
3. **Unfold** and **Fold** work on one bend or all bends. **Flatten** toggles the complete flat pattern. Use a K-factor, a bend allowance or a bend deduction. With a K-factor, bend allowance equals the angle in radians times the sum of the inside radius and K-factor times thickness.
4. **Export Flat DXF** writes a millimeter blank with CUT, BEND_UP and BEND_DOWN layers. Include holes in the base sketch. Circular sketches export as DXF circles, while slots and other curved contours export as line segments. Flattening and flat export exclude sheets with subsequent solid operations.

**Miter Flange** puts one flange on every edge you click and miters the corners between them. Draw an open line profile on a plane square to an edge for a flange with several bends. **Sketched Bend** and **Jog** bend the sheet along a line sketched on it, or along a line parallel to an edge. The line must not cross a flange. **Lofted Bend** joins two open profiles on parallel planes and can be flattened. Round its sharp corners first.

**Closed Corner** extends 90° flanges until they meet, with a butt, overlap or underlap. **Cross-Break** marks a stiffening X on the base or a flange. **Vent** cuts an opening from a sketch: the largest closed shape is the boundary, open lines become ribs and inner closed shapes become spars. **Forming Tool** presses a dimple, bead, emboss, louver, lance or flanged hole where you click. **Rip** opens the corner between two walls of a shelled part.

**Flatten** and **Export Flat DXF** include cuts, holes and vents made on the folded sheet. Forming tools show as outlines. A cut made while the sheet is flat stays on the flat pattern only.

Edge Flange corners stay open until **Closed Corner** closes them. Check reliefs, clearance, bend tooling and shop-specific allowances before fabrication.

### Surfaces

Select a sketch or flat face for a planar sheet or open-ended extrusion. Select a chain of lines for a revolution or circular sweep. Create two single-contour closed sketches for a loft. Without preselection, use the built-in profiles and guide dimensions. **Offset Surface** also accepts a picked face. **Trim Surface** cuts with a plane or any surface that crosses the whole sheet, including a tube. **Untrim Surface** fills holes or restores outer edges. **Knit Surface** joins sheets and can form a solid, and **Thicken** closes an open sheet into a solid on one or both sides. **Boundary**, **Filled**, **Extend**, **Ruled**, **Delete Face**, **Thickened Cut** and **Cut With Surface** are also available. **Replace Face** (under Delete Face) moves a face of a solid to a picked surface. **Freeform** pulls control points of a flat four-sided face, with contact or tangent edges. Surface bodies contribute area and have zero mass. Use STEP for open surface exchange. Offsets and thickness are computed on mesh geometry and can self-intersect on tight curves.

### Mold Tools

Select the pattern solid. **Draft Analysis** colors triangles by their angle to the pull direction. Green indicates positive draft, red negative draft, and yellow insufficient draft. **Parting Lines** finds the silhouette for the pull direction, or shows closed contours on a flat section. **Clear Analysis** removes the inspection overlay. **Parting Surfaces** builds an outside sheet, and **Shut-off Surfaces** fills inner loops on a picked flat face.

**Scale** works about the centroid or origin, uniformly or per axis. **Undercut Analysis** colors faces that block release. **Cavity** subtracts the pattern from stock. **Tooling Split** generates two independent bodies from rectangular stock along the parting line, or with a planar split. **Core** then splits a side action out of a mold half along a closed sketch. Set the opening gap to zero for a closed mold. Shrinkage is a percentage increase on the original pattern. Avoid compensating twice. A fully enclosed cavity cannot be exported as Parasolid by this writer. Inspect the halves for undercuts, release and fit. Parts with undercuts are refused when splitting along the parting line.

### Structure System and Weldments

Create a **Primary Member** or **Structural Member** from endpoints or straight sketch segments. Choose rectangular tube, pipe, angle, channel, I beam, solid bar or round bar. **Frame** creates separate posts and rails. **Secondary Member** spans aligned parallel members. Use **Trim/Extend** to move the cut planes and **Corner Management** to miter either end. Add a triangular or polygonal **Gusset**, or an **End Cap** facing outward, inward or inside the tube, on a selected member. An inward cap shortens its member. **Cut List** groups members and downloads CSV with centerline cut lengths in millimeters. Check miters, allowances, cope geometry and joint fit separately. Structure System uses the classic UI styling for a workflow introduced after the 2014 desktop release.

**Weld Bead** joins two touching bodies. Pick a face beside the joint and then the other body, and weld one side, both sides or all around. Set a start and length, or an intermittent weld. Beads are cosmetic, follow the bodies, and are listed with their lengths in the Weld Folder.

## Materials and appearance

Select a body in the tree or on the model. Right-click it and choose **Edit Material** or **Appearance**. On a touch screen, use the multicolor sphere in the right task pane. Check **Apply to** before accepting. **Entire model** includes hidden bodies.

- **Edit Material** lists the SOLIDWORKS material library by category, with a search box. A material sets the density and its own appearance, so **Glass** is see-through. Clear **Apply the appearance of the material** to keep the existing look. Densities are typical published values.
- **Appearance** sets the appearance, color (swatches, RGB or HSV), illumination amounts and surface finish of a body, with a preview. The **Appearances, Scenes, and Decals** tab of the task pane has the same library in folders. Click an appearance to apply it to the selected body, or to all bodies. With a face selected, the appearance goes on that face only, unless **Apply to** says **Whole body**. In the **Appearance** panel, click more faces to color them together. A colored face keeps its look when its size or position changes, and copies of the body keep it. STEP and mesh exports carry one color per body. Use **Shaded** or **Shaded With Edges** to see colors.
- **Evaluate → Mass Properties** uses each body's density. Unspecified bodies use an estimated steel density. Save a **.scadweb** project to preserve individual assignments. Edits to imported bodies do not rewrite native SOLIDWORKS files.

## Evaluate

- **Mass Properties** shows mass, volume, area, center of mass, bounding box, inertia at the center and origin, and principal moments and axes. The marker uses all visible solids. Choose a target, units and precision in the report. Overlapping bodies are counted separately.
- **Section Properties** measures a planar face, sketch or active section plane. Results include holes, centroid, perimeter and second moments of area in local coordinates. With several cutting planes, select one plane at a time.
- **Check Geometry** counts unmatched and non-manifold mesh edges and degenerate triangles. Check the source model separately for self-intersections. Copy results or save a CSV from these reports or Measurement History.
- **Hole Alignment** lists holes of different components that are close together but not in line. **Deviation Analysis** measures the angle between the two faces along an edge, which is zero where they are tangent.
- **TolAnalyst** (DimXpert tab) adds up DimXpert tolerances between two faces or axes of an assembly. Pick both, choose the base part and how each component sits on the others, and read the worst case and RSS limits with the share of each tolerance. Each component is located by one constraint along the measured direction, and tilt is not included. Parts bring their DimXpert dimensions with them when inserted.
- Each configuration has its own DimXpert scheme. **Copy Scheme** takes it over from another configuration.
- Use **Interference Detection** to highlight overlapping volumes. **Curvature** estimates curvature from triangle geometry and reports the tightest radius. Sharp edges are left out. **Draft Analysis** uses the selected body's pull direction. **Performance Evaluation** lists rebuild times and mesh sizes.
- Choose **Zebra Settings** in the Zebra Stripes menu to preview stripe count, direction, width and inversion. **Export Selected STL** limits the mesh export to the selected body.

## Measure

Open **Evaluate → Measure** or press **M**. Drag the title bar to reposition the window, or collapse it to the toolbar. You can rotate, zoom, and pan while measuring. Plain measurements leave the model unchanged.

- Select a vertex for its coordinates, an edge for its length, or a face for its area and perimeter. A circular edge reports its center, circumference, diameter and radius. Select an entity again to remove it, or use Delete to remove the last selection.
- Pick two entities for their separation and applicable angles. **Point-to-Point** measures two arbitrary positions, including two spots on one face. Use the selection menu for filters, the origin and reference planes. Pick bodies in the FeatureManager tree to measure their separation.
- Select several edges or faces for total length or area. Select three vertices for the angle at the middle vertex. Click empty space or **Clear** to start again.
- Use **Arc/Circle Measurements** for center, minimum, maximum or custom distances between circular edges. **Show XYZ Measurements** toggles the signed components from the first measurement point to the second. **Project On** projects the measured segment. **XYZ Relative To** changes the coordinate frame. For a face reference, the pick location is the local origin.
- Set length units, angular units, decimal places and optional dual units under **Units/Precision**. These choices apply only to Measure. Drag the callout for a clear view, copy the results, or review recent readings in **Measurement History**.
- Select **Create Sensor** on supported 3D geometry to save a measurement in the project. Set an optional upper or lower limit. Expand **Sensors** in the tree to check the current reading, edit its limit, or delete it. Sensors use document units and model coordinates.
- On an active sketch or drawing sheet, Measure reads the sketch or sheet geometry.

The tool uses the displayed mesh and recognizes common circular geometry. Curved or heavily modified surfaces can yield approximate values. Section cuts affect picking while measurements still refer to complete source entities. Sensor references depend on mesh topology. Check readings after features change, and recreate a sensor if its reference becomes unavailable.


## Section View

1. Open a part or assembly and click **Section View** in the heads-up toolbar. Select a flat face before starting, pick one while editing, or choose Front, Top, or Right. When the default plane would miss the body, the editor starts halfway through its thickness.
2. Drag the yellow arrow or enter an offset in the current document units. The red and green handles adjust the two rotation angles. Hold Shift while dragging for finer adjustments. Reverse section direction changes which side is visible.
3. Use **+** to add a second or third cut. **Planar** keeps the material on the retained side of every plane. **Zonal** removes the region that all the cutting planes would remove together. Flip individual directions to choose a different region.
4. Toggle **Show section cap** to see inside the cut. Use **Keep cap color** to preserve the preview color after accepting. Excluded bodies remain intact.
5. Accept with the green check. Click **Edit Section View** to change the saved settings, or click the toolbar icon again to switch the view off. Cancel restores the previous view.

Sections affect the display and selection only. The underlying solid, mass properties, and STL remain unchanged. The cap calculation uses closed mesh contours. Open or non-manifold meshes can leave gaps. Face references preserve the selected plane at the time of selection. The 2D Section Line tool still creates a drawing annotation.

## Smart Dimension

- Press **D** in a sketch. Pick an edge, a circle, or an arc. For a distance, select two points, two centers, parallel edges, or a point and a straight edge. The origin and projected straight edges of a supporting face can serve as references.
- Move the pointer above or beside the geometry to choose a horizontal or vertical measurement. Hold Shift for aligned length, or set **Direction** in the left panel. Select two nonparallel lines and move between the rays to choose the angle. Shift switches the diameter or radius of a circular selection.
- Click to place the label. In **Modify**, type a value, expression, or length with units. Use the wheel or slider to preview changes. Enter accepts one undoable change. Escape discards the preview. **Driven** displays a reference measurement in parentheses and leaves geometry unchanged.
- Drag an existing label to reposition it. Click its value, or its entry in **Sketch Dimensions**, to edit precision, change the value, or delete the dimension.
- In **2D Drawing**, press **D** or choose **Smart Dimension** from Sketch, Annotation or Evaluate. Pick sheet geometry, place the label, type a value in **Modify**, and press Enter. Click or tap an existing value to edit it again. Drag the value to reposition it. The sheet uses the same unit and expression input as part sketches.
- Sheet dimensions can resize lines, rectangles, circles, arcs and straight slots, and adjust supported distances and angles. **Driven** follows the geometry. Measurements between fixed sheet points and individual polygon sides are reference only. Inserted model views are images. Edit the source part to change the 3D model.

The sketch solver closes all dimensions and relations together. A new dimension that would over define the sketch is added as **Driven**. Splines can be tangent to a line or arc that shares an endpoint. Patterns and offsets follow their original while **Link to original** is checked. Spacing and offset distance are dimensions you can edit. Patterns and mirrors of an offset ellipse, spline, lettering or rounded rectangle are independent copies. Verify the preview before using a dimensioned sketch for a feature.


## Drawing views and annotations

Design a part or assembly, then switch to **2D Drawing**.

- **Standard 3 View** places the front, top and right views in third-angle projection and picks a sheet scale. **Model View** places any standard orientation. **Projected View** folds a view to a side, or to a corner for a pictorial view. **Auxiliary View** looks square to a picked edge.
- **Section View** needs two clicks for the cutting line and one to place the view. **Detail View** needs a center, a radius and a position. **Crop View** keeps what lies inside a circle. Double-click a view to set its display style, scale or alignment.
- Views are projected again when the model changes. Folded views stay in line with their parent, and annotations follow the view they point at. Dimensions on a view report model sizes. **Model Items** inserts sketch dimensions from the model.
- **Hole Callout**, **Hole Table**, **Auto Balloon** and **BOM Table** read the model. Surface finish, weld, geometric tolerance, datum and revision symbols are edited by double-clicking.
- **Broken-out Section** opens an area of a view. Click points around it, click the first point again, then set the depth from the front of the model. **Break** shortens a long view between two break lines, and dimensions across it keep the true length. Double-click the view to edit or remove either one.
- **Aligned Section** takes a bent cutting line: click the bend, then the end of each leg. The second leg is turned in line with the first.
- **Alternate Position View** draws another configuration of an assembly over a view in phantom lines. Move a component in its panel to make that configuration, or pick an existing one.
- Add sheets with the **+** tab at the bottom right. Right-click a sheet tab to rename, copy, move or delete it. **Print** and PDF include every sheet. DXF, SVG and PNG hold the open sheet.
- Drawings saved by earlier versions with picture views get real views in the same places when they open.

## Modeling from a face

1. Hover over a body for the orange preselection highlight. Left-click a planar face to select it in blue. The small toolbar beside the pointer offers Sketch, Normal To, Extruded Boss/Base, Extruded Cut and Hole Wizard. You can also start a feature first and select a plane or face when prompted.
2. Choose a sketch tool. The camera faces the sketch squarely. The local origin is at the center of the face's bounding rectangle. Use Convert Entities to copy the face's boundary loops. Hold Alt to bypass grid and point snapping.
3. For a circle, click the center and type the diameter, then press Enter. For a rectangle, choose the first point, type width, press Tab, type height and press Enter. Expressions and unit suffixes like 1in work. Click a dimension to modify it. Alternatively use a second click to size the profile.
4. Click Exit Sketch to continue a pending feature, or choose an extrusion command. Drag the blue depth arrow, click it to reverse, or enter a depth in the displayed units. Cuts start inward from selected faces. Through All uses the selected body's extent. Clear Merge result to create a separate boss.
5. Accept with the green check. Expand the body in the tree to edit a cut or merged boss or its underlying sketch.

In 3D, drag with the middle button to rotate, Ctrl + middle button to pan, Shift + middle button to zoom, and use the wheel to zoom around the pointer. A left click selects. A left drag draws a selection box: left to right takes what is fully inside, right to left takes what it touches. Without a middle button, hold Alt while dragging to rotate, or turn on **View → Rotate View** to rotate with the left button. One finger rotates on a touch screen. In a sketch, middle-drag pans. L, C, R and D pick Line, Circle, Rectangle and Smart Dimension. Ctrl+Z and Ctrl+Y work within the sketch. The red X discards changes back to sketch entry.

The app stores editable projects as .scadweb JSON. The document type labels describe the workspace. Native part and assembly files have limited display import support. Face sketches record the selected plane and projected edges at creation. They follow that face when its body changes. If the face disappears, the tree shows a warning. Use **Edit Sketch Plane** from the right-click menu to pick another. Curved surfaces require a separate sketch plane. Check geometry before fabrication.

## Code layout

| Folder | Contents |
|---|---|
| `src/main.js` | Entry point. Loads the styles, wires each part of the window and opens it. |
| `src/app/` | The running window: open documents, commands, file opening, shortcuts. `state.js` holds what the modules share. |
| `src/app/shell/`, `panels/`, `viewport/`, `sketch/`, `drawing/` | Ribbon, tree and menus; PropertyManagers; the 3D view; the sketch editor; the drawing sheet. |
| `src/features/` | Solid features, their history, links, patterns, configurations and materials. |
| `src/sketch/` | Sketch entities, relations, dimensions and the solver. |
| `src/geometry/` | Faces, edges, sections and solid operations shared by all features. |
| `src/sheetMetal/`, `surfaces/`, `molds/`, `weldments/`, `assembly/`, `drawing/` | One folder for each of those CommandManager tabs. |
| `src/evaluate/`, `src/measure/` | Evaluate tab, DimXpert and TolAnalyst; the Measure tool and sensors. |
| `src/files/` | Readers and writers of CAD files, and local storage. |
| `src/ui/`, `src/styles/` | Icons, ribbon contents and number fields; one stylesheet for each part of the window. |
| `tests/` | Checks, in folders named after the code they cover. |
| `public/` | Files copied to the site unchanged, including licenses. |

Code for a tool goes in the folder of its tab. Change a tool where it is written instead of adding a file that overrides it.

## Automated checks

The command audit covers 12 model tabs (274 buttons and menu entries, including repeated commands) and four drawing tabs. Run `npm test -- ribbon-check.js drawing-tabs-check.js` for these two suites.

- The ribbon suite exercises each command and checks for a response such as a panel, a selection prompt, a view update or a download request. It also verifies saved component movement and rotation. A response alone cannot establish that the resulting geometry is correct.
- The drawing suite creates entities on a sheet, checks dimensions and measurement values, verifies view counts and BOM data, and reads exported files. It intercepts the browser print request without sending a job to a printer.
- The other suites check specific modeling workflows and geometry. The tests have no Windows SOLIDWORKS reference installation. Motion Study moves parts through their mates without forces or contact.

[CAD checks](https://github.com/TalhaBinKamal/SolidWorks/actions/workflows/cad-checks.yml) runs on pushes to main and pull requests targeting main. Each of four jobs builds the site and runs a subset of the suites. Open a job summary to see which suites failed, then expand the named log group for the assertion and stack trace. The checks run independently of GitHub Pages publishing.

- Run `npm ci` and `npm test` locally. The runner serves the build on loopback, runs every suite even after failures, and exits nonzero if any suite fails. Set `CHROMIUM` to a browser executable or install one with `npx playwright install chromium`.
- Run a subset with `npm test -- sketch-matrix-check.js spline-offset-check.js`. To reuse a server, set `URL` to its address.
- A new file named `*-check.js` in any folder under `tests/` is discovered automatically. Use generated test parts or redistributable fixtures. Keep private drawings out of the repository.
- Tests cover numerical geometry, imported models, browser interactions, touch emulation and saved projects. Chromium touch emulation does not verify Safari on physical iPads. The sketch matrix checks creation and compatible edits across tools. It does not establish full Windows SOLIDWORKS compatibility.


## Opening files from desktop SOLIDWORKS

Choose **File → Open**, or drop files or a whole folder on the workspace. Files are read on the device and are not uploaded. **Insert Part** appends a model to the current one.

| File | What opens |
|---|---|
| `.SLDPRT`, `.SLDLFP`, `.PRTDOT` | The shape, with its saved colour. The saved display mesh is used first. If the file has none, the exact Parasolid bodies are used. |
| `.SLDASM`, `.ASMDOT`, Pack and Go `.zip` | Every component at its saved position. Suppressed components are skipped, hidden ones stay hidden. |
| `.SLDDRW`, `.DRWDOT` | Every sheet at its own size, with its title block, notes, dimensions, tables and the lines of each view. |

An assembly often keeps only references to its parts. If some are missing, **Find Missing Parts** asks for them: choose the files, or the folder that holds the assembly. Parts with the same name are told apart by folder and by size.

The reader was developed with public files from the 2011 to 2026 releases. The containers of older releases are supported by their published descriptions, but no such file was available to test. The native format is not documented and a future release can change it.

What does not come through, because the files hold it only in SOLIDWORKS' private form:

- Feature history, sketches, mates and equations. A part opens as a body, not as editable features.
- Drawing dimensions as live dimensions. They are text and lines. A view does not follow changes of the model.
- Configurations other than the last one saved, unless an assembly uses them.
- Writing native SOLIDWORKS files.

The app says so when something could not be read, and marks it. A drawing view without saved lines shows the file's own low-resolution picture, outlined in orange. Measurements on display meshes are approximate. In those cases, rebuild and save in SOLIDWORKS, or save as STEP. Files are limited to 512 MiB together, 5,000 displayed meshes and three million triangles. Device memory can impose smaller limits.

The code is in `src/files/solidworks*.js`. It uses the per-stream mesh decoder from [@wintaru/part-viewer](https://www.npmjs.com/package/@wintaru/part-viewer), [Margo B-Rep](https://www.npmjs.com/package/@margoengine/brep), OpenCascade, cfb, saxes, xmlchars and fflate. The drawing records follow the description in [openswx](https://github.com/schwitters/openswx). See [licenses](public/licenses/). Run `npm test -- assembly-check.js solidworks-check.js` for the generated fixtures.

## Opening IGES on iPad

In Safari, tap **Open → Choose File** and browse Files for an .igs or .iges file. The first import downloads the reader. Conversion runs locally in a worker. Solids and surfaces become triangulated bodies in millimeters, without the source feature tree. Curve-only files are unsupported. Large models may exceed browser storage or device memory. Use **Save** to download a .scadweb copy.

The reader uses [occt-import-js 0.0.23](https://github.com/kovacsv/occt-import-js) and Open CASCADE. The build distributes the unmodified runtime and its licenses in the iges directory.

## Parasolid Text (.x_t)

Use **File → Open** or drop a `.x_t` or `.xmt_txt` model on the workspace. **Insert Part** adds the bodies to the current model. The app reads supported Parasolid records locally using [Margo B-Rep](https://www.npmjs.com/package/@margoengine/brep) and retries failed surface meshing with OpenCascade. Some schema revisions and specialty surfaces are unsupported. If you see an incomplete preview warning, check the source before using measurements or editing the model.

Choose **File → Save As → Parasolid Text (`*.x_t`)** to export visible closed solids as Parasolid V13. Open sheets, non-manifold meshes and nested cavities cannot be rebuilt by this exporter. Keep a separate `.scadweb` project for editable sketches and feature history.

### Circular features in Parasolid and STEP

The app checks the model dimensions and the finished boundaries before writing true circular edges and curved faces. Supported features include complete circular bosses, through and blind bores, tubes, counterbores, straight slots, tapered walls and standalone spheres. For example, a plain rectangular plate with a circular through-hole has six planar faces and one cylindrical face. Both STEP protocols use the same geometry checks. Intersecting cuts, complex blends, partial curves and imported meshes can still contain facets. IGES and SAT still use planar facets.

For a part saved by an older version of this web app, open its `.x_t` file and choose **File → Save As → Parasolid Text** or **STEP**. Leave **Restore circular faces from older web exports** selected to estimate circles from matching rim points. Check the recovered dimensions against your design before machining. If you have the original `.scadweb` project, export from that project to retain the specified radii. Clear the option for deliberately polygonal parts.

Saving an unchanged Parasolid Text file as `.x_t` without repair preserves its original bytes, including any analytic surfaces. This shortcut and the older-file repair option apply during the session in which you opened the file. Reloading the page or reopening a saved web project discards the original file data.

## Save As & Multi-Format File I/O

Use **File → Save As** (`Ctrl+Shift+S`) or the **Save As** toolbar button to choose a file name, target format, and export options (Binary/ASCII encoding, coordinate units, and 3D Viewport vs. 4-View Drawing Sheet capture). Choose a format supported by your receiving application.

- **3D CAD Exchange** includes **STEP AP214 & AP203** (`.step`/`.stp` — full ISO-10303-21 `ADVANCED_BREP_SHAPE_REPRESENTATION` with planes, edges, colors & units), **IGES 5.3** (`.igs`/`.iges` — strict 80-column Manifold Solid B-Rep Type 186/514/510/508/504/502), **ACIS SAT v7.0** (`.sat` — full B-Rep `body → lump → shell → face → loop → coedge → edge → vertex → point` topology), and **BREP** (`.brep`, OpenCascade import). STEP/IGES/BREP import uses OpenCascade WASM (`occt-import-js`) with an automatic pure-JS fallback.
- **3D Printing, Mesh & Visualization**: **STL** (Binary & ASCII), **3MF**, **AMF**, **VRML 2.0** (`.wrl`), **Wavefront OBJ**, **PLY** (Binary & ASCII), **glTF / GLB**, **COLLADA** (`.dae`), **USDZ**, **FBX** (import), **OFF**, and **ScanTo3D XYZ**.
- **2D CAD, Documents & Images**: **AutoCAD R12 DXF** (`LTYPE` + `LAYER` tables + extents, read & write), **SVG** (read & write), **Adobe PDF 1.4**, **PNG**, **JPEG**, **TIFF**, **Windows BMP**, and **eDrawings Web HTML**.
- **Web Workspace Project**: `.scadweb` (`Ctrl+S`) preserves the full parametric feature tree, sketches, dimensions, and 2D drawings to reopen in this web app.
