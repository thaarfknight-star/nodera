//! CAD Document Model (Model Space, Layers, Linetypes, Entities, Dimensions, Multi-step Undo/Redo).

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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DimKind {
    Linear,
    Aligned,
    Angular,
    Radius,
    Diameter,
    ArcLength,
    Ordinate,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct DimStyle {
    pub arrow_size: f64,
    pub text_height: f64,
    pub precision: u8,
    pub show_tolerance: bool,
    pub tolerance_plus: f64,
    pub tolerance_minus: f64,
}

impl Default for DimStyle {
    fn default() -> Self {
        Self {
            arrow_size: 0.25,
            text_height: 0.28,
            precision: 2,
            show_tolerance: false,
            tolerance_plus: 0.01,
            tolerance_minus: 0.01,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HatchPattern {
    Ansi31,
    Ansi32,
    Ansi37,
    Iso02,
    Solid,
    Grid,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockDef {
    pub name: String,
    pub base_point: Point2,
    pub entities: Vec<EntityGeom>,
    pub default_layer: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum PaperSize {
    A4,
    A3,
    A2,
    A1,
    Letter,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayoutViewport {
    pub id: u64,
    pub x_mm: f64,
    pub y_mm: f64,
    pub w_mm: f64,
    pub h_mm: f64,
    pub center: Point2,
    pub scale_denom: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TitleBlock {
    pub project: String,
    pub drawing: String,
    pub author: String,
    pub scale_label: String,
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CadLayout {
    pub name: String,
    pub paper: PaperSize,
    pub landscape: bool,
    pub viewports: Vec<LayoutViewport>,
    pub title_block: TitleBlock,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NodCadFile {
    pub version: u32,
    pub units: Units,
    pub current_layer: String,
    pub layers: Vec<CadLayer>,
    pub dim_style: DimStyle,
    pub blocks: Vec<BlockDef>,
    pub layouts: Vec<CadLayout>,
    pub entities: Vec<CadEntity>,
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
    Text {
        pos: Point2,
        text: String,
        height: f64,
        #[serde(default)]
        rotation: f64,
    },
    Dimension {
        dim_kind: DimKind,
        p1: Point2,
        p2: Point2,
        /// Dimension line / arc placement point
        line_pt: Point2,
        /// Optional vertex for Angular dimension
        #[serde(default)]
        vertex: Option<Point2>,
        /// Optional override text (empty = automatic measurement)
        #[serde(default)]
        override_text: Option<String>,
        /// Associative entity IDs (updates automatically when referenced entity changes)
        #[serde(default)]
        assoc_entity_ids: Vec<u64>,
    },
    MText {
        pos: Point2,
        text: String,
        height: f64,
        width: f64,
        #[serde(default)]
        rotation: f64,
        #[serde(default)]
        rtl: bool,
    },
    Hatch {
        boundary: Vec<Point2>,
        pattern: HatchPattern,
        scale: f64,
        #[serde(default)]
        angle_deg: f64,
    },
    BlockInsert {
        block_name: String,
        pos: Point2,
        scale: f64,
        #[serde(default)]
        rotation: f64,
        #[serde(default)]
        attribute_tag: Option<String>,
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
                let r = radius.abs();
                BBox {
                    min_x: center.x - r,
                    min_y: center.y - r,
                    max_x: center.x + r,
                    max_y: center.y + r,
                }
            }
            EntityGeom::Point { pos } => BBox::from_point(*pos),
            EntityGeom::Text {
                pos, text, height, ..
            } => {
                let w = (text.chars().count().max(1) as f64) * height.abs().max(0.1) * 0.65;
                let h = height.abs().max(0.1);
                BBox {
                    min_x: pos.x,
                    min_y: pos.y - h * 0.2,
                    max_x: pos.x + w,
                    max_y: pos.y + h,
                }
            }
            EntityGeom::Dimension {
                p1,
                p2,
                line_pt,
                vertex,
                ..
            } => {
                let mut b = BBox::from_points(*p1, *p2);
                b.expand_point(*line_pt);
                if let Some(v) = vertex {
                    b.expand_point(*v);
                }
                b.inflated(0.5)
            }
            EntityGeom::MText {
                pos, width, height, ..
            } => BBox {
                min_x: pos.x,
                min_y: pos.y - height.abs().max(0.2) * 2.0,
                max_x: pos.x + width.abs().max(1.0),
                max_y: pos.y + height.abs().max(0.2),
            },
            EntityGeom::Hatch { boundary, .. } => {
                let mut b = BBox::empty();
                for p in boundary {
                    b.expand_point(*p);
                }
                if b.is_valid() {
                    b
                } else {
                    BBox::from_point(Point2::ZERO)
                }
            }
            EntityGeom::BlockInsert { pos, scale, .. } => {
                let r = scale.abs().max(0.5);
                BBox {
                    min_x: pos.x - r,
                    min_y: pos.y - r,
                    max_x: pos.x + r,
                    max_y: pos.y + r,
                }
            }
        }
    }

    pub fn kind_name(&self) -> &'static str {
        match self {
            EntityGeom::Line { .. } => "line",
            EntityGeom::Polyline { .. } => "polyline",
            EntityGeom::Circle { .. } => "circle",
            EntityGeom::Arc { .. } => "arc",
            EntityGeom::Point { .. } => "point",
            EntityGeom::Text { .. } => "text",
            EntityGeom::Dimension { .. } => "dimension",
            EntityGeom::MText { .. } => "mtext",
            EntityGeom::Hatch { .. } => "hatch",
            EntityGeom::BlockInsert { .. } => "block_insert",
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
pub(crate) enum UndoOp {
    Add(CadEntity),
    Remove(CadEntity),
    Modify { before: CadEntity, after: CadEntity },
    Batch(Vec<UndoOp>),
    Mark,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CadStateSummary {
    pub units: Units,
    pub current_layer: String,
    pub layers: Vec<CadLayer>,
    pub dim_style: DimStyle,
    pub blocks: Vec<BlockDef>,
    pub layouts: Vec<CadLayout>,
    pub entity_count: usize,
    pub can_undo: bool,
    pub can_redo: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CadDocumentSnapshot {
    pub units: Units,
    pub layers: Vec<CadLayer>,
    pub current_layer: String,
    pub dim_style: DimStyle,
    pub blocks: Vec<BlockDef>,
    pub layouts: Vec<CadLayout>,
    pub entities: Vec<CadEntity>,
}

pub struct CadDocument {
    pub units: Units,
    pub layers: Vec<CadLayer>,
    pub current_layer: String,
    pub dim_style: DimStyle,
    pub blocks: Vec<BlockDef>,
    pub layouts: Vec<CadLayout>,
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
            dim_style: DimStyle::default(),
            blocks: crate::blocks::builtin_blocks(),
            layouts: vec![CadLayout {
                name: "Layout1".into(),
                paper: PaperSize::A3,
                landscape: true,
                viewports: vec![LayoutViewport {
                    id: 1,
                    x_mm: 20.0,
                    y_mm: 20.0,
                    w_mm: 380.0,
                    h_mm: 225.0,
                    center: Point2::ZERO,
                    scale_denom: 100.0,
                }],
                title_block: TitleBlock {
                    project: "Nodera CAD Project".into(),
                    drawing: "Floor Plan / Technical Sheet".into(),
                    author: "Nodera".into(),
                    scale_label: "1:100".into(),
                    date: "2026-12-08".into(),
                },
            }],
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
            dim_style: self.dim_style,
            blocks: self.blocks.clone(),
            layouts: self.layouts.clone(),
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

    pub(crate) fn alloc_id(&mut self) -> u64 {
        let id = self.next_id;
        self.next_id += 1;
        id
    }

    pub(crate) fn insert_raw(&mut self, ent: CadEntity) -> UndoOp {
        let bbox = ent.bbox();
        self.entities.insert(ent.id, ent.clone());
        self.index.insert(ent.id, bbox);
        UndoOp::Add(ent)
    }

    pub(crate) fn remove_raw(&mut self, id: u64) -> Option<UndoOp> {
        let ent = self.entities.remove(&id)?;
        self.index.remove(id, &ent.bbox());
        Some(UndoOp::Remove(ent))
    }

    pub(crate) fn replace_raw(&mut self, after: CadEntity) -> Option<UndoOp> {
        let before = self.entities.get(&after.id)?.clone();
        self.index.remove(before.id, &before.bbox());
        let new_bbox = after.bbox();
        self.entities.insert(after.id, after.clone());
        self.index.insert(after.id, new_bbox);
        Some(UndoOp::Modify { before, after })
    }

    pub(crate) fn push_undo_ops(&mut self, mut ops: Vec<UndoOp>) {
        if ops.is_empty() {
            return;
        }
        if ops.len() == 1 {
            self.undo_stack.push(ops.pop().unwrap());
        } else {
            self.undo_stack.push(UndoOp::Batch(ops));
        }
        self.redo_stack.clear();
    }

    /// Automatically updates associative dimensions that reference any entity in `changed_ids`.
    pub(crate) fn refresh_associative_dimensions(
        &mut self,
        changed_ids: &[u64],
        ops: &mut Vec<UndoOp>,
    ) {
        if changed_ids.is_empty() {
            return;
        }
        let dim_ids: Vec<u64> = self
            .entities
            .values()
            .filter_map(|e| match &e.geom {
                EntityGeom::Dimension {
                    assoc_entity_ids, ..
                } if assoc_entity_ids.iter().any(|id| changed_ids.contains(id)) => Some(e.id),
                _ => None,
            })
            .collect();

        for dim_id in dim_ids {
            let Some(mut dim_ent) = self.entities.get(&dim_id).cloned() else {
                continue;
            };
            let updated = if let EntityGeom::Dimension {
                dim_kind,
                ref mut p1,
                ref mut p2,
                ref mut line_pt,
                ref assoc_entity_ids,
                ..
            } = dim_ent.geom
            {
                if let Some(target_id) = assoc_entity_ids.first() {
                    if let Some(target) = self.entities.get(target_id) {
                        match (&target.geom, dim_kind) {
                            (
                                EntityGeom::Line { start, end },
                                DimKind::Linear | DimKind::Aligned,
                            ) => {
                                let offset_y = line_pt.y - p1.mid(*p2).y;
                                let offset_x = line_pt.x - p1.mid(*p2).x;
                                *p1 = *start;
                                *p2 = *end;
                                let m = start.mid(*end);
                                *line_pt = Point2::new(m.x + offset_x, m.y + offset_y);
                                true
                            }
                            (
                                EntityGeom::Circle { center, radius },
                                DimKind::Radius | DimKind::Diameter,
                            ) => {
                                let ang = center.angle_to(*p2);
                                *p1 = *center;
                                *p2 = Point2::new(
                                    center.x + radius * ang.cos(),
                                    center.y + radius * ang.sin(),
                                );
                                true
                            }
                            (
                                EntityGeom::Arc {
                                    center,
                                    radius,
                                    start_angle,
                                    end_angle,
                                },
                                DimKind::Radius | DimKind::Diameter | DimKind::ArcLength,
                            ) => {
                                *p1 = *center;
                                let mid_ang = (start_angle + end_angle) * 0.5;
                                *p2 = Point2::new(
                                    center.x + radius * mid_ang.cos(),
                                    center.y + radius * mid_ang.sin(),
                                );
                                true
                            }
                            _ => false,
                        }
                    } else {
                        false
                    }
                } else {
                    false
                }
            } else {
                false
            };

            if updated {
                if let Some(op) = self.replace_raw(dim_ent) {
                    ops.push(op);
                }
            }
        }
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
        let id = self.alloc_id();
        let ent = CadEntity {
            id,
            layer: target_layer,
            color: ColorRef::ByLayer,
            linetype: None,
            lineweight_mm: None,
            ltscale: 1.0,
            geom,
        };
        let op = self.insert_raw(ent.clone());
        self.push_undo_ops(vec![op]);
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
            if let Some(op) = self.remove_raw(id) {
                deleted.push(id);
                ops.push(op);
            }
        }
        self.push_undo_ops(ops);
        deleted
    }

    /// Match Properties (`MA`): copy layer, color, linetype, lineweight, and ltscale from `source_id` to `target_ids`.
    pub fn match_properties(
        &mut self,
        source_id: u64,
        target_ids: &[u64],
    ) -> Result<usize, String> {
        let src = self
            .entities
            .get(&source_id)
            .cloned()
            .ok_or_else(|| format!("Source entity {source_id} not found."))?;
        let mut ops = Vec::new();
        let mut count = 0usize;
        for &tid in target_ids {
            if tid == source_id {
                continue;
            }
            let Some(mut ent) = self.entities.get(&tid).cloned() else {
                continue;
            };
            if self.is_layer_locked(&ent.layer) {
                continue;
            }
            ent.layer = src.layer.clone();
            ent.color = src.color;
            ent.linetype = src.linetype;
            ent.lineweight_mm = src.lineweight_mm;
            ent.ltscale = src.ltscale;
            if let Some(op) = self.replace_raw(ent) {
                ops.push(op);
                count += 1;
            }
        }
        self.push_undo_ops(ops);
        Ok(count)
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

    pub fn upsert_layout(&mut self, layout: CadLayout) {
        if let Some(existing) = self.layouts.iter_mut().find(|l| l.name == layout.name) {
            *existing = layout;
        } else {
            self.layouts.push(layout);
        }
    }

    pub fn to_nodcad_file(&self) -> NodCadFile {
        let mut ents: Vec<CadEntity> = self.entities.values().cloned().collect();
        ents.sort_by_key(|e| e.id);
        NodCadFile {
            version: 1,
            units: self.units,
            current_layer: self.current_layer.clone(),
            layers: self.layers.clone(),
            dim_style: self.dim_style,
            blocks: self.blocks.clone(),
            layouts: self.layouts.clone(),
            entities: ents,
        }
    }

    pub fn load_nodcad_file(&mut self, file: NodCadFile) {
        self.units = file.units;
        self.current_layer = file.current_layer;
        if !file.layers.is_empty() {
            self.layers = file.layers;
        }
        self.dim_style = file.dim_style;
        if !file.blocks.is_empty() {
            self.blocks = file.blocks;
        }
        if !file.layouts.is_empty() {
            self.layouts = file.layouts;
        }
        self.entities.clear();
        self.index = SpatialIndex::new();
        let mut max_id = 0u64;
        for ent in file.entities {
            max_id = max_id.max(ent.id);
            let b = ent.bbox();
            self.index.insert(ent.id, b);
            self.entities.insert(ent.id, ent);
        }
        self.next_id = max_id + 1;
        self.undo_stack.clear();
        self.redo_stack.clear();
    }

    pub fn set_dim_style(&mut self, style: DimStyle) {
        self.dim_style = style;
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
            UndoOp::Modify { before, after } => {
                self.index.remove(after.id, &after.bbox());
                let b = before.bbox();
                self.entities.insert(before.id, before.clone());
                self.index.insert(before.id, b);
                UndoOp::Modify {
                    before: after,
                    after: before,
                }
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

impl CadDocument {
    pub fn to_snapshot(&self) -> CadDocumentSnapshot {
        CadDocumentSnapshot {
            units: self.units,
            layers: self.layers.clone(),
            current_layer: self.current_layer.clone(),
            dim_style: self.dim_style,
            blocks: self.blocks.clone(),
            layouts: self.layouts.clone(),
            entities: self.entities.values().cloned().collect(),
        }
    }

    pub fn from_snapshot(snap: CadDocumentSnapshot) -> Self {
        let mut doc = Self::new();
        doc.units = snap.units;
        if !snap.layers.is_empty() {
            doc.layers = snap.layers;
        }
        doc.current_layer = snap.current_layer;
        doc.dim_style = snap.dim_style;
        doc.blocks = snap.blocks;
        if !snap.layouts.is_empty() {
            doc.layouts = snap.layouts;
        }
        let mut max_id = 0u64;
        for ent in snap.entities {
            if ent.id > max_id {
                max_id = ent.id;
            }
            let bbox = ent.bbox();
            doc.index.insert(ent.id, bbox);
            doc.entities.insert(ent.id, ent);
        }
        doc.next_id = max_id + 1;
        doc
    }
}
