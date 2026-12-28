export type ShapeKind = "Rectangle" | "RoundedRect" | "Ellipse" | "Diamond" | "Text" | "Stencil";
export type ConnectorKind = "Straight" | "Orthogonal" | "Curved";
export type LinkMedia = "Utp" | "Fiber" | "Serial" | "Wireless" | "Vpn" | "Power";
export type CableType =
  | "Auto"
  | "Cat5e"
  | "Cat6"
  | "Cat6a"
  | "Poe"
  | "FiberSM"
  | "FiberMM"
  | "Coaxial"
  | "Console"
  | "Usb"
  | "Power"
  | "WirelessWifi"
  | "WirelessPtP";

export interface DetectedCableInfo {
  cable_type: CableType;
  media: LinkMedia;
  color: [number, number, number, number];
  dash_pattern: number[];
  stroke_width: number;
  badge_en: string;
  badge_fa: string;
  default_speed: string;
  is_wireless: boolean;
}
export type PortDirection = "Top" | "Bottom" | "Left" | "Right" | "Any";
export type PortKind =
  | "Rj45"
  | "Rj45Poe"
  | "Sfp"
  | "Fiber"
  | "Bnc"
  | "Power"
  | "Serial"
  | "Wireless"
  | "Generic";

export type StencilCategory =
  | "RackInfrastructure"
  | "ActiveNetwork"
  | "FiberOptic"
  | "Wireless"
  | "CctvSecurity"
  | "AccessControl"
  | "ServerStorage"
  | "Endpoints"
  | "BasicShapes";

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Matches `nodera_core::geometry::Camera` exactly for Rust IPC serialization. */
export interface Camera {
  pan_x: number;
  pan_y: number;
  zoom: number;
}

/** Matches `nodera_core::geometry::GridConfig` exactly for Rust IPC serialization. */
export interface GridConfig {
  visible: boolean;
  snap_enabled: boolean;
  spacing: number;
  show_rulers: boolean;
  show_guides: boolean;
}

export interface ShapeStyle {
  fill: [number, number, number, number];
  stroke: [number, number, number, number];
  stroke_width: number;
  corner_radius: number;
  shadow: boolean;
  text_color: [number, number, number, number];
  font_size: number;
  font_family: string;
  use_theme_colors: boolean;
}

export interface EquipmentMeta {
  display_name: string;
  ip_address: string;
  mac_address: string;
  model: string;
  brand: string;
  serial_number: string;
  location: string;
  vlan: string;
  active: boolean;
  rack_u_height: number | null;
  power_watts: number | null;
  notes: string;
  device_role?: DeviceRole | null;
  subnet_mask?: string;
  gateway?: string;
  poe_budget_watts?: number | null;
  stp_enabled?: boolean;
  port_configs?: PortNetConfig[];
  ssid?: string;
  wireless_band?: string;
  wireless_channel?: string;
  wireless_security?: string;
  show_coverage?: boolean;
  coverage_radius_meters?: number | null;
  is_main_switch?: boolean;
  parent_switch_id?: number | null;
}

export interface FovConfig {
  enabled: boolean;
  angle_deg: number;
  range_meters: number;
  heading_deg: number;
  color_rgba: [number, number, number, number];
}

export interface Shape {
  id: number;
  kind: ShapeKind;
  stencil_id: string | null;
  rect: Rect;
  rotation_deg: number;
  layer_id: number;
  group_id: number | null;
  text: string;
  style: ShapeStyle;
  meta: EquipmentMeta;
  fov: FovConfig | null;
}

export interface ConnectorEndpoint {
  shape_id: number;
  port_id: string;
}

export interface Connector {
  id: number;
  kind: ConnectorKind;
  media: LinkMedia;
  cable_type?: CableType;
  show_cable_badge?: boolean;
  from: ConnectorEndpoint;
  to: ConnectorEndpoint;
  label: string;
  speed_label: string;
  vlan: string;
  length_meters: number | null;
  color: [number, number, number, number];
  width: number;
  enabled?: boolean;
  manual_points?: Point[];
}

export interface Layer {
  id: number;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity?: number;
  floor_plan?: FloorPlanUnderlay | null;
  cad_entities?: CadEntity[];
}

export type CadEntityKind =
  | "wall"
  | "line"
  | "rect"
  | "circle"
  | "door"
  | "window"
  | "column"
  | "stair"
  | "dimension"
  | "label";

export interface CadEntity {
  id: number;
  kind: CadEntityKind;
  layer_id: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
  label: string;
  color?: [number, number, number, number] | null;
}


export interface FloorPlanUnderlay {
  name: string;
  format: string;
  data_url: string;
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  invert_in_dark: boolean;
  pixels_per_meter: number;
  entity_count?: number | null;
  pdf_page?: number | null;
  pdf_total_pages?: number | null;
}

export interface Page {
  id: number;
  name: string;
  layers: Layer[];
  shapes: Shape[];
  connectors: Connector[];
  camera: Camera;
  floor_plan?: FloorPlanUnderlay | null;
  cad_entities?: CadEntity[];
}

export interface DocumentModel {
  schema_version: number;
  title: string;
  pages: Page[];
  active_page_index: number;
  grid: GridConfig;
  next_id: number;
}

export interface PortDef {
  id: string;
  label: string;
  nx: number;
  ny: number;
  direction: PortDirection;
  kind: PortKind;
}

export type VectorPrimitive =
  | {
      op: "rect";
      nx: number;
      ny: number;
      nw: number;
      nh: number;
      radius: number;
      fill_token: string | null;
      stroke_token: string | null;
      min_zoom: number;
    }
  | {
      op: "circle";
      ncx: number;
      ncy: number;
      nr: number;
      fill_token: string | null;
      stroke_token: string | null;
      min_zoom: number;
    }
  | {
      op: "line";
      nx1: number;
      ny1: number;
      nx2: number;
      ny2: number;
      stroke_token: string;
      width: number;
      min_zoom: number;
    }
  | {
      op: "port_row";
      nx: number;
      ny: number;
      nw: number;
      nh: number;
      count: number;
      kind: PortKind;
      min_zoom: number;
    }
  | { op: "led_dot"; ncx: number; ncy: number; min_zoom: number }
  | { op: "rack_screw"; ncx: number; ncy: number; min_zoom: number }
  | { op: "camera_lens"; ncx: number; ncy: number; nr: number; min_zoom: number };

export type CctvLensKind = "fixed" | "motorized";

export interface CctvSpec {
  resolution_mp: number;
  lens_kind?: CctvLensKind | null;
  focal_length_mm: string;
  fov_deg: number;
  fov_min_deg?: number | null;
  effective_range_m: number;
  default_bitrate_mbps: number;
  poe_watts: number;
  nvr_channels?: number | null;
  nvr_hdd_bays?: number | null;
  badge: string;
}

export interface StencilDef {
  id: string;
  name_en: string;
  name_fa: string;
  category: StencilCategory;
  keywords: string[];
  default_size: { w: number; h: number };
  rack_units: number | null;
  default_watts: number | null;
  supports_fov: boolean;
  cctv_spec?: CctvSpec | null;
  primitives: VectorPrimitive[];
  ports: PortDef[];
}

export interface TemplateInfo {
  id: string;
  name_en: string;
  name_fa: string;
  description: string;
}

export interface BomRow {
  stencil_id: string;
  display_name: string;
  brand: string;
  model: string;
  location: string;
  quantity: number;
  unit_watts: number;
  total_watts: number;
  rack_u: number;
  ips: string;
}

export interface UpdateInfo {
  current_version: string;
  update_available: boolean;
  available_version: string | null;
  notes: string | null;
  error: string | null;
}

export interface RackSummary {
  total_u: number;
  used_u: number;
  free_u: number;
  total_watts: number;
}

export type DeviceRole =
  | "Router"
  | "SwitchL2"
  | "SwitchL3"
  | "PoeSwitch"
  | "Camera"
  | "NvrServer"
  | "AccessPoint"
  | "PcEndpoint"
  | "Firewall"
  | "Generic";

export type PortMode = "Access" | "Trunk";

export interface PortNetConfig {
  port_id: string;
  mode: PortMode;
  vlan: string;
  allowed_vlans: string;
  speed_mbps: number | null;
  admin_up: boolean;
}

export type LinkHealthStatus = "up" | "warning" | "down";

export interface LinkEvaluation {
  connector_id: number;
  status: LinkHealthStatus;
  speed_label: string;
  reason: string | null;
}

export interface NetworkIssue {
  id: string;
  severity: "error" | "warning";
  code: string;
  message: string;
  shape_id: number | null;
  connector_id: number | null;
}

export interface SwitchPoeUsage {
  shape_id: number;
  switch_name: string;
  used_watts: number;
  budget_watts: number;
  exceeded: boolean;
}

export interface NetworkValidationReport {
  issues: NetworkIssue[];
  link_states: LinkEvaluation[];
  poe_usage: SwitchPoeUsage[];
  healthy_links: number;
  fault_links: number;
}

export interface PathHop {
  shape_id: number;
  connector_id: number | null;
  device_name: string;
  ip: string;
  ok: boolean;
  note: string;
}

export interface PathTraceResult {
  success: boolean;
  hops: PathHop[];
  failed_hop_shape_id: number | null;
  failed_connector_id: number | null;
  reason: string;
}

export interface PingResult {
  from_id: number;
  to_id: number;
  success: boolean;
  rtt_ms: number | null;
  packet_loss_pct: number;
  hops: PathHop[];
  failed_hop_shape_id: number | null;
  failed_connector_id: number | null;
  reason: string;
}

export interface CameraNvrTestRow {
  camera_id: number;
  camera_name: string;
  camera_ip: string;
  nvr_id: number | null;
  nvr_name: string;
  passed: boolean;
  hops: number;
  rtt_ms: number | null;
  reason: string;
}
