//! CAD Document Model (Model Space, Layers, Linetypes, Entities, Multi-step Undo/Redo).

use crate::geom::{BBox, Point2};
use crate::rtree::SpatialIndex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Units {
    Mm,
    Cm,
    M,
    Inch,
    Ft,
}

impl Units {
    pub fn suffix(self) -> &'static str {
        match self {
            Units::Mm => "mm",
            Units::Cm => "cm",
            Units::M => "m",
            Units::Inch => "in",
            Units::Ft => "ft",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ColorRef {
    ByLayer,
    ByBlock,
    Rgb { r: u8, g: u8, b: u8 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Linetype {
    Continuous,
    Dashed,
    Center,
    Hidden,
    Phantom,
    DashDot,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CadLayer {
    pub name: String,
    pub on: bool,
    pub frozen: bool,
    pub locked: bool,
    pub color: [u8; 3],
    pub linetype: Linetype,
    pub lineweight_mm: f64,
    pub plot: bool,
}

impl CadLayer {
    pub fn is_visible(&self) -> bool {
        self.on && !self.frozen
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct PolyVertex {
    pub x: f64,
    pub y: f64,
    /// AutoCAD bulge (`tan(theta/4)`): 0.0 = straight segment, >0 = CCW arc, <0 = CW arc
    #[serde(default)]
    pub bulge: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum EntityGeom {
    Line {
        start: Point2,
        end: Point2,
    },
    Polyline {
        vertices: Vec<PolyVertex>,
        closed: bool,
        #[serde(default)]
        width: f64,
    },
    Circle {
        center: Point2,
        radius: f64,
    },
    Arc {
        center: Point2,
        radius: f64,
        /// Start angle in radians (CCW from +X)
        start_angle: f64,
        /// End angle in radians (CCW from +X)
        end_angle: f64,
    },
    Point {
        pos: Point2,
    },
}

impl EntityGeom {
    pub fn bbox(&self) -> BBox {
        match self {
            EntityGeom::Line { start, end } => BBox::from_points(*start, *end),
            EntityGeom::Polyline { vertices, .. } => {
                let mut b = BBox::empty();
                for v in vertices {
                    b.expand_point(Point2::new(v.x, v.y));
                }
                if !b.is_valid() {
                    BBox::from_point(Point2::ZERO)
                } else {
                    b
                }
            }
            EntityGeom::Circle { center, radius } => {
                let r = radius.abs();
                BBox {
                    min_x: center.x - r,
                    min_y: center.y - r,
                    max_x: center.x + r,
                    max_y: center.y + r,
                }
            }
            EntityGeom::Arc { center, radius, .. } => {
                // Conservative exact-safe bounding box for fast R-tree indexing
                let r = radius.abs();
                BBox {
                    min_x: center.x - r,
                    min_y: center.y - r,
                    max_x: center.x + r,
                    max_y: center.y + r,
                }
            }
            EntityGeom::Point { pos } => BBox::from_point(*pos),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CadEntity {
    pub id: u64,
    pub layer: String,
    pub color: ColorRef,
    pub linetype: Option<Linetype>,
    pub lineweight_mm: Option<f64>,
    pub ltscale: f64,
    pub geom: EntityGeom,
}

impl CadEntity {
    pub fn bbox(&self) -> BBox {
        self.geom.bbox()
    }
}

#[derive(Debug, Clone)]
enum UndoOp {
    Add(CadEntity),
    Remove(CadEntity),
    Batch(Vec<UndoOp>),
    Mark,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CadStateSummary {
    pub units: Units,
    pub current_layer: String,
    pub layers: Vec<CadLayer>,
    pub entity_count: usize,
    pub can_undo: bool,
    pub can_redo: bool,
}

pub struct CadDocument {
    pub units: Units,
    pub layers: Vec<CadLayer>,
    pub current_layer: String,
    pub entities: HashMap<u64, CadEntity>,
    pub index: SpatialIndex,
    next_id: u64,
    undo_stack: Vec<UndoOp>,
    redo_stack: Vec<UndoOp>,
}

impl Default for CadDocument {
    fn default() -> Self {
        Self::new()
    }
}

impl CadDocument {
    pub fn new() -> Self {
        let layers = vec![
            CadLayer {
                name: "0".into(),
                on: true,
                frozen: false,
                locked: false,
                color: [230, 236, 245],
                linetype: Linetype::Continuous,
                lineweight_mm: 0.25,
                plot: true,
            },
            CadLayer {
                name: "Walls".into(),
                on: true,
                frozen: false,
                locked: false,
                color: [248, 250, 252],
                linetype: Linetype::Continuous,
                lineweight_mm: 0.40,
                plot: true,
            },
            CadLayer {
                name: "Doors".into(),
                on: true,
                frozen: false,
                locked: false,
                color: [250, 204, 21],
                linetype: Linetype::Continuous,
                lineweight_mm: 0.25,
                plot: true,
            },
            CadLayer {
                name: "Windows".into(),
                on: true,
                frozen: false,
                locked: false,
                color: [56, 189, 248],
                linetype: Linetype::Continuous,
                lineweight_mm: 0.20,
                plot: true,
            },
            CadLayer {
                name: "CCTV".into(),
                on: true,
                frozen: false,
                locked: false,
                color: [0, 229, 229],
                linetype: Linetype::Continuous,
                lineweight_mm: 0.25,
                plot: true,
            },
            CadLayer {
                name: "Network".into(),
                on: true,
                frozen: false,
                locked: false,
                color: [34, 197, 94],
                linetype: Linetype::Dashed,
                lineweight_mm: 0.25,
                plot: true,
            },
            CadLayer {
                name: "Power".into(),
                on: true,
                frozen: false,
                locked: false,
                color: [239, 68, 68],
                linetype: Linetype::DashDot,
                lineweight_mm: 0.25,
                plot: true,
            },
            CadLayer {
                name: "Dimensions".into(),
                on: true,
                frozen: false,
                locked: false,
                color: [168, 85, 247],
                linetype: Linetype::Continuous,
                lineweight_mm: 0.18,
                plot: true,
            },
            CadLayer {
                name: "Text".into(),
                on: true,
                frozen: false,
                locked: false,
                color: [148, 163, 184],
                linetype: Linetype::Continuous,
                lineweight_mm: 0.18,
                plot: true,
            },
        ];
        Self {
            units: Units::M,
            layers,
            current_layer: "0".into(),
            entities: HashMap::new(),
            index: SpatialIndex::new(),
            next_id: 1,
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
        }
    }

    pub fn summary(&self) -> CadStateSummary {
        CadStateSummary {
            units: self.units,
            current_layer: self.current_layer.clone(),
            layers: self.layers.clone(),
            entity_count: self.entities.len(),
            can_undo: !self.undo_stack.is_empty(),
            can_redo: !self.redo_stack.is_empty(),
        }
    }

    pub fn layer(&self, name: &str) -> Option<&CadLayer> {
        self.layers.iter().find(|l| l.name == name)
    }

    pub fn is_layer_visible(&self, name: &str) -> bool {
        self.layer(name).map(|l| l.is_visible()).unwrap_or(true)
    }

    pub fn is_layer_locked(&self, name: &str) -> bool {
        self.layer(name).map(|l| l.locked).unwrap_or(false)
    }

    pub fn add_entity(
        &mut self,
        geom: EntityGeom,
        layer: Option<String>,
    ) -> Result<CadEntity, String> {
        let target_layer = layer.unwrap_or_else(|| self.current_layer.clone());
        if self.is_layer_locked(&target_layer) {
            return Err(format!("Layer '{target_layer}' is locked."));
        }
        let id = self.next_id;
        self.next_id += 1;
        let ent = CadEntity {
            id,
            layer: target_layer,
            color: ColorRef::ByLayer,
            linetype: None,
            lineweight_mm: None,
            ltscale: 1.0,
            geom,
        };
        let bbox = ent.bbox();
        self.entities.insert(id, ent.clone());
        self.index.insert(id, bbox);
        self.undo_stack.push(UndoOp::Add(ent.clone()));
        self.redo_stack.clear();
        Ok(ent)
    }

    pub fn delete_entities(&mut self, ids: &[u64]) -> Vec<u64> {
        let mut ops = Vec::new();
        let mut deleted = Vec::new();
        for &id in ids {
            if let Some(ent) = self.entities.get(&id) {
                if self.is_layer_locked(&ent.layer) {
                    continue;
                }
            }
            if let Some(ent) = self.entities.remove(&id) {
                self.index.remove(id, &ent.bbox());
                deleted.push(id);
                ops.push(UndoOp::Remove(ent));
            }
        }
        if !ops.is_empty() {
            if ops.len() == 1 {
                self.undo_stack.push(ops.pop().unwrap());
            } else {
                self.undo_stack.push(UndoOp::Batch(ops));
            }
            self.redo_stack.clear();
        }
        deleted
    }

    pub fn query_viewport(&self, view: BBox) -> Vec<CadEntity> {
        let ids = self.index.query_bbox(view);
        let mut out = Vec::with_capacity(ids.len());
        for id in ids {
            if let Some(ent) = self.entities.get(&id) {
                if self.is_layer_visible(&ent.layer) {
                    out.push(ent.clone());
                }
            }
        }
        out
    }

    pub fn extents(&self) -> Option<BBox> {
        let mut b = BBox::empty();
        for ent in self.entities.values() {
            if self.is_layer_visible(&ent.layer) {
                let eb = ent.bbox();
                b = if b.is_valid() { b.union(&eb) } else { eb };
            }
        }
        if b.is_valid() {
            Some(b)
        } else {
            None
        }
    }

    pub fn upsert_layer(&mut self, layer: CadLayer) {
        if let Some(existing) = self.layers.iter_mut().find(|l| l.name == layer.name) {
            *existing = layer;
        } else {
            self.layers.push(layer);
        }
    }

    pub fn set_current_layer(&mut self, name: &str) -> Result<(), String> {
        if self.layers.iter().any(|l| l.name == name) {
            self.current_layer = name.to_string();
            Ok(())
        } else {
            Err(format!("Layer '{name}' does not exist."))
        }
    }

    pub fn delete_layer(&mut self, name: &str) -> Result<(), String> {
        if name == "0" {
            return Err("Layer '0' cannot be deleted.".into());
        }
        if self.entities.values().any(|e| e.layer == name) {
            return Err(format!(
                "Layer '{name}' contains entities and cannot be deleted."
            ));
        }
        self.layers.retain(|l| l.name != name);
        if self.current_layer == name {
            self.current_layer = "0".into();
        }
        Ok(())
    }

    pub fn push_undo_mark(&mut self) {
        self.undo_stack.push(UndoOp::Mark);
    }

    fn apply_inverse(&mut self, op: UndoOp) -> UndoOp {
        match op {
            UndoOp::Add(ent) => {
                self.entities.remove(&ent.id);
                self.index.remove(ent.id, &ent.bbox());
                UndoOp::Remove(ent)
            }
            UndoOp::Remove(ent) => {
                let bbox = ent.bbox();
                self.entities.insert(ent.id, ent.clone());
                self.index.insert(ent.id, bbox);
                UndoOp::Add(ent)
            }
            UndoOp::Batch(ops) => {
                let mut inv = Vec::with_capacity(ops.len());
                for o in ops.into_iter().rev() {
                    inv.push(self.apply_inverse(o));
                }
                UndoOp::Batch(inv)
            }
            UndoOp::Mark => UndoOp::Mark,
        }
    }

    pub fn undo(&mut self) -> bool {
        while let Some(op) = self.undo_stack.pop() {
            if matches!(op, UndoOp::Mark) {
                continue;
            }
            let inv = self.apply_inverse(op);
            self.redo_stack.push(inv);
            return true;
        }
        false
    }

    pub fn redo(&mut self) -> bool {
        while let Some(op) = self.redo_stack.pop() {
            if matches!(op, UndoOp::Mark) {
                continue;
            }
            let inv = self.apply_inverse(op);
            self.undo_stack.push(inv);
            return true;
        }
        false
    }
}
