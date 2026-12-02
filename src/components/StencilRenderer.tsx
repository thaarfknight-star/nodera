import React from "react";
import type { PortDef, PortKind, RackSummary, Shape, StencilDef, VectorPrimitive } from "../editor/types";
import { formatDisplayDigits, getShapePorts } from "../editor/geometry";

function tokenColor(token: string | null, isDark: boolean): string {
  if (!token) return "none";
  switch (token) {
    case "surface":
      return isDark ? "#121622" : "#FFFFFF";
    case "surface_alt":
      return isDark ? "#1C2234" : "#EEF2F8";
    case "accent":
    case "primary":
      return "#168BFF";
    case "cyan":
      return "#00E5E5";
    case "violet":
      return "#8B5CF6";
    case "magenta":
      return "#D946EF";
    case "danger":
    case "red":
      return "#EF4444";
    case "success":
    case "green":
      return "#22C55E";
    case "warning":
    case "amber":
      return "#FACC15";
    default:
      return isDark ? "#64748B" : "#475569";
  }
}

export function portKindColor(kind: PortKind): string {
  switch (kind) {
    case "Rj45":
      return "#168BFF";
    case "Rj45Poe":
      return "#00E5E5";
    case "Sfp":
    case "Fiber":
      return "#FACC15";
    case "Power":
      return "#EF4444";
    case "Wireless":
      return "#8B5CF6";
    default:
      return "#94A3B8";
  }
}

interface StencilRendererProps {
  shape: Shape;
  stencil?: StencilDef;
  zoom: number;
  isDark: boolean;
  isSelected: boolean;
  connectMode: boolean;
  hoveredPortId: string | null;
  pendingFromPortId: string | null;
  rackSummary?: RackSummary | null;
  persianDigits: boolean;
  onPortHover?: (shapeId: number, port: PortDef | null) => void;
  onPortPointerDown?: (e: React.PointerEvent, shape: Shape, port: PortDef) => void;
}

export const StencilRenderer: React.FC<StencilRendererProps> = ({
  shape,
  stencil,
  zoom,
  isDark,
  isSelected,
  connectMode,
  hoveredPortId,
  pendingFromPortId,
  rackSummary,
  persianDigits,
  onPortHover,
  onPortPointerDown,
}) => {
  const { x, y, w, h } = shape.rect;
  const fillCss = `rgba(${shape.style.fill[0]},${shape.style.fill[1]},${shape.style.fill[2]},${(
    shape.style.fill[3] / 255
  ).toFixed(3)})`;
  const strokeCss = isSelected
    ? "#00E5E5"
    : `rgba(${shape.style.stroke[0]},${shape.style.stroke[1]},${shape.style.stroke[2]},${(
        shape.style.stroke[3] / 255
      ).toFixed(3)})`;

  const renderPrimitive = (prim: VectorPrimitive, idx: number) => {
    if (zoom < prim.min_zoom) return null;
    switch (prim.op) {
      case "rect":
        return (
          <rect
            key={idx}
            x={x + prim.nx * w}
            y={y + prim.ny * h}
            width={Math.max(1, prim.nw * w)}
            height={Math.max(1, prim.nh * h)}
            rx={prim.radius}
            fill={tokenColor(prim.fill_token, isDark)}
            stroke={tokenColor(prim.stroke_token, isDark)}
            strokeWidth={1}
          />
        );
      case "circle":
        return (
          <circle
            key={idx}
            cx={x + prim.ncx * w}
            cy={y + prim.ncy * h}
            r={Math.max(1, prim.nr * Math.min(w, h))}
            fill={tokenColor(prim.fill_token, isDark)}
            stroke={tokenColor(prim.stroke_token, isDark)}
            strokeWidth={1}
          />
        );
      case "line":
        return (
          <line
            key={idx}
            x1={x + prim.nx1 * w}
            y1={y + prim.ny1 * h}
            x2={x + prim.nx2 * w}
            y2={y + prim.ny2 * h}
            stroke={tokenColor(prim.stroke_token, isDark)}
            strokeWidth={prim.width}
          />
        );
      case "port_row": {
        const count = Math.max(1, Math.min(24, prim.count));
        const px = x + prim.nx * w;
        const py = y + prim.ny * h;
        const pw = prim.nw * w;
        const ph = Math.max(4, prim.nh * h);
        const step = pw / count;
        const col = portKindColor(prim.kind);
        return (
          <g key={idx}>
            {Array.from({ length: count }).map((_, i) => (
              <rect
                key={i}
                x={px + i * step + 1}
                y={py}
                width={Math.max(2, step - 2)}
                height={ph}
                rx={1}
                fill={col}
                opacity={0.85}
              />
            ))}
          </g>
        );
      }
      case "led_dot":
        return (
          <circle
            key={idx}
            cx={x + prim.ncx * w}
            cy={y + prim.ncy * h}
            r={2.5}
            fill={shape.meta.active ? "#22C55E" : "#64748B"}
          />
        );
      case "rack_screw":
        return (
          <circle
            key={idx}
            cx={x + prim.ncx * w}
            cy={y + prim.ncy * h}
            r={2.2}
            fill="#64748B"
            stroke="#CBD5E1"
            strokeWidth={0.6}
          />
        );
      case "camera_lens": {
        const r = Math.max(4, prim.nr * Math.min(w, h));
        const lx = x + prim.ncx * w;
        const ly = y + prim.ncy * h;
        return (
          <g key={idx}>
            <circle cx={lx} cy={ly} r={r} fill="#0B1220" stroke="#00E5E5" strokeWidth={1.4} />
            <circle cx={lx} cy={ly} r={r * 0.45} fill="#168BFF" />
          </g>
        );
      }
    }
  };

  const ports = getShapePorts(shape, stencil);
  const showPorts = connectMode || isSelected || zoom >= 0.85;
  const textFill = isDark ? "#F4F7FB" : "#0B1220";
  const lines = shape.text ? shape.text.split("\n").slice(0, 3) : [];
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const isEquipment = shape.kind === "Stencil" || shape.stencil_id !== null;

  const renderBaseShape = () => {
    if (shape.kind === "Ellipse") {
      return (
        <ellipse
          cx={cx}
          cy={cy}
          rx={w * 0.5}
          ry={h * 0.5}
          fill={fillCss}
          stroke={strokeCss}
          strokeWidth={isSelected ? shape.style.stroke_width + 0.8 : shape.style.stroke_width}
        />
      );
    }
    if (shape.kind === "Diamond") {
      const pts = `${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}`;
      return (
        <polygon
          points={pts}
          fill={fillCss}
          stroke={strokeCss}
          strokeWidth={isSelected ? shape.style.stroke_width + 0.8 : shape.style.stroke_width}
        />
      );
    }
    if (shape.kind === "Text") {
      return (
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx={4}
          fill="transparent"
          stroke={isSelected ? "#00E5E5" : "transparent"}
          strokeDasharray="4 3"
          strokeWidth={1.2}
        />
      );
    }
    return (
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={shape.kind === "Rectangle" ? 2 : shape.style.corner_radius}
        fill={fillCss}
        stroke={strokeCss}
        strokeWidth={isSelected ? shape.style.stroke_width + 0.8 : shape.style.stroke_width}
      />
    );
  };

  // Equipment labels are rendered cleanly outside below the device so they never cover ports or LEDs
  const estLabelW = Math.max(64, Math.min(260, (lines[0]?.length ?? 6) * 7.2 + 18));
  const estLabelH = lines.length * (shape.style.font_size * 1.25) + 6;
  const outsideLabelY = y + h + 14;

  return (
    <g transform={shape.rotation_deg ? `rotate(${shape.rotation_deg} ${cx} ${cy})` : undefined}>
      {renderBaseShape()}

      {stencil && stencil.primitives.map((p, idx) => renderPrimitive(p, idx))}

      {rackSummary && (
        <g pointerEvents="none">
          <rect
            x={x + 6}
            y={y + 4}
            width={Math.max(110, w - 12)}
            height={17}
            rx={5}
            fill="rgba(5,6,9,0.82)"
            stroke="rgba(0,229,229,0.45)"
            strokeWidth={0.8}
          />
          <text
            x={cx}
            y={y + 15}
            textAnchor="middle"
            fill="#00E5E5"
            fontSize={9.5}
            fontFamily="Vazirmatn, Exo 2, sans-serif"
          >
            {formatDisplayDigits(
              `${rackSummary.used_u}/${rackSummary.total_u}U • ${rackSummary.free_u}U free • ${rackSummary.total_watts}W`,
              persianDigits
            )}
          </text>
        </g>
      )}

      {lines.length > 0 && isEquipment && (
        <g pointerEvents="none">
          <rect
            x={cx - estLabelW * 0.5}
            y={y + h + 5}
            width={estLabelW}
            height={estLabelH}
            rx={5}
            fill={isDark ? "rgba(5, 6, 9, 0.82)" : "rgba(255, 255, 255, 0.92)"}
            stroke={isSelected ? "rgba(0,229,229,0.65)" : isDark ? "rgba(148,163,184,0.22)" : "rgba(15,23,42,0.14)"}
            strokeWidth={0.8}
          />
          <text
            x={cx}
            y={outsideLabelY + estLabelH * 0.35}
            textAnchor="middle"
            dominantBaseline="middle"
            fill={textFill}
            fontSize={Math.max(11, shape.style.font_size - 1)}
            fontFamily="Vazirmatn, Exo 2, sans-serif"
          >
            {lines.map((line, i) => (
              <tspan key={i} x={cx} dy={i === 0 ? 0 : "1.2em"}>
                {line}
              </tspan>
            ))}
          </text>
        </g>
      )}

      {lines.length > 0 && !isEquipment && (
        <text
          x={cx}
          y={cy}
          textAnchor="middle"
          dominantBaseline="middle"
          fill={textFill}
          fontSize={shape.style.font_size}
          fontFamily="Vazirmatn, Exo 2, sans-serif"
          pointerEvents="none"
        >
          {lines.map((line, i) => (
            <tspan
              key={i}
              x={cx}
              dy={i === 0 ? `${-((lines.length - 1) * 0.55)}em` : "1.2em"}
            >
              {line}
            </tspan>
          ))}
        </text>
      )}

      {showPorts &&
        ports.map((port) => {
          const px = x + port.nx * w;
          const py = y + port.ny * h;
          const isHot = hoveredPortId === port.id || pendingFromPortId === port.id;
          const r = connectMode ? (isHot ? 6 : 4.2) : isSelected ? 3.5 : 2.3;
          return (
            <g key={port.id}>
              <circle
                cx={px}
                cy={py}
                r={r}
                fill={isHot ? "#00E5E5" : portKindColor(port.kind)}
                stroke="#050609"
                strokeWidth={isHot ? 1.6 : 0.9}
                style={{ cursor: connectMode ? "crosshair" : "pointer" }}
                onPointerEnter={() => onPortHover?.(shape.id, port)}
                onPointerLeave={() => onPortHover?.(shape.id, null)}
                onPointerDown={(e) => {
                  if (connectMode && onPortPointerDown) {
                    e.stopPropagation();
                    onPortPointerDown(e, shape, port);
                  }
                }}
              />
              {isHot && (
                <g pointerEvents="none">
                  <rect
                    x={px - 26}
                    y={py - 22}
                    width={52}
                    height={15}
                    rx={4}
                    fill="#050609"
                    stroke="#00E5E5"
                    strokeWidth={0.9}
                  />
                  <text
                    x={px}
                    y={py - 12}
                    textAnchor="middle"
                    fill="#F4F7FB"
                    fontSize={9}
                    fontFamily="Exo 2, sans-serif"
                  >
                    {port.label || port.id}
                  </text>
                </g>
              )}
            </g>
          );
        })}
    </g>
  );
};
