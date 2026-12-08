//! Lightweight zero-dependency 2D R-tree Spatial Index for O(log N) viewport culling,
//! Window/Crossing selection, and OSNAP queries across 100,000+ CAD entities.

use crate::geom::{BBox, Point2};

const MAX_ENTRIES: usize = 16;

#[derive(Debug, Clone)]
struct LeafEntry {
    id: u64,
    bbox: BBox,
}

#[derive(Debug, Clone)]
enum NodeKind {
    Leaf(Vec<LeafEntry>),
    Branch(Vec<RTreeNode>),
}

#[derive(Debug, Clone)]
struct RTreeNode {
    bbox: BBox,
    kind: NodeKind,
}

impl RTreeNode {
    fn new_leaf() -> Self {
        Self {
            bbox: BBox::empty(),
            kind: NodeKind::Leaf(Vec::with_capacity(MAX_ENTRIES + 1)),
        }
    }

    fn recompute_bbox(&mut self) {
        let mut b = BBox::empty();
        match &self.kind {
            NodeKind::Leaf(entries) => {
                for e in entries {
                    b = if b.is_valid() {
                        b.union(&e.bbox)
                    } else {
                        e.bbox
                    };
                }
            }
            NodeKind::Branch(children) => {
                for c in children {
                    if c.bbox.is_valid() {
                        b = if b.is_valid() {
                            b.union(&c.bbox)
                        } else {
                            c.bbox
                        };
                    }
                }
            }
        }
        self.bbox = b;
    }

    fn insert(&mut self, id: u64, bbox: BBox) -> Option<RTreeNode> {
        self.bbox = if self.bbox.is_valid() {
            self.bbox.union(&bbox)
        } else {
            bbox
        };
        match &mut self.kind {
            NodeKind::Leaf(entries) => {
                entries.push(LeafEntry { id, bbox });
                if entries.len() > MAX_ENTRIES {
                    return Some(self.split_leaf());
                }
                None
            }
            NodeKind::Branch(children) => {
                // Choose subtree with minimum area enlargement
                let mut best_idx = 0;
                let mut best_enlarge = f64::INFINITY;
                let mut best_area = f64::INFINITY;
                for (i, ch) in children.iter().enumerate() {
                    let area = ch.bbox.area();
                    let enlarged = ch.bbox.union(&bbox).area() - area;
                    if enlarged < best_enlarge || (enlarged == best_enlarge && area < best_area) {
                        best_enlarge = enlarged;
                        best_area = area;
                        best_idx = i;
                    }
                }
                if let Some(split_child) = children[best_idx].insert(id, bbox) {
                    children.push(split_child);
                    if children.len() > MAX_ENTRIES {
                        return Some(self.split_branch());
                    }
                }
                None
            }
        }
    }

    fn split_leaf(&mut self) -> RTreeNode {
        let entries = match &mut self.kind {
            NodeKind::Leaf(v) => v,
            _ => unreachable!(),
        };
        let split_x = (self.bbox.max_x - self.bbox.min_x) >= (self.bbox.max_y - self.bbox.min_y);
        entries.sort_by(|a, b| {
            let ca = if split_x {
                a.bbox.min_x + a.bbox.max_x
            } else {
                a.bbox.min_y + a.bbox.max_y
            };
            let cb = if split_x {
                b.bbox.min_x + b.bbox.max_x
            } else {
                b.bbox.min_y + b.bbox.max_y
            };
            ca.total_cmp(&cb)
        });
        let mid = entries.len() / 2;
        let right_entries = entries.split_off(mid);
        self.recompute_bbox();
        let mut right = RTreeNode {
            bbox: BBox::empty(),
            kind: NodeKind::Leaf(right_entries),
        };
        right.recompute_bbox();
        right
    }

    fn split_branch(&mut self) -> RTreeNode {
        let children = match &mut self.kind {
            NodeKind::Branch(v) => v,
            _ => unreachable!(),
        };
        let split_x = (self.bbox.max_x - self.bbox.min_x) >= (self.bbox.max_y - self.bbox.min_y);
        children.sort_by(|a, b| {
            let ca = if split_x {
                a.bbox.min_x + a.bbox.max_x
            } else {
                a.bbox.min_y + a.bbox.max_y
            };
            let cb = if split_x {
                b.bbox.min_x + b.bbox.max_x
            } else {
                b.bbox.min_y + b.bbox.max_y
            };
            ca.total_cmp(&cb)
        });
        let mid = children.len() / 2;
        let right_children = children.split_off(mid);
        self.recompute_bbox();
        let mut right = RTreeNode {
            bbox: BBox::empty(),
            kind: NodeKind::Branch(right_children),
        };
        right.recompute_bbox();
        right
    }

    fn remove(&mut self, id: u64, bbox: &BBox) -> bool {
        if !self.bbox.intersects(bbox) {
            return false;
        }
        let removed = match &mut self.kind {
            NodeKind::Leaf(entries) => {
                if let Some(pos) = entries.iter().position(|e| e.id == id) {
                    entries.swap_remove(pos);
                    true
                } else {
                    false
                }
            }
            NodeKind::Branch(children) => {
                let mut found = false;
                for ch in children.iter_mut() {
                    if ch.remove(id, bbox) {
                        found = true;
                        break;
                    }
                }
                if found {
                    children.retain(|c| c.bbox.is_valid());
                }
                found
            }
        };
        if removed {
            self.recompute_bbox();
        }
        removed
    }

    fn query_bbox(&self, query: &BBox, out: &mut Vec<u64>) {
        if !self.bbox.is_valid() || !self.bbox.intersects(query) {
            return;
        }
        match &self.kind {
            NodeKind::Leaf(entries) => {
                for e in entries {
                    if e.bbox.intersects(query) {
                        out.push(e.id);
                    }
                }
            }
            NodeKind::Branch(children) => {
                for ch in children {
                    ch.query_bbox(query, out);
                }
            }
        }
    }

    fn query_radius(&self, p: Point2, radius_sq: f64, out: &mut Vec<u64>) {
        if !self.bbox.is_valid() || self.bbox.dist_sq_to_point(p) > radius_sq {
            return;
        }
        match &self.kind {
            NodeKind::Leaf(entries) => {
                for e in entries {
                    if e.bbox.dist_sq_to_point(p) <= radius_sq {
                        out.push(e.id);
                    }
                }
            }
            NodeKind::Branch(children) => {
                for ch in children {
                    ch.query_radius(p, radius_sq, out);
                }
            }
        }
    }
}

#[derive(Debug, Clone)]
pub struct SpatialIndex {
    root: RTreeNode,
    len: usize,
}

impl Default for SpatialIndex {
    fn default() -> Self {
        Self::new()
    }
}

impl SpatialIndex {
    pub fn new() -> Self {
        Self {
            root: RTreeNode::new_leaf(),
            len: 0,
        }
    }

    pub fn insert(&mut self, id: u64, bbox: BBox) {
        if let Some(split) = self.root.insert(id, bbox) {
            let old_root = std::mem::replace(&mut self.root, RTreeNode::new_leaf());
            let mut new_root = RTreeNode {
                bbox: old_root.bbox.union(&split.bbox),
                kind: NodeKind::Branch(vec![old_root, split]),
            };
            new_root.recompute_bbox();
            self.root = new_root;
        }
        self.len += 1;
    }

    pub fn remove(&mut self, id: u64, bbox: &BBox) -> bool {
        if self.root.remove(id, bbox) {
            self.len = self.len.saturating_sub(1);
            true
        } else {
            false
        }
    }

    pub fn query_bbox(&self, query: BBox) -> Vec<u64> {
        let mut out = Vec::new();
        self.root.query_bbox(&query, &mut out);
        out
    }

    pub fn query_radius(&self, p: Point2, radius: f64) -> Vec<u64> {
        let mut out = Vec::new();
        self.root.query_radius(p, radius * radius, &mut out);
        out
    }

    pub fn clear(&mut self) {
        self.root = RTreeNode::new_leaf();
        self.len = 0;
    }

    pub fn len(&self) -> usize {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }
}
