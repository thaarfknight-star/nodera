/** TypeScript mirrors of `crates/nodera-ai/src/model.rs` for Tauri IPC. */

export interface AiPoint2 {
  x: number;
  y: number;
}

export interface AiBBox2 {
  min_x: number;
  min_y: number;
  max_x: number;
  max_y: number;
}

export interface AiWallSegment {
  id: number;
  start: AiPoint2;
  end: AiPoint2;
  thickness_m: number;
  is_exterior: boolean;
}

export interface AiColumnObstacle {
  id: number;
  center: AiPoint2;
  width_m: number;
  depth_m: number;
}

export interface AiDoorOpening {
  id: number;
  center: AiPoint2;
  width_m: number;
  normal: AiPoint2;
  is_exterior: boolean;
}

export type AiSpaceKind =
  | "entrance"
  | "corridor"
  | "hall"
  | "room"
  | "parking"
  | "server_room"
  | "exterior";

export type AiDoriLevel = "identification" | "recognition" | "observation" | "detection";

export type AiRecommendedCameraKind =
  | "bullet"
  | "dome"
  | "turret"
  | "fisheye360"
  | "lpr"
  | "ptz";

export interface AiDetectedZone {
  id: number;
  name_en: string;
  name_fa: string;
  kind: AiSpaceKind;
  target_dori: AiDoriLevel;
  recommended_camera: AiRecommendedCameraKind;
  area_m2: number;
  aspect_ratio: number;
  bbox: AiBBox2;
  centroid: AiPoint2;
  column_count: number;
  is_server_room_candidate: boolean;
}

export type AiServerRoomMode =
  | { mode: "auto_suggest" }
  | { mode: "user_specified"; point: AiPoint2 };

export interface AiVectorSegmentInput {
  start: AiPoint2;
  end: AiPoint2;
  layer?: string;
  is_arc?: boolean;
  radius?: number | null;
}

export interface AiVectorFloorPlanInput {
  segments: AiVectorSegmentInput[];
  unit_to_meters: number;
  server_room_mode: AiServerRoomMode;
}

export interface AiRasterFloorPlanInput {
  width: number;
  height: number;
  luma: number[];
  meters_per_pixel: number | null;
  server_room_mode: AiServerRoomMode;
}

export interface AiPlanBoundary {
  building_polygon: AiPoint2[];
  exterior_zones: AiPoint2[][];
  excluded_zones: AiPoint2[][];
  min_edge_margin_m: number;
  removed_outliers_count: number;
  confidence: number;
}

export interface AiFloorPlanAnalysis {
  width_m: number;
  depth_m: number;
  meters_per_pixel: number;
  scale_confidence: number;
  walls: AiWallSegment[];
  columns: AiColumnObstacle[];
  doors: AiDoorOpening[];
  zones: AiDetectedZone[];
  plan_boundary?: AiPlanBoundary;
  suggested_server_room: AiPoint2 | null;
  server_room_source: string;
}

export interface AiCameraOptimizerConfig {
  target_coverage_percent: number;
  default_mount_height_m: number;
  default_resolution_px: number;
  sample_spacing_m: number;
  heatmap_cell_size_m: number;
  enforce_door_identification: boolean;
  allow_fisheye_in_halls: boolean;
  max_cameras: number;
  boundary_override?: AiPlanBoundary | null;
  min_boundary_margin_m?: number;
  user_preferences?: AiUserCameraPreference[];
}

export interface AiUserCameraPreference {
  space_kind: AiSpaceKind;
  preferred_stencil_id: string;
  correction_count?: number;
}

export interface AiPlacedCamera {
  id: number;
  label: string;
  zone_id: number | null;
  zone_name_en: string;
  zone_name_fa: string;
  space_kind?: AiSpaceKind;
  kind: AiRecommendedCameraKind;
  from_user_preference?: boolean;
  resolution_mp?: number;
  lens_type?: "fixed" | "motorized";
  stencil_id?: string;
  position: AiPoint2;
  mount_height_m: number;
  yaw_deg: number;
  tilt_deg: number;
  fov_deg: number;
  range_m: number;
  resolution_px: number;
  target_dori: AiDoriLevel;
  achieved_dori_at_median: AiDoriLevel;
  poe_watts: number;
  bitrate_mbps: number;
  visibility_polygon: AiPoint2[];
  covered_area_m2: number;
  reason_en: string;
  reason_fa: string;
}

export interface AiCoverageHeatmap {
  origin: AiPoint2;
  cell_size_m: number;
  grid_w: number;
  grid_h: number;
  cells: number[];
}

export interface AiBlindSpotRegion {
  id: number;
  center: AiPoint2;
  area_m2: number;
  zone_id: number | null;
}

export interface AiCameraPlacementPlan {
  cameras: AiPlacedCamera[];
  total_cameras: number;
  coverage_percent: number;
  dori_compliance_percent: number;
  door_coverage_percent: number;
  heatmap: AiCoverageHeatmap;
  blind_spots: AiBlindSpotRegion[];
  total_poe_watts: number;
  total_bitrate_mbps: number;
}

export interface AiNetworkBomConfig {
  retention_days: number;
  max_cat6_run_m: number;
  spare_port_percent: number;
  ups_backup_minutes: number;
  ups_power_factor: number;
  ups_safety_margin: number;
  include_wifi_aps: boolean;
  wifi_target_range_m: number;
  cable_slack_factor: number;
  hdd_drive_tb: number;
}

export interface AiPlacedSwitch {
  id: number;
  label: string;
  is_main: boolean;
  position: AiPoint2;
  mount_height_m: number;
  port_count: number;
  used_ports: number;
  spare_ports: number;
  poe_budget_watts: number;
  poe_used_watts: number;
  uplink_type: string;
  parent_switch_id: number | null;
  connected_camera_ids: number[];
  connected_ap_ids: number[];
}

export interface AiPlacedAccessPoint {
  id: number;
  label: string;
  position: AiPoint2;
  mount_height_m: number;
  zone_id: number | null;
  poe_watts: number;
  effective_radius_m: number;
  switch_id: number;
}

export interface AiPlacedCableRun {
  id: number;
  from_label: string;
  to_label: string;
  cable_type: string;
  waypoints: AiPoint2[];
  length_m: number;
  exceeds_cat6_limit: boolean;
}

export interface AiNvrSpec {
  channels: number;
  nvr_count?: number;
  hdd_bays?: number;
  stencil_id?: string;
  used_channels: number;
  total_bitrate_mbps: number;
  retention_days: number;
  required_storage_tb: number;
  recommended_hdd_count: number;
  hdd_drive_tb: number;
  total_installed_tb: number;
  power_watts: number;
}

export interface AiUpsSpec {
  total_load_watts: number;
  recommended_va: number;
  backup_minutes: number;
  rack_units: number;
}

export interface AiRackSpec {
  server_room_position: AiPoint2;
  server_room_source: string;
  used_u: number;
  recommended_rack_u: number;
  patch_panels: number;
}

export interface AiBomLineItem {
  category: string;
  item_en: string;
  item_fa: string;
  spec: string;
  quantity: number;
  unit: string;
}

export interface AiNetworkBomPlan {
  server_room_position: AiPoint2;
  switches: AiPlacedSwitch[];
  access_points: AiPlacedAccessPoint[];
  cables: AiPlacedCableRun[];
  nvr: AiNvrSpec;
  ups: AiUpsSpec;
  rack: AiRackSpec;
  total_cat6_m: number;
  total_fiber_sm_m: number;
  bom: AiBomLineItem[];
}

export interface AiFullDesignPlan {
  analysis: AiFloorPlanAnalysis;
  cameras: AiCameraPlacementPlan;
  network_bom: AiNetworkBomPlan;
}
