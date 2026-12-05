import React from "react";
import type { FloorPlanUnderlay } from "../editor/types";
import { useFloorPlanHref } from "../editor/floorPlanCache";

interface FloorPlanImageProps {
  floorPlan: FloorPlanUnderlay;
  opacity: number;
  locked: boolean;
  zoom: number;
  darkMode: boolean;
  onPointerDown?: (e: React.PointerEvent<SVGGElement>) => void;
}

export const FloorPlanImage: React.FC<FloorPlanImageProps> = React.memo(
  ({ floorPlan, opacity, locked, zoom, darkMode, onPointerDown }) => {
    const inverted = darkMode && floorPlan.invert_in_dark;
    const href = useFloorPlanHref(floorPlan.data_url, inverted);

    return (
      <g
        style={{
          pointerEvents: locked ? "none" : "auto",
          cursor: locked ? "default" : "move",
        }}
        onPointerDown={onPointerDown}
      >
        <image
          href={href}
          x={floorPlan.x}
          y={floorPlan.y}
          width={floorPlan.width}
          height={floorPlan.height}
          opacity={opacity}
          preserveAspectRatio="none"
        />
        {!locked && (
          <rect
            x={floorPlan.x}
            y={floorPlan.y}
            width={floorPlan.width}
            height={floorPlan.height}
            fill="none"
            stroke="#00E5E5"
            strokeWidth={2 / zoom}
            strokeDasharray="8 6"
          />
        )}
      </g>
    );
  }
);
