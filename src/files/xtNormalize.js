// Universal Parasolid XT (text .x_t and neutral binary .x_b) normalizer.
// Parses Parasolid streams across versions V8–V37 (both non-embedded standard
// schemas SCH_xxxx_yyyy and embedded-schema SCH_xxxx_yyyy_13006 streams,
// including USFLD_SIZE > 0 on LIST nodes and multi-part TRANSMIT_BLOCK 176),
// and emits a clean canonical V13 (SCH_1300000_13006) text transmit stream
// compatible with @margoengine/brep's xtToSTEP converter.

const GEOM_HDR =
  "node_id:d attributes_groups:p owner:p next:p previous:p geometric_owner:p sense:c";

function parseFieldSpec(spec) {
  return spec
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((item) => {
      const [name, rawType] = item.split(":");
      const m = /^(\w)(?:\[(\d*)\])?$/.exec(rawType);
      if (!m) throw TypeError(`Invalid schema field "${item}"`);
      return {
        name,
        type: m[1],
        count: m[2] === undefined ? 0 : m[2] === "" ? 1 : Number(m[2]),
      };
    });
}

// Base Parasolid V13 (SCH_1300000_13006) node layouts.
const BASE_13006_SPECS = [
  [
    10,
    "ASSEMBLY",
    "highest_node_id:d attributes_groups:p attribute_chains:p list:p surface:p curve:p point:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p type:u sub_instance:p",
  ],
  [
    11,
    "INSTANCE",
    "node_id:d attributes_groups:p type:u part:p transform:p assembly:p next_in_part:p prev_in_part:p next_of_part:p prev_of_part:p",
  ],
  [
    12,
    "BODY",
    "highest_node_id:d attributes_groups:p attribute_chains:p surface:p curve:p point:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u nom_geom_state:u shell:p boundary_surface:p boundary_curve:p boundary_point:p region:p edge:p vertex:p",
  ],
  [
    13,
    "SHELL",
    "node_id:d attributes_groups:p body:p next:p face:p edge:p vertex:p region:p front_face:p",
  ],
  [
    14,
    "FACE",
    "node_id:d attributes_groups:p tolerance:f next:p previous:p loop:p shell:p surface:p sense:c next_on_surface:p previous_on_surface:p next_front:p previous_front:p front_shell:p",
  ],
  [15, "LOOP", "node_id:d attributes_groups:p fin:p face:p next:p"],
  [
    16,
    "EDGE",
    "node_id:d attributes_groups:p tolerance:f fin:p previous:p next:p curve:p next_on_curve:p previous_on_curve:p owner:p",
  ],
  [
    17,
    "FIN",
    "attributes_groups:p loop:p forward:p backward:p vertex:p other:p edge:p curve:p next_at_vx:p sense:c",
  ],
  [
    18,
    "VERTEX",
    "node_id:d attributes_groups:p fin:p previous:p next:p point:p tolerance:f owner:p",
  ],
  [
    19,
    "REGION",
    "node_id:d attributes_groups:p body:p next:p previous:p shell:p type:c",
  ],
  [
    29,
    "POINT",
    "node_id:d attributes_groups:p owner:p next:p previous:p pvec:v",
  ],
  [30, "LINE", `${GEOM_HDR} pvec:v direction:v`],
  [31, "CIRCLE", `${GEOM_HDR} centre:v normal:v x_axis:v radius:f`],
  [
    32,
    "ELLIPSE",
    `${GEOM_HDR} centre:v normal:v x_axis:v major_radius:f minor_radius:f`,
  ],
  [38, "INTERSECTION", `${GEOM_HDR} surface:p[2] chart:p start:p end:p`],
  [
    40,
    "CHART",
    "base_parameter:f base_scale:f chart_count:d chordal_error:f angular_error:f parameter_error:f[2] hvec:h[]",
  ],
  [41, "LIMIT", "type:c hvec:h[]"],
  [45, "BSPLINE_VERTICES", "vertices:f[]"],
  [50, "PLANE", `${GEOM_HDR} pvec:v normal:v x_axis:v`],
  [51, "CYLINDER", `${GEOM_HDR} pvec:v axis:v radius:f x_axis:v`],
  [
    52,
    "CONE",
    `${GEOM_HDR} pvec:v axis:v radius:f sin_half_angle:f cos_half_angle:f x_axis:v`,
  ],
  [53, "SPHERE", `${GEOM_HDR} centre:v radius:f axis:v x_axis:v`],
  [
    54,
    "TORUS",
    `${GEOM_HDR} centre:v axis:v major_radius:f minor_radius:f x_axis:v`,
  ],
  [
    56,
    "BLENDED_EDGE",
    `${GEOM_HDR} blend_type:c surface:p[2] spine:p range:f[2] thumb_weight:f[2] boundary:p[2] start:p end:p`,
  ],
  [59, "BLEND_BOUND", `${GEOM_HDR} boundary:n blend:p`],
  [
    60,
    "OFFSET_SURF",
    `${GEOM_HDR} check:c true_offset:l surface:p offset:f scale:f`,
  ],
  [67, "SWEPT_SURF", `${GEOM_HDR} section:p sweep:v scale:f`],
  [
    68,
    "SPUN_SURF",
    `${GEOM_HDR} profile:p base:v axis:v start:v end:v start_param:f end_param:f x_axis:v scale:f`,
  ],
  // Full 12-field 13006 LIST layout (used for parsing real 13006/12006/9008 & embedded diffs)
  [
    70,
    "LIST",
    "node_id:d owner:p next:p previous:p list_type:d list_length:d block_length:d size_of_entry:d list_block:p finger_block:p finger_index:d notransmit:l",
  ],
  [74, "POINTER_LIS_BLOCK", "n_entries:d next_block:p entries:p[]"],
  [79, "ATT_DEF_ID", "string:c[]"],
  [
    80,
    "ATTRIB_DEF",
    "next:p identifier:p type_id:d actions:u[8] field_names:p legal_owners:l[14] fields:u[]",
  ],
  [
    81,
    "ATTRIBUTE",
    "node_id:d definition:p owner:p next:p previous:p next_of_type:p previous_of_type:p fields:p[]",
  ],
  [82, "INT_VALUES", "values:d[]"],
  [83, "REAL_VALUES", "values:f[]"],
  [84, "CHAR_VALUES", "values:c[]"],
  [85, "POINT_VALUES", "values:v[]"],
  [86, "VECTOR_VALUES", "values:v[]"],
  [87, "AXIS_VALUES", "values:v[]"],
  [88, "TAG_VALUES", "values:d[]"],
  [89, "DIRECTION_VALUES", "values:v[]"],
  [
    90,
    "GROUP",
    "node_id:d attributes_groups:p owner:p next:p previous:p type:u first_member:p",
  ],
  [
    91,
    "MEMBER_OF_GROUP",
    "dummy_node_id:d owning_group:p owner:p next:p previous:p next_member:p previous_member:p",
  ],
  [98, "UNICODE_VALUES", "values:w[]"],
  [99, "FIELD_NAMES", "names:p[]"],
  [
    100,
    "TRANSFORM",
    "node_id:d owner:p next:p previous:p rotation_matrix:f[9] translation_vector:v scale:f flag:d perspective_vector:v",
  ],
  [
    101,
    "WORLD",
    "assembly:p attribute:p body:p transform:p surface:p curve:p point:p alive:l attrib_def:p highest_id:d current_id:d",
  ],
  [102, "KEY", "string:c[]"],
  [120, "PE_SURF", `${GEOM_HDR} type:c data:p tf:p internal_geom:p[]`],
  [121, "INT_PE_DATA", "geom_type:d real_array:p int_array:p"],
  [122, "EXT_PE_DATA", "key:p real_array:p int_array:p"],
  [124, "B_SURFACE", `${GEOM_HDR} nurbs:p data:p`],
  [
    125,
    "SURFACE_DATA",
    "original_uint:i original_vint:i extended_uint:i extended_vint:i self_int:u original_u_start:c original_u_end:c original_v_start:c original_v_end:c extended_u_start:c extended_u_end:c extended_v_start:c extended_v_end:c analytic_form_type:c swept_form_type:c spun_form_type:c blend_form_type:c analytic_form:p swept_form:p spun_form:p blend_form:p",
  ],
  [
    126,
    "NURBS_SURF",
    "u_periodic:l v_periodic:l u_degree:n v_degree:n n_u_vertices:d n_v_vertices:d u_knot_type:u v_knot_type:u n_u_knots:d n_v_knots:d rational:l u_closed:l v_closed:l surface_form:u vertex_dim:n bspline_vertices:p u_knot_mult:p v_knot_mult:p u_knots:p v_knots:p",
  ],
  [127, "KNOT_MULT", "mult:n[]"],
  [128, "KNOT_SET", "knots:f[]"],
  [130, "PE_CURVE", `${GEOM_HDR} type:c data:p tf:p internal_geom:p[]`],
  [
    133,
    "TRIMMED_CURVE",
    `${GEOM_HDR} basis_curve:p point_1:v point_2:v parm_1:f parm_2:f`,
  ],
  [134, "B_CURVE", `${GEOM_HDR} nurbs:p data:p`],
  [135, "CURVE_DATA", "self_int:u analytic_form:p"],
  [
    136,
    "NURBS_CURVE",
    "degree:n n_vertices:d vertex_dim:n n_knots:d knot_type:u periodic:l closed:l rational:l curve_form:u bspline_vertices:p knot_mult:p knots:p",
  ],
  [
    137,
    "SP_CURVE",
    `${GEOM_HDR} surface:p b_curve:p original:p tolerance_to_original:f`,
  ],
  [
    141,
    "GEOMETRIC_OWNER",
    "owner:p next:p previous:p shared_geometry:p",
  ],
  [
    163,
    "HELIX_SU_FORM",
    "axis_pt:v axis_dir:v hand:c turns:i pitch:f gap:f tol:f",
  ],
  [
    184,
    "HELIX_CU_FORM",
    "axis_pt:v axis_dir:v point:v hand:c turns:i pitch:f tol:f",
  ],
];

const BASE_13006 = new Map(
  BASE_13006_SPECS.map(([type, name, spec]) => [
    type,
    { type, name, fields: parseFieldSpec(spec) },
  ]),
);

// Exact 9-field LIST layout expected by @margoengine/brep's SCH_1300000_13006 reader
const MARGO_LIST_13006 = {
  type: 70,
  name: "LIST",
  fields: parseFieldSpec(
    "node_id:d owner:p next:p previous:p list_type:d list_length:d block_length:d size_of_entry:d list_block:p",
  ),
};

// Version-specific node overrides for non-embedded Parasolid schemas (V8–V37)
const OVERRIDES = {
  BODY_9008: {
    type: 12,
    name: "BODY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p surface:p curve:p point:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u shell:p boundary_surface:p boundary_curve:p boundary_point:p region:p edge:p vertex:p",
    ),
  },
  BODY_20000: {
    type: 12,
    name: "BODY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p surface:p curve:p point:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u nom_geom_state:u shell:p boundary_surface:p boundary_curve:p boundary_point:p region:p edge:p vertex:p index_origin:d index_values:p node_id_values:p schema_values:p",
    ),
  },
  BODY_25001: {
    type: 12,
    name: "BODY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p surface:p curve:p point:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u nom_geom_state:u shell:p boundary_surface:p boundary_curve:p boundary_point:p region:p edge:p vertex:p index_origin:d index_values:p node_id_values:p schema_values:p child_body:p min_local_id:d",
    ),
  },
  BODY_28002: {
    type: 12,
    name: "BODY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p surface:p curve:p point:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u nom_geom_state:u shell:p boundary_surface:p boundary_curve:p boundary_point:p region:p edge:p vertex:p boundary_mesh:p index_origin:d index_values:p node_id_values:p schema_values:p child_body:p min_local_id:d",
    ),
  },
  BODY_28101: {
    type: 12,
    name: "BODY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p surface:p curve:p point:p construction_mesh:p construction_polyline:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u nom_geom_state:u shell:p boundary_surface:p boundary_curve:p boundary_point:p boundary_mesh:p boundary_polyline:p region:p edge:p vertex:p index_origin:d index_values:p node_id_values:p schema_values:p child_body:p min_local_id:d",
    ),
  },
  BODY_32001: {
    type: 12,
    name: "BODY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p surface:p curve:p point:p construction_mesh:p construction_polyline:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u nom_geom_state:u shell:p boundary_surface:p boundary_curve:p boundary_point:p boundary_mesh:p boundary_polyline:p region:p edge:p vertex:p index_origin:d index_values:p node_id_values:p schema_values:p child_body:p min_local_id:d mesh_offset_ref:p",
    ),
  },
  BODY_33103: {
    type: 12,
    name: "BODY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p construction_lattice:p surface:p curve:p point:p construction_mesh:p construction_polyline:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u nom_geom_state:u shell:p boundary_surface:p boundary_curve:p boundary_point:p boundary_mesh:p boundary_polyline:p region:p edge:p vertex:p index_origin:d index_values:p node_id_values:p schema_values:p child_body:p min_local_id:d mesh_offset_ref:p",
    ),
  },
  BODY_37102: {
    type: 12,
    name: "BODY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p construction_lattice:p surface:p curve:p point:p construction_mesh:p construction_polyline:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p body_type:u nom_geom_state:u shell:p boundary_lattice:p boundary_surface:p boundary_curve:p boundary_point:p boundary_mesh:p boundary_polyline:p region:p edge:p vertex:p index_origin:d index_values:p node_id_values:p schema_values:p child_body:p min_local_id:d mesh_offset_ref:p",
    ),
  },
  ASSEMBLY_28101: {
    type: 10,
    name: "ASSEMBLY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p list:p surface:p curve:p point:p construction_mesh:p construction_polyline:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p type:u sub_instance:p",
    ),
  },
  ASSEMBLY_31100: {
    type: 10,
    name: "ASSEMBLY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p list:p surface:p curve:p point:p construction_mesh:p construction_polyline:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p type:u sub_instance:p mesh_offset_ref:p",
    ),
  },
  ASSEMBLY_33103: {
    type: 10,
    name: "ASSEMBLY",
    fields: parseFieldSpec(
      "highest_node_id:d attributes_groups:p attribute_chains:p construction_lattice:p list:p surface:p curve:p point:p construction_mesh:p construction_polyline:p key:p res_size:f res_linear:f ref_instance:p next:p previous:p state:u owner:p type:u sub_instance:p mesh_offset_ref:p",
    ),
  },
  FIN_9008: {
    type: 17,
    name: "FIN",
    fields: parseFieldSpec(
      "loop:p forward:p backward:p vertex:p other:p edge:p curve:p next_at_vx:p sense:c",
    ),
  },
  REGION_V25: {
    type: 19,
    name: "REGION",
    fields: parseFieldSpec(
      "node_id:d attributes_groups:p body:p next:p previous:p shell:p type:c owner_ref:p",
    ),
  },
  REGION_37102: {
    type: 19,
    name: "REGION",
    fields: parseFieldSpec(
      "node_id:d attributes_groups:p body:p next:p previous:p shell:p frame_ref:p type:c owner_ref:p",
    ),
  },
  TRANSFORM_37102: {
    type: 100,
    name: "TRANSFORM",
    fields: parseFieldSpec(
      "node_id:d owner:p next:p previous:p rotation_matrix:f[9] translation_vector:v scale:f flag:d perspective_vector:v frame_ref:p",
    ),
  },
  INTERSECTION_V31: {
    type: 38,
    name: "INTERSECTION",
    fields: parseFieldSpec(
      `${GEOM_HDR} surface:p[2] chart:p start:p end:p intersection_data:p`,
    ),
  },
  LIMIT_V28: {
    type: 41,
    name: "LIMIT",
    fields: parseFieldSpec("type:c limit_state:c hvec:h[]"),
  },
  LIST_9003: {
    type: 70,
    name: "LIST",
    fields: parseFieldSpec(
      "node_id:d owner:p next:p previous:p list_type:d list_length:d block_length:d size_of_entry:d list_block:p finger_block:p finger_index:d",
    ),
  },
  LIST_V15: {
    type: 70,
    name: "LIST",
    fields: parseFieldSpec(
      "node_id:d list_type:u notransmit:l owner:p next:p previous:p list_length:d block_length:d finger_index:d finger_block:p list_block:p",
    ),
  },
  POINTER_BLOCK_V19: {
    type: 74,
    name: "POINTER_LIS_BLOCK",
    fields: parseFieldSpec(
      "n_entries:d index_origin:d next_block:p entries:p[]",
    ),
  },
  ATTRIB_DEF_12006_13: {
    type: 80,
    name: "ATTRIB_DEF",
    fields: parseFieldSpec(
      "next:p identifier:p type_id:d actions:u[8] legal_owners:l[13] fields:u[]",
    ),
  },
  ATTRIB_DEF_12006_14: {
    type: 80,
    name: "ATTRIB_DEF",
    fields: parseFieldSpec(
      "next:p identifier:p type_id:d actions:u[8] legal_owners:l[14] fields:u[]",
    ),
  },
  ATTRIB_DEF_34001: {
    type: 80,
    name: "ATTRIB_DEF",
    fields: parseFieldSpec(
      "next:p identifier:p type_id:d actions:u[8] field_names:p legal_owners:l[16] fields:u[]",
    ),
  },
  ATTRIB_DEF_37102: {
    type: 80,
    name: "ATTRIB_DEF",
    fields: parseFieldSpec(
      "next:p identifier:p type_id:d actions:u[8] field_names:p legal_owners:l[17] fields:u[]",
    ),
  },
  CURVE_DATA_9008: {
    type: 135,
    name: "CURVE_DATA",
    fields: parseFieldSpec("self_int:u"),
  },
  TRANSMIT_BLOCK_V25: {
    type: 176,
    name: "TRANSMIT_BLOCK",
    fields: parseFieldSpec(
      "entry_count:d index_origin:d index_values:p schema_values:p entries:p[]",
    ),
  },
  TRANSMIT_BLOCK_V31: {
    type: 176,
    name: "TRANSMIT_BLOCK",
    fields: parseFieldSpec(
      "entry_count:d index_origin:d index_values:p schema_values:p mesh_offset_ref:p entries:p[]",
    ),
  },
  INTERSECTION_DATA_204: {
    type: 204,
    name: "INTERSECTION_DATA",
    fields: parseFieldSpec("uv_kind:u values:f[]"),
  },
};

// Ordered schema family profiles from Parasolid V8 through V37+
const STANDARD_PROFILES = [
  {
    ver: 8008,
    map: {
      12: OVERRIDES.BODY_9008,
      17: OVERRIDES.FIN_9008,
      70: OVERRIDES.LIST_9003,
      80: OVERRIDES.ATTRIB_DEF_12006_13,
      135: OVERRIDES.CURVE_DATA_9008,
    },
  },
  {
    ver: 9008,
    map: {
      12: OVERRIDES.BODY_9008,
      17: OVERRIDES.FIN_9008,
      80: OVERRIDES.ATTRIB_DEF_12006_13,
      135: OVERRIDES.CURVE_DATA_9008,
    },
  },
  {
    ver: 10004,
    map: {
      17: OVERRIDES.FIN_9008,
      80: OVERRIDES.ATTRIB_DEF_12006_13,
      135: OVERRIDES.CURVE_DATA_9008,
    },
  },
  {
    ver: 11004,
    map: {
      80: OVERRIDES.ATTRIB_DEF_12006_13,
      135: OVERRIDES.CURVE_DATA_9008,
    },
  },
  {
    ver: 12006,
    map: {
      80: OVERRIDES.ATTRIB_DEF_12006_14,
    },
  },
  {
    ver: 12007,
    map: {
      80: OVERRIDES.ATTRIB_DEF_12006_13,
    },
  },
  {
    ver: 13006,
    map: {},
  },
  {
    ver: 15003,
    map: {
      70: OVERRIDES.LIST_V15,
    },
  },
  {
    ver: 19008,
    map: {
      12: OVERRIDES.BODY_20000,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
    },
  },
  {
    ver: 25001,
    map: {
      12: OVERRIDES.BODY_25001,
      19: OVERRIDES.REGION_V25,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
      176: OVERRIDES.TRANSMIT_BLOCK_V25,
    },
  },
  {
    ver: 26105,
    map: {
      12: OVERRIDES.BODY_28002,
      19: OVERRIDES.REGION_V25,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
      176: OVERRIDES.TRANSMIT_BLOCK_V25,
    },
  },
  {
    ver: 28002,
    map: {
      12: OVERRIDES.BODY_28002,
      19: OVERRIDES.REGION_V25,
      41: OVERRIDES.LIMIT_V28,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
      176: OVERRIDES.TRANSMIT_BLOCK_V25,
    },
  },
  {
    ver: 28101,
    map: {
      10: OVERRIDES.ASSEMBLY_28101,
      12: OVERRIDES.BODY_28101,
      19: OVERRIDES.REGION_V25,
      41: OVERRIDES.LIMIT_V28,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
      176: OVERRIDES.TRANSMIT_BLOCK_V25,
    },
  },
  {
    ver: 30100,
    map: {
      10: OVERRIDES.ASSEMBLY_28101,
      12: OVERRIDES.BODY_32001,
      19: OVERRIDES.REGION_V25,
      41: OVERRIDES.LIMIT_V28,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
      176: OVERRIDES.TRANSMIT_BLOCK_V31,
      204: OVERRIDES.INTERSECTION_DATA_204,
    },
  },
  {
    ver: 31100,
    map: {
      10: OVERRIDES.ASSEMBLY_31100,
      12: OVERRIDES.BODY_32001,
      19: OVERRIDES.REGION_V25,
      38: OVERRIDES.INTERSECTION_V31,
      41: OVERRIDES.LIMIT_V28,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
      176: OVERRIDES.TRANSMIT_BLOCK_V31,
      204: OVERRIDES.INTERSECTION_DATA_204,
    },
  },
  {
    ver: 32001,
    map: {
      10: OVERRIDES.ASSEMBLY_28101,
      12: OVERRIDES.BODY_32001,
      19: OVERRIDES.REGION_V25,
      38: OVERRIDES.INTERSECTION_V31,
      41: OVERRIDES.LIMIT_V28,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
      176: OVERRIDES.TRANSMIT_BLOCK_V31,
      204: OVERRIDES.INTERSECTION_DATA_204,
    },
  },
  {
    ver: 33103,
    map: {
      10: OVERRIDES.ASSEMBLY_33103,
      12: OVERRIDES.BODY_33103,
      19: OVERRIDES.REGION_V25,
      38: OVERRIDES.INTERSECTION_V31,
      41: OVERRIDES.LIMIT_V28,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
      176: OVERRIDES.TRANSMIT_BLOCK_V31,
      204: OVERRIDES.INTERSECTION_DATA_204,
    },
  },
  {
    ver: 34001,
    map: {
      10: OVERRIDES.ASSEMBLY_33103,
      12: OVERRIDES.BODY_37102,
      19: OVERRIDES.REGION_37102,
      38: OVERRIDES.INTERSECTION_V31,
      41: OVERRIDES.LIMIT_V28,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
      80: OVERRIDES.ATTRIB_DEF_34001,
      176: OVERRIDES.TRANSMIT_BLOCK_V31,
      204: OVERRIDES.INTERSECTION_DATA_204,
    },
  },
  {
    ver: 37102,
    map: {
      10: OVERRIDES.ASSEMBLY_33103,
      12: OVERRIDES.BODY_37102,
      19: OVERRIDES.REGION_37102,
      38: OVERRIDES.INTERSECTION_V31,
      41: OVERRIDES.LIMIT_V28,
      70: OVERRIDES.LIST_V15,
      74: OVERRIDES.POINTER_BLOCK_V19,
      80: OVERRIDES.ATTRIB_DEF_37102,
      100: OVERRIDES.TRANSFORM_37102,
      176: OVERRIDES.TRANSMIT_BLOCK_V31,
      204: OVERRIDES.INTERSECTION_DATA_204,
    },
  },
];

const profilesFor = (version) =>
  [...STANDARD_PROFILES].sort(
    (a, b) => Math.abs(a.ver - version) - Math.abs(b.ver - version),
  );

const UNSET_DOUBLE = -314158e8;
const UNSET_INT = -32764;

// Reads from the bytes themselves. A large file as one string, next to its
// lines and its numbers, would not fit in the memory of a tablet's browser.
class TextReader {
  constructor(bytes, offset) {
    this.bytes = bytes;
    this.binary = false;
    this.at = offset;
    this.start = offset;
  }
  done() {
    return this.at >= this.bytes.length;
  }
  where() {
    return `character ${this.at - this.start}`;
  }
  token() {
    const b = this.bytes;
    if (this.at >= b.length) throw TypeError("Unexpected end of Parasolid file");
    if (b[this.at] === 63) {
      this.at++;
      return "?";
    }
    let tok = "";
    while (this.at < b.length && b[this.at] !== 32)
      tok += String.fromCharCode(b[this.at++]);
    this.at++;
    if (!tok) throw TypeError(`Empty token at ${this.where()}`);
    return tok;
  }
  number() {
    // Most numbers are short whole ones, such as pointers.
    const b = this.bytes;
    let v = 0,
      i = this.at;
    while (b[i] >= 48 && b[i] <= 57) v = v * 10 + b[i++] - 48;
    if (b[i] === 32 && i > this.at && i - this.at < 15) {
      this.at = i + 1;
      return v;
    }
    const tok = this.token();
    if (tok === "?") return null;
    v = Number(tok);
    if (!Number.isFinite(v))
      throw TypeError(`"${tok.slice(0, 20)}" is not a number at ${this.where()}`);
    return v;
  }
  skipUnset() {
    while (this.bytes[this.at] === 63) this.at++;
  }
  pointer() {
    return this.number() ?? 0;
  }
  short() {
    return this.number();
  }
  byte() {
    return this.number() ?? 0;
  }
  char() {
    if (this.at >= this.bytes.length)
      throw TypeError("Parasolid file ends inside a node");
    return String.fromCharCode(this.bytes[this.at++]);
  }
  logical() {
    const c = this.char();
    if (c !== "T" && c !== "F")
      throw TypeError(`Invalid logical "${c}" at ${this.where()}`);
    return c === "T";
  }
  shortString() {
    return this.chars(this.byte());
  }
  chars(len) {
    let out = "";
    for (let i = 0; i < len; i++) {
      let c = this.char();
      if (c === "\\") {
        const next = this.char();
        c = next === "0" ? "\0" : next === "n" ? "\n" : next === "r" ? "\r" : next;
      }
      out += c;
    }
    return out;
  }
}

// Removes the line breaks, which carry no meaning, and the spaces some tools
// add before them. Works in place and returns the shorter array.
function joinLines(bytes, offset, stripTrailingSpaces) {
  let to = offset;
  for (let i = offset; i < bytes.length; i++) {
    const c = bytes[i];
    if (c !== 10 && c !== 13) bytes[to++] = c;
    else if (stripTrailingSpaces)
      while (to > offset && bytes[to - 1] === 32) to--;
  }
  if (stripTrailingSpaces) while (to > offset && bytes[to - 1] === 32) to--;
  return bytes.subarray(0, to);
}

class BinaryReader {
  constructor(bytes, offset) {
    this.bytes = bytes;
    this.at = offset;
    this.binary = true;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  done() {
    return this.at >= this.bytes.length;
  }
  where() {
    return `byte ${this.at}`;
  }
  need(n) {
    if (this.at + n > this.bytes.length)
      throw TypeError("Parasolid file ends inside a node");
  }
  int32() {
    this.need(4);
    const v = this.view.getInt32(this.at);
    this.at += 4;
    return v;
  }
  int16() {
    this.need(2);
    const v = this.view.getInt16(this.at);
    this.at += 2;
    return v;
  }
  number(kind) {
    if (kind === "int") {
      const v = this.int32();
      return v === UNSET_INT ? null : v;
    }
    this.need(8);
    const v = this.view.getFloat64(this.at);
    this.at += 8;
    return v === UNSET_DOUBLE ? null : v;
  }
  pointer() {
    let a = this.int16();
    let b = 0;
    if (a < 0) {
      b = this.int16();
      a = -a;
    }
    return b * 32767 + a - 1;
  }
  short() {
    const v = this.int16();
    return v === UNSET_INT ? null : v;
  }
  byte() {
    this.need(1);
    return this.bytes[this.at++];
  }
  char() {
    return String.fromCharCode(this.byte());
  }
  logical() {
    return this.byte() !== 0;
  }
  shortString() {
    return this.chars(this.byte());
  }
  chars(len) {
    this.need(len);
    let out = "";
    for (let i = 0; i < len; i++) out += String.fromCharCode(this.bytes[this.at++]);
    return out;
  }
}

function readFieldValue(reader, type) {
  switch (type) {
    case "d":
      return reader.number("int");
    case "p":
      return reader.pointer();
    case "f":
      return reader.number("real");
    case "u":
      return reader.byte();
    case "n":
    case "w":
      return reader.short();
    case "c":
      return reader.char();
    case "l":
      return reader.logical();
    case "v":
    case "h": {
      const x = reader.number("real");
      if (x === null && !reader.binary) return null;
      const y = reader.number("real");
      const z = reader.number("real");
      return x === null || y === null || z === null ? null : [x, y, z];
    }
    case "i": {
      const low = reader.number("real");
      // Like a vector, an unset interval is a single "?" in a text file.
      if (low === null && !reader.binary) return [null, null];
      return [low, reader.number("real")];
    }
    case "b":
      return Array.from({ length: 6 }, () => reader.number("real"));
    default:
      throw TypeError(`Unknown Parasolid field type "${type}"`);
  }
}

function readEmbeddedField(reader) {
  const name = reader.shortString();
  const ptrClass = reader.short() ?? 0;
  const count = reader.binary ? reader.pointer() : (reader.number("int") ?? 0);
  const type = ptrClass ? "p" : reader.shortString();
  const transmit = count !== 1 || reader.logical();
  return { name, type, count, transmit };
}

function decodeBodyStream(bytes, stripTrailingSpaces = true, inPlace = false) {
  let start = 0;
  // Strip UTF-8 BOM if present
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
  }
  const headText = new TextDecoder("latin1").decode(
    bytes.subarray(start, Math.min(bytes.length, start + 65536)),
  );
  const endHdr = headText.indexOf("**END_OF_HEADER");
  let offset = start;
  if (endHdr >= 0) {
    const nl = headText.indexOf("\n", endHdr);
    if (nl < 0) throw TypeError("Parasolid header does not end");
    offset = start + nl + 1;
  }
  if (
    bytes[offset] === 80 &&
    bytes[offset + 1] === 83 &&
    bytes[offset + 2] === 0 &&
    bytes[offset + 3] === 0
  ) {
    const reader = new BinaryReader(bytes, offset + 4);
    const modeller = reader.chars(reader.int16());
    const schema = reader.chars(reader.int32());
    return { reader, modeller, schema };
  }
  if (bytes[offset] === 66) {
    throw TypeError("Bare machine-dependent binary Parasolid files are not supported");
  }
  const text = inPlace
    ? joinLines(bytes, offset, stripTrailingSpaces)
    : joinLines(bytes.slice(offset), 0, stripTrailingSpaces);
  const reader = new TextReader(text, inPlace ? offset : 0);
  if (reader.char() !== "T") throw TypeError("No T flag after Parasolid header");
  const modeller = reader.chars(reader.byte());
  const schema = reader.chars(reader.byte());
  return { reader, modeller, schema };
}

// Opens a stream: next() reads the nodes in order, readAt() reads one again.
function openNodes({ reader, modeller, schema }, overrideMap) {
  const schMatch = /^SCH_(\d+)_(\d+)(?:_(\d+))?$/.exec(schema.trim());
  if (!schMatch) throw TypeError(`Unrecognized Parasolid schema "${schema}"`);
  const effectiveVer = Number(schMatch[2]);
  const hasEmbedded = schMatch[3] !== undefined;
  if (hasEmbedded) reader.short();
  const userFieldSize = (reader.binary ? reader.int32() : (reader.number("int") ?? 0)) || 0;

  const resolvedDefs = new Map();
  const getDef = (nodeType) => {
    const cached = resolvedDefs.get(nodeType);
    if (cached) return cached;
    const base = BASE_13006.get(nodeType);
    let def;
    if (hasEmbedded) {
      if (!base) {
        const nFields = reader.byte();
        const name = reader.shortString();
        reader.shortString(); // description
        const fields = [];
        for (let i = 0; i < nFields; i++) {
          const fd = readEmbeddedField(reader);
          if (fd.transmit) fields.push(fd);
        }
        def = { type: nodeType, name, fields };
      } else {
        const nEdits = reader.byte();
        if (nEdits === 255) {
          def = base;
        } else {
          const fields = [];
          let srcIdx = 0;
          for (let step = 0; step < 10000; step++) {
            const op = reader.char();
            if (op === "Z") break;
            if (op === "C") {
              const f = base.fields[srcIdx++];
              if (!f) throw TypeError(`Schema edit past end of ${base.name}`);
              fields.push(f);
            } else if (op === "D") {
              srcIdx++;
            } else if (op === "I" || op === "A") {
              const fd = readEmbeddedField(reader);
              if (fd.transmit) fields.push(fd);
            } else {
              throw TypeError(`Unknown schema edit "${op}" for ${base.name} at ${reader.where()}`);
            }
          }
          def = { type: nodeType, name: base.name, fields };
        }
      }
    } else {
      def = overrideMap[nodeType] || base;
      if (!def) {
        throw TypeError(`Unsupported Parasolid node type ${nodeType} in ${schema} at ${reader.where()}`);
      }
    }
    resolvedDefs.set(nodeType, def);
    return def;
  };

  const readBody = (type, def) => {
    const hasVar =
      def.fields.length > 0 && def.fields[def.fields.length - 1].count === 1;
    const varLen = hasVar
      ? reader.binary
        ? reader.int32()
        : (reader.number("int") ?? 0)
      : 0;
    if (varLen < 0 || varLen > 1e8) {
      throw TypeError(`variable length ${varLen} at ${reader.where()}`);
    }
    const index = reader.pointer();
    if (!(index > 0)) {
      throw TypeError(`node index ${index} at ${reader.where()}`);
    }
    const fields = {};
    for (const f of def.fields) {
      // Some writers mark each end of an unset interval. The number after the
      // extended intervals is never unset, so any "?" left here is theirs.
      if (type === 125 && f.name === "self_int" && !reader.binary)
        reader.skipUnset();
      if (f.count === 0) {
        fields[f.name] = readFieldValue(reader, f.type);
      } else if (f.type === "c") {
        fields[f.name] = reader.chars(f.count === 1 ? varLen : f.count);
      } else {
        const cnt = f.count === 1 ? varLen : f.count;
        const arr = [];
        for (let k = 0; k < cnt; k++) arr.push(readFieldValue(reader, f.type));
        fields[f.name] = arr;
      }
    }
    if (userFieldSize > 0) {
      for (let u = 0; u < userFieldSize; u++) reader.number("int");
    }
    return { type, name: def.name, index, fields };
  };
  return {
    modeller,
    schema,
    effectiveVer,
    hasEmbedded,
    offset: 0,
    // The next node, or null at the terminator.
    next() {
      if (reader.done())
        throw TypeError("Parasolid stream ended without terminator");
      const type = reader.binary ? reader.int16() : (reader.number("int") ?? 0);
      if (type === 1) return null;
      if (!(type > 1 && type < 1000)) {
        throw TypeError(`node type ${type} at ${reader.where()}`);
      }
      const def = getDef(type);
      this.offset = reader.at;
      return readBody(type, def);
    },
    links: (type) =>
      resolvedDefs
        .get(type)
        .fields.filter(
          ({ name, type: kind }) =>
            kind === "p" && (SHAPE_LINKS.has(name) || (name === "next" && CHAINED.has(type))),
        ),
    readAt(type, offset) {
      reader.at = offset;
      return readBody(type, resolvedDefs.get(type));
    },
  };
}

function parseWithProfile(bytes, overrideMap, stripTrailingSpaces = true) {
  const stream = openNodes(decodeBodyStream(bytes, stripTrailingSpaces), overrideMap);
  const nodes = new Map();
  for (let node; (node = stream.next()); ) nodes.set(node.index, node);
  if (!nodes.size) throw TypeError("Parasolid stream ended without terminator");
  const { modeller, schema, effectiveVer, hasEmbedded } = stream;
  return { modeller, schema, effectiveVer, hasEmbedded, nodes };
}

// Node numbers can have gaps, but a wild one means that the file was misread.
const MAX_INDEX = 1 << 26;

// The pointers that lead from a body to its shape and colours. Others, such as
// owners and lists of all geometry, would lead to the rest of the file.
const SHAPE_LINKS = new Set(
  ("attributes_groups definition identifier fields region shell face front_face next_front loop fin " +
    "forward other edge vertex point curve surface nurbs bspline_vertices knots knot_mult u_knots v_knots " +
    "u_knot_mult v_knot_mult basis_curve b_curve section profile spine chart start end").split(" "),
);
// The nodes whose "next" is another part of the same body.
const CHAINED = new Set([13, 14, 15, 19, 81, 90]);

// Reads a large file with little memory. Notes where each node is, and then
// writes one body at a time as a small file of its own. The lines of the given
// bytes are joined in place.
export function indexParasolid(bytes) {
  const decoded = decodeBodyStream(bytes, true, true);
  const { reader, schema } = decoded;
  const start = reader.at;
  const match = /^SCH_(\d+)_(\d+)(?:_(\d+))?$/.exec(schema.trim());
  if (!match) throw TypeError(`Unrecognized Parasolid schema "${schema}"`);
  const profiles = match[3] !== undefined ? [{ map: {} }] : profilesFor(Number(match[2]));

  let offsets, types, faces, stream, firstError;
  const scan = (map) => {
    reader.at = start;
    offsets = new Uint32Array(1 << 16);
    types = new Uint16Array(1 << 16);
    faces = 0;
    stream = openNodes(decoded, map);
    for (let node; (node = stream.next()); ) {
      const { index, type } = node;
      if (index > MAX_INDEX) throw TypeError(`node index ${index}`);
      if (index >= offsets.length) {
        const size = Math.max(index + 1, offsets.length * 2);
        const more = new Uint32Array(size);
        more.set(offsets);
        offsets = more;
        const moreTypes = new Uint16Array(size);
        moreTypes.set(types);
        types = moreTypes;
      }
      offsets[index] = stream.offset;
      types[index] = type;
      if (type === 14) faces++;
    }
  };
  let found = false;
  for (const { map } of profiles) {
    try {
      scan(map);
      found = true;
      break;
    } catch (error) {
      firstError ||= error;
    }
  }
  if (!found) throw firstError;

  const get = (index) =>
    index > 0 && types[index] ? stream.readAt(types[index], offsets[index]) : undefined;
  const chain = function* (index, link) {
    const seen = new Set();
    for (let node = get(index); node && !seen.has(node.index); node = get(node.fields[link])) {
      seen.add(node.index);
      yield node;
    }
  };

  // Every placed body, with the transforms that place it, outermost first.
  const placements = [];
  const place = (index, transforms) => {
    const node = get(index);
    if (node?.type === 12) placements.push({ body: index, transforms });
    else if (node?.type === 10 && transforms.length <= 64)
      for (const { fields } of chain(node.fields.sub_instance, "next_in_part")) {
        const transform = get(fields.transform);
        place(fields.part, transform ? [...transforms, transform.fields] : transforms);
      }
  };
  const root = get(1);
  if (root?.type === 74)
    for (const { fields } of chain(1, "next_block"))
      for (const entry of fields.entries) place(entry, []);
  else if (root?.type === 176) for (const entry of root.fields.entries) place(entry, []);
  else if (root?.type === 101) {
    for (const list of ["assembly", "body"])
      for (const node of chain(root.fields[list], "next")) place(node.index, []);
  } else place(1, []);

  return {
    faces,
    placements,
    // The file of one body, and how many faces it has.
    bodyFile(body) {
      const nodes = new Map(),
        pending = [body];
      if (body !== 1)
        nodes.set(1, {
          type: 74,
          index: 1,
          fields: { n_entries: 1, next_block: 0, entries: [body] },
        });
      while (pending.length) {
        const index = pending.pop();
        if (nodes.has(index)) continue;
        const node = get(index);
        // Another body or an assembly is not part of this one.
        if (!node || (index !== body && [10, 11, 12, 101].includes(node.type))) continue;
        nodes.set(index, node);
        for (const { name } of stream.links(node.type))
          for (const to of [node.fields[name]].flat())
            if (types[to] && !nodes.has(to)) pending.push(to);
      }
      let faces = 0;
      for (const node of nodes.values()) if (node.type === 14) faces++;
      return { text: emitCanonicalV13({ nodes }), faces };
    },
  };
}

function escapeXtString(str) {
  let out = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\0") out += "\\0";
    else out += ch;
  }
  return out;
}

function emitScalar(val, type, validIds) {
  switch (type) {
    case "d":
    case "n":
    case "w":
      return val === null || val === undefined || !Number.isFinite(val)
        ? "?"
        : `${Math.trunc(val)} `;
    case "u":
      return `${Math.max(0, Math.min(255, Math.trunc(val ?? 0)))} `;
    case "p": {
      const p = Math.trunc(val ?? 0);
      return `${p > 0 && validIds.has(p) ? p : 0} `;
    }
    case "f":
      return val === null || val === undefined || !Number.isFinite(val)
        ? "?"
        : `${val} `;
    case "c":
      return typeof val === "string" && val.length ? val[0] : "+";
    case "l":
      return val ? "T" : "F";
    case "v":
    case "h":
      if (!Array.isArray(val) || val.length < 3 || val.some((x) => !Number.isFinite(x))) {
        return "?";
      }
      return `${val[0]} ${val[1]} ${val[2]} `;
    case "i": {
      const a = Array.isArray(val) ? val[0] : null;
      const b = Array.isArray(val) ? val[1] : null;
      return (
        (a === null || a === undefined || !Number.isFinite(a) ? "?" : `${a} `) +
        (b === null || b === undefined || !Number.isFinite(b) ? "?" : `${b} `)
      );
    }
    case "b": {
      const arr = Array.isArray(val) ? val : [];
      let s = "";
      for (let i = 0; i < 6; i++) {
        const v = arr[i];
        s += v === null || v === undefined || !Number.isFinite(v) ? "?" : `${v} `;
      }
      return s;
    }
    default:
      return "0 ";
  }
}

function defaultFieldValue(f) {
  if (f.name === "nom_geom_state") return 1;
  if (f.name === "size_of_entry") return 1;
  if (f.count === 0) {
    if (f.type === "c") return "+";
    if (f.type === "l") return false;
    if (f.type === "p" || f.type === "u" || f.type === "d" || f.type === "n" || f.type === "w")
      return 0;
    return null;
  }
  if (f.type === "c") return "";
  return [];
}

// An edge can lie on a curve that is drawn in a surface's own coordinates. The
// converter follows such curves only from the side of a face, so hand the
// curve to the side that runs the same way as the edge.
function moveSurfaceCurves(nodes) {
  for (const { type, fields } of nodes.values()) {
    if (type !== 16) continue;
    const curve = nodes.get(fields.curve);
    if ((curve?.type === 133 ? nodes.get(curve.fields.basis_curve) : curve)?.type !== 137) continue;
    const fin = nodes.get(fields.fin);
    const side = [fin, nodes.get(fin?.fields.other)].find((f) => f && f.fields.sense !== "-");
    if (!side) continue;
    side.fields.curve = curve.index;
    fields.curve = 0;
    fields.tolerance = Math.max(fields.tolerance || 0, 1e-5);
  }
}

function emitCanonicalV13(parsed) {
  moveSurfaceCurves(parsed.nodes);
  const normalizedNodes = [];
  const validIds = new Set();

  for (const node of parsed.nodes.values()) {
    if (node.type === 176) {
      // Rewrite multi-part TRANSMIT_BLOCK (176) as standard V13 POINTER_LIS_BLOCK (74)
      const entries = Array.isArray(node.fields.entries) ? node.fields.entries : [];
      normalizedNodes.push({
        type: 74,
        index: node.index,
        fields: {
          n_entries: entries.length,
          next_block: 0,
          entries,
        },
      });
      validIds.add(node.index);
      continue;
    }
    if (!BASE_13006.has(node.type)) continue;
    normalizedNodes.push(node);
    validIds.add(node.index);
  }

  const parts = [
    "T51 : TRANSMIT FILE created by modeller version 130000017 SCH_1300000_130060 ",
  ];

  for (const node of normalizedNodes) {
    const def = node.type === 70 ? MARGO_LIST_13006 : BASE_13006.get(node.type);
    const hasVar =
      def.fields.length > 0 && def.fields[def.fields.length - 1].count === 1;
    let varLen = 0;
    if (hasVar) {
      const last = def.fields[def.fields.length - 1];
      const v = node.fields[last.name];
      varLen = typeof v === "string" || Array.isArray(v) ? v.length : 0;
    }

    let rec = `${node.type} `;
    if (hasVar) rec += `${varLen} `;
    rec += `${node.index} `;

    for (const f of def.fields) {
      let val = node.fields[f.name];
      if (val === undefined) val = defaultFieldValue(f);

      if (f.count === 0) {
        rec += emitScalar(val, f.type, validIds);
      } else if (f.type === "c") {
        const str = typeof val === "string" ? val : "";
        const targetLen = f.count === 1 ? varLen : f.count;
        const padded =
          str.length >= targetLen
            ? str.slice(0, targetLen)
            : str.padEnd(targetLen, " ");
        rec += escapeXtString(padded);
      } else {
        const targetLen = f.count === 1 ? varLen : f.count;
        const arr = Array.isArray(val) ? val : [];
        for (let k = 0; k < targetLen; k++) {
          const elem = k < arr.length ? arr[k] : f.type === "l" ? false : 0;
          rec += emitScalar(elem, f.type, validIds);
        }
      }
    }
    parts.push(rec);
  }
  parts.push("1 0");

  const stream = parts.join("");
  const lines = [
    "**ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz".padEnd(80, "*"),
    "**PARASOLID !\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~0123456789".padEnd(80, "*"),
    "**PART1;",
    "APPL=SolidWorks Web Normalizer;",
    "FORMAT=text;",
    "GUISE=transmit;",
    "**PART2;",
    "SCH=SCH_1300000_13006;",
    "USFLD_SIZE=0;",
    "**PART3;",
    "**END_OF_HEADER".padEnd(80, "*"),
  ];
  for (let i = 0; i < stream.length; ) {
    let end = Math.min(i + 80, stream.length);
    if (end < stream.length && stream[end - 1] === " ") end--;
    lines.push(stream.slice(i, end));
    i = end;
  }
  return lines.join("\n") + "\n";
}

export function normalizeParasolid(input) {
  const bytes =
    typeof input === "string"
      ? Uint8Array.from(input, (c) => c.charCodeAt(0) & 255)
      : input instanceof ArrayBuffer
        ? new Uint8Array(input)
        : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);

  const { schema } = decodeBodyStream(bytes, true);
  const m = /^SCH_(\d+)_(\d+)(?:_(\d+))?$/.exec(schema.trim());
  if (!m) throw TypeError(`Unrecognized Parasolid schema "${schema}"`);
  const effectiveVer = Number(m[2]);
  const hasEmbedded = m[3] !== undefined;

  if (hasEmbedded) {
    // Embedded schema stream: parse with embedded edits + full USFLD_SIZE support (incl. LIST 70)
    try {
      const parsed = parseWithProfile(bytes, {}, true);
      return emitCanonicalV13(parsed);
    } catch (e1) {
      // Retry without stripping trailing line spaces (in case a wrapped line ended with a separator space)
      const parsed = parseWithProfile(bytes, {}, false);
      return emitCanonicalV13(parsed);
    }
  }

  // Non-embedded standard schema (V8–V37): order candidate profiles by version closeness
  const candidates = profilesFor(effectiveVer);

  let lastErr = null;
  for (const strip of [true, false]) {
    for (const prof of candidates) {
      try {
        const parsed = parseWithProfile(bytes, prof.map, strip);
        return emitCanonicalV13(parsed);
      } catch (err) {
        if (!lastErr) lastErr = err;
      }
    }
  }
  throw lastErr || TypeError(`Could not parse Parasolid schema ${schema}`);
}
