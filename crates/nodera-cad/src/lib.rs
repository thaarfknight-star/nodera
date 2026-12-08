//! `nodera-cad` — Double-precision (`f64`) 2D CAD geometric kernel for Nodera Drafting Mode.

pub mod commands;
pub mod geom;
pub mod model;
pub mod rtree;
pub mod snap;

pub use commands::parse_coordinate_input;
pub use geom::{arc_from_three_points, BBox, Point2};
pub use model::{
    CadDocument, CadEntity, CadLayer, CadStateSummary, ColorRef, EntityGeom, Linetype, PolyVertex,
    Units,
};
pub use snap::{find_osnap, SnapKind, SnapMask, SnapResult};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rtree_and_osnap_work_at_scale() {
        let mut doc = CadDocument::new();
        for i in 0..2000 {
            let x = (i as f64) * 10.0;
            doc.add_entity(
                EntityGeom::Line {
                    start: Point2::new(x, 0.0),
                    end: Point2::new(x, 10.0),
                },
                None,
            )
            .unwrap();
        }
        assert_eq!(doc.entities.len(), 2000);
        let vis = doc.query_viewport(BBox::from_points(
            Point2::new(95.0, -2.0),
            Point2::new(125.0, 12.0),
        ));
        assert_eq!(vis.len(), 3);

        let snap = find_osnap(
            &doc,
            Point2::new(100.2, 5.1),
            1.0,
            None,
            SnapMask::default(),
        )
        .unwrap();
        assert_eq!(snap.kind, SnapKind::Midpoint);
        assert!((snap.point.x - 100.0).abs() < 1e-6);
        assert!((snap.point.y - 5.0).abs() < 1e-6);
    }

    #[test]
    fn undo_redo_restores_entities_and_spatial_index() {
        let mut doc = CadDocument::new();
        let e = doc
            .add_entity(
                EntityGeom::Circle {
                    center: Point2::new(5.0, 5.0),
                    radius: 3.0,
                },
                None,
            )
            .unwrap();
        assert_eq!(doc.entities.len(), 1);
        assert!(doc.undo());
        assert_eq!(doc.entities.len(), 0);
        assert!(doc.index.is_empty());
        assert!(doc.redo());
        assert_eq!(doc.entities.len(), 1);
        assert!(doc.entities.contains_key(&e.id));
    }

    #[test]
    fn coordinate_parser_supports_all_autocad_modes() {
        let base = Some(Point2::new(10.0, 20.0));
        assert_eq!(
            parse_coordinate_input("3,4", base, 0.0),
            Some(Point2::new(3.0, 4.0))
        );
        assert_eq!(
            parse_coordinate_input("@5,-2", base, 0.0),
            Some(Point2::new(15.0, 18.0))
        );
        let pol = parse_coordinate_input("@10<90", base, 0.0).unwrap();
        assert!((pol.x - 10.0).abs() < 1e-9 && (pol.y - 30.0).abs() < 1e-9);
        let dde = parse_coordinate_input("5", base, 0.0).unwrap();
        assert!((dde.x - 15.0).abs() < 1e-9 && (dde.y - 20.0).abs() < 1e-9);
    }
}
