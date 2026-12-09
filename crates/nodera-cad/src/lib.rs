//! `nodera-cad` — Double-precision (`f64`) 2D CAD geometric kernel for Nodera Drafting Mode.

pub mod blocks;
pub mod commands;
pub mod dxf_io;
pub mod geom;
pub mod model;
pub mod modify;
pub mod rtree;
pub mod snap;

pub use blocks::{builtin_blocks, define_block, insert_block};
pub use commands::parse_coordinate_input;
pub use dxf_io::{export_clean_plan_svg, export_dxf_2013, export_svg, import_dxf_2013};
pub use geom::{arc_from_three_points, BBox, Point2};
pub use model::{
    BlockDef, CadDocument, CadEntity, CadLayer, CadLayout, CadStateSummary, ColorRef, DimKind,
    DimStyle, EntityGeom, HatchPattern, LayoutViewport, Linetype, NodCadFile, PaperSize,
    PolyVertex, TitleBlock, Units,
};
pub use modify::{
    align_entities, array_path, array_polar, array_rectangular, break_entity, chamfer_entities,
    copy_entities, divide_entity, explode_entities, extend_entity, fillet_entities,
    get_entity_grips, join_entities, lengthen_entity, measure_entity, mirror_entities,
    move_entities, move_grip, offset_entity, pedit_entity, pick_candidates, quick_select,
    rotate_entities, scale_entities, stretch_entities, trim_entity, GripKind, GripPoint, PeditOp,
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

    #[test]
    fn modify_transforms_and_undo_work() {
        let mut doc = CadDocument::new();
        let l = doc
            .add_entity(
                EntityGeom::Line {
                    start: Point2::new(0.0, 0.0),
                    end: Point2::new(10.0, 0.0),
                },
                None,
            )
            .unwrap();

        // Move
        move_entities(&mut doc, &[l.id], 5.0, 2.0);
        if let EntityGeom::Line { start, end } = doc.entities[&l.id].geom {
            assert!((start.x - 5.0).abs() < 1e-9 && (end.x - 15.0).abs() < 1e-9);
        } else {
            panic!("expected line");
        }

        // Undo move
        assert!(doc.undo());
        if let EntityGeom::Line { start, .. } = doc.entities[&l.id].geom {
            assert!(start.x.abs() < 1e-9);
        }

        // Copy + Rotate + Scale + Mirror
        let copies = copy_entities(&mut doc, &[l.id], 0.0, 5.0);
        assert_eq!(copies.len(), 1);
        rotate_entities(
            &mut doc,
            &[copies[0].id],
            Point2::new(0.0, 5.0),
            std::f64::consts::FRAC_PI_2,
        );
        scale_entities(&mut doc, &[copies[0].id], Point2::new(0.0, 5.0), 2.0).unwrap();
        let mirrored = mirror_entities(
            &mut doc,
            &[l.id],
            Point2::new(0.0, 0.0),
            Point2::new(0.0, 10.0),
            false,
        );
        assert_eq!(mirrored.len(), 1);
    }

    #[test]
    fn offset_trim_extend_fillet_chamfer_work() {
        let mut doc = CadDocument::new();
        let h = doc
            .add_entity(
                EntityGeom::Line {
                    start: Point2::new(0.0, 0.0),
                    end: Point2::new(10.0, 0.0),
                },
                None,
            )
            .unwrap();
        let v = doc
            .add_entity(
                EntityGeom::Line {
                    start: Point2::new(5.0, -5.0),
                    end: Point2::new(5.0, 5.0),
                },
                None,
            )
            .unwrap();

        // Offset
        let off = offset_entity(&mut doc, h.id, 2.0, Point2::new(5.0, 4.0)).unwrap();
        if let EntityGeom::Line { start, .. } = off.geom {
            assert!((start.y - 2.0).abs() < 1e-6);
        }

        // Trim right half of horizontal line at x=8
        let kept = trim_entity(&mut doc, h.id, Point2::new(8.0, 0.0), &[v.id]).unwrap();
        assert_eq!(kept.len(), 1);
        if let EntityGeom::Line { end, .. } = kept[0].geom {
            assert!((end.x - 5.0).abs() < 1e-6);
        }

        // Fillet two perpendicular lines with radius 1.0
        let a = doc
            .add_entity(
                EntityGeom::Line {
                    start: Point2::new(20.0, 0.0),
                    end: Point2::new(30.0, 0.0),
                },
                None,
            )
            .unwrap();
        let b = doc
            .add_entity(
                EntityGeom::Line {
                    start: Point2::new(30.0, 0.0),
                    end: Point2::new(30.0, 10.0),
                },
                None,
            )
            .unwrap();
        let arc = fillet_entities(&mut doc, a.id, b.id, 1.0).unwrap();
        assert!(arc.is_some());

        // Chamfer two perpendicular lines
        let c1 = doc
            .add_entity(
                EntityGeom::Line {
                    start: Point2::new(40.0, 0.0),
                    end: Point2::new(50.0, 0.0),
                },
                None,
            )
            .unwrap();
        let c2 = doc
            .add_entity(
                EntityGeom::Line {
                    start: Point2::new(50.0, 0.0),
                    end: Point2::new(50.0, 10.0),
                },
                None,
            )
            .unwrap();
        let bevel = chamfer_entities(&mut doc, c1.id, c2.id, 2.0, 2.0).unwrap();
        assert!(bevel.is_some());
    }

    #[test]
    fn grips_and_associative_dimension_update_automatically() {
        let mut doc = CadDocument::new();
        let line = doc
            .add_entity(
                EntityGeom::Line {
                    start: Point2::new(0.0, 0.0),
                    end: Point2::new(10.0, 0.0),
                },
                None,
            )
            .unwrap();
        let dim = doc
            .add_entity(
                EntityGeom::Dimension {
                    dim_kind: DimKind::Linear,
                    p1: Point2::new(0.0, 0.0),
                    p2: Point2::new(10.0, 0.0),
                    line_pt: Point2::new(5.0, 2.0),
                    vertex: None,
                    override_text: None,
                    assoc_entity_ids: vec![line.id],
                },
                Some("Dimensions".into()),
            )
            .unwrap();

        let grips = get_entity_grips(&doc, line.id);
        assert_eq!(grips.len(), 3);

        // Stretch endpoint grip #2 from (10,0) to (18,0)
        move_grip(&mut doc, line.id, 2, Point2::new(18.0, 0.0)).unwrap();

        // Associative dimension must automatically update p2 to (18, 0)!
        if let EntityGeom::Dimension { p2, .. } = &doc.entities[&dim.id].geom {
            assert!((p2.x - 18.0).abs() < 1e-6);
        } else {
            panic!("expected dimension");
        }
    }

    #[test]
    fn arrays_join_explode_divide_measure_pedit_work() {
        let mut doc = CadDocument::new();
        let l1 = doc
            .add_entity(
                EntityGeom::Line {
                    start: Point2::new(0.0, 0.0),
                    end: Point2::new(4.0, 0.0),
                },
                None,
            )
            .unwrap();
        let l2 = doc
            .add_entity(
                EntityGeom::Line {
                    start: Point2::new(4.0, 0.0),
                    end: Point2::new(4.0, 4.0),
                },
                None,
            )
            .unwrap();

        // Join into Polyline, Pedit Close, then Explode into 3 Lines
        let pl = join_entities(&mut doc, &[l1.id, l2.id]).unwrap();
        pedit_entity(&mut doc, pl.id, PeditOp::Close).unwrap();
        let exploded = explode_entities(&mut doc, &[pl.id]);
        assert_eq!(exploded.len(), 3);

        // Divide & Measure
        let div_pts = divide_entity(&mut doc, exploded[0].id, 4).unwrap();
        assert_eq!(div_pts.len(), 3);
        let meas_pts = measure_entity(&mut doc, exploded[0].id, 1.5).unwrap();
        assert_eq!(meas_pts.len(), 2);

        // Rectangular & Polar Arrays
        let rect = array_rectangular(&mut doc, &[exploded[0].id], 2, 3, 5.0, 6.0);
        assert_eq!(rect.len(), 5);
        let polar = array_polar(
            &mut doc,
            &[exploded[0].id],
            Point2::new(0.0, 0.0),
            4,
            std::f64::consts::TAU,
            true,
        );
        assert_eq!(polar.len(), 3);
    }

    #[test]
    fn blocks_hatch_and_dxf_2013_roundtrip_work() {
        let mut doc = CadDocument::new();
        assert!(doc.blocks.len() >= 7);

        // Insert built-in DOOR_90 block & explode it
        let door =
            insert_block(&mut doc, "DOOR_90", Point2::new(2.0, 3.0), 1.0, 0.0, None).unwrap();
        let exploded = explode_entities(&mut doc, &[door.id]);
        assert_eq!(exploded.len(), 2);

        // Add Persian RTL MText and ANSI31 Hatch
        doc.add_entity(
            EntityGeom::MText {
                pos: Point2::new(1.0, 1.0),
                text: "اتاق سرور مرکزی".into(),
                height: 0.4,
                width: 4.0,
                rotation: 0.0,
                rtl: true,
            },
            Some("Text".into()),
        )
        .unwrap();
        doc.add_entity(
            EntityGeom::Hatch {
                boundary: vec![
                    Point2::new(0.0, 0.0),
                    Point2::new(4.0, 0.0),
                    Point2::new(4.0, 3.0),
                    Point2::new(0.0, 3.0),
                ],
                pattern: HatchPattern::Ansi31,
                scale: 1.0,
                angle_deg: 45.0,
            },
            None,
        )
        .unwrap();

        // Export DXF 2013 (AC1027) and re-import into a fresh document
        let dxf = export_dxf_2013(&doc);
        assert!(dxf.contains("AC1027"));
        assert!(dxf.contains("DOOR_90"));
        let mut doc2 = CadDocument::new();
        let imported = import_dxf_2013(&mut doc2, &dxf).unwrap();
        assert!(imported >= 4);

        // Export Paper Space SVG
        let svg = export_svg(&doc, Some("Layout1"));
        assert!(svg.contains("<svg") && svg.contains("Nodera CAD Project"));
    }
}
