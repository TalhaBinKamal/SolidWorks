// Entry point: loads the styles, wires each part of the workspace, then opens it.
import { wireCommands } from "./app/commands";
import { isDrawingDoc } from "./app/currentDocument";
import { refreshDiskBadge, wireDocuments } from "./app/documents";
import { area } from "./app/dom";
import { fitSheet2d } from "./app/drawing/drawingSheet";
import { wireSheetPointer } from "./app/drawing/sheetPointer";
import { wireFileCommands } from "./app/fileCommands";
import { wirePropertyManager } from "./app/panels/propertyManager";
import { wireCommandManager } from "./app/shell/commandManager";
import { wireContextMenus } from "./app/shell/contextMenus";
import { wireFeatureTree } from "./app/shell/featureTree";
import { wireManagerPane } from "./app/shell/managerPane";
import { wirePaneLayout } from "./app/shell/paneLayout";
import { wirePopups } from "./app/shell/popups";
import { wireRefresh } from "./app/shell/refresh";
import { wireShortcuts } from "./app/shortcuts";
import { wireSketchPointer } from "./app/sketch/sketchPointer";
import { wireTypedSize } from "./app/sketch/typedSize";
import { showStartupPicker } from "./app/startupPicker";
import { state } from "./app/state";
import { fit, resize, setScene, wireCamera } from "./app/viewport/camera";
import { wireCanvasPointer } from "./app/viewport/canvasPointer";
import { rebuild } from "./app/viewport/rebuild";
import { requestPersistentStorage } from "./files/diskStore";
import { injectIconDefs } from "./ui/icons";
import "./styles/base.css";
import "./styles/menuBar.css";
import "./styles/commandManager.css";
import "./styles/leftPane.css";
import "./styles/propertyManager.css";
import "./styles/viewport.css";
import "./styles/sketch.css";
import "./styles/drawing.css";
import "./styles/taskPane.css";
import "./styles/statusBar.css";
import "./styles/popups.css";
import "./styles/dialogs.css";
import "./styles/responsive.css";

injectIconDefs();

// Listeners run in the order they are added, so keep this order.
wireCamera();
wireDocuments();
wireCommandManager();
wireManagerPane();
wirePaneLayout();
wireFeatureTree();
wireRefresh();
wirePopups();
wireContextMenus();
wirePropertyManager();
wireSketchPointer();
wireTypedSize();
wireCanvasPointer();
wireSheetPointer();
wireCommands();
wireFileCommands();
wireShortcuts();

// Boot SolidWorks 2014 workspace
setScene(state.sceneName);
resize();
rebuild();
if (isDrawingDoc()) fitSheet2d();
else fit("Isometric");
showStartupPicker();
new ResizeObserver(resize).observe(area);

requestPersistentStorage().then(() => refreshDiskBadge());
