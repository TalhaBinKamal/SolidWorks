// STEP AP214 and AP203 writer: full B-rep solids.
import { stepReal } from "./cadNumbers";
import { UNIT_SCALES } from "./saveFormats";
import { stepBodies } from "./stepBodies";

export function exportSTEP(data, docName, ap = "AP214", unitKey = "mm") {
  const now = new Date().toISOString().slice(0, 19);
  const safeName = String(docName || "Part1").replace(/[^A-Za-z0-9_\-. ]/g, "_");
  const isAP203 = ap === "AP203";
  const schema = isAP203
    ? "CONFIG_CONTROL_DESIGN"
    : "AUTOMOTIVE_DESIGN { 1 0 10303 214 3 1 1 1 }";
  const appCtx = isAP203
    ? "configuration controlled 3d designs of mechanical parts and assemblies"
    : "core data for automotive mechanical design processes";
  const appProto = isAP203 ? "config_control_design" : "automotive_design";

  const lines = [];
  lines.push("ISO-10303-21;");
  lines.push("HEADER;");
  lines.push(`FILE_DESCRIPTION(('SOLIDWORKS 2014 ${ap} B-Rep Export'),'2;1');`);
  lines.push(
    `FILE_NAME('${safeName}.step','${now}',('Engineer'),('SOLIDWORKS 2014'),'SOLIDWORKS 2014 Web Translator','SOLIDWORKS 2014','');`,
  );
  lines.push(`FILE_SCHEMA(('${schema}'));`);
  lines.push("ENDSEC;");
  lines.push("DATA;");

  let id = 1;
  const add = (expr) => {
    const cur = id++;
    lines.push(`#${cur}=${expr};`);
    return cur;
  };

  const appContextId = add(`APPLICATION_CONTEXT('${appCtx}')`);
  add(
    `APPLICATION_PROTOCOL_DEFINITION('international standard','${appProto}',2010,#${appContextId})`,
  );
  const prodCtx = add(`PRODUCT_CONTEXT('',#${appContextId},'mechanical')`);
  const prod = add(`PRODUCT('${safeName}','${safeName}','',(#${prodCtx}))`);
  add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part','',(#${prod}))`);
  const pdf = add(
    `PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE('','',#${prod},.NOT_KNOWN.)`,
  );
  const pdc = add(
    `PRODUCT_DEFINITION_CONTEXT('part definition',#${appContextId},'design')`,
  );
  const pd = add(`PRODUCT_DEFINITION('design','',#${pdf},#${pdc})`);
  const pds = add(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);

  // Units (SI length + degree angle + steradian solid angle)
  let lenUnit;
  if (unitKey === "in") {
    const siMm = add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))");
    const dimExp = add("DIMENSIONAL_EXPONENTS(1.,0.,0.,0.,0.,0.,0.)");
    const lm = add(`LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(25.4),#${siMm})`);
    lenUnit = add(
      `(CONVERSION_BASED_UNIT('INCH',#${lm})LENGTH_UNIT()NAMED_UNIT(#${dimExp}))`,
    );
  } else if (unitKey === "cm") {
    lenUnit = add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.CENTI.,.METRE.))");
  } else if (unitKey === "m") {
    lenUnit = add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT($,.METRE.))");
  } else {
    lenUnit = add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))");
  }
  const radUnit = add("(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))");
  const angDim = add("DIMENSIONAL_EXPONENTS(0.,0.,0.,0.,0.,0.,0.)");
  const degMeasure = add(
    `PLANE_ANGLE_MEASURE_WITH_UNIT(PLANE_ANGLE_MEASURE(0.0174532925199433),#${radUnit})`,
  );
  const degUnit = add(
    `(CONVERSION_BASED_UNIT('DEGREE',#${degMeasure})NAMED_UNIT(#${angDim})PLANE_ANGLE_UNIT())`,
  );
  const solUnit = add("(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())");
  const unc = add(
    `UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-05),#${lenUnit},'DISTANCE_ACCURACY_VALUE','Maximum Tolerance applied to model')`,
  );
  const geomCtx = add(
    `(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((#${lenUnit},#${degUnit},#${solUnit}))REPRESENTATION_CONTEXT('${safeName}','TOP_LEVEL_ASSEMBLY_PART'))`,
  );

  const origin = add("CARTESIAN_POINT('',(0.,0.,0.))");
  const dirZ = add("DIRECTION('',(0.,0.,1.))");
  const dirX = add("DIRECTION('',(1.,0.,0.))");
  const rootPlace = add(`AXIS2_PLACEMENT_3D('',#${origin},#${dirZ},#${dirX})`);

  const solidBrepIds = [];
  const openSurfaceIds = [];
  const styledItems = [];

  const scale = (UNIT_SCALES[unitKey] || UNIT_SCALES.mm).factor;
  for (const { body, faceIds, closed } of stepBodies(data.bodies, scale, add, stepReal)) {
    if (!faceIds.length) continue;
    const bName = String(body.name || "Body").replace(/[^A-Za-z0-9_\-. ]/g, "_");
    let itemId;
    if (closed) {
      const shellId = add(
        `CLOSED_SHELL('',(${faceIds.map((f) => `#${f}`).join(",")}))`,
      );
      itemId = add(`MANIFOLD_SOLID_BREP('${bName}',#${shellId})`);
      solidBrepIds.push(itemId);
    } else {
      const shellId = add(
        `OPEN_SHELL('',(${faceIds.map((f) => `#${f}`).join(",")}))`,
      );
      itemId = add(`SHELL_BASED_SURFACE_MODEL('${bName}',(#${shellId}))`);
      openSurfaceIds.push(itemId);
    }

    if (!isAP203) {
      const col = add(
        `COLOUR_RGB('',${stepReal(body.color[0])},${stepReal(body.color[1])},${stepReal(body.color[2])})`,
      );
      const fill = add(`FILL_AREA_STYLE_COLOUR('',#${col})`);
      const fas = add(`FILL_AREA_STYLE('',(#${fill}))`);
      const sfa = add(`SURFACE_STYLE_FILL_AREA(#${fas})`);
      const sss = add(`SURFACE_SIDE_STYLE('',(#${sfa}))`);
      const ssu = add(`SURFACE_STYLE_USAGE(.BOTH.,#${sss})`);
      const psa = add(`PRESENTATION_STYLE_ASSIGNMENT((#${ssu}))`);
      styledItems.push(add(`STYLED_ITEM('',(#${psa}),#${itemId})`));
    }
  }

  const baseShapeRep = add(
    `SHAPE_REPRESENTATION('${safeName}',(#${rootPlace}),#${geomCtx})`,
  );
  add(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${baseShapeRep})`);

  if (solidBrepIds.length) {
    const advRep = add(
      `ADVANCED_BREP_SHAPE_REPRESENTATION('${safeName}',(${solidBrepIds.map((x) => `#${x}`).join(",")},#${rootPlace}),#${geomCtx})`,
    );
    add(
      `SHAPE_REPRESENTATION_RELATIONSHIP('None','solid',#${baseShapeRep},#${advRep})`,
    );
  }
  if (openSurfaceIds.length) {
    const surfRep = add(
      `MANIFOLD_SURFACE_SHAPE_REPRESENTATION('${safeName}_surf',(${openSurfaceIds.map((x) => `#${x}`).join(",")},#${rootPlace}),#${geomCtx})`,
    );
    add(
      `SHAPE_REPRESENTATION_RELATIONSHIP('None','surface',#${baseShapeRep},#${surfRep})`,
    );
  }

  if (styledItems.length) {
    add(
      `MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',(${styledItems.map((x) => `#${x}`).join(",")}),#${geomCtx})`,
    );
  }

  lines.push("ENDSEC;");
  lines.push("END-ISO-10303-21;");
  return lines.join("\r\n");
}
