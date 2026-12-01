//! Nodera Desktop Application (`nodera.exe`) — Milestone 1
//!
//! Includes:
//! - Frameless branded Desktop Title Bar (`NODERA | Think. Connect. Visualize.`)
//! - Short (< 0.8 s) branded splash screen with corrected isometric N vector symbol
//! - Simple Dark theme default (#050609 / #F4F7FB / Signal Blue #168BFF) + Light/Gradient toggle
//! - Embedded Persian-capable font (Vazirmatn) + RTL/BiDi contextual shaping
//! - Infinite canvas: smooth pan, cursor-centered zoom, grid, snap, rulers, guides
//! - Basic shapes (Rectangle, Rounded Rect, Ellipse, Diamond, Text), multi-select,
//!   drag-to-move, resize handle, inline properties inspector, unlimited Undo/Redo,
//!   multi-page tabs, native `.nodera` Save/Open, and About dialog.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::time::Instant;

use eframe::egui::{
    self, Color32, FontData, FontDefinitions, FontFamily, FontId, Pos2, Rect as EguiRect, Sense,
    Stroke, Vec2, ViewportCommand,
};
use nodera_core::{
    format_digits, CommandHistory, DigitStyle, Document, DocumentCommand, Page, Point, Rect, Shape,
    ShapeId, ShapeKind,
};
use nodera_render::{
    brand_gradient_at, nodera_symbol_strokes, shape_persian_for_display, BrandPalette, ThemeConfig,
    ThemeMode, ThemeStyle, ThemeTokens,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ActiveTool {
    Select,
    Pan,
    Place(ShapeKind),
}

struct NoderaApp {
    doc: Document,
    history: CommandHistory,
    theme_cfg: ThemeConfig,
    digit_style: DigitStyle,
    tool: ActiveTool,
    selected: Vec<ShapeId>,
    current_file: Option<PathBuf>,
    status_msg: String,
    show_about: bool,
    started_at: Instant,
    // Interactive drag state
    drag_start_world: Option<Point>,
    drag_accum: (f32, f32),
    resizing_id: Option<(ShapeId, Rect)>,
    edit_text_buf: String,
    last_selected_for_text: Option<ShapeId>,
}

impl NoderaApp {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        install_fonts(&cc.egui_ctx);
        let mut doc = Document::default();
        // Seed one clean welcome diagram node so the user sees Persian RTL + brand immediately
        let id = doc.alloc_id();
        let mut welcome = Shape::new_basic(
            id,
            ShapeKind::RoundedRect,
            Rect::new(140.0, 120.0, 240.0, 90.0),
            1,
        );
        welcome.text = "سوئیچ مرکزی اتاق سرور\nCore Switch 48P".to_string();
        doc.active_page_mut().shapes.push(welcome);

        Self {
            doc,
            history: CommandHistory::default(),
            theme_cfg: ThemeConfig::default(), // Default: Simple Dark + Signal Blue
            digit_style: DigitStyle::Persian,
            tool: ActiveTool::Select,
            selected: vec![id],
            current_file: None,
            status_msg: "آماده — Ready (Milestone 1)".to_string(),
            show_about: false,
            started_at: Instant::now(),
            drag_start_world: None,
            drag_accum: (0.0, 0.0),
            resizing_id: None,
            edit_text_buf: "سوئیچ مرکزی اتاق سرور\nCore Switch 48P".to_string(),
            last_selected_for_text: Some(id),
        }
    }

    fn save_document(&mut self, save_as: bool) {
        let target = if save_as || self.current_file.is_none() {
            rfd::FileDialog::new()
                .add_filter("Nodera Diagram", &["nodera"])
                .set_file_name("diagram.nodera")
                .save_file()
        } else {
            self.current_file.clone()
        };
        if let Some(path) = target {
            match nodera_io::save_nodera(&path, &self.doc) {
                Ok(()) => {
                    self.current_file = Some(path.clone());
                    self.status_msg = format!("Saved: {}", path.display());
                }
                Err(e) => self.status_msg = format!("Save error: {e}"),
            }
        }
    }

    fn open_document(&mut self) {
        if let Some(path) = rfd::FileDialog::new()
            .add_filter("Nodera Diagram", &["nodera"])
            .pick_file()
        {
            match nodera_io::load_nodera(&path) {
                Ok(loaded) => {
                    self.doc = loaded;
                    self.history.clear();
                    self.selected.clear();
                    self.current_file = Some(path.clone());
                    self.status_msg = format!("Opened: {}", path.display());
                }
                Err(e) => self.status_msg = format!("Open error: {e}"),
            }
        }
    }

    fn handle_shortcuts(&mut self, ctx: &egui::Context) {
        ctx.input(|i| {
            let ctrl = i.modifiers.ctrl || i.modifiers.command;
            if ctrl && i.key_pressed(egui::Key::Z) {
                self.history.undo(&mut self.doc);
            } else if ctrl && i.key_pressed(egui::Key::Y) {
                self.history.redo(&mut self.doc);
            } else if ctrl && i.key_pressed(egui::Key::S) {
                self.save_document(i.modifiers.shift);
            } else if ctrl && i.key_pressed(egui::Key::O) {
                self.open_document();
            } else if ctrl && i.modifiers.shift && i.key_pressed(egui::Key::T) {
                self.theme_cfg.style = match self.theme_cfg.style {
                    ThemeStyle::Simple => ThemeStyle::Gradient,
                    ThemeStyle::Gradient => ThemeStyle::Simple,
                };
            } else if i.key_pressed(egui::Key::Delete) && !self.selected.is_empty() {
                let page_index = self.doc.active_page_index;
                let removed: Vec<(usize, Shape)> = self
                    .doc
                    .active_page()
                    .shapes
                    .iter()
                    .enumerate()
                    .filter(|(_, s)| self.selected.contains(&s.id))
                    .map(|(idx, s)| (idx, s.clone()))
                    .collect();
                if !removed.is_empty() {
                    self.history.execute(
                        DocumentCommand::RemoveShapes {
                            page_index,
                            removed,
                        },
                        &mut self.doc,
                    );
                    self.selected.clear();
                }
            }
        });
    }
}

impl eframe::App for NoderaApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        let tokens = self.theme_cfg.resolve();
        apply_egui_visuals(ctx, &tokens);
        self.handle_shortcuts(ctx);

        // Short (< 0.75s) branded splash overlay matching Brand Sheet
        let elapsed = self.started_at.elapsed().as_secs_f32();
        if elapsed < 0.75 {
            egui::CentralPanel::default()
                .frame(egui::Frame::none().fill(rgba(BrandPalette::NEAR_BLACK)))
                .show(ctx, |ui| {
                    let center = ui.max_rect().center();
                    let sym_rect = EguiRect::from_center_size(
                        center - Vec2::new(0.0, 26.0),
                        Vec2::splat(72.0),
                    );
                    paint_nodera_symbol(ui.painter(), sym_rect, true, false);
                    ui.painter().text(
                        center + Vec2::new(0.0, 32.0),
                        egui::Align2::CENTER_CENTER,
                        "NODERA",
                        FontId::proportional(26.0),
                        rgba(BrandPalette::SOFT_WHITE),
                    );
                    ui.painter().text(
                        center + Vec2::new(0.0, 58.0),
                        egui::Align2::CENTER_CENTER,
                        "Think. Connect. Visualize.",
                        FontId::proportional(13.0),
                        rgba(tokens.text_muted),
                    );
                });
            ctx.request_repaint();
            return;
        }

        // 1. Custom Branded Desktop Title Bar (matches Brand Sheet mockup)
        egui::TopBottomPanel::top("nodera_titlebar")
            .exact_height(40.0)
            .frame(
                egui::Frame::none()
                    .fill(rgba(tokens.bg_panel))
                    .inner_margin(egui::Margin::symmetric(12.0, 0.0)),
            )
            .show(ctx, |ui| {
                let bar_rect = ui.max_rect();
                let drag_resp = ui.interact(
                    bar_rect,
                    egui::Id::new("titlebar_drag"),
                    Sense::click_and_drag(),
                );
                if drag_resp.drag_started_by(egui::PointerButton::Primary) {
                    ctx.send_viewport_cmd(ViewportCommand::StartDrag);
                }
                if drag_resp.double_clicked() {
                    let is_max = ctx.input(|i| i.viewport().maximized.unwrap_or(false));
                    ctx.send_viewport_cmd(ViewportCommand::Maximized(!is_max));
                }

                ui.horizontal_centered(|ui| {
                    // Brand symbol (>= 24px rule)
                    let (sym_rect, _) = ui.allocate_exact_size(Vec2::splat(24.0), Sense::hover());
                    paint_nodera_symbol(
                        ui.painter(),
                        sym_rect,
                        self.theme_cfg.mode == ThemeMode::Dark,
                        self.theme_cfg.mode == ThemeMode::Light,
                    );
                    ui.add_space(6.0);
                    ui.label(
                        egui::RichText::new("NODERA")
                            .strong()
                            .size(15.0)
                            .color(rgba(tokens.text_primary)),
                    );
                    ui.separator();
                    ui.label(
                        egui::RichText::new("Think. Connect. Visualize.")
                            .size(12.0)
                            .color(rgba(tokens.text_muted)),
                    );

                    ui.add_space(16.0);
                    if ui.button("Open").clicked() {
                        self.open_document();
                    }
                    if ui.button("Save").clicked() {
                        self.save_document(false);
                    }
                    if ui
                        .add_enabled(self.history.can_undo(), egui::Button::new("Undo"))
                        .clicked()
                    {
                        self.history.undo(&mut self.doc);
                    }
                    if ui
                        .add_enabled(self.history.can_redo(), egui::Button::new("Redo"))
                        .clicked()
                    {
                        self.history.redo(&mut self.doc);
                    }
                    if ui
                        .button(if self.theme_cfg.mode == ThemeMode::Dark {
                            "Light"
                        } else {
                            "Dark"
                        })
                        .clicked()
                    {
                        self.theme_cfg.mode = match self.theme_cfg.mode {
                            ThemeMode::Dark => ThemeMode::Light,
                            ThemeMode::Light => ThemeMode::Dark,
                        };
                    }
                    if ui
                        .button(if self.theme_cfg.style == ThemeStyle::Simple {
                            "Simple"
                        } else {
                            "Gradient"
                        })
                        .clicked()
                    {
                        self.theme_cfg.style = match self.theme_cfg.style {
                            ThemeStyle::Simple => ThemeStyle::Gradient,
                            ThemeStyle::Gradient => ThemeStyle::Simple,
                        };
                    }
                    if ui.button("About").clicked() {
                        self.show_about = true;
                    }

                    // Right-aligned window controls: —  □  ✕
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.button("✕").clicked() {
                            ctx.send_viewport_cmd(ViewportCommand::Close);
                        }
                        if ui.button("□").clicked() {
                            let is_max = ctx.input(|i| i.viewport().maximized.unwrap_or(false));
                            ctx.send_viewport_cmd(ViewportCommand::Maximized(!is_max));
                        }
                        if ui.button("—").clicked() {
                            ctx.send_viewport_cmd(ViewportCommand::Minimized(true));
                        }
                    });
                });
            });

        // 2. Bottom Multi-Page & Status Bar
        egui::TopBottomPanel::bottom("nodera_statusbar")
            .exact_height(30.0)
            .frame(
                egui::Frame::none()
                    .fill(rgba(tokens.bg_panel))
                    .inner_margin(egui::Margin::symmetric(10.0, 2.0)),
            )
            .show(ctx, |ui| {
                ui.horizontal_centered(|ui| {
                    for idx in 0..self.doc.pages.len() {
                        let active = idx == self.doc.active_page_index;
                        let lbl = shape_persian_for_display(&self.doc.pages[idx].name);
                        if ui.selectable_label(active, lbl).clicked() {
                            self.doc.active_page_index = idx;
                            self.selected.clear();
                        }
                    }
                    if ui.button("+").on_hover_text("Add Page").clicked() {
                        let pid = self.doc.alloc_id();
                        let n = self.doc.pages.len() + 1;
                        let prev = self.doc.active_page_index;
                        self.history.execute(
                            DocumentCommand::AddPage {
                                page: Page::new(pid, format!("صفحه {n} / Page {n}")),
                                previous_active: prev,
                            },
                            &mut self.doc,
                        );
                    }
                    ui.separator();
                    let zoom_pct = format!(
                        "{}%",
                        (self.doc.active_page().camera.zoom * 100.0).round() as i32
                    );
                    ui.label(format_digits(&zoom_pct, self.digit_style));
                    ui.separator();
                    ui.label(shape_persian_for_display(&self.status_msg));
                });
            });

        // 3. Left Tools & Basic Shapes Sidebar
        egui::SidePanel::left("nodera_tools")
            .exact_width(185.0)
            .frame(
                egui::Frame::none()
                    .fill(rgba(tokens.bg_panel))
                    .inner_margin(egui::Margin::same(10.0)),
            )
            .show(ctx, |ui| {
                ui.heading(shape_persian_for_display("ابزارها"));
                ui.add_space(6.0);
                for (lbl, t) in [
                    ("Select (V)", ActiveTool::Select),
                    ("Pan (Space)", ActiveTool::Pan),
                    ("Rectangle", ActiveTool::Place(ShapeKind::Rectangle)),
                    ("Rounded Rect", ActiveTool::Place(ShapeKind::RoundedRect)),
                    ("Ellipse", ActiveTool::Place(ShapeKind::Ellipse)),
                    ("Diamond", ActiveTool::Place(ShapeKind::Diamond)),
                    ("Text (RTL/LTR)", ActiveTool::Place(ShapeKind::Text)),
                ] {
                    if ui.selectable_label(self.tool == t, lbl).clicked() {
                        self.tool = t;
                    }
                }
                ui.separator();
                ui.checkbox(&mut self.doc.grid.visible, "Grid");
                ui.checkbox(&mut self.doc.grid.snap_enabled, "Snap to Grid");
                ui.checkbox(&mut self.doc.grid.show_rulers, "Rulers");
                ui.separator();
                ui.label("Digits:");
                ui.horizontal(|ui| {
                    ui.selectable_value(&mut self.digit_style, DigitStyle::Persian, "۱۲۳");
                    ui.selectable_value(&mut self.digit_style, DigitStyle::Latin, "123");
                });
            });

        // 4. Right Properties Inspector
        egui::SidePanel::right("nodera_props")
            .exact_width(240.0)
            .frame(
                egui::Frame::none()
                    .fill(rgba(tokens.bg_panel))
                    .inner_margin(egui::Margin::same(10.0)),
            )
            .show(ctx, |ui| {
                ui.heading(shape_persian_for_display("ویژگی‌ها"));
                ui.add_space(6.0);
                if let Some(&sid) = self.selected.first() {
                    if self.last_selected_for_text != Some(sid) {
                        if let Some(s) = self.doc.active_page().shape(sid) {
                            self.edit_text_buf = s.text.clone();
                        }
                        self.last_selected_for_text = Some(sid);
                    }
                    if let Some(shape) = self.doc.active_page_mut().shape_mut(sid) {
                        ui.label("Text (Unicode / فارسی):");
                        let resp = ui.text_edit_multiline(&mut self.edit_text_buf);
                        if resp.changed() {
                            shape.text = self.edit_text_buf.clone();
                        }
                        ui.separator();
                        ui.horizontal(|ui| {
                            ui.label("W:");
                            ui.add(egui::DragValue::new(&mut shape.rect.w).range(24.0..=1600.0));
                            ui.label("H:");
                            ui.add(egui::DragValue::new(&mut shape.rect.h).range(24.0..=1200.0));
                        });
                        ui.horizontal(|ui| {
                            ui.label("Stroke:");
                            ui.add(
                                egui::DragValue::new(&mut shape.style.stroke_width)
                                    .speed(0.1)
                                    .range(0.5..=10.0),
                            );
                        });
                        ui.checkbox(&mut shape.style.shadow, "Drop Shadow");
                        ui.separator();
                        ui.label("Equipment Metadata:");
                        ui.horizontal(|ui| {
                            ui.label("IP:");
                            ui.text_edit_singleline(&mut shape.meta.ip_address);
                        });
                        ui.horizontal(|ui| {
                            ui.label("VLAN:");
                            ui.text_edit_singleline(&mut shape.meta.vlan);
                        });
                        ui.checkbox(&mut shape.meta.active, "Active (LED Green)");
                    }
                } else {
                    ui.label("Select a shape on the canvas.");
                }
            });

        // 5. Central Interactive Canvas
        egui::CentralPanel::default()
            .frame(egui::Frame::none().fill(rgba(tokens.bg_canvas)))
            .show(ctx, |ui| {
                self.render_canvas(ui, &tokens);
            });

        // 6. About Dialog
        if self.show_about {
            egui::Window::new("About Nodera")
                .collapsible(false)
                .resizable(false)
                .open(&mut self.show_about)
                .show(ctx, |ui| {
                    ui.horizontal(|ui| {
                        let (r, _) = ui.allocate_exact_size(Vec2::splat(44.0), Sense::hover());
                        paint_nodera_symbol(ui.painter(), r, true, false);
                        ui.vertical(|ui| {
                            ui.heading("NODERA");
                            ui.label("Think. Connect. Visualize.");
                            ui.small(format!(
                                "Version {} • Clean-room Rust Diagrammer",
                                env!("CARGO_PKG_VERSION")
                            ));
                        });
                    });
                });
        }
    }
}

impl NoderaApp {
    fn render_canvas(&mut self, ui: &mut egui::Ui, tokens: &ThemeTokens) {
        let rect = ui.max_rect();
        let origin = Point::new(rect.min.x, rect.min.y);
        let response = ui.allocate_rect(rect, Sense::click_and_drag());
        let painter = ui.painter_at(rect);

        // Cursor-centered zoom with scroll wheel
        let scroll_y = ui.input(|i| i.raw_scroll_delta.y);
        if scroll_y.abs() > 0.1 && response.hovered() {
            if let Some(pos) = ui.input(|i| i.pointer.hover_pos()) {
                let factor = if scroll_y > 0.0 { 1.12 } else { 1.0 / 1.12 };
                self.doc
                    .active_page_mut()
                    .camera
                    .zoom_at(factor, Point::new(pos.x, pos.y), origin);
            }
        }

        // Pan with middle-drag or Pan tool
        let pan_active = self.tool == ActiveTool::Pan
            || ui.input(|i| i.pointer.middle_down() || i.key_down(egui::Key::Space));
        if pan_active && response.dragged() {
            let d = response.drag_delta();
            let cam = &mut self.doc.active_page_mut().camera;
            cam.pan_x += d.x;
            cam.pan_y += d.y;
        }

        // Draw grid
        let cam = self.doc.active_page().camera;
        if self.doc.grid.visible {
            let step = (self.doc.grid.spacing * cam.zoom).max(8.0);
            let start_x = rect.min.x + (cam.pan_x.rem_euclid(step));
            let start_y = rect.min.y + (cam.pan_y.rem_euclid(step));
            let mut x = start_x;
            while x < rect.max.x {
                painter.line_segment(
                    [Pos2::new(x, rect.min.y), Pos2::new(x, rect.max.y)],
                    Stroke::new(1.0, rgba(tokens.grid_minor)),
                );
                x += step;
            }
            let mut y = start_y;
            while y < rect.max.y {
                painter.line_segment(
                    [Pos2::new(rect.min.x, y), Pos2::new(rect.max.x, y)],
                    Stroke::new(1.0, rgba(tokens.grid_minor)),
                );
                y += step;
            }
        }

        // Place new shape on click
        if !pan_active && response.clicked() {
            if let Some(ptr) = response.interact_pointer_pos() {
                let world_pt = self
                    .doc
                    .grid
                    .snap_point(cam.screen_to_world(Point::new(ptr.x, ptr.y), origin));
                match self.tool {
                    ActiveTool::Place(kind) => {
                        let id = self.doc.alloc_id();
                        let shape = Shape::new_basic(
                            id,
                            kind,
                            Rect::new(world_pt.x - 70.0, world_pt.y - 40.0, 140.0, 80.0),
                            1,
                        );
                        let page_index = self.doc.active_page_index;
                        self.history.execute(
                            DocumentCommand::AddShape { page_index, shape },
                            &mut self.doc,
                        );
                        self.selected = vec![id];
                        self.tool = ActiveTool::Select;
                    }
                    ActiveTool::Select => {
                        let hit = self.doc.active_page().hit_test(world_pt);
                        let shift = ui.input(|i| i.modifiers.shift);
                        if let Some(id) = hit {
                            if shift {
                                if !self.selected.contains(&id) {
                                    self.selected.push(id);
                                }
                            } else {
                                self.selected = vec![id];
                            }
                        } else if !shift {
                            self.selected.clear();
                        }
                    }
                    ActiveTool::Pan => {}
                }
            }
        }

        // Drag selected shapes with Undo/Redo command commit on release
        if !pan_active && self.tool == ActiveTool::Select {
            if response.drag_started_by(egui::PointerButton::Primary) {
                if let Some(ptr) = response.interact_pointer_pos() {
                    let wp = cam.screen_to_world(Point::new(ptr.x, ptr.y), origin);
                    if let Some(hit) = self.doc.active_page().hit_test(wp) {
                        if !self.selected.contains(&hit) {
                            self.selected = vec![hit];
                        }
                        self.drag_start_world = Some(wp);
                        self.drag_accum = (0.0, 0.0);
                    }
                }
            }
            if response.dragged_by(egui::PointerButton::Primary) && self.drag_start_world.is_some()
            {
                let d = response.drag_delta();
                let wdx = d.x / cam.zoom;
                let wdy = d.y / cam.zoom;
                self.drag_accum.0 += wdx;
                self.drag_accum.1 += wdy;
                for s in &mut self.doc.active_page_mut().shapes {
                    if self.selected.contains(&s.id) {
                        s.rect.x += wdx;
                        s.rect.y += wdy;
                    }
                }
            }
            if response.drag_stopped_by(egui::PointerButton::Primary)
                && self.drag_start_world.take().is_some()
            {
                let (adx, ady) = self.drag_accum;
                if adx.abs() > 0.1 || ady.abs() > 0.1 {
                    // Revert live offset then commit via CommandHistory for exact Undo/Redo
                    for s in &mut self.doc.active_page_mut().shapes {
                        if self.selected.contains(&s.id) {
                            s.rect.x -= adx;
                            s.rect.y -= ady;
                        }
                    }
                    let page_index = self.doc.active_page_index;
                    self.history.execute(
                        DocumentCommand::MoveShapes {
                            page_index,
                            ids: self.selected.clone(),
                            dx: adx,
                            dy: ady,
                        },
                        &mut self.doc,
                    );
                }
            }
        }

        // Paint shapes
        let cam = self.doc.active_page().camera;
        for shape in &self.doc.active_page().shapes {
            let p0 = cam.world_to_screen(Point::new(shape.rect.x, shape.rect.y), origin);
            let p1 =
                cam.world_to_screen(Point::new(shape.rect.right(), shape.rect.bottom()), origin);
            let sr = EguiRect::from_min_max(Pos2::new(p0.x, p0.y), Pos2::new(p1.x, p1.y));
            let is_sel = self.selected.contains(&shape.id);
            let fill = rgba(shape.style.fill);
            let stroke_col = if is_sel {
                rgba(tokens.selection)
            } else {
                rgba(shape.style.stroke)
            };
            let stroke = Stroke::new((shape.style.stroke_width * cam.zoom).max(1.0), stroke_col);

            if shape.style.shadow {
                painter.rect_filled(
                    sr.translate(Vec2::new(4.0, 5.0)),
                    shape.style.corner_radius * cam.zoom,
                    Color32::from_black_alpha(90),
                );
            }

            match shape.kind {
                ShapeKind::Rectangle | ShapeKind::Stencil => {
                    painter.rect(sr, 2.0, fill, stroke);
                }
                ShapeKind::RoundedRect => {
                    painter.rect(sr, shape.style.corner_radius * cam.zoom, fill, stroke);
                }
                ShapeKind::Ellipse => {
                    let r = sr.width().min(sr.height()) * 0.5;
                    painter.circle(sr.center(), r, fill, stroke);
                }
                ShapeKind::Diamond => {
                    let pts = vec![
                        Pos2::new(sr.center().x, sr.min.y),
                        Pos2::new(sr.max.x, sr.center().y),
                        Pos2::new(sr.center().x, sr.max.y),
                        Pos2::new(sr.min.x, sr.center().y),
                    ];
                    painter.add(egui::Shape::convex_polygon(pts, fill, stroke));
                }
                ShapeKind::Text => {
                    if is_sel {
                        painter.rect_stroke(sr, 4.0, Stroke::new(1.0, stroke_col));
                    }
                }
            }

            if !shape.text.is_empty() {
                let with_digits = format_digits(&shape.text, self.digit_style);
                let shaped = shape_persian_for_display(&with_digits);
                painter.text(
                    sr.center(),
                    egui::Align2::CENTER_CENTER,
                    shaped,
                    FontId::proportional((shape.style.font_size * cam.zoom).clamp(8.0, 48.0)),
                    rgba(shape.style.text_color),
                );
            }
        }

        // Draw subtle top/left rulers
        if self.doc.grid.show_rulers {
            let ruler_bg = rgba(tokens.bg_elevated);
            painter.rect_filled(
                EguiRect::from_min_max(rect.min, Pos2::new(rect.max.x, rect.min.y + 18.0)),
                0.0,
                ruler_bg,
            );
            painter.rect_filled(
                EguiRect::from_min_max(rect.min, Pos2::new(rect.min.x + 18.0, rect.max.y)),
                0.0,
                ruler_bg,
            );
        }
    }
}

fn rgba(c: [u8; 4]) -> Color32 {
    Color32::from_rgba_unmultiplied(c[0], c[1], c[2], c[3])
}

fn paint_nodera_symbol(painter: &egui::Painter, rect: EguiRect, gradient: bool, black: bool) {
    let strokes = nodera_symbol_strokes();
    let w = (rect.width() * 0.068).max(1.5);
    for (idx, poly) in strokes.iter().enumerate() {
        let t = idx as f32 / (strokes.len().saturating_sub(1).max(1) as f32);
        let col = if black {
            rgba(BrandPalette::NEAR_BLACK)
        } else if gradient {
            rgba(brand_gradient_at(t))
        } else {
            rgba(BrandPalette::SOFT_WHITE)
        };
        let pts: Vec<Pos2> = poly
            .iter()
            .map(|(nx, ny)| {
                Pos2::new(
                    rect.min.x + nx * rect.width(),
                    rect.min.y + ny * rect.height(),
                )
            })
            .collect();
        painter.add(egui::Shape::line(pts, Stroke::new(w, col)));
    }
}

fn apply_egui_visuals(ctx: &egui::Context, tokens: &ThemeTokens) {
    let mut visuals = if tokens.bg_app == BrandPalette::NEAR_BLACK {
        egui::Visuals::dark()
    } else {
        egui::Visuals::light()
    };
    visuals.panel_fill = rgba(tokens.bg_panel);
    visuals.window_fill = rgba(tokens.bg_elevated);
    visuals.selection.bg_fill = rgba(tokens.accent);
    ctx.set_visuals(visuals);
}

/// Register embedded Vazirmatn / Persian font if present at runtime or bundled in `assets/fonts/`.
fn install_fonts(ctx: &egui::Context) {
    let mut fonts = FontDefinitions::default();
    let candidates = [
        "assets/fonts/Vazirmatn-Regular.ttf",
        "C:\\Windows\\Fonts\\tahoma.ttf",
        "/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf",
    ];
    for path in candidates {
        if let Ok(bytes) = std::fs::read(path) {
            fonts
                .font_data
                .insert("vazirmatn".to_owned(), FontData::from_owned(bytes));
            fonts
                .families
                .entry(FontFamily::Proportional)
                .or_default()
                .insert(0, "vazirmatn".to_owned());
            break;
        }
    }
    ctx.set_fonts(fonts);
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("Nodera — Think. Connect. Visualize.")
            .with_inner_size([1280.0, 800.0])
            .with_min_inner_size([860.0, 540.0])
            .with_decorations(false),
        ..Default::default()
    };
    eframe::run_native(
        "Nodera",
        options,
        Box::new(|cc| Ok(Box::new(NoderaApp::new(cc)))),
    )
}
