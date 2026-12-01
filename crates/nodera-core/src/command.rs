//! Unlimited Undo/Redo stack implemented via the Command pattern.
//! Large variants are boxed to satisfy `clippy::large_enum_variant` and keep
//! undo stack memory footprint minimal.

use crate::geometry::Rect;
use crate::model::{Connector, ConnectorId, Document, Page, Shape, ShapeId, ShapeStyle};

#[derive(Debug, Clone)]
pub enum DocumentCommand {
    AddShape {
        page_index: usize,
        shape: Box<Shape>,
    },
    RemoveShapes {
        page_index: usize,
        removed: Vec<(usize, Shape)>,
    },
    MoveShapes {
        page_index: usize,
        ids: Vec<ShapeId>,
        dx: f32,
        dy: f32,
    },
    ResizeShape {
        page_index: usize,
        id: ShapeId,
        old_rect: Rect,
        new_rect: Rect,
    },
    UpdateText {
        page_index: usize,
        id: ShapeId,
        old_text: String,
        new_text: String,
    },
    UpdateStyle {
        page_index: usize,
        id: ShapeId,
        old_style: Box<ShapeStyle>,
        new_style: Box<ShapeStyle>,
    },
    AddConnector {
        page_index: usize,
        connector: Box<Connector>,
    },
    RemoveConnector {
        page_index: usize,
        connector: Box<Connector>,
    },
    AddPage {
        page: Box<Page>,
        previous_active: usize,
    },
}

impl DocumentCommand {
    pub fn apply(&self, doc: &mut Document) {
        match self {
            Self::AddShape { page_index, shape } => {
                if let Some(p) = doc.pages.get_mut(*page_index) {
                    p.shapes.push((**shape).clone());
                }
            }
            Self::RemoveShapes {
                page_index,
                removed,
            } => {
                if let Some(p) = doc.pages.get_mut(*page_index) {
                    let ids: Vec<ShapeId> = removed.iter().map(|(_, s)| s.id).collect();
                    p.shapes.retain(|s| !ids.contains(&s.id));
                }
            }
            Self::MoveShapes {
                page_index,
                ids,
                dx,
                dy,
            } => {
                if let Some(p) = doc.pages.get_mut(*page_index) {
                    for s in &mut p.shapes {
                        if ids.contains(&s.id) {
                            s.rect.x += *dx;
                            s.rect.y += *dy;
                        }
                    }
                }
            }
            Self::ResizeShape {
                page_index,
                id,
                new_rect,
                ..
            } => {
                if let Some(s) = doc
                    .pages
                    .get_mut(*page_index)
                    .and_then(|p| p.shape_mut(*id))
                {
                    s.rect = *new_rect;
                }
            }
            Self::UpdateText {
                page_index,
                id,
                new_text,
                ..
            } => {
                if let Some(s) = doc
                    .pages
                    .get_mut(*page_index)
                    .and_then(|p| p.shape_mut(*id))
                {
                    s.text = new_text.clone();
                }
            }
            Self::UpdateStyle {
                page_index,
                id,
                new_style,
                ..
            } => {
                if let Some(s) = doc
                    .pages
                    .get_mut(*page_index)
                    .and_then(|p| p.shape_mut(*id))
                {
                    s.style = (**new_style).clone();
                }
            }
            Self::AddConnector {
                page_index,
                connector,
            } => {
                if let Some(p) = doc.pages.get_mut(*page_index) {
                    p.connectors.push((**connector).clone());
                }
            }
            Self::RemoveConnector {
                page_index,
                connector,
            } => {
                let cid: ConnectorId = connector.id;
                if let Some(p) = doc.pages.get_mut(*page_index) {
                    p.connectors.retain(|c| c.id != cid);
                }
            }
            Self::AddPage { page, .. } => {
                doc.pages.push((**page).clone());
                doc.active_page_index = doc.pages.len() - 1;
            }
        }
    }

    pub fn undo(&self, doc: &mut Document) {
        match self {
            Self::AddShape { page_index, shape } => {
                if let Some(p) = doc.pages.get_mut(*page_index) {
                    p.shapes.retain(|s| s.id != shape.id);
                }
            }
            Self::RemoveShapes {
                page_index,
                removed,
            } => {
                if let Some(p) = doc.pages.get_mut(*page_index) {
                    for (idx, shape) in removed {
                        let pos = (*idx).min(p.shapes.len());
                        p.shapes.insert(pos, shape.clone());
                    }
                }
            }
            Self::MoveShapes {
                page_index,
                ids,
                dx,
                dy,
            } => {
                if let Some(p) = doc.pages.get_mut(*page_index) {
                    for s in &mut p.shapes {
                        if ids.contains(&s.id) {
                            s.rect.x -= *dx;
                            s.rect.y -= *dy;
                        }
                    }
                }
            }
            Self::ResizeShape {
                page_index,
                id,
                old_rect,
                ..
            } => {
                if let Some(s) = doc
                    .pages
                    .get_mut(*page_index)
                    .and_then(|p| p.shape_mut(*id))
                {
                    s.rect = *old_rect;
                }
            }
            Self::UpdateText {
                page_index,
                id,
                old_text,
                ..
            } => {
                if let Some(s) = doc
                    .pages
                    .get_mut(*page_index)
                    .and_then(|p| p.shape_mut(*id))
                {
                    s.text = old_text.clone();
                }
            }
            Self::UpdateStyle {
                page_index,
                id,
                old_style,
                ..
            } => {
                if let Some(s) = doc
                    .pages
                    .get_mut(*page_index)
                    .and_then(|p| p.shape_mut(*id))
                {
                    s.style = (**old_style).clone();
                }
            }
            Self::AddConnector {
                page_index,
                connector,
            } => {
                if let Some(p) = doc.pages.get_mut(*page_index) {
                    p.connectors.retain(|c| c.id != connector.id);
                }
            }
            Self::RemoveConnector {
                page_index,
                connector,
            } => {
                if let Some(p) = doc.pages.get_mut(*page_index) {
                    p.connectors.push((**connector).clone());
                }
            }
            Self::AddPage {
                page,
                previous_active,
            } => {
                doc.pages.retain(|p| p.id != page.id);
                doc.active_page_index = (*previous_active).min(doc.pages.len().saturating_sub(1));
            }
        }
    }
}

#[derive(Debug, Default)]
pub struct CommandHistory {
    undo_stack: Vec<DocumentCommand>,
    redo_stack: Vec<DocumentCommand>,
}

impl CommandHistory {
    pub fn execute(&mut self, cmd: DocumentCommand, doc: &mut Document) {
        cmd.apply(doc);
        self.undo_stack.push(cmd);
        self.redo_stack.clear();
    }

    pub fn undo(&mut self, doc: &mut Document) -> bool {
        if let Some(cmd) = self.undo_stack.pop() {
            cmd.undo(doc);
            self.redo_stack.push(cmd);
            true
        } else {
            false
        }
    }

    pub fn redo(&mut self, doc: &mut Document) -> bool {
        if let Some(cmd) = self.redo_stack.pop() {
            cmd.apply(doc);
            self.undo_stack.push(cmd);
            true
        } else {
            false
        }
    }

    pub fn can_undo(&self) -> bool {
        !self.undo_stack.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo_stack.is_empty()
    }

    pub fn clear(&mut self) {
        self.undo_stack.clear();
        self.redo_stack.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::ShapeKind;

    #[test]
    fn unlimited_undo_redo_round_trip() {
        let mut doc = Document::default();
        let mut hist = CommandHistory::default();
        let id = doc.alloc_id();
        let shape = Shape::new_basic(
            id,
            ShapeKind::Rectangle,
            Rect::new(40.0, 40.0, 140.0, 80.0),
            1,
        );

        hist.execute(
            DocumentCommand::AddShape {
                page_index: 0,
                shape: Box::new(shape),
            },
            &mut doc,
        );
        assert_eq!(doc.active_page().shapes.len(), 1);

        hist.execute(
            DocumentCommand::MoveShapes {
                page_index: 0,
                ids: vec![id],
                dx: 60.0,
                dy: 20.0,
            },
            &mut doc,
        );
        assert_eq!(doc.active_page().shapes[0].rect.x, 100.0);

        assert!(hist.undo(&mut doc));
        assert_eq!(doc.active_page().shapes[0].rect.x, 40.0);
        assert!(hist.undo(&mut doc));
        assert!(doc.active_page().shapes.is_empty());
        assert!(hist.redo(&mut doc));
        assert_eq!(doc.active_page().shapes.len(), 1);
    }
}
