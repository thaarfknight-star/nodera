//! Nodera Desktop Application (`nodera.exe`) — Milestone 1 + Milestone 2
//!
//! Includes:
//! - Frameless branded Desktop Title Bar (`NODERA | Think. Connect. Visualize.`)
//! - Short (< 0.75 s) branded splash screen with corrected isometric N vector symbol
//! - Simple Dark theme default (#050609 / #F4F7FB / Signal Blue #168BFF) + Light/Gradient toggle
//! - Embedded Persian-capable font (Vazirmatn) + RTL/BiDi contextual shaping
//! - Infinite canvas: smooth pan, cursor-centered zoom, grid, snap, rulers
//! - Searchable Stencil Library (19" Racks, Switches with real numbered ports, Routers,
//!   Firewalls, Patch Panels, UPS, CCTV Bullet/Dome/PTZ/Fisheye/NVR with vector FOV cones)
//! - Level-of-Detail (LOD) vector stencil rendering, automatic 19" rack U-slot snapping
//!   + Free-U / Watts calculation, and Smart Connectors (Straight / Orthogonal / Curved)
//!   that auto-reroute when connected shapes move.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::time::Instant;

use eframe::egui::{
    self, Color32, FontData, FontDefinitions, FontFamily, FontId, Pos2, Rect as EguiRect, Sense,
    Stroke, Vec2, ViewportCommand,
};
use nodera_core::{
    find_stencil, format_connector_label, format_digits, media_style, route_connector,
    search_stencils, snap_unit_to_rack, summarize_rack, CommandHistory, Connector,
    ConnectorEndpoint, ConnectorKind, DigitStyle, Document, DocumentCommand, FovConfig, LinkMedia,
    Page, Point, Rect, Shape, ShapeId, ShapeKind, StencilCategory, VectorPrimitive,
};
use nodera_render::{
    brand_gradient_at, nodera_symbol_strokes, shape_persian_for_display, BrandPalette, ThemeConfig,
    ThemeMode, ThemeStyle, ThemeTokens,
};

#[derive(Debug, Clone, PartialEq, Eq)]
enum ActiveTool {
    Select,
    Pan,
    PlaceBasic(ShapeKind),
    PlaceStencil(String),
    Connect(ConnectorKind, LinkMedia),
}

struct NoderaApp {
    doc: Document,
    history: CommandHistory,
    theme_cfg: ThemeConfig,
    digit_style: DigitStyle,
    tool: ActiveTool,
    selected: Vec<ShapeId>,
    pending_connect_from: Option<ConnectorEndpoint>,
    stencil_search: String,
    stencil_category: Option<StencilCategory>,
    current_file: Option<PathBuf>,
    status_msg: String,
    show_about: bool,
    started_at: Instant,
    // Interactive drag state
    drag_start_world: Option<Point>,
    drag_accum: (f32, f32),
    edit_text_buf: String,
    last_selected_for_text: Option<ShapeId>,
}

impl NoderaApp {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        install_fonts(&cc.egui_ctx);
        let mut doc = Document::default();

        // Seed a clean mini network+CCTV example (Switch + Bullet Camera + Smart Orthogonal Link)
        let sw_id = doc.alloc_id();
        let mut sw = Shape::new_basic(
            sw_id,
            ShapeKind::Stencil,
            Rect::new(100.0, 140.0, 220.0, 44.0),
            1,
        );
        sw.stencil_id = Some("switch_24p_poe".into());
        sw.text = "سوئیچ ۲۴ پورت PoE".into();
        sw.meta.rack_u_height = Some(1);
        sw.meta.power_watts = Some(180);
        sw.meta.ip_address = "192.168.10.2".into();

        let cam_id = doc.alloc_id();
        let mut cam = Shape::new_basic(
            cam_id,
            ShapeKind::Stencil,
            Rect::new(450.0, 136.0, 72.0, 44.0),
            1,
        );
        cam.stencil_id = Some("cam_bullet".into());
        cam.text = "دوربین ورودی ۱".into();
        cam.meta.power_watts = Some(12);
        cam.meta.ip_address = "192.168.10.21".into();
        cam.fov = Some(FovConfig::default());

        let conn_id = doc.alloc_id();
        let (utp_col, _) = media_style(LinkMedia::Utp);
        let conn = Connector {
            id: conn_id,
            kind: ConnectorKind::Orthogonal,
            media: LinkMedia::Utp,
            from: ConnectorEndpoint {
                shape_id: sw_id,
                port_id: "P1".into(),
            },
            to: ConnectorEndpoint {
                shape_id: cam_id,
                port_id: "eth_poe".into(),
            },
            label: String::new(),
            speed_label: "1G PoE".into(),
            vlan: "20".into(),
            length_meters: Some(18.0),
            color: utp_col,
            width: 2.0,
        };

        let page = doc.active_page_mut();
        page.shapes.push(sw);
        page.shapes.push(cam);
        page.connectors.push(conn);

        Self {
            doc,
            history: CommandHistory::default(),
            theme_cfg: ThemeConfig::default(), // Default: Simple Dark + Signal Blue
            digit_style: DigitStyle::Persian,
            tool: ActiveTool::Select,
            selected: vec![cam_id],
            pending_connect_from: None,
            stencil_search: String::new(),
            stencil_category: None,
            current_file: None,
            status_msg: "آماده — Ready (Milestone 2)".to_string(),
            show_about: false,
            started_at: Instant::now(),
            drag_start_world: None,
            drag_accum: (0.0, 0.0),
            edit_text_buf: "دوربین ورودی ۱".to_string(),
            last_selected_for_text: Some(cam_id),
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
            } else if i.key_pressed(egui::Key::Escape) {
                self.tool = ActiveTool::Select;
                self.pending_connect_from = None;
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

        // Short (< 0.75s) branded splash overlay
        if self.started_at.elapsed().as_secs_f32() < 0.75 {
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

        // 1. Custom Branded Desktop Title Bar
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

                    ui.add_space(14.0);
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
                                page: Box::new(Page::new(pid, format!("صفحه {n} / Page {n}"))),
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

        // 3. Left Tools & Searchable Stencil Library Sidebar
        egui::SidePanel::left("nodera_tools")
            .exact_width(225.0)
            .frame(
                egui::Frame::none()
                    .fill(rgba(tokens.bg_panel))
                    .inner_margin(egui::Margin::same(10.0)),
            )
            .show(ctx, |ui| {
                egui::ScrollArea::vertical().show(ui, |ui| {
                    ui.heading(shape_persian_for_display("ابزارها و کانکتورها"));
                    ui.horizontal_wrapped(|ui| {
                        if ui
                            .selectable_label(self.tool == ActiveTool::Select, "Select")
                            .clicked()
                        {
                            self.tool = ActiveTool::Select;
                            self.pending_connect_from = None;
                        }
                        if ui
                            .selectable_label(self.tool == ActiveTool::Pan, "Pan")
                            .clicked()
                        {
                            self.tool = ActiveTool::Pan;
                        }
                        let is_conn = matches!(self.tool, ActiveTool::Connect(_, _));
                        if ui.selectable_label(is_conn, "Connect UTP").clicked() {
                            self.tool =
                                ActiveTool::Connect(ConnectorKind::Orthogonal, LinkMedia::Utp);
                            self.pending_connect_from = None;
                            self.status_msg = "Click source shape, then target shape".into();
                        }
                        if ui
                            .selectable_label(
                                self.tool
                                    == ActiveTool::Connect(ConnectorKind::Curved, LinkMedia::Fiber),
                                "Fiber",
                            )
                            .clicked()
                        {
                            self.tool =
                                ActiveTool::Connect(ConnectorKind::Curved, LinkMedia::Fiber);
                            self.pending_connect_from = None;
                        }
                    });

                    ui.separator();
                    ui.heading(shape_persian_for_display("کتابخانه تجهیزات"));
                    ui.add(
                        egui::TextEdit::singleline(&mut self.stencil_search)
                            .hint_text("Search (سوئیچ / Rack / Camera)"),
                    );
                    ui.horizontal_wrapped(|ui| {
                        ui.selectable_value(&mut self.stencil_category, None, "All");
                        ui.selectable_value(
                            &mut self.stencil_category,
                            Some(StencilCategory::RackInfrastructure),
                            "Rack",
                        );
                        ui.selectable_value(
                            &mut self.stencil_category,
                            Some(StencilCategory::ActiveNetwork),
                            "Net",
                        );
                        ui.selectable_value(
                            &mut self.stencil_category,
                            Some(StencilCategory::CctvSecurity),
                            "CCTV",
                        );
                    });

                    ui.add_space(4.0);
                    for st in search_stencils(&self.stencil_search, self.stencil_category) {
                        let active = self.tool == ActiveTool::PlaceStencil(st.id.clone());
                        let label = format!(
                            "{} ({})",
                            st.name_en,
                            shape_persian_for_display(&st.name_fa)
                        );
                        if ui.selectable_label(active, label).clicked() {
                            self.tool = ActiveTool::PlaceStencil(st.id.clone());
                        }
                    }

                    ui.separator();
                    ui.label("Basic Shapes:");
                    ui.horizontal_wrapped(|ui| {
                        for (lbl, k) in [
                            ("Rect", ShapeKind::Rectangle),
                            ("Rounded", ShapeKind::RoundedRect),
                            ("Ellipse", ShapeKind::Ellipse),
                            ("Diamond", ShapeKind::Diamond),
                            ("Text", ShapeKind::Text),
                        ] {
                            if ui
                                .selectable_label(self.tool == ActiveTool::PlaceBasic(k), lbl)
                                .clicked()
                            {
                                self.tool = ActiveTool::PlaceBasic(k);
                            }
                        }
                    });

                    ui.separator();
                    ui.checkbox(&mut self.doc.grid.visible, "Grid");
                    ui.checkbox(&mut self.doc.grid.snap_enabled, "Snap to Grid");
                    ui.checkbox(&mut self.doc.grid.show_rulers, "Rulers");
                    ui.horizontal(|ui| {
                        ui.label("Digits:");
                        ui.selectable_value(&mut self.digit_style, DigitStyle::Persian, "۱۲۳");
                        ui.selectable_value(&mut self.digit_style, DigitStyle::Latin, "123");
                    });
                });
            });

        // 4. Right Properties Inspector (Text, Dimensions, Equipment Meta, & CCTV FOV)
        egui::SidePanel::right("nodera_props")
            .exact_width(250.0)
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
                        ui.label("Label (Unicode / فارسی):");
                        if ui.text_edit_multiline(&mut self.edit_text_buf).changed() {
                            shape.text = self.edit_text_buf.clone();
                        }
                        ui.separator();
                        ui.horizontal(|ui| {
                            ui.label("W:");
                            ui.add(egui::DragValue::new(&mut shape.rect.w).range(24.0..=1600.0));
                            ui.label("H:");
                            ui.add(egui::DragValue::new(&mut shape.rect.h).range(24.0..=1200.0));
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
                        ui.horizontal(|ui| {
                            ui.label("Model:");
                            ui.text_edit_singleline(&mut shape.meta.model);
                        });
                        ui.checkbox(&mut shape.meta.active, "Status Active (Green LED)");

                        if let Some(fov) = &mut shape.fov {
                            ui.separator();
                            ui.heading("CCTV FOV Cone");
                            ui.checkbox(&mut fov.enabled, "Show FOV Cone");
                            ui.add(
                                egui::Slider::new(&mut fov.angle_deg, 15.0..=360.0).text("Angle °"),
                            );
                            ui.add(
                                egui::Slider::new(&mut fov.range_meters, 3.0..=60.0)
                                    .text("Range (m)"),
                            );
                            ui.add(
                                egui::Slider::new(&mut fov.heading_deg, -180.0..=180.0)
                                    .text("Heading °"),
                            );
                        }
                    }
                } else {
                    ui.label("Select a shape or equipment on the canvas.");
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

        // Cursor-centered zoom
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

        // Pan
        let pan_active = self.tool == ActiveTool::Pan
            || ui.input(|i| i.pointer.middle_down() || i.key_down(egui::Key::Space));
        if pan_active && response.dragged() {
            let d = response.drag_delta();
            let cam = &mut self.doc.active_page_mut().camera;
            cam.pan_x += d.x;
            cam.pan_y += d.y;
        }

        // Grid
        let cam = self.doc.active_page().camera;
        if self.doc.grid.visible {
            let step = (self.doc.grid.spacing * cam.zoom).max(8.0);
            let mut x = rect.min.x + cam.pan_x.rem_euclid(step);
            while x < rect.max.x {
                painter.line_segment(
                    [Pos2::new(x, rect.min.y), Pos2::new(x, rect.max.y)],
                    Stroke::new(1.0f32, rgba(tokens.grid_minor)),
                );
                x += step;
            }
            let mut y = rect.min.y + cam.pan_y.rem_euclid(step);
            while y < rect.max.y {
                painter.line_segment(
                    [Pos2::new(rect.min.x, y), Pos2::new(rect.max.x, y)],
                    Stroke::new(1.0f32, rgba(tokens.grid_minor)),
                );
                y += step;
            }
        }

        // Click handling: Place basic shape, Place stencil, Connect port-to-port, or Select
        if !pan_active && response.clicked() {
            if let Some(ptr) = response.interact_pointer_pos() {
                let world_pt = self
                    .doc
                    .grid
                    .snap_point(cam.screen_to_world(Point::new(ptr.x, ptr.y), origin));
                match self.tool.clone() {
                    ActiveTool::PlaceBasic(kind) => {
                        let id = self.doc.alloc_id();
                        let shape = Shape::new_basic(
                            id,
                            kind,
                            Rect::new(world_pt.x - 70.0, world_pt.y - 40.0, 140.0, 80.0),
                            1,
                        );
                        let page_index = self.doc.active_page_index;
                        self.history.execute(
                            DocumentCommand::AddShape {
                                page_index,
                                shape: Box::new(shape),
                            },
                            &mut self.doc,
                        );
                        self.selected = vec![id];
                        self.tool = ActiveTool::Select;
                    }
                    ActiveTool::PlaceStencil(st_id) => {
                        if let Some(st) = find_stencil(&st_id) {
                            let id = self.doc.alloc_id();
                            let w = st.default_size.w;
                            let h = st.default_size.h;
                            let mut shape = Shape::new_basic(
                                id,
                                ShapeKind::Stencil,
                                Rect::new(world_pt.x - w * 0.5, world_pt.y - h * 0.5, w, h),
                                1,
                            );
                            shape.stencil_id = Some(st.id.clone());
                            shape.text = st.name_fa.clone();
                            shape.meta.rack_u_height = st.rack_units;
                            shape.meta.power_watts = st.default_watts;
                            if st.supports_fov {
                                shape.fov = Some(FovConfig::default());
                            }
                            let page_index = self.doc.active_page_index;
                            self.history.execute(
                                DocumentCommand::AddShape {
                                    page_index,
                                    shape: Box::new(shape),
                                },
                                &mut self.doc,
                            );
                            self.selected = vec![id];
                            self.tool = ActiveTool::Select;
                        }
                    }
                    ActiveTool::Connect(ckind, media) => {
                        let raw_world = cam.screen_to_world(Point::new(ptr.x, ptr.y), origin);
                        if let Some(hit_id) = self.doc.active_page().hit_test(raw_world) {
                            let port_id =
                                pick_nearest_port(self.doc.active_page(), hit_id, raw_world);
                            if let Some(from_ep) = self.pending_connect_from.take() {
                                if from_ep.shape_id != hit_id {
                                    let cid = self.doc.alloc_id();
                                    let (col, _) = media_style(media);
                                    let conn = Connector {
                                        id: cid,
                                        kind: ckind,
                                        media,
                                        from: from_ep,
                                        to: ConnectorEndpoint {
                                            shape_id: hit_id,
                                            port_id,
                                        },
                                        label: String::new(),
                                        speed_label: if media == LinkMedia::Fiber {
                                            "10G".into()
                                        } else {
                                            "1G".into()
                                        },
                                        vlan: String::new(),
                                        length_meters: None,
                                        color: col,
                                        width: 2.0,
                                    };
                                    let page_index = self.doc.active_page_index;
                                    self.history.execute(
                                        DocumentCommand::AddConnector {
                                            page_index,
                                            connector: Box::new(conn),
                                        },
                                        &mut self.doc,
                                    );
                                    self.status_msg = "Connected!".into();
                                }
                            } else {
                                self.pending_connect_from = Some(ConnectorEndpoint {
                                    shape_id: hit_id,
                                    port_id: port_id.clone(),
                                });
                                self.status_msg =
                                    format!("Source port {port_id} selected — click target");
                            }
                        }
                    }
                    ActiveTool::Select => {
                        let raw_world = cam.screen_to_world(Point::new(ptr.x, ptr.y), origin);
                        let hit = self.doc.active_page().hit_test(raw_world);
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

        // Drag selected shapes + auto-snap 1U/2U units into 19" racks on release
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
                    // Snap single rack-mountable unit cleanly into any overlapping 19" rack
                    if self.selected.len() == 1 {
                        let moved_id = self.selected[0];
                        let snap_target = {
                            let page = self.doc.active_page();
                            page.shape(moved_id).and_then(|unit| {
                                let unit_u = unit.meta.rack_u_height?;
                                if unit
                                    .stencil_id
                                    .as_deref()
                                    .is_some_and(|s| s.starts_with("rack_"))
                                {
                                    return None;
                                }
                                page.shapes.iter().find_map(|cand| {
                                    if cand.id != moved_id
                                        && cand
                                            .stencil_id
                                            .as_deref()
                                            .is_some_and(|s| s.starts_with("rack_"))
                                        && cand.rect.contains(unit.rect.center())
                                    {
                                        let total_u = cand.meta.rack_u_height.unwrap_or(12);
                                        Some(snap_unit_to_rack(
                                            cand.rect, total_u, unit.rect, unit_u,
                                        ))
                                    } else {
                                        None
                                    }
                                })
                            })
                        };
                        if let Some((snapped_rect, u_num)) = snap_target {
                            if let Some(u) = self.doc.active_page_mut().shape_mut(moved_id) {
                                u.rect = snapped_rect;
                                self.status_msg = format!("Snapped to U{u_num}");
                            }
                        }
                    }
                }
            }
        }

        // Paint CCTV FOV Cones behind shapes
        let cam = self.doc.active_page().camera;
        for shape in &self.doc.active_page().shapes {
            if let Some(fov) = &shape.fov {
                if fov.enabled {
                    paint_fov_cone(&painter, shape, fov, cam, origin);
                }
            }
        }

        // Paint Smart Connectors (auto-routed from live shape/port positions)
        let page = self.doc.active_page();
        for conn in &page.connectors {
            let world_pts = route_connector(conn, page, find_stencil);
            if world_pts.len() >= 2 {
                let screen_pts: Vec<Pos2> = world_pts
                    .iter()
                    .map(|p| {
                        let sp = cam.world_to_screen(*p, origin);
                        Pos2::new(sp.x, sp.y)
                    })
                    .collect();
                painter.add(egui::Shape::line(
                    screen_pts.clone(),
                    Stroke::new((conn.width * cam.zoom).max(1.2), rgba(conn.color)),
                ));
                // Automatic midpoint link label (media / speed / VLAN / length)
                let mid = screen_pts[screen_pts.len() / 2];
                let lbl = format_digits(&format_connector_label(conn), self.digit_style);
                painter.text(
                    mid - Vec2::new(0.0, 10.0),
                    egui::Align2::CENTER_CENTER,
                    lbl,
                    FontId::proportional((11.0 * cam.zoom).clamp(8.0, 16.0)),
                    rgba(tokens.text_muted),
                );
            }
        }

        // Paint Shapes & LOD Stencils
        for shape in &page.shapes {
            let p0 = cam.world_to_screen(Point::new(shape.rect.x, shape.rect.y), origin);
            let p1 =
                cam.world_to_screen(Point::new(shape.rect.right(), shape.rect.bottom()), origin);
            let sr = EguiRect::from_min_max(Pos2::new(p0.x, p0.y), Pos2::new(p1.x, p1.y));
            let is_sel = self.selected.contains(&shape.id);
            let stroke_col = if is_sel {
                rgba(tokens.selection)
            } else {
                rgba(shape.style.stroke)
            };

            if let Some(st_id) = shape.stencil_id.as_deref() {
                if let Some(st) = find_stencil(st_id) {
                    paint_stencil_primitives(&painter, sr, st, shape, cam.zoom, tokens, is_sel);
                    if st_id.starts_with("rack_") {
                        let summary = summarize_rack(shape, &page.shapes);
                        let header = format!(
                            "Free {}U / {}U  •  {}W",
                            summary.free_u, summary.total_u, summary.total_watts
                        );
                        painter.text(
                            Pos2::new(sr.center().x, sr.min.y + 11.0 * cam.zoom),
                            egui::Align2::CENTER_CENTER,
                            format_digits(&header, self.digit_style),
                            FontId::proportional((10.5 * cam.zoom).clamp(7.0, 15.0)),
                            rgba(BrandPalette::ELECTRIC_CYAN),
                        );
                    }
                }
            } else {
                let fill = rgba(shape.style.fill);
                let stroke =
                    Stroke::new((shape.style.stroke_width * cam.zoom).max(1.0), stroke_col);
                match shape.kind {
                    ShapeKind::Rectangle | ShapeKind::Stencil => {
                        painter.rect(sr, 2.0, fill, stroke);
                    }
                    ShapeKind::RoundedRect => {
                        painter.rect(sr, shape.style.corner_radius * cam.zoom, fill, stroke);
                    }
                    ShapeKind::Ellipse => {
                        painter.circle(
                            sr.center(),
                            sr.width().min(sr.height()) * 0.5,
                            fill,
                            stroke,
                        );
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
                            painter.rect_stroke(sr, 4.0, Stroke::new(1.0f32, stroke_col));
                        }
                    }
                }
            }

            if !shape.text.is_empty() {
                let with_digits = format_digits(&shape.text, self.digit_style);
                let shaped = shape_persian_for_display(&with_digits);
                let label_pos = if shape.stencil_id.is_some() {
                    Pos2::new(sr.center().x, sr.max.y + 12.0 * cam.zoom)
                } else {
                    sr.center()
                };
                painter.text(
                    label_pos,
                    egui::Align2::CENTER_CENTER,
                    shaped,
                    FontId::proportional((shape.style.font_size * cam.zoom).clamp(8.0, 32.0)),
                    rgba(shape.style.text_color),
                );
            }
        }

        // Top/left rulers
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

fn pick_nearest_port(page: &Page, shape_id: ShapeId, world_pt: Point) -> String {
    let Some(shape) = page.shape(shape_id) else {
        return "right".into();
    };
    if let Some(st) = shape.stencil_id.as_deref().and_then(find_stencil) {
        if let Some(best) = st.ports.iter().min_by(|a, b| {
            let da = shape
                .rect
                .normalized_point(a.nx, a.ny)
                .distance_to(world_pt);
            let db = shape
                .rect
                .normalized_point(b.nx, b.ny)
                .distance_to(world_pt);
            da.total_cmp(&db)
        }) {
            return best.id.clone();
        }
    }
    "right".into()
}

fn paint_fov_cone(
    painter: &egui::Painter,
    shape: &Shape,
    fov: &FovConfig,
    cam: nodera_core::Camera,
    origin: Point,
) {
    let center_w = shape.rect.center();
    let center_s = cam.world_to_screen(center_w, origin);
    let radius = (fov.range_meters * 12.0 * cam.zoom).clamp(20.0, 900.0);
    let half_rad = (fov.angle_deg.clamp(10.0, 360.0) * 0.5).to_radians();
    let heading_rad = fov.heading_deg.to_radians();
    let steps = 20;
    let mut pts = Vec::with_capacity(steps + 2);
    pts.push(Pos2::new(center_s.x, center_s.y));
    for i in 0..=steps {
        let a = heading_rad - half_rad + (i as f32 / steps as f32) * (half_rad * 2.0);
        pts.push(Pos2::new(
            center_s.x + a.cos() * radius,
            center_s.y + a.sin() * radius,
        ));
    }
    painter.add(egui::Shape::convex_polygon(
        pts,
        rgba(fov.color_rgba),
        Stroke::new(1.0f32, rgba(BrandPalette::ELECTRIC_CYAN)),
    ));
}

fn resolve_token(token: Option<&str>, tokens: &ThemeTokens, is_sel: bool) -> Color32 {
    if is_sel && token == Some("accent") {
        return rgba(tokens.selection);
    }
    match token {
        Some("chassis") => Color32::from_rgb(20, 25, 38),
        Some("rack_bg") => Color32::from_rgba_unmultiplied(12, 15, 24, 210),
        Some("accent") => rgba(tokens.accent),
        Some("cyan") => rgba(BrandPalette::ELECTRIC_CYAN),
        Some("violet") => rgba(BrandPalette::DIGITAL_VIOLET),
        Some("magenta") => rgba(BrandPalette::NEON_MAGENTA),
        Some("border") => rgba(tokens.border_subtle),
        _ => Color32::TRANSPARENT,
    }
}

fn paint_stencil_primitives(
    painter: &egui::Painter,
    sr: EguiRect,
    st: &nodera_core::StencilDef,
    shape: &Shape,
    zoom: f32,
    tokens: &ThemeTokens,
    is_sel: bool,
) {
    for prim in &st.primitives {
        match prim {
            VectorPrimitive::Rect {
                nx,
                ny,
                nw,
                nh,
                radius,
                fill_token,
                stroke_token,
                min_zoom,
            } => {
                if zoom < *min_zoom {
                    continue;
                }
                let r = EguiRect::from_min_size(
                    Pos2::new(sr.min.x + nx * sr.width(), sr.min.y + ny * sr.height()),
                    Vec2::new(nw * sr.width(), nh * sr.height()),
                );
                let fill = resolve_token(fill_token.as_deref(), tokens, is_sel);
                let stroke_c = if is_sel {
                    rgba(tokens.selection)
                } else {
                    resolve_token(stroke_token.as_deref(), tokens, false)
                };
                painter.rect(
                    r,
                    radius * zoom,
                    fill,
                    Stroke::new((1.6 * zoom).max(1.0), stroke_c),
                );
            }
            VectorPrimitive::Circle {
                ncx,
                ncy,
                nr,
                fill_token,
                stroke_token,
                min_zoom,
            } => {
                if zoom < *min_zoom {
                    continue;
                }
                let c = Pos2::new(sr.min.x + ncx * sr.width(), sr.min.y + ncy * sr.height());
                let rad = nr * sr.width().min(sr.height());
                let fill = resolve_token(fill_token.as_deref(), tokens, is_sel);
                let stroke_c = if is_sel {
                    rgba(tokens.selection)
                } else {
                    resolve_token(stroke_token.as_deref(), tokens, false)
                };
                painter.circle(c, rad, fill, Stroke::new((1.6 * zoom).max(1.0), stroke_c));
            }
            VectorPrimitive::Line {
                nx1,
                ny1,
                nx2,
                ny2,
                stroke_token,
                width,
                min_zoom,
            } => {
                if zoom < *min_zoom {
                    continue;
                }
                painter.line_segment(
                    [
                        Pos2::new(sr.min.x + nx1 * sr.width(), sr.min.y + ny1 * sr.height()),
                        Pos2::new(sr.min.x + nx2 * sr.width(), sr.min.y + ny2 * sr.height()),
                    ],
                    Stroke::new(
                        (width * zoom).max(1.0),
                        resolve_token(Some(stroke_token), tokens, false),
                    ),
                );
            }
            VectorPrimitive::PortRow {
                nx,
                ny,
                nw,
                nh,
                count,
                min_zoom,
                ..
            } => {
                if zoom < *min_zoom {
                    continue;
                }
                let cols = (*count).min(24) as f32;
                let row_w = nw * sr.width();
                let cell_w = (row_w / cols.max(1.0)).max(2.0);
                let py = sr.min.y + ny * sr.height();
                let ph = (nh * sr.height()).max(4.0);
                for i in 0..(*count).min(24) {
                    let px = sr.min.x + nx * sr.width() + i as f32 * cell_w + 0.6;
                    let pr = EguiRect::from_min_size(
                        Pos2::new(px, py),
                        Vec2::new((cell_w - 1.4).max(1.5), ph),
                    );
                    painter.rect_filled(pr, 1.0, Color32::from_rgb(10, 12, 18));
                    painter.rect_stroke(
                        pr,
                        1.0,
                        Stroke::new(0.8f32, Color32::from_rgb(78, 92, 122)),
                    );
                }
            }
            VectorPrimitive::LedDot { ncx, ncy, min_zoom } => {
                if zoom < *min_zoom {
                    continue;
                }
                let c = Pos2::new(sr.min.x + ncx * sr.width(), sr.min.y + ncy * sr.height());
                let col = if shape.meta.active {
                    Color32::from_rgb(52, 211, 153)
                } else {
                    Color32::from_rgb(239, 68, 68)
                };
                painter.circle_filled(c, (3.2 * zoom).clamp(2.0, 6.0), col);
            }
            VectorPrimitive::RackScrew { ncx, ncy, min_zoom } => {
                if zoom < *min_zoom {
                    continue;
                }
                let c = Pos2::new(sr.min.x + ncx * sr.width(), sr.min.y + ncy * sr.height());
                painter.circle_filled(
                    c,
                    (2.2 * zoom).clamp(1.2, 4.0),
                    Color32::from_rgb(120, 132, 156),
                );
            }
            VectorPrimitive::CameraLens {
                ncx,
                ncy,
                nr,
                min_zoom,
            } => {
                if zoom < *min_zoom {
                    continue;
                }
                let c = Pos2::new(sr.min.x + ncx * sr.width(), sr.min.y + ncy * sr.height());
                let rad = nr * sr.width().min(sr.height());
                painter.circle_filled(c, rad, Color32::from_rgb(8, 12, 20));
                painter.circle_stroke(
                    c,
                    rad,
                    Stroke::new(1.5f32, rgba(BrandPalette::ELECTRIC_CYAN)),
                );
            }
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
