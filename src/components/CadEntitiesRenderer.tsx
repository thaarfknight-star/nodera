import React from "react";
import type { CadEntity } from "../editor/types";

interface CadEntitiesRendererProps {
  entities: CadEntity[];
  layerMap: Map<number, { visible: boolean; locked: boolean; opacity?: number }>;
  pixelsPerMeter: number;
  isDark: boolean;
  eraserActive: boolean;
  onDeleteEntity?: (id: number) => void;
}

export function renderSingleCadEntity(
  e: CadEntity,
  pixelsPerMeter: number,
  isDark: boolean,
  isPreview = false,
  onClick?: (ev: React.MouseEvent) => void
): React.ReactNode {
  const stroke = e.color
    ? `rgba(${e.color[0]},${e.color[1]},${e.color[2]},${(e.color[3] / 255).toFixed(2)})`
    : isDark
    ? "#E2E8F0"
    : "#1E293B";
  const accent = isDark ? "#38BDF8" : "#0284C7";
  const wallFill = isDark ? "rgba(148,163,184,0.28)" : "rgba(30,41,59,0.22)";
  const dash = isPreview ? "6 4" : undefined;
  const dx = e.x2 - e.x1;
  const dy = e.y2 - e.y1;
  const lenPx = Math.hypot(dx, dy);
  const lenMeters = (lenPx / Math.max(5, pixelsPerMeter)).toFixed(2);
  const midX = (e.x1 + e.x2) * 0.5;
  const midY = (e.y1 + e.y2) * 0.5;

  switch (e.kind) {
    case "wall": {
      const t = Math.max(4, e.thickness || 10);
      const angle = Math.atan2(dy, dx);
      const nx = -Math.sin(angle) * (t * 0.5);
      const ny = Math.cos(angle) * (t * 0.5);
      const pts = `${e.x1 + nx},${e.y1 + ny} ${e.x2 + nx},${e.y2 + ny} ${e.x2 - nx},${e.y2 - ny} ${e.x1 - nx},${e.y1 - ny}`;
      return (
        <g key={e.id} onClick={onClick} style={{ cursor: onClick ? "pointer" : "default" }}>
          <polygon points={pts} fill={wallFill} stroke={stroke} strokeWidth={1.6} strokeDasharray={dash} />
          {isPreview && lenPx > 12 && (
            <text
              x={midX}
              y={midY - 10}
              textAnchor="middle"
              fill={accent}
              fontSize={11}
              fontWeight={700}
              pointerEvents="none"
            >
              {lenMeters} m
            </text>
          )}
        </g>
      );
    }
    case "line":
      return (
        <g key={e.id} onClick={onClick} style={{ cursor: onClick ? "pointer" : "default" }}>
          <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeDasharray={dash} />
          <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="transparent" strokeWidth={12} />
          {isPreview && lenPx > 12 && (
            <text x={midX} y={midY - 8} textAnchor="middle" fill={accent} fontSize={11} fontWeight={700} pointerEvents="none">
              {lenMeters} m
            </text>
          )}
        </g>
      );
    case "rect": {
      const rx = Math.min(e.x1, e.x2);
      const ry = Math.min(e.y1, e.y2);
      const rw = Math.abs(dx);
      const rh = Math.abs(dy);
      const wm = (rw / Math.max(5, pixelsPerMeter)).toFixed(2);
      const hm = (rh / Math.max(5, pixelsPerMeter)).toFixed(2);
      return (
        <g key={e.id} onClick={onClick} style={{ cursor: onClick ? "pointer" : "default" }}>
          <rect
            x={rx}
            y={ry}
            width={Math.max(1, rw)}
            height={Math.max(1, rh)}
            fill={isDark ? "rgba(56,189,248,0.05)" : "rgba(2,132,199,0.05)"}
            stroke={stroke}
            strokeWidth={Math.max(2, (e.thickness || 8) * 0.35)}
            strokeDasharray={dash}
          />
          {rw > 35 && rh > 20 && (
            <text
              x={rx + rw * 0.5}
              y={ry + rh * 0.5 + 4}
              textAnchor="middle"
              fill={isPreview ? accent : stroke}
              opacity={0.8}
              fontSize={11}
              fontWeight={600}
              pointerEvents="none"
            >
              {e.label || `${wm} × ${hm} m`}
            </text>
          )}
        </g>
      );
    }
    case "circle": {
      const r = Math.max(2, lenPx);
      const rm = (r / Math.max(5, pixelsPerMeter)).toFixed(2);
      return (
        <g key={e.id} onClick={onClick} style={{ cursor: onClick ? "pointer" : "default" }}>
          <circle
            cx={e.x1}
            cy={e.y1}
            r={r}
            fill={isDark ? "rgba(56,189,248,0.05)" : "rgba(2,132,199,0.05)"}
            stroke={stroke}
            strokeWidth={1.8}
            strokeDasharray={dash}
          />
          {isPreview && (
            <text x={e.x1} y={e.y1 - r - 6} textAnchor="middle" fill={accent} fontSize={11} fontWeight={700} pointerEvents="none">
              R = {rm} m
            </text>
          )}
        </g>
      );
    }
    case "door": {
      const r = Math.max(16, lenPx);
      const angle = Math.atan2(dy, dx);
      // Leaf line from hinge (x1,y1) at 90deg CCW, swing arc back to (x2,y2)
      const lx = e.x1 + r * Math.cos(angle - Math.PI * 0.5);
      const ly = e.y1 + r * Math.sin(angle - Math.PI * 0.5);
      return (
        <g key={e.id} onClick={onClick} style={{ cursor: onClick ? "pointer" : "default" }}>
          <line x1={e.x1} y1={e.y1} x2={lx} y2={ly} stroke={accent} strokeWidth={2.4} strokeLinecap="round" />
          <path
            d={`M ${lx} ${ly} A ${r} ${r} 0 0 1 ${e.x2} ${e.y2}`}
            fill="none"
            stroke={accent}
            strokeWidth={1.3}
            strokeDasharray="4 3"
          />
          <circle cx={e.x1} cy={e.y1} r={2.8} fill={accent} />
        </g>
      );
    }
    case "window": {
      const t = Math.max(6, (e.thickness || 10) * 0.55);
      const angle = Math.atan2(dy, dx);
      const nx = -Math.sin(angle) * t;
      const ny = Math.cos(angle) * t;
      const bgCutout = isDark ? "#0B1120" : "#FFFFFF";
      const pts = `${e.x1 + nx},${e.y1 + ny} ${e.x2 + nx},${e.y2 + ny} ${e.x2 - nx},${e.y2 - ny} ${e.x1 - nx},${e.y1 - ny}`;
      return (
        <g key={e.id} onClick={onClick} style={{ cursor: onClick ? "pointer" : "default" }}>
          <polygon points={pts} fill={bgCutout} stroke={accent} strokeWidth={1.6} strokeDasharray={dash} />
          <line x1={e.x1 + nx * 0.32} y1={e.y1 + ny * 0.32} x2={e.x2 + nx * 0.32} y2={e.y2 + ny * 0.32} stroke={isDark ? "#00E5E5" : "#0EA5E9"} strokeWidth={1.2} />
          <line x1={e.x1 - nx * 0.32} y1={e.y1 - ny * 0.32} x2={e.x2 - nx * 0.32} y2={e.y2 - ny * 0.32} stroke={isDark ? "#00E5E5" : "#0EA5E9"} strokeWidth={1.2} />
          <line x1={e.x1 + nx} y1={e.y1 + ny} x2={e.x1 - nx} y2={e.y1 - ny} stroke={stroke} strokeWidth={2.2} />
          <line x1={e.x2 + nx} y1={e.y2 + ny} x2={e.x2 - nx} y2={e.y2 - ny} stroke={stroke} strokeWidth={2.2} />
          {isPreview && lenPx > 12 && (
            <text x={midX} y={midY - 10} textAnchor="middle" fill={accent} fontSize={11} fontWeight={700} pointerEvents="none">
              {lenMeters} m
            </text>
          )}
        </g>
      );
    }
    case "column": {
      const rx = Math.min(e.x1, e.x2);
      const ry = Math.min(e.y1, e.y2);
      const rw = Math.max(12, Math.abs(dx));
      const rh = Math.max(12, Math.abs(dy));
      return (
        <g key={e.id} onClick={onClick} style={{ cursor: onClick ? "pointer" : "default" }}>
          <rect
            x={rx}
            y={ry}
            width={rw}
            height={rh}
            fill={isDark ? "rgba(148,163,184,0.45)" : "rgba(30,41,59,0.35)"}
            stroke={stroke}
            strokeWidth={2}
            strokeDasharray={dash}
          />
          <line x1={rx} y1={ry} x2={rx + rw} y2={ry + rh} stroke={stroke} strokeWidth={1.1} />
          <line x1={rx + rw} y1={ry} x2={rx} y2={ry + rh} stroke={stroke} strokeWidth={1.1} />
        </g>
      );
    }
    case "stair": {
      const rx = Math.min(e.x1, e.x2);
      const ry = Math.min(e.y1, e.y2);
      const rw = Math.max(20, Math.abs(dx));
      const rh = Math.max(20, Math.abs(dy));
      const horiz = rw >= rh;
      const steps = Math.max(4, Math.min(20, Math.round((horiz ? rw : rh) / 14)));
      const lines: React.ReactNode[] = [];
      for (let i = 1; i < steps; i++) {
        if (horiz) {
          const sx = rx + (rw * i) / steps;
          lines.push(<line key={i} x1={sx} y1={ry} x2={sx} y2={ry + rh} stroke={stroke} strokeWidth={1.1} />);
        } else {
          const sy = ry + (rh * i) / steps;
          lines.push(<line key={i} x1={rx} y1={sy} x2={rx + rw} y2={sy} stroke={stroke} strokeWidth={1.1} />);
        }
      }
      return (
        <g key={e.id} onClick={onClick} style={{ cursor: onClick ? "pointer" : "default" }}>
          <rect
            x={rx}
            y={ry}
            width={rw}
            height={rh}
            fill={isDark ? "rgba(56,189,248,0.06)" : "rgba(2,132,199,0.05)"}
            stroke={stroke}
            strokeWidth={1.8}
            strokeDasharray={dash}
          />
          {lines}
          {horiz ? (
            <line x1={rx + 6} y1={ry + rh * 0.5} x2={rx + rw - 6} y2={ry + rh * 0.5} stroke={accent} strokeWidth={1.6} />
          ) : (
            <line x1={rx + rw * 0.5} y1={ry + 6} x2={rx + rw * 0.5} y2={ry + rh - 6} stroke={accent} strokeWidth={1.6} />
          )}
          {isPreview && (
            <text x={rx + rw * 0.5} y={ry - 6} textAnchor="middle" fill={accent} fontSize={11} fontWeight={700} pointerEvents="none">
              {steps} steps
            </text>
          )}
        </g>
      );
    }
    case "dimension": {
      const angle = Math.atan2(dy, dx);
      const nx = -Math.sin(angle) * 6;
      const ny = Math.cos(angle) * 6;
      return (
        <g key={e.id} onClick={onClick} style={{ cursor: onClick ? "pointer" : "default" }}>
          <line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="#FACC15" strokeWidth={1.3} strokeDasharray={dash} />
          <line x1={e.x1 + nx} y1={e.y1 + ny} x2={e.x1 - nx} y2={e.y1 - ny} stroke="#FACC15" strokeWidth={1.6} />
          <line x1={e.x2 + nx} y1={e.y2 + ny} x2={e.x2 - nx} y2={e.y2 - ny} stroke="#FACC15" strokeWidth={1.6} />
          <rect x={midX - 24} y={midY - 10} width={48} height={17} rx={4} fill={isDark ? "#0F172A" : "#FFFFFF"} stroke="#FACC15" strokeWidth={0.9} />
          <text x={midX} y={midY + 2.5} textAnchor="middle" fill="#FACC15" fontSize={10.5} fontWeight={700} pointerEvents="none">
            {e.label || `${lenMeters} m`}
          </text>
        </g>
      );
    }
    case "label":
      return (
        <text
          key={e.id}
          x={e.x1}
          y={e.y1}
          fill={stroke}
          fontSize={13}
          fontWeight={700}
          onClick={onClick}
          style={{ cursor: onClick ? "pointer" : "default" }}
        >
          {e.label || "اتاق / Room"}
        </text>
      );
  }
}

export const CadEntitiesRenderer: React.FC<CadEntitiesRendererProps> = React.memo(
  ({ entities, layerMap, pixelsPerMeter, isDark, eraserActive, onDeleteEntity }) => {
    if (!entities.length) return null;
    return (
      <g className="cad-entities-layer" pointerEvents={eraserActive ? "auto" : "none"}>
        {entities.map((e) => {
          // Annotations (dimensions & text labels) are visible strictly in Drafting Mode
          if (e.kind === "dimension" || e.kind === "label") return null;
          const layer = layerMap.get(e.layer_id);
          if (layer && !layer.visible) return null;
          const op = layer?.opacity ?? 1;
          const canDelete = eraserActive && !layer?.locked && Boolean(onDeleteEntity);
          return (
            <g key={e.id} opacity={op}>
              {renderSingleCadEntity(
                e,
                pixelsPerMeter,
                isDark,
                false,
                canDelete
                  ? (ev) => {
                      ev.stopPropagation();
                      onDeleteEntity?.(e.id);
                    }
                  : undefined
              )}
            </g>
          );
        })}
      </g>
    );
  }
);
