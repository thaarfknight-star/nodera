//! Lightweight Scene Graph, PBR Materials, Lights, Camera, and Undo/Redo Journal for `nodera-3d`.

use crate::building::{generate_building_mesh, BuildingSpec, WallOpening};
use crate::cctv::{compute_polyline_length, route_cable_path, CableRun3D, DeviceMeta};
use crate::equipment::{generate_equipment_mesh, EquipmentKind};
use crate::math::{Aabb, Ray, Vec3};
use crate::mesh::{generate_primitive_mesh, MeshData, PrimitiveSpec};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PbrMaterial {
    pub name: String,
    pub base_color: [f32; 3],
    pub roughness: f32,
    pub metallic: f32,
    pub emissive: [f32; 3],
    pub opacity: f32,
}

impl PbrMaterial {
    pub fn presets() -> Vec<Self> {
        vec![
            Self {
                name: "Concrete".into(),
                base_color: [0.68, 0.70, 0.73],
                roughness: 0.88,
                metallic: 0.02,
                emissive: [0.0, 0.0, 0.0],
                opacity: 1.0,
            },
            Self {
                name: "Wood".into(),
                base_color: [0.62, 0.44, 0.27],
                roughness: 0.72,
                metallic: 0.0,
                emissive: [0.0, 0.0, 0.0],
                opacity: 1.0,
            },
            Self {
                name: "Glass".into(),
                base_color: [0.58, 0.84, 0.96],
                roughness: 0.08,
                metallic: 0.1,
                emissive: [0.0, 0.0, 0.0],
                opacity: 0.38,
            },
            Self {
                name: "Metal".into(),
                base_color: [0.76, 0.79, 0.84],
                roughness: 0.28,
                metallic: 0.88,
                emissive: [0.0, 0.0, 0.0],
                opacity: 1.0,
            },
            Self {
                name: "Rack Black".into(),
                base_color: [0.15, 0.18, 0.23],
                roughness: 0.45,
                metallic: 0.65,
                emissive: [0.0, 0.0, 0.0],
                opacity: 1.0,
            },
            Self {
                name: "Nodera Blue".into(),
                base_color: [0.09, 0.55, 1.0],
                roughness: 0.35,
                metallic: 0.15,
                emissive: [0.0, 0.0, 0.0],
                opacity: 1.0,
            },
        ]
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum NodeKind {
    Primitive { spec: PrimitiveSpec },
    Building { spec: BuildingSpec },
    Equipment { equip: EquipmentKind },
    Group,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SceneNode {
    pub id: u64,
    pub name: String,
    pub parent_id: Option<u64>,
    pub layer: String,
    pub visible: bool,
    pub locked: bool,
    pub position: Vec3,
    pub rotation_deg: Vec3,
    pub scale: Vec3,
    pub kind: NodeKind,
    pub material: PbrMaterial,
    #[serde(default)]
    pub meta: DeviceMeta,
}

impl SceneNode {
    pub fn mesh(&self) -> Option<MeshData> {
        match &self.kind {
            NodeKind::Primitive { spec } => Some(generate_primitive_mesh(*spec)),
            NodeKind::Building { spec } => Some(generate_building_mesh(spec)),
            NodeKind::Equipment { equip } => Some(generate_equipment_mesh(*equip)),
            NodeKind::Group => None,
        }
    }

    pub fn world_aabb(&self) -> Option<Aabb> {
        let m = self.mesh()?;
        let lb = m.local_aabb();
        let sx = self.scale.x.abs().max(0.01);
        let sy = self.scale.y.abs().max(0.01);
        let sz = self.scale.z.abs().max(0.01);
        Some(Aabb {
            min: Vec3::new(
                self.position.x + lb.min.x * sx,
                self.position.y + lb.min.y * sy,
                self.position.z + lb.min.z * sz,
            ),
            max: Vec3::new(
                self.position.x + lb.max.x * sx,
                self.position.y + lb.max.y * sy,
                self.position.z + lb.max.z * sz,
            ),
        })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Light3D {
    pub name: String,
    pub direction: Vec3,
    pub color: [f32; 3],
    pub intensity: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SavedPlan2D {
    pub name: String,
    pub width_m: f32,
    pub depth_m: f32,
    pub opacity: f32,
    pub visible: bool,
    pub data_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
fn default_model_scale() -> f32 {
    1.0
}

pub struct SavedScene3D {
    pub format_version: u32,
    #[serde(default)]
    pub title: String,
    pub nodes: Vec<SceneNode>,
    #[serde(default)]
    pub cables: Vec<CableRun3D>,
    #[serde(default)]
    pub lights: Vec<Light3D>,
    #[serde(default)]
    pub plan_2d: Option<SavedPlan2D>,
    #[serde(default = "default_model_scale")]
    pub model_scale: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SceneSnapshot {
    pub nodes: Vec<SceneNode>,
    pub cables: Vec<CableRun3D>,
    pub total_cable_meters: f32,
    pub lights: Vec<Light3D>,
    pub material_presets: Vec<PbrMaterial>,
    pub can_undo: bool,
    pub can_redo: bool,
    pub total_triangles: usize,
    #[serde(default = "default_model_scale")]
    pub model_scale: f32,
}

#[derive(Debug, Clone)]
#[allow(clippy::large_enum_variant)]
enum Undo3DOp {
    Add(SceneNode),
    Remove(SceneNode),
    Modify {
        before: SceneNode,
        after: SceneNode,
    },
    AddCable(CableRun3D),
    RemoveCable(CableRun3D),
    ModifyCable {
        before: CableRun3D,
        after: CableRun3D,
    },
    Batch(Vec<Undo3DOp>),
}

pub struct Scene3D {
    pub nodes: HashMap<u64, SceneNode>,
    pub cables: Vec<CableRun3D>,
    pub lights: Vec<Light3D>,
    pub model_scale: f32,
    next_id: u64,
    undo_stack: Vec<Undo3DOp>,
    redo_stack: Vec<Undo3DOp>,
}

impl Default for Scene3D {
    fn default() -> Self {
        Self::new()
    }
}

impl Scene3D {
    pub fn new() -> Self {
        let mut s = Self {
            nodes: HashMap::new(),
            cables: Vec::new(),
            lights: vec![
                Light3D {
                    name: "Sun Key".into(),
                    direction: Vec3::new(-0.55, -0.82, -0.45).normalize(),
                    color: [1.0, 0.98, 0.94],
                    intensity: 1.15,
                },
                Light3D {
                    name: "Sky Fill".into(),
                    direction: Vec3::new(0.6, -0.4, 0.7).normalize(),
                    color: [0.68, 0.82, 1.0],
                    intensity: 0.45,
                },
            ],
            model_scale: 1.0,
            next_id: 1,
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
        };
        // Seed a clean architectural reference platform + starter box so viewport is immediately rich
        let presets = PbrMaterial::presets();
        let _ = s.add_primitive(
            "Floor Slab".into(),
            PrimitiveSpec::Plane {
                width: 12.0,
                depth: 12.0,
            },
            Vec3::new(0.0, 0.0, 0.0),
            presets[0].clone(),
        );
        let _ = s.add_primitive(
            "Server Room Block".into(),
            PrimitiveSpec::Box {
                width: 2.0,
                height: 2.4,
                depth: 1.6,
            },
            Vec3::new(0.0, 1.2, 0.0),
            presets[5].clone(),
        );
        s.undo_stack.clear();
        s
    }

    pub fn snapshot(&self) -> SceneSnapshot {
        let mut nodes: Vec<SceneNode> = self.nodes.values().cloned().collect();
        nodes.sort_by_key(|n| n.id);
        let total_triangles: usize = nodes
            .iter()
            .filter(|n| n.visible)
            .filter_map(|n| n.mesh())
            .map(|m| m.triangle_count())
            .sum();
        let total_cable_meters: f32 = self.cables.iter().map(|c| c.length_m).sum();
        SceneSnapshot {
            nodes,
            cables: self.cables.clone(),
            total_cable_meters,
            lights: self.lights.clone(),
            material_presets: PbrMaterial::presets(),
            can_undo: !self.undo_stack.is_empty(),
            can_redo: !self.redo_stack.is_empty(),
            total_triangles,
            model_scale: self.model_scale,
        }
    }

    pub fn add_primitive(
        &mut self,
        name: String,
        spec: PrimitiveSpec,
        position: Vec3,
        material: PbrMaterial,
    ) -> SceneNode {
        let id = self.next_id;
        self.next_id += 1;
        let node = SceneNode {
            id,
            name,
            parent_id: None,
            layer: "Default".into(),
            visible: true,
            locked: false,
            position,
            rotation_deg: Vec3::ZERO,
            scale: Vec3::ONE,
            kind: NodeKind::Primitive { spec },
            material,
            meta: DeviceMeta::default(),
        };
        self.nodes.insert(id, node.clone());
        self.undo_stack.push(Undo3DOp::Add(node.clone()));
        self.redo_stack.clear();
        node
    }

    pub fn add_building(
        &mut self,
        name: String,
        spec: BuildingSpec,
        position: Vec3,
        rotation_deg: Vec3,
        material: PbrMaterial,
    ) -> SceneNode {
        let id = self.next_id;
        self.next_id += 1;
        let node = SceneNode {
            id,
            name,
            parent_id: None,
            layer: "Architecture".into(),
            visible: true,
            locked: false,
            position,
            rotation_deg,
            scale: Vec3::ONE,
            kind: NodeKind::Building { spec },
            material,
            meta: DeviceMeta::default(),
        };
        self.nodes.insert(id, node.clone());
        self.undo_stack.push(Undo3DOp::Add(node.clone()));
        self.redo_stack.clear();
        node
    }

    pub fn add_wall_opening(
        &mut self,
        wall_id: u64,
        opening: WallOpening,
    ) -> Result<SceneNode, String> {
        let before = self
            .nodes
            .get(&wall_id)
            .cloned()
            .ok_or_else(|| format!("Wall {wall_id} not found."))?;
        let mut after = before.clone();
        if let NodeKind::Building {
            spec: BuildingSpec::Wall {
                ref mut openings, ..
            },
        } = after.kind
        {
            openings.push(opening);
        } else {
            return Err("Selected object is not a Wall.".into());
        }
        self.nodes.insert(wall_id, after.clone());
        self.undo_stack.push(Undo3DOp::Modify {
            before,
            after: after.clone(),
        });
        self.redo_stack.clear();
        Ok(after)
    }

    pub fn add_equipment(
        &mut self,
        name: String,
        equip: EquipmentKind,
        position: Vec3,
        rotation_deg: Vec3,
        material: PbrMaterial,
    ) -> SceneNode {
        let id = self.next_id;
        self.next_id += 1;
        let meta = DeviceMeta::for_equipment(equip, &name);
        let node = SceneNode {
            id,
            name,
            parent_id: None,
            layer: "Equipment".into(),
            visible: true,
            locked: false,
            position,
            rotation_deg,
            scale: Vec3::ONE,
            meta,
            kind: NodeKind::Equipment { equip },
            material,
        };
        self.nodes.insert(id, node.clone());
        self.undo_stack.push(Undo3DOp::Add(node.clone()));
        self.redo_stack.clear();
        node
    }

    pub fn delete_nodes(&mut self, ids: &[u64]) -> Vec<u64> {
        let mut ops = Vec::new();
        let mut deleted = Vec::new();
        for &id in ids {
            if let Some(n) = self.nodes.get(&id) {
                if n.locked {
                    continue;
                }
            }
            if let Some(n) = self.nodes.remove(&id) {
                deleted.push(id);
                ops.push(Undo3DOp::Remove(n));
            }
        }
        if !ops.is_empty() {
            if ops.len() == 1 {
                self.undo_stack.push(ops.pop().unwrap());
            } else {
                self.undo_stack.push(Undo3DOp::Batch(ops));
            }
            self.redo_stack.clear();
        }
        deleted
    }

    pub fn transform_node(
        &mut self,
        id: u64,
        position: Vec3,
        rotation_deg: Vec3,
        scale: Vec3,
    ) -> Result<SceneNode, String> {
        let before = self
            .nodes
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("Node {id} not found."))?;
        if before.locked {
            return Err("Node is locked.".into());
        }
        let mut after = before.clone();
        after.position = position;
        after.rotation_deg = rotation_deg;
        after.scale = Vec3::new(scale.x.max(0.05), scale.y.max(0.05), scale.z.max(0.05));
        self.nodes.insert(id, after.clone());
        self.undo_stack.push(Undo3DOp::Modify {
            before,
            after: after.clone(),
        });
        self.redo_stack.clear();
        Ok(after)
    }

    pub fn update_kind(&mut self, id: u64, kind: NodeKind) -> Result<SceneNode, String> {
        let before = self
            .nodes
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("Node {id} not found."))?;
        if before.locked {
            return Err("Node is locked.".into());
        }
        let mut after = before.clone();
        after.kind = kind;
        self.nodes.insert(id, after.clone());
        self.undo_stack.push(Undo3DOp::Modify {
            before,
            after: after.clone(),
        });
        self.redo_stack.clear();
        Ok(after)
    }

    pub fn remove_wall_opening(
        &mut self,
        wall_id: u64,
        opening_idx: usize,
    ) -> Result<SceneNode, String> {
        let before = self
            .nodes
            .get(&wall_id)
            .cloned()
            .ok_or_else(|| format!("Wall {wall_id} not found."))?;
        let mut after = before.clone();
        if let NodeKind::Building {
            spec: BuildingSpec::Wall {
                ref mut openings, ..
            },
        } = after.kind
        {
            if opening_idx < openings.len() {
                openings.remove(opening_idx);
            } else {
                return Err("Opening index out of range.".into());
            }
        } else {
            return Err("Selected object is not a Wall.".into());
        }
        self.nodes.insert(wall_id, after.clone());
        self.undo_stack.push(Undo3DOp::Modify {
            before,
            after: after.clone(),
        });
        self.redo_stack.clear();
        Ok(after)
    }

    pub fn update_material(&mut self, id: u64, material: PbrMaterial) -> Result<SceneNode, String> {
        let before = self
            .nodes
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("Node {id} not found."))?;
        let mut after = before.clone();
        after.material = material;
        self.nodes.insert(id, after.clone());
        self.undo_stack.push(Undo3DOp::Modify {
            before,
            after: after.clone(),
        });
        self.redo_stack.clear();
        Ok(after)
    }

    pub fn update_meta(&mut self, id: u64, meta: DeviceMeta) -> Result<SceneNode, String> {
        let before = self
            .nodes
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("Node {id} not found."))?;
        let mut after = before.clone();
        after.meta = meta;
        self.nodes.insert(id, after.clone());
        self.undo_stack.push(Undo3DOp::Modify {
            before,
            after: after.clone(),
        });
        self.redo_stack.clear();
        Ok(after)
    }

    pub fn add_cable(
        &mut self,
        from_id: u64,
        to_id: u64,
        cable_type: String,
        tray_y: f32,
    ) -> Result<CableRun3D, String> {
        if from_id == to_id {
            return Err("Select two distinct nodes to route a 3D cable.".into());
        }
        let a = self
            .nodes
            .get(&from_id)
            .ok_or_else(|| format!("Node {from_id} not found."))?
            .position;
        let b = self
            .nodes
            .get(&to_id)
            .ok_or_else(|| format!("Node {to_id} not found."))?
            .position;
        let (points, length_m) = route_cable_path(a, b, tray_y);
        let id = self.next_id;
        self.next_id += 1;
        let run = CableRun3D {
            id,
            from_id,
            to_id,
            cable_type,
            points,
            length_m,
            manual_mode: false,
        };
        self.cables.push(run.clone());
        self.undo_stack.push(Undo3DOp::AddCable(run.clone()));
        self.redo_stack.clear();
        Ok(run)
    }

    /// Route a 3D cable manually with explicit intermediate 3D waypoints.
    pub fn add_cable_manual(
        &mut self,
        from_id: u64,
        to_id: u64,
        cable_type: String,
        waypoints: Vec<Vec3>,
    ) -> Result<CableRun3D, String> {
        if from_id == to_id {
            return Err("Select two distinct nodes to route a 3D cable.".into());
        }
        let a = self
            .nodes
            .get(&from_id)
            .ok_or_else(|| format!("Node {from_id} not found."))?
            .position;
        let b = self
            .nodes
            .get(&to_id)
            .ok_or_else(|| format!("Node {to_id} not found."))?
            .position;
        let mut points = Vec::with_capacity(waypoints.len() + 2);
        points.push(a);
        points.extend(waypoints);
        points.push(b);
        let length_m = compute_polyline_length(&points);
        let id = self.next_id;
        self.next_id += 1;
        let run = CableRun3D {
            id,
            from_id,
            to_id,
            cable_type,
            points,
            length_m,
            manual_mode: true,
        };
        self.cables.push(run.clone());
        self.undo_stack.push(Undo3DOp::AddCable(run.clone()));
        self.redo_stack.clear();
        Ok(run)
    }

    /// Edit any 3D cable's path (works on both auto-routed and manual cables).
    pub fn update_cable_points(
        &mut self,
        cable_id: u64,
        points: Vec<Vec3>,
        manual_mode: bool,
    ) -> Result<CableRun3D, String> {
        if points.len() < 2 {
            return Err("A 3D cable must have at least 2 points.".into());
        }
        let cab = self
            .cables
            .iter_mut()
            .find(|c| c.id == cable_id)
            .ok_or_else(|| format!("Cable {cable_id} not found."))?;
        let before = cab.clone();
        cab.length_m = compute_polyline_length(&points);
        cab.points = points;
        cab.manual_mode = manual_mode;
        let after = cab.clone();
        self.undo_stack.push(Undo3DOp::ModifyCable {
            before,
            after: after.clone(),
        });
        self.redo_stack.clear();
        Ok(after)
    }

    /// Reset an edited 3D cable back to automatic orthogonal ceiling-tray routing.
    pub fn reset_cable_auto(&mut self, cable_id: u64, tray_y: f32) -> Result<CableRun3D, String> {
        let (from_id, to_id) = self
            .cables
            .iter()
            .find(|c| c.id == cable_id)
            .map(|c| (c.from_id, c.to_id))
            .ok_or_else(|| format!("Cable {cable_id} not found."))?;
        let a = self
            .nodes
            .get(&from_id)
            .ok_or_else(|| format!("Node {from_id} not found."))?
            .position;
        let b = self
            .nodes
            .get(&to_id)
            .ok_or_else(|| format!("Node {to_id} not found."))?
            .position;
        let (points, length_m) = route_cable_path(a, b, tray_y);
        let cab = self.cables.iter_mut().find(|c| c.id == cable_id).unwrap();
        let before = cab.clone();
        cab.points = points;
        cab.length_m = length_m;
        cab.manual_mode = false;
        let after = cab.clone();
        self.undo_stack.push(Undo3DOp::ModifyCable {
            before,
            after: after.clone(),
        });
        self.redo_stack.clear();
        Ok(after)
    }

    pub fn delete_cable(&mut self, cable_id: u64) -> bool {
        if let Some(idx) = self.cables.iter().position(|c| c.id == cable_id) {
            let removed = self.cables.remove(idx);
            self.undo_stack.push(Undo3DOp::RemoveCable(removed));
            self.redo_stack.clear();
            true
        } else {
            false
        }
    }

    pub fn toggle_flag(&mut self, id: u64, field: &str) -> Result<SceneNode, String> {
        let before = self
            .nodes
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("Node {id} not found."))?;
        let mut after = before.clone();
        match field {
            "visible" => after.visible = !after.visible,
            "locked" => after.locked = !after.locked,
            _ => return Err(format!("Unknown flag '{field}'.")),
        }
        self.nodes.insert(id, after.clone());
        self.undo_stack.push(Undo3DOp::Modify {
            before,
            after: after.clone(),
        });
        self.redo_stack.clear();
        Ok(after)
    }

    pub fn duplicate_node(&mut self, id: u64) -> Result<SceneNode, String> {
        let src = self
            .nodes
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("Node {id} not found."))?;
        let new_id = self.next_id;
        self.next_id += 1;
        let mut copy = src;
        copy.id = new_id;
        copy.name = format!("{} Copy", copy.name);
        copy.position.x += 1.5;
        copy.locked = false;
        self.nodes.insert(new_id, copy.clone());
        self.undo_stack.push(Undo3DOp::Add(copy.clone()));
        self.redo_stack.clear();
        Ok(copy)
    }

    pub fn raycast_pick(&self, ray: Ray) -> Option<(u64, f32)> {
        let mut best: Option<(u64, f32)> = None;
        for node in self.nodes.values() {
            if !node.visible {
                continue;
            }
            if let Some(aabb) = node.world_aabb() {
                if let Some(t) = ray.intersect_aabb(&aabb) {
                    if best.map(|(_, bt)| t < bt).unwrap_or(true) {
                        best = Some((node.id, t));
                    }
                }
            }
        }
        best
    }

    fn apply_inverse(&mut self, op: Undo3DOp) -> Undo3DOp {
        match op {
            Undo3DOp::Add(n) => {
                self.nodes.remove(&n.id);
                Undo3DOp::Remove(n)
            }
            Undo3DOp::Remove(n) => {
                self.nodes.insert(n.id, n.clone());
                Undo3DOp::Add(n)
            }
            Undo3DOp::Modify { before, after } => {
                self.nodes.insert(before.id, before.clone());
                Undo3DOp::Modify {
                    before: after,
                    after: before,
                }
            }
            Undo3DOp::AddCable(c) => {
                self.cables.retain(|x| x.id != c.id);
                Undo3DOp::RemoveCable(c)
            }
            Undo3DOp::RemoveCable(c) => {
                self.cables.push(c.clone());
                Undo3DOp::AddCable(c)
            }
            Undo3DOp::ModifyCable { before, after } => {
                if let Some(slot) = self.cables.iter_mut().find(|x| x.id == before.id) {
                    *slot = before.clone();
                } else {
                    self.cables.push(before.clone());
                }
                Undo3DOp::ModifyCable {
                    before: after,
                    after: before,
                }
            }
            Undo3DOp::Batch(ops) => {
                let mut inv = Vec::with_capacity(ops.len());
                for o in ops.into_iter().rev() {
                    inv.push(self.apply_inverse(o));
                }
                Undo3DOp::Batch(inv)
            }
        }
    }

    pub fn set_model_scale(&mut self, scale: f32) -> f32 {
        self.model_scale = scale.clamp(0.1, 1000.0);
        self.model_scale
    }

    pub fn undo(&mut self) -> bool {
        let Some(op) = self.undo_stack.pop() else {
            return false;
        };
        let inv = self.apply_inverse(op);
        self.redo_stack.push(inv);
        true
    }

    pub fn redo(&mut self) -> bool {
        let Some(op) = self.redo_stack.pop() else {
            return false;
        };
        let inv = self.apply_inverse(op);
        self.undo_stack.push(inv);
        true
    }

    pub fn to_saved_scene(&self, title: String, plan_2d: Option<SavedPlan2D>) -> SavedScene3D {
        let mut nodes: Vec<SceneNode> = self.nodes.values().cloned().collect();
        nodes.sort_by_key(|n| n.id);
        SavedScene3D {
            format_version: 1,
            title,
            nodes,
            cables: self.cables.clone(),
            lights: self.lights.clone(),
            plan_2d,
            model_scale: self.model_scale,
        }
    }

    pub fn load_saved_scene(&mut self, saved: SavedScene3D) -> Result<Option<SavedPlan2D>, String> {
        if saved.format_version == 0 || saved.format_version > 1 {
            return Err(format!(
                "Unsupported .nodera3d format version {}",
                saved.format_version
            ));
        }
        self.nodes.clear();
        let mut max_id = 0u64;
        for node in saved.nodes {
            max_id = max_id.max(node.id);
            self.nodes.insert(node.id, node);
        }
        for cable in &saved.cables {
            max_id = max_id.max(cable.id);
        }
        self.cables = saved.cables;
        self.model_scale = if saved.model_scale > 0.0 {
            saved.model_scale
        } else {
            1.0
        };
        if !saved.lights.is_empty() {
            self.lights = saved.lights;
        }
        self.next_id = max_id.saturating_add(1);
        self.undo_stack.clear();
        self.redo_stack.clear();
        Ok(saved.plan_2d)
    }
}

#[cfg(test)]
mod cable_routing_tests {
    use super::*;
    use crate::equipment::EquipmentKind;

    #[test]
    fn cable_3d_auto_edit_manual_and_reset_round_trip() {
        let mut scene = Scene3D::new();
        let cam = scene.add_equipment(
            "Cam 1".into(),
            EquipmentKind::CameraBullet,
            Vec3::new(0.0, 2.8, 0.0),
            Vec3::new(0.0, 0.0, 0.0),
            PbrMaterial::presets()[0].clone(),
        );
        let sw = scene.add_equipment(
            "Switch 1".into(),
            EquipmentKind::Switch24,
            Vec3::new(6.0, 1.5, 4.0),
            Vec3::new(0.0, 0.0, 0.0),
            PbrMaterial::presets()[0].clone(),
        );

        // 1. Auto ceiling-tray route
        let auto_run = scene
            .add_cable(cam.id, sw.id, "Cat6 PoE".into(), 3.2)
            .unwrap();
        assert!(!auto_run.manual_mode);
        assert_eq!(auto_run.points.len(), 5);

        // 2. Edit auto cable into manual waypoints
        let edited = scene
            .update_cable_points(
                auto_run.id,
                vec![
                    Vec3::new(0.0, 2.8, 0.0),
                    Vec3::new(2.0, 3.0, 1.0),
                    Vec3::new(4.0, 3.0, 3.5),
                    Vec3::new(6.0, 1.5, 4.0),
                ],
                true,
            )
            .unwrap();
        assert!(edited.manual_mode);
        assert_eq!(edited.points.len(), 4);
        assert!(edited.length_m > 6.0);

        // 3. Reset back to auto
        let reset = scene.reset_cable_auto(auto_run.id, 3.2).unwrap();
        assert!(!reset.manual_mode);
        assert_eq!(reset.points.len(), 5);
    }
}
