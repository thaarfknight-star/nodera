//! Pure-Rust, CPU-only raster floor-plan analyzer (PNG, JPG, WEBP, rendered PDF).
//!
//! Pipeline:
//! 1. Otsu adaptive thresholding with automatic light/dark background polarity detection.
//! 2. Horizontal & vertical run-length morphological wall extraction (rejects thin text/dims).
//! 3. Connected-component interior column detection.
//! 4. Wall vectorization, collinear merging, doorway gap detection, and optional auto-scale.

use crate::model::{
    ColumnObstacle, DoorOpening, FloorPlanAnalysis, Point2, RasterFloorPlanInput, WallSegment,
};
use crate::vector_parser::detect_door_gaps_from_walls;
use crate::zone_classifier::{build_floor_plan_analysis, ExtractedGeometry};
use std::collections::VecDeque;

const DEFAULT_METERS_PER_PIXEL: f64 = 0.05;

/// Analyze a grayscale floor-plan image into architectural walls, columns, doors, and zones.
pub fn analyze_raster_plan(input: &RasterFloorPlanInput) -> FloorPlanAnalysis {
    let w = input.width as usize;
    let h = input.height as usize;
    if w < 8 || h < 8 || input.luma.len() < w * h {
        return build_floor_plan_analysis(
            ExtractedGeometry {
                width_m: 10.0,
                depth_m: 10.0,
                meters_per_pixel: input.meters_per_pixel.unwrap_or(DEFAULT_METERS_PER_PIXEL),
                scale_confidence: 0.0,
                walls: Vec::new(),
                columns: Vec::new(),
                doors: Vec::new(),
            },
            &input.server_room_mode,
        );
    }

    let (binary, _threshold) = binarize_floor_plan(&input.luma[..w * h]);

    // Minimum pixel run length for a structural wall (~2.5% of shorter side, at least 6px).
    let min_wall_run_px = ((w.min(h) as f64) * 0.028).round() as usize;
    let min_wall_run_px = min_wall_run_px.clamp(6, 40);

    // Extract horizontal and vertical wall runs in pixel coordinates.
    let h_runs = extract_horizontal_runs(&binary, w, h, min_wall_run_px);
    let v_runs = extract_vertical_runs(&binary, w, h, min_wall_run_px);

    // Merge adjacent parallel scanline runs into thick wall centerlines (pixel coords),
    // rejecting compact square/pillar blobs (len / thick < 2.2) so they remain for column detection.
    let h_lines: Vec<_> = merge_horizontal_runs(&h_runs)
        .into_iter()
        .filter(|&(x0, x1, _, thick)| ((x1 - x0 + 1) as f64) >= thick * 2.2)
        .collect();
    let v_lines: Vec<_> = merge_vertical_runs(&v_runs)
        .into_iter()
        .filter(|&(y0, y1, _, thick)| ((y1 - y0 + 1) as f64) >= thick * 2.2)
        .collect();

    // Determine meters_per_pixel (use known scale or auto-estimate from gap median ~1.0m).
    let (mpp, scale_conf) = match input.meters_per_pixel {
        Some(v) if v > 0.0 => (v, 1.0f32),
        _ => estimate_scale_from_gaps(&h_lines, &v_lines, w, h),
    };

    let width_m = (w as f64) * mpp;
    let depth_m = (h as f64) * mpp;

    let mut walls: Vec<WallSegment> = Vec::new();
    let mut next_wall_id = 1u32;

    for (x0, x1, y_mid, thick_px) in &h_lines {
        let a = Point2::new((*x0 as f64) * mpp, *y_mid * mpp);
        let b = Point2::new((*x1 as f64) * mpp, *y_mid * mpp);
        if a.dist(b) < 0.45 {
            continue;
        }
        let is_ext = a.y < depth_m * 0.08 || a.y > depth_m * 0.92;
        walls.push(WallSegment {
            id: next_wall_id,
            start: a,
            end: b,
            thickness_m: (*thick_px * mpp).clamp(0.12, 0.80),
            is_exterior: is_ext,
        });
        next_wall_id += 1;
    }

    for (y0, y1, x_mid, thick_px) in &v_lines {
        let a = Point2::new(*x_mid * mpp, (*y0 as f64) * mpp);
        let b = Point2::new(*x_mid * mpp, (*y1 as f64) * mpp);
        if a.dist(b) < 0.45 {
            continue;
        }
        let is_ext = a.x < width_m * 0.08 || a.x > width_m * 0.92;
        walls.push(WallSegment {
            id: next_wall_id,
            start: a,
            end: b,
            thickness_m: (*thick_px * mpp).clamp(0.12, 0.80),
            is_exterior: is_ext,
        });
        next_wall_id += 1;
    }

    // Build mask of pixels already accounted for by walls, then find isolated compact columns.
    let columns = detect_columns(&binary, w, h, mpp, &h_lines, &v_lines);

    // Detect standard doorway openings between aligned wall segments.
    let mut doors: Vec<DoorOpening> = Vec::new();
    let mut next_door_id = 1u32;
    detect_door_gaps_from_walls(&walls, width_m, depth_m, &mut doors, &mut next_door_id);

    build_floor_plan_analysis(
        ExtractedGeometry {
            width_m,
            depth_m,
            meters_per_pixel: mpp,
            scale_confidence: scale_conf,
            walls,
            columns,
            doors,
        },
        &input.server_room_mode,
    )
}

/// Otsu threshold with automatic dark-mode vs light-mode background polarity detection.
fn binarize_floor_plan(luma: &[u8]) -> (Vec<bool>, u8) {
    let mut hist = [0u64; 256];
    let mut sum_all = 0u64;
    for &p in luma {
        hist[p as usize] += 1;
        sum_all += p as u64;
    }
    let total = luma.len() as f64;
    let mean_luma = (sum_all as f64) / total.max(1.0);
    let dark_background = mean_luma < 120.0;

    let mut w_b = 0.0f64;
    let mut sum_b = 0.0f64;
    let mut best_var = -1.0f64;
    let mut best_t_lo = 128usize;
    let mut best_t_hi = 128usize;

    for (t, &count) in hist.iter().enumerate() {
        w_b += count as f64;
        if w_b == 0.0 {
            continue;
        }
        let w_f = total - w_b;
        if w_f == 0.0 {
            break;
        }
        sum_b += (t as f64) * (count as f64);
        let m_b = sum_b / w_b;
        let m_f = (sum_all as f64 - sum_b) / w_f;
        let diff = m_b - m_f;
        let between = w_b * w_f * diff * diff;
        if between > best_var + 1e-6 {
            best_var = between;
            best_t_lo = t;
            best_t_hi = t;
        } else if (between - best_var).abs() <= 1e-6 {
            best_t_hi = t;
        }
    }

    let best_t = ((best_t_lo + best_t_hi) / 2) as u8;
    let mask = if dark_background {
        luma.iter().map(|&p| p > best_t).collect()
    } else {
        luma.iter().map(|&p| p <= best_t).collect()
    };
    (mask, best_t)
}

fn extract_horizontal_runs(
    binary: &[bool],
    w: usize,
    h: usize,
    min_len: usize,
) -> Vec<(usize, usize, usize)> {
    let mut runs = Vec::new();
    for y in 0..h {
        let row = &binary[y * w..(y + 1) * w];
        let mut x = 0;
        while x < w {
            if row[x] {
                let start = x;
                while x < w && row[x] {
                    x += 1;
                }
                if x - start >= min_len {
                    runs.push((start, x - 1, y));
                }
            } else {
                x += 1;
            }
        }
    }
    runs
}

fn extract_vertical_runs(
    binary: &[bool],
    w: usize,
    h: usize,
    min_len: usize,
) -> Vec<(usize, usize, usize)> {
    let mut runs = Vec::new();
    for x in 0..w {
        let mut y = 0;
        while y < h {
            if binary[y * w + x] {
                let start = y;
                while y < h && binary[y * w + x] {
                    y += 1;
                }
                if y - start >= min_len {
                    runs.push((start, y - 1, x));
                }
            } else {
                y += 1;
            }
        }
    }
    runs
}

/// Merge adjacent horizontal scanline runs into `(x0, x1, y_center, thickness_px)`.
fn merge_horizontal_runs(runs: &[(usize, usize, usize)]) -> Vec<(usize, usize, f64, f64)> {
    let mut groups: Vec<(usize, usize, usize, usize)> = Vec::new(); // (x0, x1, y_min, y_max)
    for &(x0, x1, y) in runs {
        let mut merged = false;
        for g in &mut groups {
            let y_adj = y <= g.3 + 2 && y + 2 >= g.2;
            let overlap = x0 <= g.1 + 2 && x1 + 2 >= g.0;
            let similar_span =
                (x0 as isize - g.0 as isize).abs() <= 4 && (x1 as isize - g.1 as isize).abs() <= 4;
            if y_adj && overlap && similar_span {
                g.0 = g.0.min(x0);
                g.1 = g.1.max(x1);
                g.2 = g.2.min(y);
                g.3 = g.3.max(y);
                merged = true;
                break;
            }
        }
        if !merged {
            groups.push((x0, x1, y, y));
        }
    }
    groups
        .into_iter()
        .map(|(x0, x1, y0, y1)| (x0, x1, (y0 + y1) as f64 * 0.5, (y1 - y0 + 1) as f64))
        .collect()
}

/// Merge adjacent vertical scanline runs into `(y0, y1, x_center, thickness_px)`.
fn merge_vertical_runs(runs: &[(usize, usize, usize)]) -> Vec<(usize, usize, f64, f64)> {
    let mut groups: Vec<(usize, usize, usize, usize)> = Vec::new();
    for &(y0, y1, x) in runs {
        let mut merged = false;
        for g in &mut groups {
            let x_adj = x <= g.3 + 2 && x + 2 >= g.2;
            let overlap = y0 <= g.1 + 2 && y1 + 2 >= g.0;
            let similar_span =
                (y0 as isize - g.0 as isize).abs() <= 4 && (y1 as isize - g.1 as isize).abs() <= 4;
            if x_adj && overlap && similar_span {
                g.0 = g.0.min(y0);
                g.1 = g.1.max(y1);
                g.2 = g.2.min(x);
                g.3 = g.3.max(x);
                merged = true;
                break;
            }
        }
        if !merged {
            groups.push((y0, y1, x, x));
        }
    }
    groups
        .into_iter()
        .map(|(y0, y1, x0, x1)| (y0, y1, (x0 + x1) as f64 * 0.5, (x1 - x0 + 1) as f64))
        .collect()
}

fn estimate_scale_from_gaps(
    h_lines: &[(usize, usize, f64, f64)],
    v_lines: &[(usize, usize, f64, f64)],
    w: usize,
    h: usize,
) -> (f64, f32) {
    let mut candidate_gaps_px: Vec<f64> = Vec::new();
    for i in 0..h_lines.len() {
        for j in (i + 1)..h_lines.len() {
            if (h_lines[i].2 - h_lines[j].2).abs() <= 3.0 {
                let gap = if h_lines[i].1 < h_lines[j].0 {
                    (h_lines[j].0 - h_lines[i].1) as f64
                } else if h_lines[j].1 < h_lines[i].0 {
                    (h_lines[i].0 - h_lines[j].1) as f64
                } else {
                    0.0
                };
                if (6.0..=60.0).contains(&gap) {
                    candidate_gaps_px.push(gap);
                }
            }
        }
    }
    for i in 0..v_lines.len() {
        for j in (i + 1)..v_lines.len() {
            if (v_lines[i].2 - v_lines[j].2).abs() <= 3.0 {
                let gap = if v_lines[i].1 < v_lines[j].0 {
                    (v_lines[j].0 - v_lines[i].1) as f64
                } else if v_lines[j].1 < v_lines[i].0 {
                    (v_lines[i].0 - v_lines[j].1) as f64
                } else {
                    0.0
                };
                if (6.0..=60.0).contains(&gap) {
                    candidate_gaps_px.push(gap);
                }
            }
        }
    }

    if !candidate_gaps_px.is_empty() {
        candidate_gaps_px.sort_by(|a, b| a.total_cmp(b));
        let median_px = candidate_gaps_px[candidate_gaps_px.len() / 2];
        // Assume standard door opening ~ 1.0 m.
        let mpp = (1.0 / median_px).clamp(0.01, 0.25);
        return (mpp, 0.65);
    }

    // Fallback: assume longer side is ~24m.
    let mpp = (24.0 / (w.max(h) as f64)).clamp(0.01, 0.25);
    (mpp, 0.25)
}

fn detect_columns(
    binary: &[bool],
    w: usize,
    h: usize,
    mpp: f64,
    h_lines: &[(usize, usize, f64, f64)],
    v_lines: &[(usize, usize, f64, f64)],
) -> Vec<ColumnObstacle> {
    let mut residual = binary.to_vec();

    // Erase wall runs from residual mask.
    for &(x0, x1, ym, thick) in h_lines {
        let half = (thick * 0.5).ceil() as isize + 1;
        let yc = ym.round() as isize;
        for y in (yc - half).max(0)..=(yc + half).min((h - 1) as isize) {
            for x in x0..=x1.min(w - 1) {
                residual[(y as usize) * w + x] = false;
            }
        }
    }
    for &(y0, y1, xm, thick) in v_lines {
        let half = (thick * 0.5).ceil() as isize + 1;
        let xc = xm.round() as isize;
        for y in y0..=y1.min(h - 1) {
            for x in (xc - half).max(0)..=(xc + half).min((w - 1) as isize) {
                residual[y * w + (x as usize)] = false;
            }
        }
    }

    let mut visited = vec![false; w * h];
    let mut columns = Vec::new();
    let mut next_id = 1u32;

    for y in 0..h {
        for x in 0..w {
            let idx = y * w + x;
            if !residual[idx] || visited[idx] {
                continue;
            }
            let mut q = VecDeque::new();
            visited[idx] = true;
            q.push_back((x, y));
            let (mut min_x, mut min_y, mut max_x, mut max_y) = (x, y, x, y);
            let mut count = 0usize;

            while let Some((cx, cy)) = q.pop_front() {
                count += 1;
                min_x = min_x.min(cx);
                min_y = min_y.min(cy);
                max_x = max_x.max(cx);
                max_y = max_y.max(cy);
                if cx > 0 && residual[cy * w + cx - 1] && !visited[cy * w + cx - 1] {
                    visited[cy * w + cx - 1] = true;
                    q.push_back((cx - 1, cy));
                }
                if cx + 1 < w && residual[cy * w + cx + 1] && !visited[cy * w + cx + 1] {
                    visited[cy * w + cx + 1] = true;
                    q.push_back((cx + 1, cy));
                }
                if cy > 0 && residual[(cy - 1) * w + cx] && !visited[(cy - 1) * w + cx] {
                    visited[(cy - 1) * w + cx] = true;
                    q.push_back((cx, cy - 1));
                }
                if cy + 1 < h && residual[(cy + 1) * w + cx] && !visited[(cy + 1) * w + cx] {
                    visited[(cy + 1) * w + cx] = true;
                    q.push_back((cx, cy + 1));
                }
            }

            let bw_px = (max_x - min_x + 1) as f64;
            let bh_px = (max_y - min_y + 1) as f64;
            let fill_ratio = (count as f64) / (bw_px * bh_px);
            let aspect = bw_px.max(bh_px) / bw_px.min(bh_px).max(1.0);
            let bw_m = bw_px * mpp;
            let bh_m = bh_px * mpp;

            // Compact, reasonably solid square/rectangular interior pillar (0.25m .. 1.8m).
            if fill_ratio >= 0.55
                && aspect <= 2.2
                && (0.25..=1.8).contains(&bw_m)
                && (0.25..=1.8).contains(&bh_m)
            {
                columns.push(ColumnObstacle {
                    id: next_id,
                    center: Point2::new(
                        ((min_x + max_x) as f64 * 0.5) * mpp,
                        ((min_y + max_y) as f64 * 0.5) * mpp,
                    ),
                    width_m: bw_m,
                    depth_m: bh_m,
                });
                next_id += 1;
            }
        }
    }

    columns
}
