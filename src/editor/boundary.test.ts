import { describe, expect, it } from "vitest";
import {
  createDefaultRectZone,
  distanceToPolygonEdge,
  insertVertexOnLongestEdge,
  isPointAllowedInBoundary,
  pointInPolygon,
  removePolygonVertex,
} from "./boundaryUtils";
import type { AiPlanBoundary, AiPoint2 } from "./aiTypes";

describe("Plan Boundary & Point-in-Polygon Validation (Milestone 1)", () => {
  const rectPoly: AiPoint2[] = [
    { x: 2, y: 2 },
    { x: 22, y: 2 },
    { x: 22, y: 16 },
    { x: 2, y: 16 },
  ];

  const lPoly: AiPoint2[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 20, y: 10 },
    { x: 20, y: 20 },
    { x: 0, y: 20 },
  ];

  it("correctly classifies interior, edge, and exterior points on convex and concave L-shaped polygons", () => {
    expect(pointInPolygon({ x: 10, y: 8 }, rectPoly)).toBe(true);
    expect(pointInPolygon({ x: 30, y: 8 }, rectPoly)).toBe(false); // Title block area
    expect(pointInPolygon({ x: 2, y: 5 }, rectPoly)).toBe(true); // On edge

    // L-shaped concave cutout at (15, 5) must be strictly OUTSIDE
    expect(pointInPolygon({ x: 15, y: 5 }, lPoly)).toBe(false);
    expect(pointInPolygon({ x: 5, y: 5 }, lPoly)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 15 }, lPoly)).toBe(true);
  });

  it("enforces min edge margin, excluded zones, and exterior-only yard boundaries", () => {
    const boundary: AiPlanBoundary = {
      building_polygon: rectPoly,
      exterior_zones: [
        [
          { x: 23, y: 2 },
          { x: 30, y: 2 },
          { x: 30, y: 10 },
          { x: 23, y: 10 },
        ],
      ],
      excluded_zones: [
        [
          { x: 10, y: 6 },
          { x: 14, y: 6 },
          { x: 14, y: 10 },
          { x: 10, y: 10 },
        ],
      ],
      min_edge_margin_m: 0.5,
      removed_outliers_count: 6,
      confidence: 0.94,
    };

    // Valid interior point with >= 0.5m margin
    expect(isPointAllowedInBoundary({ x: 5, y: 5 }, boundary, false, 0.5)).toBe(true);
    // Too close to edge (0.1m < 0.5m)
    expect(isPointAllowedInBoundary({ x: 2.1, y: 5 }, boundary, false, 0.5)).toBe(false);
    // Inside excluded courtyard cutout
    expect(isPointAllowedInBoundary({ x: 12, y: 8 }, boundary, false, 0.5)).toBe(false);
    // Outside building (title block)
    expect(isPointAllowedInBoundary({ x: 35, y: 12 }, boundary, false, 0.5)).toBe(false);
    // Exterior camera inside defined exterior yard -> allowed
    expect(isPointAllowedInBoundary({ x: 26, y: 6 }, boundary, true)).toBe(true);
    // Exterior camera outside defined exterior yard -> rejected
    expect(isPointAllowedInBoundary({ x: 35, y: 14 }, boundary, true)).toBe(false);
    expect(distanceToPolygonEdge({ x: 5, y: 5 }, rectPoly)).toBeCloseTo(3, 5);
  });

  it("supports interactive polygon vertex insertion, removal (min 3), and default zone creation", () => {
    const expanded = insertVertexOnLongestEdge(rectPoly);
    expect(expanded.length).toBe(5);
    const reduced = removePolygonVertex(expanded, 1);
    expect(reduced.length).toBe(4);
    // Cannot shrink below 3 vertices
    const tri = reduced.slice(0, 3);
    expect(removePolygonVertex(tri, 0).length).toBe(3);

    const yard = createDefaultRectZone(24, 18, "exterior");
    expect(yard.length).toBe(4);
    const excl = createDefaultRectZone(24, 18, "excluded");
    expect(excl.length).toBe(4);
  });
});
