import { describe, expect, it } from "vitest";
import {
  alignShapes,
  cableTypeToLinkMedia,
  cableVisualStyle,
  clampZoom,
  detectCableTypeLocal,
  resolveEffectiveCableType,
  computeFitCamera,
  computeWheelZoom,
  distributeShapes,
  formatConnectorLabel,
  formatDisplayDigits,
  getWirelessCoverageRadiusPx,
  isWirelessCapableShape,
  WIRELESS_BANDS,
  WIRELESS_SECURITIES,
  formatZoomPercent,
  MAX_ZOOM,
  MIN_ZOOM,
  positiveMod,
  routeConnectorLocal,
  screenToWorld,
  snapUnitToRackLocal,
  stepZoom,
  summarizeRackLocal,
  ZOOM_PRESETS,
  zoomAroundPoint,
  zoomToPreset,
} from "./geometry";
import {
  beginTransaction,
  commitChange,
  createHistory,
  endTransaction,
  redoHistory,
  undoHistory,
} from "./history";
import type { Connector, Page, Shape, StencilDef } from "./types";

function makeShape(id: number, x: number, y: number, w = 120, h = 60, stencilId: string | null = null): Shape {
  return {
    id,
    kind: stencilId ? "Stencil" : "Rectangle",
    stencil_id: stencilId,
    rect: { x, y, w, h },
    rotation_deg: 0,
    layer_id: 1,
    group_id: null,
    text: `Shape ${id}`,
    style: {
      fill: [18, 22, 34, 240],
      stroke: [22, 139, 255, 255],
      stroke_width: 1.8,
      corner_radius: 10,
      shadow: false,
      text_color: [244, 247, 251, 255],
      font_size: 14,
      font_family: "Vazirmatn",
      use_theme_colors: false,
    },
    meta: {
      display_name: "",
      ip_address: "",
      mac_address: "",
      model: "",
      brand: "",
      serial_number: "",
      location: "",
      vlan: "",
      active: true,
      rack_u_height: null,
      power_watts: null,
      notes: "",
    },
    fov: null,
  };
}

describe("Zoom & Grid geometry (Rust Camera/GridConfig contract)", () => {
  it("clamps zoom to shared [0.1, 8.0] range", () => {
    expect(clampZoom(0.01)).toBe(0.1);
    expect(clampZoom(20)).toBe(8.0);
    expect(clampZoom(1.5)).toBe(1.5);
  });

  it("keeps world point stationary when zooming around cursor using pan_x/pan_y", () => {
    const cam = { pan_x: 100, pan_y: 50, zoom: 1.0 };
    const cursor = { x: 400, y: 250 };
    const before = screenToWorld(cursor, cam);
    const nextCam = zoomAroundPoint(cam, 2.5, cursor);
    const after = screenToWorld(cursor, nextCam);
    expect(after.x).toBeCloseTo(before.x, 5);
    expect(after.y).toBeCloseTo(before.y, 5);
    expect("pan_x" in nextCam && "pan_y" in nextCam).toBe(true);
  });

  it("handles negative modulo cleanly for grid offsets", () => {
    expect(positiveMod(-5, 20)).toBe(15);
    expect(positiveMod(-20, 20)).toBe(0);
    expect(positiveMod(25, 20)).toBe(5);
  });

  it("computes fit camera centered on shapes", () => {
    const shapes = [makeShape(1, 0, 0, 200, 100), makeShape(2, 400, 200, 200, 100)];
    const cam = computeFitCamera(shapes, 1000, 600, 50);
    expect(cam.zoom).toBeGreaterThan(0.5);
    expect(cam.zoom).toBeLessThanOrEqual(1.5);
  });

  it("handles non-finite values in clampZoom safely", () => {
    expect(clampZoom(Number.NaN)).toBe(1.0);
    expect(clampZoom(Number.POSITIVE_INFINITY)).toBe(1.0);
    expect(clampZoom(Number.NEGATIVE_INFINITY)).toBe(1.0);
  });

  it("steps smoothly through zoom stops and clamps at MIN_ZOOM / MAX_ZOOM", () => {
    expect(stepZoom(1.0, "in")).toBe(1.1);
    expect(stepZoom(1.1, "in")).toBe(1.25);
    expect(stepZoom(1.0, "out")).toBe(0.9);
    expect(stepZoom(0.9, "out")).toBe(0.75);
    expect(stepZoom(MAX_ZOOM, "in")).toBe(MAX_ZOOM);
    expect(stepZoom(MIN_ZOOM, "out")).toBe(MIN_ZOOM);
    // Floating-point jitter right near 1.0 should still advance cleanly
    expect(stepZoom(0.9998, "in")).toBe(1.1);
    expect(stepZoom(1.0002, "out")).toBe(0.9);
  });

  it("computes smooth wheel zoom with deltaMode normalization and clamping", () => {
    const zIn = computeWheelZoom(1.0, -100, 0);
    const zOut = computeWheelZoom(1.0, 100, 0);
    expect(zIn).toBeGreaterThan(1.0);
    expect(zIn).toBeLessThan(1.3);
    expect(zOut).toBeLessThan(1.0);
    expect(zOut).toBeGreaterThan(0.75);

    // Fine trackpad pinch produces smaller incremental steps
    const pinchIn = computeWheelZoom(1.0, -6, 0);
    expect(pinchIn).toBeGreaterThan(1.0);
    expect(pinchIn).toBeLessThan(zIn);

    // Line-mode wheel delta scales properly and clamps safely
    expect(computeWheelZoom(1.0, -3, 1)).toBeGreaterThan(1.0);
    expect(computeWheelZoom(MAX_ZOOM, -500, 0)).toBe(MAX_ZOOM);
    expect(computeWheelZoom(MIN_ZOOM, 500, 0)).toBe(MIN_ZOOM);
    expect(computeWheelZoom(1.5, 0, 0)).toBe(1.5);
  });

  it("keeps viewport center anchored when zooming to presets", () => {
    const cam = { pan_x: 120, pan_y: 80, zoom: 1.0 };
    const vw = 1200;
    const vh = 800;
    const center = { x: vw * 0.5, y: vh * 0.5 };
    const before = screenToWorld(center, cam);
    for (const preset of ZOOM_PRESETS) {
      const next = zoomToPreset(cam, preset, vw, vh);
      expect(next.zoom).toBe(preset);
      const after = screenToWorld(center, next);
      expect(after.x).toBeCloseTo(before.x, 5);
      expect(after.y).toBeCloseTo(before.y, 5);
    }
  });

  it("formats zoom percentage with English and display-only Persian digits", () => {
    expect(formatZoomPercent(1.0, false)).toBe("100%");
    expect(formatZoomPercent(1.0, true)).toBe("۱۰۰%");
    expect(formatZoomPercent(0.25, true)).toBe("۲۵%");
    expect(formatZoomPercent(4.0, false)).toBe("400%");
    expect(formatZoomPercent(99, false)).toBe("800%");
  });
});

describe("Smart Connector routing & live reroute", () => {
  it("routes straight, orthogonal, and curved connectors using stencil ports", () => {
    const s1 = makeShape(1, 0, 0, 100, 60, "sw_24");
    const s2 = makeShape(2, 300, 120, 100, 60, "sw_24");
    const page: Page = {
      id: 1,
      name: "P1",
      layers: [{ id: 1, name: "L1", visible: true, locked: false }],
      shapes: [s1, s2],
      connectors: [],
      camera: { pan_x: 0, pan_y: 0, zoom: 1 },
    };
    const stencil: StencilDef = {
      id: "sw_24",
      name_en: "Switch",
      name_fa: "سوئیچ",
      category: "ActiveNetwork",
      keywords: [],
      default_size: { w: 100, h: 60 },
      rack_units: 1,
      default_watts: 150,
      supports_fov: false,
      primitives: [],
      ports: [
        { id: "sfp1", label: "SFP1", nx: 1, ny: 0.5, direction: "Right", kind: "Sfp" },
        { id: "eth1", label: "ETH1", nx: 0, ny: 0.5, direction: "Left", kind: "Rj45" },
      ],
    };
    const map = new Map([["sw_24", stencil]]);
    const conn: Connector = {
      id: 10,
      kind: "Orthogonal",
      media: "Fiber",
      from: { shape_id: 1, port_id: "sfp1" },
      to: { shape_id: 2, port_id: "eth1" },
      label: "",
      speed_label: "10G",
      vlan: "100",
      length_meters: 15,
      color: [250, 204, 21, 255],
      width: 2,
    };

    const ortho = routeConnectorLocal(conn, page, map);
    expect(ortho.length).toBe(6);
    expect(ortho[0]).toEqual({ x: 100, y: 30 });
    expect(ortho[ortho.length - 1]).toEqual({ x: 300, y: 150 });
    expect(formatConnectorLabel(conn)).toBe("Fiber • 10G • VLAN 100 • 15m");

    const curved = routeConnectorLocal({ ...conn, kind: "Curved" }, page, map);
    expect(curved.length).toBe(19);
  });
});

describe("19-inch Rack snapping & summary", () => {
  it("reports bottom U accurately for multi-U units and computes live Watts", () => {
    const rack = makeShape(1, 0, 0, 220, 324, "rack_12u");
    rack.meta.rack_u_height = 12;

    const top2U = snapUnitToRackLocal(rack.rect, 12, { x: 20, y: 24, w: 180, h: 48 }, 2);
    expect(top2U.bottomU).toBe(11);

    const bot2U = snapUnitToRackLocal(rack.rect, 12, { x: 20, y: 300, w: 180, h: 48 }, 2);
    expect(bot2U.bottomU).toBe(1);

    const ups = makeShape(2, top2U.rect.x, top2U.rect.y, top2U.rect.w, top2U.rect.h, "ups_2u");
    ups.meta.rack_u_height = 2;
    ups.meta.power_watts = 350;

    const summary = summarizeRackLocal(rack, [rack, ups]);
    expect(summary).toEqual({ total_u: 12, used_u: 2, free_u: 10, total_watts: 350 });
  });
});

describe("Unlimited Undo/Redo with drag coalescing", () => {
  it("coalesces drag frames into a single undoable step and supports > 50 entries", () => {
    let h = createHistory(0);
    h = beginTransaction(h);
    for (let i = 1; i <= 20; i++) {
      h = commitChange(h, i);
    }
    h = endTransaction(h);
    expect(h.past).toEqual([0]);
    expect(h.present).toBe(20);

    h = undoHistory(h);
    expect(h.present).toBe(0);
    h = redoHistory(h);
    expect(h.present).toBe(20);

    for (let i = 21; i <= 100; i++) {
      h = commitChange(h, i);
    }
    expect(h.past.length).toBe(81);
  });
});

describe("Align, Distribute & Display-Only Persian Digits", () => {
  it("aligns and distributes selected shapes cleanly", () => {
    const s1 = makeShape(1, 10, 0, 50, 40);
    const s2 = makeShape(2, 100, 50, 50, 40);
    const s3 = makeShape(3, 310, 100, 50, 40);
    const aligned = alignShapes([s1, s2, s3], new Set([1, 2, 3]), "left");
    expect(aligned.every((s) => s.rect.x === 10)).toBe(true);

    const dist = distributeShapes([s1, s2, s3], new Set([1, 2, 3]), "horizontal");
    expect(dist[1].rect.x).toBe(160);
  });

  it("formats display digits when enabled and leaves raw strings untouched when disabled", () => {
    expect(formatDisplayDigits("12U • 450W", true)).toBe("۱۲U • ۴۵۰W");
    expect(formatDisplayDigits("192.168.1.1", false)).toBe("192.168.1.1");
  });
});

describe("Wireless equipment helpers & coverage ring", () => {
  it("computes clamped coverage radius when enabled and null when disabled", () => {
    const ap = makeShape(10, 100, 100, 76, 76, "ap_ceiling");
    expect(getWirelessCoverageRadiusPx(ap)).toBeNull();

    ap.meta.show_coverage = true;
    expect(getWirelessCoverageRadiusPx(ap)).toBe(160); // default 20m * 8

    ap.meta.coverage_radius_meters = 30;
    expect(getWirelessCoverageRadiusPx(ap)).toBe(240);

    ap.meta.coverage_radius_meters = 2;
    expect(getWirelessCoverageRadiusPx(ap)).toBe(40); // clamped min

    ap.meta.coverage_radius_meters = 200;
    expect(getWirelessCoverageRadiusPx(ap)).toBe(480); // clamped max
  });

  it("identifies wireless-capable shapes by category, radio port, or metadata", () => {
    const ap = makeShape(11, 0, 0, 76, 76, "ap_ceiling");
    const wirelessStencil: StencilDef = {
      id: "ap_ceiling",
      name_en: "Wi-Fi 6/6E Ceiling Access Point",
      name_fa: "اکسس‌پوینت سقفی Wi-Fi 6/6E",
      category: "Wireless",
      keywords: ["wifi"],
      default_size: { w: 76, h: 76 },
      rack_units: null,
      default_watts: 12,
      supports_fov: false,
      primitives: [],
      ports: [
        { id: "eth_poe", label: "PoE", nx: 0.04, ny: 0.5, direction: "Left", kind: "Rj45Poe" },
        { id: "wifi", label: "Wi-Fi", nx: 0.96, ny: 0.5, direction: "Right", kind: "Wireless" },
      ],
    };
    expect(isWirelessCapableShape(ap, wirelessStencil)).toBe(true);

    const plainRect = makeShape(12, 0, 0, 100, 60, null);
    expect(isWirelessCapableShape(plainRect)).toBe(false);
    plainRect.meta.ssid = "Office-5G";
    expect(isWirelessCapableShape(plainRect)).toBe(true);

    expect(WIRELESS_BANDS).toContain("Dual-Band");
    expect(WIRELESS_BANDS).toContain("5G/LTE");
    expect(WIRELESS_SECURITIES).toEqual(["WPA3", "WPA2", "Open"]);
    expect(formatDisplayDigits("Corp-WiFi • 5 GHz • 20m", true)).toBe("Corp-WiFi • ۵ GHz • ۲۰m");
  });
});

describe("Cable Types & Auto-Detection", () => {
  const makeStencil = (id: string, ports: StencilDef["ports"]): StencilDef => ({
    id,
    name_en: id,
    name_fa: id,
    category: "ActiveNetwork",
    keywords: [],
    default_size: { w: 120, h: 50 },
    rack_units: 1,
    default_watts: 30,
    supports_fov: false,
    primitives: [],
    ports,
  });

  const stencilMap = new Map<string, StencilDef>([
    [
      "switch_8p_poe",
      makeStencil("switch_8p_poe", [
        { id: "CON", label: "CON", nx: 0.1, ny: 0.5, direction: "Top", kind: "Serial" },
        { id: "Gi1/0/1", label: "1", nx: 0.3, ny: 0.5, direction: "Bottom", kind: "Rj45Poe" },
        { id: "Gi1/0/2", label: "2", nx: 0.4, ny: 0.5, direction: "Bottom", kind: "Rj45Poe" },
        { id: "SFP1", label: "SFP1", nx: 0.85, ny: 0.5, direction: "Right", kind: "Sfp" },
        { id: "SFP2", label: "SFP2", nx: 0.92, ny: 0.5, direction: "Right", kind: "Sfp" },
      ]),
    ],
    [
      "cam_bullet",
      makeStencil("cam_bullet", [
        { id: "eth_poe", label: "PoE", nx: 0, ny: 0.5, direction: "Left", kind: "Rj45Poe" },
        { id: "bnc_out", label: "BNC", nx: 0, ny: 0.8, direction: "Left", kind: "Bnc" },
      ]),
    ],
    [
      "router_enterprise",
      makeStencil("router_enterprise", [
        { id: "lan1", label: "LAN1", nx: 0.5, ny: 1, direction: "Bottom", kind: "Rj45" },
      ]),
    ],
    [
      "fiber_odf",
      makeStencil("fiber_odf", [
        { id: "fiber1", label: "LC1", nx: 0.5, ny: 1, direction: "Bottom", kind: "Fiber" },
      ]),
    ],
    [
      "server_rack_2u",
      makeStencil("server_rack_2u", [
        { id: "sfp1", label: "SFP+", nx: 0, ny: 0.5, direction: "Left", kind: "Sfp" },
        { id: "usb1", label: "USB3", nx: 0.2, ny: 0.5, direction: "Bottom", kind: "Generic" },
      ]),
    ],
    [
      "ap_ceiling",
      makeStencil("ap_ceiling", [
        { id: "wifi", label: "Wi-Fi", nx: 0.5, ny: 0, direction: "Top", kind: "Wireless" },
      ]),
    ],
    [
      "ap_wall",
      makeStencil("ap_wall", [
        { id: "wifi", label: "Wi-Fi", nx: 0.5, ny: 0, direction: "Top", kind: "Wireless" },
      ]),
    ],
    [
      "endpoint_laptop",
      makeStencil("endpoint_laptop", [
        { id: "wifi", label: "Wi-Fi", nx: 0.5, ny: 0, direction: "Top", kind: "Wireless" },
        { id: "eth0", label: "ETH0", nx: 0, ny: 0.5, direction: "Left", kind: "Rj45" },
        { id: "usb_c", label: "USB-C", nx: 1, ny: 0.5, direction: "Right", kind: "Generic" },
      ]),
    ],
    [
      "ups_2u",
      makeStencil("ups_2u", [
        { id: "pwr_out1", label: "AC Out", nx: 1, ny: 0.5, direction: "Right", kind: "Power" },
      ]),
    ],
  ]);

  const page: Page = {
    id: 1,
    name: "AutoDetect",
    layers: [{ id: 1, name: "L1", visible: true, locked: false }],
    shapes: [
      makeShape(1, 0, 0, 260, 44, "switch_8p_poe"),
      makeShape(2, 320, 0, 96, 48, "cam_bullet"),
      makeShape(3, 0, 100, 200, 48, "router_enterprise"),
      makeShape(4, 0, 200, 200, 40, "fiber_odf"),
      makeShape(5, 320, 200, 200, 60, "server_rack_2u"),
      makeShape(6, 0, 300, 72, 72, "ap_ceiling"),
      makeShape(7, 160, 300, 72, 72, "ap_wall"),
      makeShape(8, 320, 300, 88, 60, "endpoint_laptop"),
      makeShape(9, 0, 400, 200, 60, "ups_2u"),
    ],
    connectors: [],
    camera: { pan_x: 0, pan_y: 0, zoom: 1 },
  };

  it("auto-detects PoE, Cat6, Fiber SM/MM, Console, Coax, USB, Power, Wi-Fi, and Wireless PtP", () => {
    expect(detectCableTypeLocal(page, 1, "Gi1/0/1", 2, "eth_poe", stencilMap)).toBe("Poe");
    expect(detectCableTypeLocal(page, 3, "lan1", 1, "Gi1/0/2", stencilMap)).toBe("Cat6");
    expect(detectCableTypeLocal(page, 1, "SFP1", 4, "fiber1", stencilMap)).toBe("FiberSM");
    expect(detectCableTypeLocal(page, 1, "SFP2", 5, "sfp1", stencilMap)).toBe("FiberMM");
    expect(detectCableTypeLocal(page, 1, "CON", 8, "eth0", stencilMap)).toBe("Console");
    expect(detectCableTypeLocal(page, 2, "bnc_out", 5, "bnc_in", stencilMap)).toBe("Coaxial");
    expect(detectCableTypeLocal(page, 8, "usb_c", 5, "usb1", stencilMap)).toBe("Usb");
    expect(detectCableTypeLocal(page, 9, "pwr_out1", 1, "pwr", stencilMap)).toBe("Power");
    expect(detectCableTypeLocal(page, 6, "wifi", 8, "wifi", stencilMap)).toBe("WirelessWifi");
    expect(detectCableTypeLocal(page, 6, "wifi", 7, "wifi", stencilMap)).toBe("WirelessPtP");
  });

  it("provides distinct visual styles and respects manual override vs Auto resolution", () => {
    const wifi = cableVisualStyle("WirelessWifi");
    const ptp = cableVisualStyle("WirelessPtP");
    const sm = cableVisualStyle("FiberSM");
    const mm = cableVisualStyle("FiberMM");
    const poe = cableVisualStyle("Poe");
    const pwr = cableVisualStyle("Power");

    expect(wifi.isWireless).toBe(true);
    expect(wifi.dashPattern.length).toBeGreaterThan(0);
    expect(ptp.isWireless).toBe(true);
    expect(ptp.dashPattern).not.toEqual(wifi.dashPattern);
    expect(sm.color).not.toEqual(mm.color);
    expect(poe.color).not.toEqual(pwr.color);
    expect(cableTypeToLinkMedia("WirelessPtP")).toBe("Wireless");
    expect(cableTypeToLinkMedia("FiberMM")).toBe("Fiber");

    const autoConn: Connector = {
      id: 99,
      kind: "Orthogonal",
      media: "Utp",
      cable_type: "Auto",
      show_cable_badge: true,
      from: { shape_id: 1, port_id: "Gi1/0/1" },
      to: { shape_id: 2, port_id: "eth_poe" },
      label: "",
      speed_label: "1G PoE",
      vlan: "",
      length_meters: null,
      color: poe.color,
      width: poe.strokeWidth,
    };
    expect(resolveEffectiveCableType(autoConn, page, stencilMap)).toBe("Poe");
    expect(resolveEffectiveCableType({ ...autoConn, cable_type: "Cat6a" }, page, stencilMap)).toBe("Cat6a");
    expect(formatConnectorLabel(autoConn, "Poe", "en")).toBe("PoE • 1G PoE");
    expect(formatDisplayDigits(formatConnectorLabel({ ...autoConn, speed_label: "10G" }, "FiberSM", "fa"), true)).toBe(
      "فیبر SM • ۱۰G"
    );

  });
});
