import React from "react";
import type { Point, PortDef, PortKind, RackSummary, Shape, StencilDef, VectorPrimitive } from "../editor/types";
import { formatDisplayDigits, getShapePorts } from "../editor/geometry";

function tokenColor(token: string | null, isDark: boolean): string {
  if (!token) return "none";
  switch (token) {
    case "surface":
      return isDark ? "#121622" : "#FFFFFF";
    case "surface_alt":
      return isDark ? "#1C2234" : "#E5ECF6";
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

export function getCameraLensOrigin(shape: Shape, stencil?: StencilDef): Point {
  const cx = shape.rect.x + shape.rect.w * 0.5;
  const cy = shape.rect.y + shape.rect.h * 0.5;
  let lx = cx;
  let ly = cy;
  if (stencil) {
    for (const p of stencil.primitives) {
      if (p.op === "camera_lens") {
        lx = shape.rect.x + p.ncx * shape.rect.w;
        ly = shape.rect.y + p.ncy * shape.rect.h;
        break;
      }
    }
  }
  if (Math.abs(shape.rotation_deg) > 0.01) {
    const rad = (shape.rotation_deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = lx - cx;
    const dy = ly - cy;
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
    };
  }
  return { x: lx, y: ly };
}

export interface ConnectedPortVisual {
  connectorId: number;
  status: "up" | "warning" | "down";
  peerLabel: string;
  cableColor: string;
  isSelectedCable: boolean;
}

interface StencilRendererProps {
  shape: Shape;
  stencil?: StencilDef;
  zoom: number;
  isDark: boolean;
  isSelected: boolean;
  connectMode: boolean;
  networkMode?: boolean;
  hoveredPortId: string | null;
  pendingFromPortId: string | null;
  connectedPorts?: Map<string, ConnectedPortVisual>;
  rackSummary?: RackSummary | null;
  persianDigits: boolean;
  onPortHover?: (shapeId: number, port: PortDef | null) => void;
  onPortPointerDown?: (e: React.PointerEvent, shape: Shape, port: PortDef) => void;
  onSelectConnector?: (connectorId: number) => void;
}

export const StencilRenderer: React.FC<StencilRendererProps> = React.memo(
  ({
    shape,
    stencil,
    zoom,
    isDark,
    isSelected,
    connectMode,
    networkMode = false,
    hoveredPortId,
    pendingFromPortId,
    connectedPorts,
    rackSummary,
    persianDigits,
    onPortHover,
    onPortPointerDown,
    onSelectConnector,
  }) => {
    const { x, y, w, h } = shape.rect;
    const isHardwareStencil = Boolean(shape.stencil_id);
    const isPoweredOff = !shape.meta.active;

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
      if (networkMode && prim.op === "rack_screw") return null;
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
              strokeWidth={1.1}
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
              strokeWidth={1.1}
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
              strokeLinecap="round"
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
                  fill={isDark ? "#0A0E17" : "#DCE4F0"}
                  stroke={col}
                  strokeWidth={0.9}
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
              r={2.4}
              fill={shape.meta.active ? "#22C55E" : "#EF4444"}
            />
          );
        case "rack_screw":
          return (
            <circle
              key={idx}
              cx={x + prim.ncx * w}
              cy={y + prim.ncy * h}
              r={2.1}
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
              <circle cx={lx} cy={ly} r={r} fill="#0B1220" stroke="#00E5E5" strokeWidth={1.5} />
              <circle cx={lx} cy={ly} r={r * 0.45} fill="#168BFF" />
            </g>
          );
        }
      }
    };

    const ports = getShapePorts(shape, stencil);
    const showPorts = connectMode || isSelected || zoom >= 0.65 || (connectedPorts && connectedPorts.size > 0);
    const textFill = isDark ? "#F4F7FB" : "#0B1220";
    const haloColor = isDark ? "#050609" : "#F4F7FB";
    const lines = shape.text ? shape.text.split("\n").slice(0, 3) : [];
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;

    const renderBaseShape = () => {
      if (isHardwareStencil) {
        return isSelected ? (
          <rect
            x={x - 3}
            y={y - 3}
            width={w + 6}
            height={h + 6}
            rx={6}
            fill="transparent"
            stroke="#00E5E5"
            strokeDasharray="4 3"
            strokeWidth={1.3}
          />
        ) : (
          <rect x={x} y={y} width={w} height={h} fill="transparent" stroke="none" />
        );
      }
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

    return (
      <g opacity={networkMode && isPoweredOff ? 0.45 : 1}>
        <g transform={shape.rotation_deg ? `rotate(${shape.rotation_deg} ${cx} ${cy})` : undefined}>
          {renderBaseShape()}

          {stencil && stencil.primitives.map((p, idx) => renderPrimitive(p, idx))}

          {!networkMode && rackSummary && (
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

          {lines.length > 0 && !isHardwareStencil && (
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
                <tspan key={i} x={cx} dy={i === 0 ? `${-((lines.length - 1) * 0.55)}em` : "1.2em"}>
                  {line}
                </tspan>
              ))}
            </text>
          )}

          {showPorts &&
            ports.map((port) => {
              const px = x + port.nx * w;
              const py = y + port.ny * h;
              const connInfo = connectedPorts?.get(port.id);
              const isOccupied = Boolean(connInfo);
              const isHot = hoveredPortId === port.id || pendingFromPortId === port.id;

              // At low zoom (< 0.55) only render connected ports or active connect-mode ports as simple dots
              if (zoom < 0.55 && !isOccupied && !connectMode && !isSelected) return null;

              const ledCol =
                connInfo?.status === "up"
                  ? "#22C55E"
                  : connInfo?.status === "warning"
                  ? "#FACC15"
                  : "#EF4444";

              const isSharedWireless = port.kind === "Wireless";
              const blockedInConnect = isOccupied && !isSharedWireless;
              const r = connectMode
                ? blockedInConnect
                  ? 3.2
                  : isHot
                  ? 5.8
                  : 4.0
                : isOccupied
                ? 3.6
                : isSelected
                ? 3.0
                : 2.0;

              return (
                <g key={port.id}>
                  {/* Connected colored plug cap + link LED */}
                  {isOccupied && zoom >= 0.55 && (
                    <>
                      <rect
                        x={px - 3.6}
                        y={py - 3.6}
                        width={7.2}
                        height={7.2}
                        rx={1.5}
                        fill={connInfo!.cableColor}
                        stroke={connInfo!.isSelectedCable ? "#FFFFFF" : "#050609"}
                        strokeWidth={connInfo!.isSelectedCable ? 1.5 : 0.9}
                        style={{ cursor: "pointer" }}
                        onPointerDown={(e) => {
                          if (!connectMode && onSelectConnector) {
                            e.stopPropagation();
                            onSelectConnector(connInfo!.connectorId);
                          }
                        }}
                      />
                      <circle cx={px + 3.2} cy={py - 3.2} r={1.8} fill={ledCol} stroke="#050609" strokeWidth={0.5} />
                    </>
                  )}

                  {/* Clickable port hit target / marker */}
                  <circle
                    cx={px}
                    cy={py}
                    r={r}
                    opacity={connectMode && blockedInConnect ? 0.35 : 1}
                    fill={
                      isHot
                        ? "#00E5E5"
                        : isOccupied
                        ? connInfo!.cableColor
                        : portKindColor(port.kind)
                    }
                    stroke="#050609"
                    strokeWidth={isHot ? 1.5 : 0.8}
                    style={{ cursor: connectMode ? (blockedInConnect ? "not-allowed" : "crosshair") : "pointer" }}
                    onPointerEnter={() => onPortHover?.(shape.id, port)}
                    onPointerLeave={() => onPortHover?.(shape.id, null)}
                    onPointerDown={(e) => {
                      if (connectMode && onPortPointerDown) {
                        e.stopPropagation();
                        onPortPointerDown(e, shape, port);
                      } else if (isOccupied && onSelectConnector) {
                        e.stopPropagation();
                        onSelectConnector(connInfo!.connectorId);
                      }
                    }}
                  />

                  {/* Crisp port number label when zoomed in */}
                  {zoom >= 1.0 && ports.length <= 56 && (isOccupied || isHot || ports.length <= 28) && (
                    <text
                      x={px}
                      y={port.direction === "Top" ? py - 7 : py + 9}
                      textAnchor="middle"
                      fill={isHot ? "#00E5E5" : textFill}
                      stroke={haloColor}
                      strokeWidth={2.2}
                      style={{ paintOrder: "stroke" }}
                      fontSize={7.5}
                      fontFamily="Exo 2, sans-serif"
                      pointerEvents="none"
                    >
                      {port.label}
                    </text>
                  )}

                  {/* Hover tooltip (shows port ID + peer device if occupied) */}
                  {isHot && (
                    <g pointerEvents="none">
                      <rect
                        x={px - (isOccupied ? 54 : 30)}
                        y={py - 25}
                        width={isOccupied ? 108 : 60}
                        height={16}
                        rx={4}
                        fill="#050609"
                        stroke={isOccupied ? "#FACC15" : "#00E5E5"}
                        strokeWidth={0.9}
                      />
                      <text
                        x={px}
                        y={py - 14}
                        textAnchor="middle"
                        fill="#F4F7FB"
                        fontSize={8.5}
                        fontFamily="Exo 2, sans-serif"
                      >
                        {isOccupied ? `${port.id} → ${connInfo!.peerLabel}` : port.id}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
        </g>

        {/* Frameless, always-horizontal equipment label */}
        {lines.length > 0 && isHardwareStencil && (
          <text
            x={cx}
            y={y + h + 15}
            textAnchor="middle"
            dominantBaseline="middle"
            fill={textFill}
            stroke={haloColor}
            strokeWidth={3.6}
            strokeLinejoin="round"
            style={{ paintOrder: "stroke" }}
            fontSize={Math.max(11, shape.style.font_size - 0.5)}
            fontFamily="Vazirmatn, Exo 2, sans-serif"
            pointerEvents="none"
          >
            {lines.map((line, i) => (
              <tspan key={i} x={cx} dy={i === 0 ? 0 : "1.22em"}>
                {formatDisplayDigits(line, persianDigits)}
              </tspan>
            ))}
          </text>
        )}

        {networkMode && isPoweredOff && (
          <text
            x={cx}
            y={y - 7}
            textAnchor="middle"
            fill="#EF4444"
            stroke={haloColor}
            strokeWidth={3}
            style={{ paintOrder: "stroke" }}
            fontSize={10}
            fontWeight={600}
            fontFamily="Exo 2, sans-serif"
            pointerEvents="none"
          >
            OFFLINE
          </text>
        )}
      </g>
    );
  }
);
