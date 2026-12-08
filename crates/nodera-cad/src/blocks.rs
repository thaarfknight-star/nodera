//! Built-in AutoCAD-style Block Library (Architectural, CCTV, Network, Electrical) and Block operations.

use crate::geom::Point2;
use crate::model::{BlockDef, CadDocument, CadEntity, ColorRef, EntityGeom, PolyVertex};
use std::f64::consts::{FRAC_PI_2, PI};

/// Create the 7 built-in architectural, CCTV, network, and electrical blocks.
pub fn builtin_blocks() -> Vec<BlockDef> {
    vec![
        // 1. Architectural 0.9m hinged door with 90-degree swing arc
        BlockDef {
            name: "DOOR_90".into(),
            base_point: Point2::ZERO,
            entities: vec![
                EntityGeom::Line {
                    start: Point2::new(0.0, 0.0),
                    end: Point2::new(0.0, 0.9),
                },
                EntityGeom::Arc {
                    center: Point2::ZERO,
                    radius: 0.9,
                    start_angle: 0.0,
                    end_angle: FRAC_PI_2,
                },
            ],
            default_layer: "Doors".into(),
        },
        // 2. Architectural 1.2m double-pane window
        BlockDef {
            name: "WINDOW_120".into(),
            base_point: Point2::ZERO,
            entities: vec![
                EntityGeom::Polyline {
                    vertices: vec![
                        PolyVertex {
                            x: 0.0,
                            y: -0.08,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: 1.2,
                            y: -0.08,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: 1.2,
                            y: 0.08,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: 0.0,
                            y: 0.08,
                            bulge: 0.0,
                        },
                    ],
                    closed: true,
                    width: 0.0,
                },
                EntityGeom::Line {
                    start: Point2::new(0.0, 0.0),
                    end: Point2::new(1.2, 0.0),
                },
            ],
            default_layer: "Windows".into(),
        },
        // 3. CCTV Bullet Camera symbol
        BlockDef {
            name: "CAMERA_BULLET".into(),
            base_point: Point2::ZERO,
            entities: vec![
                EntityGeom::Polyline {
                    vertices: vec![
                        PolyVertex {
                            x: -0.25,
                            y: -0.12,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: 0.25,
                            y: -0.12,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: 0.25,
                            y: 0.12,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: -0.25,
                            y: 0.12,
                            bulge: 0.0,
                        },
                    ],
                    closed: true,
                    width: 0.0,
                },
                EntityGeom::Line {
                    start: Point2::new(0.25, -0.08),
                    end: Point2::new(0.42, -0.16),
                },
                EntityGeom::Line {
                    start: Point2::new(0.25, 0.08),
                    end: Point2::new(0.42, 0.16),
                },
                EntityGeom::Line {
                    start: Point2::new(0.42, -0.16),
                    end: Point2::new(0.42, 0.16),
                },
            ],
            default_layer: "CCTV".into(),
        },
        // 4. CCTV Dome Camera symbol
        BlockDef {
            name: "CAMERA_DOME".into(),
            base_point: Point2::ZERO,
            entities: vec![
                EntityGeom::Circle {
                    center: Point2::ZERO,
                    radius: 0.22,
                },
                EntityGeom::Circle {
                    center: Point2::ZERO,
                    radius: 0.11,
                },
                EntityGeom::Line {
                    start: Point2::new(-0.22, 0.0),
                    end: Point2::new(0.22, 0.0),
                },
            ],
            default_layer: "CCTV".into(),
        },
        // 5. 19" Network Rack Cabinet (0.6m x 0.8m)
        BlockDef {
            name: "RACK_19".into(),
            base_point: Point2::ZERO,
            entities: vec![
                EntityGeom::Polyline {
                    vertices: vec![
                        PolyVertex {
                            x: -0.3,
                            y: -0.4,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: 0.3,
                            y: -0.4,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: 0.3,
                            y: 0.4,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: -0.3,
                            y: 0.4,
                            bulge: 0.0,
                        },
                    ],
                    closed: true,
                    width: 0.0,
                },
                EntityGeom::Line {
                    start: Point2::new(-0.3, -0.4),
                    end: Point2::new(0.3, 0.4),
                },
                EntityGeom::Line {
                    start: Point2::new(-0.3, 0.4),
                    end: Point2::new(0.3, -0.4),
                },
            ],
            default_layer: "Network".into(),
        },
        // 6. Network Switch symbol
        BlockDef {
            name: "SWITCH_24".into(),
            base_point: Point2::ZERO,
            entities: vec![
                EntityGeom::Polyline {
                    vertices: vec![
                        PolyVertex {
                            x: -0.35,
                            y: -0.15,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: 0.35,
                            y: -0.15,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: 0.35,
                            y: 0.15,
                            bulge: 0.0,
                        },
                        PolyVertex {
                            x: -0.35,
                            y: 0.15,
                            bulge: 0.0,
                        },
                    ],
                    closed: true,
                    width: 0.0,
                },
                EntityGeom::Line {
                    start: Point2::new(-0.22, 0.05),
                    end: Point2::new(0.22, 0.05),
                },
                EntityGeom::Line {
                    start: Point2::new(-0.22, -0.05),
                    end: Point2::new(0.22, -0.05),
                },
            ],
            default_layer: "Network".into(),
        },
        // 7. Electrical 220V Power Outlet symbol
        BlockDef {
            name: "OUTLET_220V".into(),
            base_point: Point2::ZERO,
            entities: vec![
                EntityGeom::Arc {
                    center: Point2::ZERO,
                    radius: 0.18,
                    start_angle: 0.0,
                    end_angle: PI,
                },
                EntityGeom::Line {
                    start: Point2::new(-0.18, 0.0),
                    end: Point2::new(0.18, 0.0),
                },
                EntityGeom::Line {
                    start: Point2::new(0.0, 0.18),
                    end: Point2::new(0.0, 0.34),
                },
            ],
            default_layer: "Power".into(),
        },
    ]
}

/// Define a custom block from selected entities (`BLOCK`).
pub fn define_block(
    doc: &mut CadDocument,
    name: String,
    base_point: Point2,
    entity_ids: &[u64],
) -> Result<BlockDef, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Block name cannot be empty.".into());
    }
    let mut geoms = Vec::new();
    for &id in entity_ids {
        if let Some(ent) = doc.entities.get(&id) {
            geoms.push(crate::modify::translate_geom_pub(
                &ent.geom,
                -base_point.x,
                -base_point.y,
            ));
        }
    }
    if geoms.is_empty() {
        return Err("Select at least one entity to create a Block.".into());
    }
    let def = BlockDef {
        name: trimmed.to_string(),
        base_point: Point2::ZERO,
        entities: geoms,
        default_layer: doc.current_layer.clone(),
    };
    if let Some(existing) = doc.blocks.iter_mut().find(|b| b.name == trimmed) {
        *existing = def.clone();
    } else {
        doc.blocks.push(def.clone());
    }
    Ok(def)
}

/// Insert a block instance into Model Space (`INSERT`).
pub fn insert_block(
    doc: &mut CadDocument,
    block_name: &str,
    pos: Point2,
    scale: f64,
    rotation: f64,
    attribute_tag: Option<String>,
) -> Result<CadEntity, String> {
    let def = doc
        .blocks
        .iter()
        .find(|b| b.name.eq_ignore_ascii_case(block_name))
        .cloned()
        .ok_or_else(|| format!("Block '{block_name}' not found."))?;
    let layer = if doc.layer(&def.default_layer).is_some() {
        def.default_layer.clone()
    } else {
        doc.current_layer.clone()
    };
    if doc.is_layer_locked(&layer) {
        return Err(format!("Layer '{layer}' is locked."));
    }
    let id = doc.alloc_id();
    let ent = CadEntity {
        id,
        layer,
        color: ColorRef::ByLayer,
        linetype: None,
        lineweight_mm: None,
        ltscale: 1.0,
        geom: EntityGeom::BlockInsert {
            block_name: def.name,
            pos,
            scale: scale.abs().max(1e-3),
            rotation,
            attribute_tag,
        },
    };
    let op = doc.insert_raw(ent.clone());
    doc.push_undo_ops(vec![op]);
    Ok(ent)
}
