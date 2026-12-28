import { describe, expect, it } from "vitest";
import {
  applyCameraOverrideToPlan,
  CAMERA_MODEL_OPTIONS,
  clearLearnedCameraPreferences,
  loadLearnedCameraPreferences,
  recordCameraOverride,
} from "./cameraDecision";
import type { AiFullDesignPlan } from "./aiTypes";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe("Milestone 3 — Camera Decision Overrides & User Preference Learning", () => {
  it("exposes all 6 independent Dome/Bullet Fixed & Motorized camera models", () => {
    const ids = CAMERA_MODEL_OPTIONS.map((m) => m.stencil_id);
    expect(ids).toEqual([
      "cam_dome_5mp",
      "cam_dome_8mp",
      "cam_bullet_5mp_fixed",
      "cam_bullet_5mp_motorized",
      "cam_bullet_8mp_fixed",
      "cam_bullet_8mp_motorized",
    ]);
  });

  it("persists and increments learned user camera overrides per space kind", () => {
    const store = makeMemoryStorage();
    expect(loadLearnedCameraPreferences(store)).toEqual([]);

    const first = recordCameraOverride("corridor", "cam_dome_8mp", store);
    expect(first).toHaveLength(1);
    expect(first[0]).toEqual({
      space_kind: "corridor",
      preferred_stencil_id: "cam_dome_8mp",
      correction_count: 1,
    });

    const second = recordCameraOverride("corridor", "cam_dome_8mp", store);
    expect(second[0].correction_count).toBe(2);

    const third = recordCameraOverride("entrance", "cam_bullet_8mp_motorized", store);
    expect(third).toHaveLength(2);

    clearLearnedCameraPreferences(store);
    expect(loadLearnedCameraPreferences(store)).toEqual([]);
  });

  it("recalculates camera specs, total PoE/bitrate, NVR storage, and BOM on user override", () => {
    const mockPlan: AiFullDesignPlan = {
      analysis: {
        width_m: 14,
        depth_m: 10,
        meters_per_pixel: 0.05,
        scale_confidence: 0.9,
        walls: [],
        columns: [],
        doors: [],
        zones: [],
        suggested_server_room: { x: 2, y: 2 },
        server_room_source: "auto_suggested",
      },
      cameras: {
        cameras: [
          {
            id: 1,
            label: "CAM-01",
            zone_id: 1,
            zone_name_en: "Room 1",
            zone_name_fa: "اتاق ۱",
            space_kind: "room",
            kind: "dome",
            resolution_mp: 5,
            lens_type: "fixed",
            stencil_id: "cam_dome_5mp",
            position: { x: 3, y: 3 },
            mount_height_m: 3,
            yaw_deg: 45,
            tilt_deg: -20,
            fov_deg: 103,
            range_m: 20,
            resolution_px: 2592,
            target_dori: "observation",
            achieved_dori_at_median: "observation",
            poe_watts: 7,
            bitrate_mbps: 4.0,
            visibility_polygon: [],
            covered_area_m2: 24,
            reason_en: "5MP Dome",
            reason_fa: "دام ۵ مگاپیکسل",
          },
        ],
        total_cameras: 1,
        coverage_percent: 95,
        dori_compliance_percent: 92,
        door_coverage_percent: 100,
        heatmap: { origin: { x: 0, y: 0 }, cell_size_m: 0.5, grid_w: 1, grid_h: 1, cells: [3] },
        blind_spots: [],
        total_poe_watts: 7,
        total_bitrate_mbps: 4.0,
      },
      network_bom: {
        server_room_position: { x: 2, y: 2 },
        switches: [],
        access_points: [],
        cables: [],
        total_cat6_m: 15,
        total_fiber_sm_m: 0,
        nvr: {
          channels: 32,
          nvr_count: 1,
          hdd_bays: 4,
          stencil_id: "nvr_32ch",
          used_channels: 1,
          total_bitrate_mbps: 4.0,
          retention_days: 30,
          required_storage_tb: 1.49,
          recommended_hdd_count: 1,
          hdd_drive_tb: 8,
          total_installed_tb: 8,
          power_watts: 53,
        },
        ups: { total_load_watts: 100, recommended_va: 1000, backup_minutes: 30, rack_units: 2 },
        rack: { server_room_position: { x: 1, y: 1 }, server_room_source: "auto", used_u: 5, recommended_rack_u: 9, patch_panels: 1 },
        bom: [
          {
            category: "Cameras",
            item_en: "Dome 5MP (Fixed Lens)",
            item_fa: "دام ۵ مگاپیکسل (لنز ثابت)",
            spec: "5MP",
            quantity: 1,
            unit: "pcs",
          },
          {
            category: "Storage",
            item_en: "32-Channel NVR",
            item_fa: "دستگاه NVR ۳۲ کانال",
            spec: "32CH",
            quantity: 1,
            unit: "pcs",
          },
        ],

      },
    };

    const updated = applyCameraOverrideToPlan(mockPlan, 1, "cam_bullet_8mp_motorized");
    const cam = updated.cameras.cameras[0];
    expect(cam.stencil_id).toBe("cam_bullet_8mp_motorized");
    expect(cam.resolution_mp).toBe(8);
    expect(cam.lens_type).toBe("motorized");
    expect(cam.poe_watts).toBe(14);
    expect(cam.bitrate_mbps).toBe(6.5);
    expect(cam.from_user_preference).toBe(true);
    expect(updated.cameras.total_poe_watts).toBe(14);
    expect(updated.network_bom.nvr.total_bitrate_mbps).toBe(6.5);
    expect(updated.network_bom.bom[0].item_en).toBe("Bullet 8MP / 4K (Motorized Lens)");
  });
});
