export type ChangelogLang = "fa" | "en";

export interface LocalizedChangelog {
  version: string;
  date: string;
  title: string;
  features: string[];
  fixes: string[];
}

export interface ChangelogEntry {
  version: string;
  date: string;
  title: Record<ChangelogLang, string>;
  features: Record<ChangelogLang, string[]>;
  fixes: Record<ChangelogLang, string[]>;
}

export const LAST_SEEN_VERSION_KEY = "nodera.last_seen_version.v1";

export const CHANGELOG_ENTRIES: readonly ChangelogEntry[] = [
  {
    version: "1.35.0",
    date: "2026-12-28",
    title: {
      fa: "ارتقای بزرگ CCTV و هوش مصنوعی: تشخیص محدوده نقشه، ویزارد محاسبه تجهیزات و خروجی برندشده Excel/PDF",
      en: "Major CCTV & AI Upgrade: Plan Boundary Detection, Equipment Calculator Wizard & Branded Excel/PDF Exports",
    },
    features: {
      fa: [
        "تشخیص خودکار محدوده واقعی نقشه (حذف کادر، Title Block و جدول‌ها) با لایه سبز تعاملی قابل ویرایش، تأیید اجباری کاربر پیش از جانمایی و اعتبارسنجی کدی point-in-polygon",
        "تجهیزات جدید کتابخانه و BOM: دوربین‌های Dome (۵ و ۸ مگاپیکسل)، Bullet (۵ و ۸ مگاپیکسل با لنزهای مستقل Fixed و Motorized)، NVR صرفاً ۳۲ و ۶۴ کانال و نماد مجزای 2D/3D",
        "موتور قواعد تصمیم‌گیری هوشمند نوع دوربین متصل به ray casting با توضیح دلیل انتخاب هر دوربین و یادگیری AI از اصلاحات دستی کاربر",
        "ویزارد ۶ مرحله‌ای «محاسبه‌ی لیست تجهیزات» با راهنمای «؟» و مثال، پنل دستیار هوشمند، تنظیمات داده‌محور قابل ویرایش، پیش‌فرض ۱ NVR برای کل ساختمان و محاسبه‌ی دقیق هارد، RAID، سوئیچ PoE، کابل، رک و UPS",
        "خروجی برند‌شده Excel (.xlsx با ۴ شیت RTL و فونت وزیرمتن) و PDF چاپی (لوگو، شعار، وزیرمتن + Exo 2 و تصویر نقشه‌ها)، جریان طبقه‌به‌طبقه پس از تحویل لیست و صفحه‌ی شروع ساده با ۳ دکمه‌ی بزرگ",
      ],
      en: [
        "Automatic Plan Boundary detection (filtering CAD borders, title blocks & legends) with interactive translucent-green polygon editor, mandatory user confirmation gate, and code-level point-in-polygon enforcement",
        "Upgraded CCTV catalog & BOM: Dome 5MP/8MP, Bullet 5MP/8MP with separate Fixed & Motorized lens items, 32CH/64CH-only NVRs (16CH removed), real optical/PoE/bitrate specs, and distinct 2D/3D stencils",
        "Deterministic camera decision engine integrated with ray-casting visibility, bilingual selection rationale per camera, and persistent AI learning from user model overrides",
        "New 6-step Equipment Calculator Wizard with smart defaults, '?' tooltips & examples, editable data-driven parameter config, single-building NVR sizing, exact HDD/RAID formula, PoE switches, Cat6 cabling, rack & UPS",
        "Branded 4-sheet RTL Excel (.xlsx via ExcelJS) and print-ready branded PDF exports (Nodera logo, Vazirmatn + Exo 2, optional placed maps), guided floor-by-floor placement flow, and a 3-card Start Screen",
      ],
    },
    fixes: {
      fa: [
        "جلوگیری قطعی از قرارگیری دوربین‌ها بیرون از محدوده‌ی واقعی ساختمان یا روی حاشیه و کادر نقشه‌ها",
      ],
      en: [
        "Prevented AI-placed cameras from landing outside the real building plan boundary or on CAD title blocks/margins",
      ],
    },
  },
  {
    version: "1.34.2",
    date: "2026-12-27",
    title: {
      fa: "نمایش کامل تغییرات نسخه قبل از آپدیت در پنجره به‌روزرسانی",
      en: "Show Full Bilingual Changelog Before Updating",
    },
    features: {
      fa: [
        "استخراج خودکار عنوان، ویژگی‌های جدید و رفع باگ‌های دوزبانه (فارسی و انگلیسی) در فید به‌روزرسانی (latest.json) تا پیش از دانلود و نصب نسخه جدید، تمام تغییرات به‌صورت کامل نمایش داده شوند",
      ],
      en: [
        "Automatically publish structured bilingual (FA/EN) title, new features, and bug fixes into the update feed (`latest.json`) so the pre-update modal displays the full changelog before downloading and installing",
      ],
    },
    fixes: {
      fa: [
        "رفع خطای regex در پارسر سرتیترهای مارک‌داون در `parseRemoteReleaseNotes` برای استخراج دقیق بخش فارسی و انگلیسی یادداشت‌های انتشار",
      ],
      en: [
        "Fixed multiline end-of-string regex anchor in `parseRemoteReleaseNotes` heading extraction so bilingual markdown sections parse reliably",
      ],
    },
  },
  {
    version: "1.34.1",
    date: "2026-12-27",
    title: {
      fa: "اصلاح جهت مخروط دید (FOV) دوربین‌های جانمایی‌شده توسط هوش مصنوعی",
      en: "Fix AI Auto-Placed Camera FOV Heading Direction",
    },
    features: {
      fa: [],
      en: [],
    },
    fixes: {
      fa: [
        "رفع خطای دو برابر شدن زاویه چرخش دوربین‌ها هنگام اعمال طرح هوش مصنوعی روی نقشه ۲بعدی (تنظیم rotation_deg روی 0 و اعمال دقیق زاویه روی heading_deg) تا تمام مخروط‌های FOV دقیقاً به سمت داخل اتاق‌ها و راهروها قرار بگیرند",
        "افزودن بررسی خط دید ۱.۲ متری روبه‌جلو در بهینه‌ساز هوش مصنوعی تا هیچ کاندیدای گوشه‌ای به سمت دیوار مجاور جهت‌گیری نکند",
      ],
      en: [
        "Fixed double-rotation bug when applying AI-placed cameras to 2D Map (`rotation_deg: 0` with normalized `fov.heading_deg`) so every camera FOV cone points cleanly inside its room",
        "Added 1.2m forward line-of-sight wall-clearance check for corner camera candidates in `nodera-ai`",
      ],
    },
  },
  {
    version: "1.34.0",
    date: "2026-12-27",
    title: {
      fa: "هوش مصنوعی محلی طراحی خودکار دوربین، شبکه و لیست تجهیزات (۱۰۰٪ آفلاین و بدون GPU)",
      en: "100% Offline Local AI CCTV & Network Auto-Designer (Zero-GPU Pure Rust)",
    },
    features: {
      fa: [
        "تحلیل خودکار نقشه‌های برداری و تصویری (DWG، DXF، PDF، PNG/JPG/WEBP/SVG) با استخراج دیوارها، ستون‌ها، درها و تشخیص نوع فضاها بر اساس استاندارد IEC 62676-4 DORI",
        "بهینه‌ساز حداقل تعداد دوربین با پرتویابی موانع (Visibility Polygon)، انتخاب خودکار نوع دوربین (Bullet/Dome/Turret/Fisheye/LPR/PTZ)، زوایای Yaw/Tilt و نقشه حرارتی پوشش و نقاط کور",
        "محاسبه خودکار شبکه و BOM دوزبانه: خوشه‌بندی سوئیچ‌های PoE با محدودیت ۹۰ متر Cat6 و ۲۰٪ پورت رزرو، سوئیچ مادر SW-CORE-01 (★ MAIN) با آپلینک فیبر نوری، Wi-Fi AP اختیاری، محاسبه NVR، هارد، UPS و رک + خروجی CSV",
        "رابط کاربری دوحالته (⚡ طراحی تک‌کلیک + 🧭 ویزارد مرحله‌به‌مرحله) با انتخاب خودکار یا دستی اتاق سرور روی نقشه و اعمال مستقیم و ۱۰۰٪ قابل ادیت در نقشه ۲بعدی و نمای سه‌بعدی (3D)",
      ],
      en: [
        "Automatic vector & raster floor-plan analysis (DWG, DXF, PDF, PNG/JPG/WEBP/SVG) extracting walls, columns, doors, space types, and IEC 62676-4 DORI targets",
        "Minimum-camera placement optimizer with wall/column visibility raycasting, Set-Cover + redundancy pruning, auto camera types & yaw/tilt angles, and DORI/blind-spot heatmap",
        "Automatic network topology & bilingual BOM solver: PoE switch clustering (90m Cat6, 20% spare, watt budget), Main Switch (★ MAIN) with FiberSM uplinks, optional Wi-Fi 6 APs, NVR/HDD/UPS/Rack sizing & CSV export",
        "Dual-mode AI Auto-Designer UI (⚡ 1-Click Auto + 🧭 Step-by-Step Wizard) with Auto/Manual Server Room picker and direct editable apply to 2D Map & 3D Scene",
      ],
    },
    fixes: {
      fa: [],
      en: [],
    },
  },
  {
    version: "1.29.0",
    date: "2026-12-15",
    title: {
      fa: "محاسبه خودکار متراژ واقعی کابل‌ها بر اساس مقیاس مدل (1:1 تا 1:500)",
      en: "Scale-Aware Real-World 3D Cable Meterage & Persistent Model Scale",
    },
    features: {
      fa: [
        "محاسبه خودکار متراژ تمام کابل‌های سه‌بعدی (روی نقشه، لیست صحنه، پنل ویژگی‌ها و مجموع کل نوار وضعیت) بر اساس مقیاس انتخاب‌شده (مثلاً ۱:۵ برای ویرایش راحت استادیوم با متراژ واقعی)",
        "ذخیره و بازیابی خودکار مقیاس مدل (model_scale) داخل فایل‌های .nodera3d و .nodera همراه با انتخابگر سریع مقیاس در نوار ابزار بالا",
      ],
      en: [
        "Automatic real-world 3D cable length calculation across canvas badges, Scene Explorer, Inspector, and total meterage based on active Model Scale",
        "Persisted model_scale inside .nodera3d and .nodera files plus quick Scale selector in the top 3D toolbar",
      ],
    },
    fixes: {
      fa: [
        "تنظیم پیش‌فرض مقیاس مدل روی ۱:۱ واقعی با همگام‌سازی خودکار هنگام باز کردن پروژه‌های مقیاس‌شده",
      ],
      en: [
        "Defaulted model scale to 1:1 with automatic sync when opening scaled 3D projects",
      ],
    },
  },
  {
    version: "1.28.0",
    date: "2026-12-15",
    title: {
      fa: "رفع جابجایی مخروط دید در حرکت، جابجایی و چرخش آزاد سه‌بعدی و تنظیم کامل درب و پنجره",
      en: "Zero-Lag 3D FOV Cones, Free Move/Rotate Mode & Door/Window Size & Position Editor",
    },
    features: {
      fa: [
        "افزودن حالت «جابجایی آزاد (G)» و «چرخش آزاد (T)» برای همه اجسام سه‌بعدی (تجهیزات، ساختمان و احجام) با درگ مستقیم موس و دستگیره مرکزی گیزمو",
        "ویرایشگر کامل درب و پنجره روی هر دیوار در تب ویرایش: تنظیم نوع (درب/پنجره)، مکان روی دیوار، عرض، ارتفاع و ارتفاع از کف با به‌روزرسانی آنی سه‌بعدی",
        "افزایش برد دید و زوم موتور سه‌بعدی تا ۴۰۰۰ متر برای نمایش بدون برش پروژه‌های بزرگ در مقیاس واقعی ۱:۱ (مثل استادیوم و محوطه‌های وسیع)",
      ],
      en: [
        "Added Free Move (G) and Free Rotate (T) modes for all 3D objects (equipment, buildings, primitives) with direct mouse drag and center gizmo handle",
        "Full Door & Window editor on every wall in Modify tab: adjust type, position along wall, width, height, and sill height live in 3D",
        "Expanded WebGL2 far plane (4000m) and zoom range (1500m) for full 1:1 real-world stadiums and large campuses",
      ],
    },
    fixes: {
      fa: [
        "رفع کامل جابجایی و تأخیر مخروط‌های زاویه دید دوربین، کابل‌ها و برچسب‌ها هنگام حرکت (Pan/Orbit/Zoom) در صحنه سه‌بعدی",
        "تنظیم هوشمند سرعت درگ گیزمو متناسب با فاصله دوربین برای دقت بالا در هر دو مقیاس اتاق و استادیوم",
      ],
      en: [
        "Eliminated 1-frame lag causing 3D camera FOV cones, cables, and labels to shift when orbiting or panning",
        "Scaled gizmo drag sensitivity proportionally with camera distance for smooth control at both room and stadium scale",
      ],
    },
  },
  {
    version: "1.27.0",
    date: "2026-12-15",
    title: {
      fa: "رابط کاربری تب‌بندی‌شده شبیه 3ds Max، ویرایش کابل با درگ موس و شورتکات‌های Ctrl+Z / Ctrl+R / Ctrl+O",
      en: "3ds Max-Style Tabbed Command Panel, Direct Mouse-Drag Cable Editing & Global Shortcuts",
    },
    features: {
      fa: [
        "بازطراحی رابط کاربری حالت سه‌بعدی با الهام از 3ds Max: نوار ابزار باریک تک‌ردیفه در بالا + پنل فرمان ۴تبه در کنار (ساخت، ویرایش، نمایش، خروجی) با زیرتب‌های منظم ساختمان، تجهیزات و حجم‌ها",
        "ویرایش مستقیم کابل‌ها با درگ موس در حالت سه‌بعدی و دوبعدی: کشیدن نقطه‌های نارنجی با موس (Shift+درگ برای تغییر ارتفاع Y)، کشیدن + برای افزودن و فرم‌دهی آنی و دابل‌کلیک برای حذف نقطه",
        "شورتکات‌های یکپارچه و سازگار با کیبورد فارسی و انگلیسی در همه حالت‌ها: Ctrl+Z برای Undo، Ctrl+R برای Redo (بدون رفرش صفحه) و Ctrl+O برای باز کردن فایل",
        "پشتیبانی کامل از Undo/Redo برای تمام تغییرات و درگ کردن کابل‌های سه‌بعدی و جستجو در لیست اشیا و کابل‌های صحنه",
      ],
      en: [
        "3ds Max-inspired tabbed Command Panel (Create, Modify, Display, Render) with organized sub-tabs and a slim single-row main toolbar",
        "Direct mouse-drag editing for 3D and 2D cables: drag orange waypoints (Shift+Drag for Y height in 3D), drag + handles to insert & reshape in one gesture, double-click to remove",
        "Layout-independent global shortcuts (EN & FA keyboards) across all modes: Ctrl+Z (Undo), Ctrl+R (Redo without page reload), and Ctrl+O (Open File)",
        "Full Undo/Redo history for 3D cable edits plus searchable Scene Explorer for both Objects and Cables",
      ],
    },
    fixes: {
      fa: [
        "رفع تداخل شورتکات‌های کیبورد دوبعدی هنگام کار در محیط سه‌بعدی و ترسیم فنی و رفع رفرش شدن صفحه با Ctrl+R",
        "سوییچ خودکار پنل فرمان به تب «ویرایش» هنگام انتخاب هر جسم یا کابل در صحنه سه‌بعدی",
      ],
      en: [
        "Fixed 2D shortcuts double-firing inside 3D/Drafting modes and prevented Ctrl+R from reloading the app window",
        "Command Panel now automatically switches to Modify tab whenever a 3D object or cable is selected",
      ],
    },
  },
  {
    version: "1.26.0",
    date: "2026-12-15",
    title: {
      fa: "مخروط دید رنگی دوربین سه‌بعدی، رابط کاربری ریسپانسیو، ویرایش کامل کابل‌ها و فرمت یکپارچه .nodera v2",
      en: "Readable 3D FOV Cones, Responsive UI, Editable Auto/Manual Cables & Unified .nodera v2 Format",
    },
    features: {
      fa: [
        "تفکیک رنگی ۱۲گانه مخروط زاویه دید دوربین‌ها در حالت سه‌بعدی با خطوط محیطی واضح، برچسب دوربین، تمرکز روی دوربین انتخاب‌شده و ۴ حالت نمایش (رنگی، فقط انتخاب‌شده، خطی، خاموش)",
        "ساده‌سازی و ریسپانسیو کردن کامل رابط کاربری برای همه مانیتورها و مقیاس‌های نمایشگر با نوار ابزار تک‌ردیفه و پنل‌های قابل جمع‌شدن صحنه و ویژگی‌ها",
        "مسیریابی دستی و خودکار کابل‌ها در همه حالت‌ها (نقشه، شبکه و سه‌بعدی) با امکان جابه‌جایی نقطه‌های شکست، افزودن نقطه با +، ویرایش مختصات X/Y/Z در سه‌بعدی و بازگشت یک‌کلیکی به مسیر خودکار",
        "فرمت یکپارچه نهایی .nodera (نسخه ۲) که نقشه، شبکه، ترسیم فنی و صحنه سه‌بعدی را یکجا در یک فایل ذخیره و بازیابی می‌کند",
      ],
      en: [
        "12-color categorical 3D camera FOV cones with crisp edges, ground footprints, camera tags, focus dimming, and 4 display modes (Color-Coded, Selected Only, Wireframe, Off)",
        "Responsive compact UI across all screen sizes and DPI scales with a single-row scrollable toolbar and collapsible Scene Explorer & Properties panels",
        "Auto + manual + editable cable routing across Map, Network, and 3D modes: drag or insert bend points on any cable, edit 3D X/Y/Z waypoints, or 1-click Reset to Auto",
        "Unified all-in-one .nodera v2 project format bundling Map, Network, Technical Drafting, and 3D Scene inside a single file with full backward compatibility",
      ],
    },
    fixes: {
      fa: [
        "رفع شکستن و ۵ردیفه شدن نوار ابزار حالت سه‌بعدی روی لپ‌تاپ‌ها و نمایشگرهای با مقیاس ۱۵۰٪",
        "رفع تداخل و غیرقابل‌تشخیص بودن مخروط‌های زاویه دید دوربین‌ها در پروژه‌های پُردوربین سه‌بعدی",
      ],
      en: [
        "Fixed 3D ribbon toolbar wrapping into 5 rows on smaller monitors and 150% DPI displays",
        "Fixed overlapping uniform-cyan 3D camera FOV cones obscuring each other in multi-camera scenes",
      ],
    },
  },
  {
    version: "1.25.1",
    date: "2026-12-14",
    title: {
      fa: "باز کردن یکپارچه فایل‌های سه‌بعدی (.nodera3d) از همه بخش‌ها و ثبت در ویندوز",
      en: "Universal .nodera3d File Open, Drag-and-Drop & Windows File Association",
    },
    features: {
      fa: [
        "پشتیبانی مستقیم از فایل‌های .nodera3d در منوی File > Open و صفحه Backstage با سوییچ خودکار به محیط سه‌بعدی",
        "باز کردن فایل‌های .nodera3d و .nodera با کشیدن و رها کردن (Drag & Drop) روی پنجره برنامه و از لیست فایل‌های اخیر",
        "ثبت خودکار پسوندهای .nodera3d و .noderaview در نصب‌کننده ویندوز برای باز کردن با دابل‌کلیک",
      ],
      en: [
        "Open .nodera3d scenes directly from File > Open and Backstage with automatic switch to Nodera3D Studio",
        "Native drag-and-drop, Recent Files, and CLI/double-click launch support for .nodera3d scenes",
        "Windows installer file associations for .nodera3d and .noderaview alongside .nodera",
      ],
    },
    fixes: {
      fa: [
        "رفع نمایش داده نشدن فایل‌های .nodera3d در پنجره باز کردن اصلی برنامه و خطای باز کردن از مسیر خط فرمان",
        "حفظ پلان ۲بعدی تعبیه‌شده و تنظیم خودکار دوربین هنگام سوییچ به حالت ۳بعدی پس از باز کردن فایل",
      ],
      en: [
        "Fixed .nodera3d files missing from main File > Open dialog and ignored when launched via CLI/double-click",
        "Preserved embedded 2D floor plan texture and auto-framed orbit camera when switching into 3D mode on load",
      ],
    },
  },
  {
    version: "1.23.0",
    date: "2026-12-09",
    title: {
      fa: "ارتقای جامع حالت ۳بعدی و ترسیم فنی (انتخاب دقیق، بافت، خط تراز و نماهای اتوکد)",
      en: "Major 3D & Drafting Upgrade (Ray-Mesh Picking, Textures, Datum Lines & AutoCAD Views)",
    },
    features: {
      fa: [
        "جابجایی روان (Pan) در حالت ۳بعدی از تمام زوایا با دکمه Pan، کلید H، Shift+چپ و وسط موس",
        "انتخاب دقیق اجسام ۳بعدی با کلیک روی هر نقطه از سطح جسم (Ray-Triangle Picking)",
        "بارگذاری بافت سفارشی (Import Texture) با کنترل تکرار روی تمام اجسام ۳بعدی",
        "وارد کردن پلان ۲بعدی از ترسیم فنی به کف صحنه ۳بعدی و حذف تبدیل خودکار ۲بعدی به ۳بعدی",
        "تنظیم کامل طول، عرض، ارتفاع و تعداد پله برای دیوار، کف، ستون، پله و حجم‌ها پیش و پس از افزودن",
        "ثبت نقشه ترسیم فنی در لایه‌ها به‌صورت اسکرین‌شات PNG شفاف بدون پس‌زمینه، کادر، نوشته و حاشیه‌نویسی",
        "خط تراز افقی/عمودی (XLINE)، نماد تراز ارتفاعی (LEVEL) و خطوط تراز هوشمند (OTRACK) شبیه AutoCAD",
        "نماهای استاندارد AutoCAD (Top/Bottom/Front/Back/Left/Right و ISO) و انتخاب مقیاس در هر دو حالت ترسیم فنی و ۳بعدی",
      ],
      en: [
        "True screen-plane 3D camera panning from every angle (Pan button, H, Shift+LMB, MMB)",
        "Exact ray-triangle 3D object picking — click anywhere on any object face to select",
        "Custom image texture import with tiling scale control for 3D materials",
        "Import 2D Drafting plan as a clean 3D ground reference plane (removed auto 2D-to-3D extrude)",
        "Parametric length/width/height/steps configuration for Walls, Stairs, Columns, Floors & Primitives",
        "Transparent PNG screenshot export to Diagram/Network layers with zero background, border, title, or annotations",
        "AutoCAD-style Datum/Construction Lines (XLH/XLV), Elevation Level Marks (LEVEL), and Alignment Tracking (OTRACK)",
        "Full AutoCAD Standard Views and Scale selectors in both Drafting Mode and 3D Mode",
      ],
    },
    fixes: {
      fa: [
        "رفع مشکل انتخاب اجسام ۳بعدی (حالا کلیک روی هر بخش از بدنه جسم آن را انتخاب می‌کند).",
        "اصلاح حرکت Pan در نمای سه‌بعدی در تمام زوایا از جمله نمای بالا (TOP).",
        "حذف کادر، پس‌زمینه سفید، عنوان و حاشیه‌نویسی هنگام افزودن نقشه ترسیم فنی به لایه‌های نقشه و شبکه.",
      ],
      en: [
        "Fixed 3D object selection so clicking anywhere on an object mesh selects it accurately.",
        "Fixed 3D camera panning along screen-plane basis vectors across all camera angles including TOP view.",
        "Removed background fill, border frame, title text, and annotations when sending Drafting plans to Diagram/Network layers.",
      ],
    },
  },
  {
    version: "1.22.0",
    date: "2026-12-08",
    title: {
      en: "Nodera3D Milestone 4 — ACES PBR + Contact AO, 4K PNG Render, glTF/OBJ/STL Export, WASD Walkthrough & Turntable",
      fa: "فاز ۴ موتور سه‌بعدی Nodera3D — رندر 4K با پس‌زمینه شفاف، خروجی glTF/OBJ/STL، گشت‌وگذار WASD و Turntable",
    },
    features: {
      en: [
        "Upgraded WebGL2 PBR pipeline with ACES Filmic tone mapping, live Exposure slider, and soft floor contact ambient occlusion.",
        "Final Render to PNG at 1080p or 4K (`3840x2160`) with optional transparent background.",
        "Standard 3D Exporters in Rust (`nodera-3d::export`): self-contained glTF 2.0 (`.gltf`), Wavefront OBJ (`.obj`), and ASCII STL (`.stl`).",
        "First-Person `WASD` Walkthrough mode inside the building (`y = 1.65m`, `Q`/`E` elevation, mouse-look, `Esc` exit) plus smooth 60fps 360-degree Turntable showcase.",
      ],
      fa: [
        "ارتقای شیدر WebGL2 PBR با ACES Filmic Tone Mapping، اسلایدر Exposure زنده و سایه نرم تماس با کف (Contact AO).",
        "رندر نهایی تصویر PNG با کیفیت 1080p یا **4K (`3840x2160`)** با گزینه پس‌زمینه شفاف.",
        "خروجی‌های استاندارد سه‌بعدی در Rust: **glTF 2.0** (قابل باز کردن در Blender و Windows 3D Viewer)، **OBJ** و **STL**.",
        "حالت گشت‌وگذار اول‌شخص (**Walkthrough**) داخل ساختمان با کلیدهای `WASD` و `Q`/`E` به‌همراه انیمیشن چرخشی **Turntable 360°**.",
      ],
    },
    fixes: {
      en: [
        "Enabled `preserveDrawingBuffer` and alpha compositing on the WebGL2 context for artifact-free high-resolution PNG captures.",
      ],
      fa: [
        "فعال‌سازی بافر پایدار و کانال آلفا در WebGL2 برای خروجی بدون نقص تصاویر رندر 4K و پس‌زمینه شفاف.",
      ],
    },
  },
  {
    version: "1.21.0",
    date: "2026-12-08",
    title: {
      en: "Nodera3D Milestone 3 — 3D Camera FOV Cones, Ray-Cast Blind-Spot Analysis, Camera View, 3D Cables & Persian Labels",
      fa: "فاز ۳ موتور سه‌بعدی Nodera3D — مخروط دید ۳بعدی، تحلیل نقاط کور، نمای دوربین، کابل ۳بعدی و برچسب فارسی",
    },
    features: {
      en: [
        "Volumetric 3D Camera FOV Cones with adjustable FOV angle, range (m), and vertical tilt (plus 360-degree Fisheye coverage ring).",
        "Ray-Casting Blind-Spot & Coverage Analysis (`n3d_analyze_coverage`): casts rays from every active 3D camera against all Walls and Columns, highlighting covered zones (green), multi-camera overlap (cyan), and blind spots (red) with live coverage %.",
        "Simulated CCTV Camera View (`Cam View`): snaps the WebGL2 viewport directly into the selected camera lens with live REC HUD (IP, model, FOV, range).",
        "Automatic 3D Ceiling-Tray Cable Routing (`3D Cable`) with real-world 3D length calculation in meters for BOM.",
        "3D Persian/RTL Equipment Billboard Labels displaying device name, IP, model, and status.",
      ],
      fa: [
        "مخروط دید ۳بعدی حجمی و شفاف برای دوربین‌ها با تنظیم زاویه FOV، برد متری و شیب عمودی (به‌همراه پوشش ۳۶۰ درجه برای Fisheye).",
        "تحلیل پوشش دید و نقاط کور با Ray Casting با در نظر گرفتن دیوارها و ستون‌ها: نمایش نقاط پوشش‌داده‌شده (سبز)، هم‌پوشانی چنددوربین (فیروزه‌ای) و نقاط کور (قرمز) به‌همراه درصد پوشش.",
        "نمای شبیه‌سازی‌شده از دید دوربین مداربسته (`نمای دوربین`) با HUD زنده شامل نام، IP، مدل، زاویه دید و برد.",
        "مسیریابی خودکار کابل سه‌بعدی روی سینی سقف (`کابل ۳بعدی`) با محاسبه دقیق متراژ واقعی کابل به متر.",
        "برچسب‌های شناور ۳بعدی (Billboard) با پشتیبانی کامل فارسی/RTL برای نمایش نام، IP و وضعیت تجهیزات.",
      ],
    },
    fixes: {
      en: [
        "Added Escape shortcut to exit Simulated Camera View or 3D Cable routing mode cleanly.",
      ],
      fa: [
        "افزودن کلید Esc برای خروج سریع از نمای دوربین یا حالت کابل‌کشی سه‌بعدی.",
      ],
    },
  },
  {
    version: "1.20.0",
    date: "2026-12-08",
    title: {
      en: "Nodera3D Milestone 2 (Buildings, Auto-Extrude 2D Plan, Rack & CCTV Models) + Critical Drafting Fixes",
      fa: "فاز ۲ موتور سه‌بعدی Nodera3D (ساختمان، تبدیل پلان ۲بعدی به ۳بعدی، رک و دوربین) + رفع کامل باگ‌های ترسیم فنی",
    },
    features: {
      en: [
        "Nodera3D Architectural Building Tools: Walls with analytical Door & Window Boolean cutouts, Floor/Roof slabs, Columns, and parametric multi-step Stairs.",
        "One-click **Extrude 2D Plan to 3D** (`n3d_extrude_from_drafting`): turns Drafting Mode walls, floor extents, racks, switches, and CCTV blocks directly into a 3D building.",
        "Built-in parametric low-poly equipment library: 19-inch 42U Rack, 24-port Switch, 2U Server, UPS, NVR, Bullet/Dome/PTZ/Fisheye Cameras, Wi-Fi AP, and Desk+Monitor.",
        "Added 4-direction navigation compass (`Up`/`Down`/`Left`/`Right` + `TOP`) in Drafting Mode and two-way Layer synchronization between Drafting and Diagram/Network modes.",
      ],
      fa: [
        "ابزارهای ساختمان سه‌بعدی: دیوار با برش خودکار (Boolean) درب و پنجره، کف/سقف، ستون و راه‌پله پارامتریک چندپله‌ای.",
        "تبدیل یک‌کلیک **پلان ۲بعدی به ساختمان ۳بعدی**: تبدیل خودکار دیوارها، کف و بلوک‌های رک/سوئیچ/دوربین حالت ترسیم فنی به مدل سه‌بعدی.",
        "کتابخانه مدل‌های پارامتریک داخلی: رک ۴۲ یونیت ۱۹ اینچ، سوئیچ ۲۴ پورت، سرور 2U، UPS، NVR، دوربین‌های بولت/دام/PTZ/Fisheye، اکسس‌پوینت و میز مانیتور.",
        "افزودن دکمه‌های جهت‌نما (بالا، پایین، راست، چپ و TOP) در ترسیم فنی و همگام‌سازی کامل افزودن/حذف لایه‌ها با حالت‌های نقشه و شبکه.",
      ],
    },
    fixes: {
      en: [
        "Fixed `cad_query_viewport` and `cad_snap_point` IPC parameter names so Drafting Mode drawing, OSNAP, and Layer Manager work cleanly with zero errors.",
        "Changed Drafting floor plan integration to register as a dedicated layer in Diagram/Network, removed the unused dropdown, and restricted the Command Line strictly to Drafting Mode.",
      ],
      fa: [
        "رفع کامل خطای `cad_query_viewport` و `cad_snap_point` — اکنون رسم تمام خطوط و اشکال، OSNAP و مدیریت لایه‌ها در ترسیم فنی بدون خطا کار می‌کنند.",
        "اصلاح دکمه انتقال نقشه به «ثبت در لایه نقشه/شبکه»، حذف لیست کشویی خالی و مخفی کردن خط فرمان در حالت‌های نقشه و شبکه (مختص ترسیم فنی).",
      ],
    },
  },
  {
    version: "1.19.0",
    date: "2026-12-08",
    title: {
      en: "Nodera3D Milestone 1 — Lightweight 3D Modeler, WebGL2 PBR Viewport & Interactive Gizmos",
      fa: "فاز ۱ موتور سه‌بعدی Nodera3D — مدل‌ساز سبک، رندر WebGL2 PBR و گیزماهای تعاملی",
    },
    features: {
      en: [
        "New pure-Rust `crates/nodera-3d` scene graph, parametric primitive mesh generator (Box, Cylinder, Sphere, Cone, Plane, Pyramid), ray-AABB/triangle intersection, PBR materials, lights, and multi-step Undo/Redo.",
        "Zero-dependency hardware-accelerated WebGL2 PBR Viewport (`Viewport3DWorkspace`) with Shaded, Shaded+Edges, Wireframe, and X-Ray display modes.",
        "Smooth Orbit (`Alt+LMB`/`RMB`), Pan (`MMB`/`Shift+RMB`), Zoom, Perspective/Orthographic toggle, ViewCube (`ISO`/`TOP`/`FRONT`/`LEFT`), and Focus (`F`).",
        "Interactive 3D Transform Gizmos (`W` Move, `E` Rotate, `R` Scale) with draggable X/Y/Z handles, Scene Explorer, and live PBR Material Editor (6 built-in presets) unified with Nodera's Light & Dark themes.",
      ],
      fa: [
        "هسته سه‌بعدی جدید `crates/nodera-3d` به زبان Rust شامل گراف صحنه سبک، تولیدکننده مش پارامتریک (مکعب، استوانه، کره، مخروط، صفحه، هرم)، Raycast، متریال PBR و Undo/Redo چندمرحله‌ای.",
        "موتور رندر شتاب‌دار WebGL2 بدون وابستگی سنگین با حالت‌های نمایش Shaded، Shaded+Edges، Wireframe و X-Ray.",
        "کنترل روان دوربین (Orbit، Pan، Zoom)، جابجایی Perspective/Orthographic، نماهای سریع (`ISO`/`TOP`/`FRONT`/`LEFT`) و کلید فوکوس (`F`).",
        "گیزماهای تعاملی سه‌بعدی (`W` انتقال، `E` چرخش، `R` مقیاس) با محورهای قابل کشیدن X/Y/Z، پنل Scene Explorer و ویرایشگر متریال PBR (با ۶ متریال آماده) کاملاً هم‌تم با Nodera.",
      ],
    },
    fixes: {
      en: [
        "Added 4th top header mode pill (`3D`) alongside Diagram, Network, and Drafting with isolated per-mode camera state.",
      ],
      fa: [
        "افزودن دکمه چهارم (`سه‌بعدی 3D`) به سوئیچ بالای برنامه در کنار نقشه، شبکه و ترسیم فنی.",
      ],
    },
  },
  {
    version: "1.18.0",
    date: "2026-12-08",
    title: {
      en: "Drafting Mode Milestone 4 — Network Mode Integration, Auto Cable BOM, Image Underlay Calibration & Unified Nodera Theme",
      fa: "فاز ۴ حالت ترسیم فنی — یکپارچگی با حالت شبکه، متراژ خودکار کابل در BOM، کالیبراسیون زیرلایه تصویر و ظاهر یکپارچه Nodera",
    },
    features: {
      en: [
        "Unified Drafting Mode UI completely with Nodera's native Light & Dark theme tokens (`--bg`, `--panel`, `--panel-alt`, `--border`, `--accent`, `Vazirmatn` + `Exo 2`), including theme-aware Canvas2D background with instant Light/Dark canvas toggle.",
        "One-click **Send to Network** (`SENDTONET`): exports the active CAD floor plan as a true-scale vector underlay (`pixels_per_meter` computed directly from CAD units) straight into Network Mode for accurate camera FOV range and device placement.",
        "Automatic real-scale **Cable Length BOM** in `nodera-io`: aggregates routed cable runs in meters per cable type using the calibrated floor plan scale.",
        "Image Underlay (`IMAGEATTACH`) with opacity control and 2-point **Scale Calibration** (`CALIBRATE`) to trace architectural floor plans at 1:1 real-world scale.",
      ],
      fa: [
        "یکپارچه‌سازی کامل ظاهر حالت ترسیم فنی (نوار ابزار، پنل‌ها، خط فرمان و نوار وضعیت) با تم روشن و تاریک اصلی Nodera به‌همراه بوم تطبیقی (و دکمه تغییر سریع بوم روشن/تیره).",
        "انتقال یک‌کلیک نقشه CAD به حالت شبکه (`ارسال به شبکه` / `SENDTONET`): تبدیل خودکار پلان به زیرلایه برداری با مقیاس واقعی متری (`pixels_per_meter`) برای تنظیم دقیق برد دوربین‌ها و چیدمان تجهیزات.",
        "محاسبه خودکار **متراژ واقعی کابل‌ها در BOM** (پیش‌نمایش، CSV و Excel) بر اساس طول مسیر کابل و مقیاس واقعی نقشه.",
        "ورود زیرلایه تصویر (`IMAGEATTACH`) با تنظیم شفافیت و **کالیبراسیون مقیاس دونقطه‌ای** (`CALIBRATE`) برای ترسیم دقیق ۱:۱ روی عکس یا اسکن پلان.",
      ],
    },
    fixes: {
      en: [
        "Automatically adapts light-colored CAD layers (such as white `Walls` or `0`) to crisp dark ink when displayed on Nodera's Light Canvas or Paper Space.",
      ],
      fa: [
        "تطبیق خودکار رنگ خطوط روشن (مثل لایه دیوارها) به رنگ تیره و خوانا در حالت بوم روشن Nodera و فضای کاغذ (Paper Space).",
      ],
    },
  },
  {
    version: "1.17.0",
    date: "2026-12-08",
    title: {
      en: "Drafting Mode Milestone 3 (Blocks, Hatch, RTL Text, Paper Space & DXF 2013/PDF) + Windows Taskbar Maximize Fix",
      fa: "فاز ۳ حالت ترسیم فنی (بلوک‌ها، هاشور، متن فارسی، Paper Space و DXF/PDF) + رفع کامل باگ تمام‌صفحه زیر تسک‌بار",
    },
    features: {
      en: [
        "Built-in Block Library (`DOOR_90`, `WINDOW_120`, `CAMERA_BULLET`, `CAMERA_DOME`, `RACK_19`, `SWITCH_24`, `OUTLET_220V`) + custom `BLOCK` (`B`), `INSERT` (`I`), `EXPLODE` (`X`), and interactive Block Palette.",
        "Hatch engine (`H`) with ANSI31, ANSI32, ANSI37, ISO02, Solid, and Grid patterns.",
        "Single-line `TEXT` (`T`) and multiline `MTEXT` (`MT`) with full Persian/RTL rendering in `Vazirmatn` + `Exo 2`.",
        "Paper Space `Layout1` sheet view with A4/A3/A2/A1 frame, scaled Viewport (`1:20`, `1:50`, `1:100`, `1:200`), and Title Block.",
        "Standard ASCII DXF 2013 (`AC1027`) Import & Export (`DXFIN`/`DXFOUT`), vector SVG Export (`SVGOUT`), vector Print/Save-to-PDF (`PLOT`), native `.nodcad` save/load, and DWG free converter guidance.",
      ],
      fa: [
        "کتابخانه داخلی بلوک‌ها (درب، پنجره، دوربین بولت/دام، رک ۱۹ اینچ، سوئیچ، پریز برق) به همراه ساخت بلوک سفارشی (`BLOCK`)، درج (`INSERT`)، تجزیه (`EXPLODE`) و پنل Block Palette.",
        "ابزار هاشور (`HATCH` / `H`) با الگوهای استاندارد ANSI31، ANSI32، ANSI37، ISO02، Solid و Grid.",
        "متن تک‌خطی (`TEXT`) و چندخطی (`MTEXT`) با پشتیبانی کامل فارسی و RTL با فونت وزیرمتن.",
        "فضای کاغذ (Paper Space / `Layout1`) با قاب استاندارد A4/A3/A2/A1، تنظیم مقیاس Viewport (`1:20` تا `1:200`) و Title Block.",
        "ورود و خروج استاندارد DXF 2013 (`AC1027`)، خروجی برداری SVG، چاپ / خروجی PDF برداری (`PLOT`)، ذخیره و بارگذاری بومی `.nodcad` و راهنمای تبدیل رایگان DWG به DXF.",
      ],
    },
    fixes: {
      en: [
        "Fixed Windows frameless maximized window extending underneath the Windows taskbar by clamping maximize and startup geometry strictly to `monitor.work_area()`.",
      ],
      fa: [
        "رفع کامل مشکل رفتن پنجره تمام‌صفحه برنامه زیر تسک‌بار ویندوز با تنظیم دقیق ابعاد پنجره روی ناحیه قابل‌استفاده مانیتور (`monitor.work_area()`) در تمام حالت‌ها.",
      ],
    },
  },
  {
    version: "1.16.0",
    date: "2026-12-08",
    title: {
      en: "Drafting Mode Milestone 2 — Full Modify Engine, Interactive Grips & Associative Dimensions",
      fa: "فاز ۲ حالت ترسیم فنی — موتور ویرایش کامل، Grips تعاملی و اندازه‌گذاری هوشمند",
    },
    features: {
      en: [
        "Complete double-precision Rust Modify engine (`nodera-cad::modify`) with atomic Undo/Redo: Move (`M`), Copy (`CO`), Rotate (`RO`), Scale (`SC`), Mirror (`MI`), Offset (`O`), Trim (`TR`), Extend (`EX`), Fillet (`F`), Chamfer (`CHA`), Break (`BR`), Join (`J`), Explode (`X`), Stretch (`S`), Rectangular/Polar/Path Array (`AR`), Align (`AL`), Lengthen (`LEN`), Divide (`DIV`), Measure (`ME`), Match Properties (`MA`), and Pedit (`PE`).",
        "Interactive AutoCAD Grips: blue handles on selected entities, click any handle for hot-grip stretch/move with OSNAP, Ortho, and live Dynamic Input.",
        "Selection Cycling popup for overlapping geometry, Quick Select (`QSELECT`), Select All (`Ctrl+A`), and seamless Noun-Verb / Verb-Noun selection.",
        "Full Dimension & Annotation suite on the Annotate Ribbon: Linear (`DLI`), Aligned (`DAL`), Angular (`DAN`), Radius (`DRA`), Diameter (`DDI`), Arc Length (`DAR`), Ordinate (`DOR`), Baseline (`DBA`), Continue (`DCO`), Quick Dim (`QDIM`), editable DimStyle (`D`), and Associative Dimensions that auto-update when geometry moves or grips are dragged.",
      ],
      fa: [
        "موتور ویرایش کامل Rust با دقت `f64` و Undo/Redo اتمی: انتقال (`M`)، کپی (`CO`)، چرخش (`RO`)، مقیاس (`SC`)، آینه (`MI`)، آفست (`O`)، برش (`TR`)، امتداد (`EX`)، فیلت (`F`)، پخ (`CHA`)، شکست (`BR`)، اتصال (`J`)، تجزیه (`X`)، کشش (`S`)، آرایه مستطیلی/قطبی/مسیری (`AR`)، هم‌ترازی (`AL`)، تغییر طول (`LEN`)، تقسیم (`DIV`)، اندازه‌گذاری نقطه‌ای (`ME`)، تطبیق ویژگی (`MA`) و ویرایش چندخطی (`PE`).",
        "گیره‌های تعاملی AutoCAD (Grips): نمایش مربع‌های آبی روی موجودیت انتخاب‌شده و امکان کشیدن/جابجایی مستقیم با OSNAP، Ortho و Dynamic Input.",
        "منوی Selection Cycling برای انتخاب دقیق موجودیت‌های روی‌هم‌افتاده، Quick Select (`QSELECT`)، انتخاب همه (`Ctrl+A`) و انتخاب پیشینی/پسینی.",
        "مجموعه کامل اندازه‌گذاری در نوار Annotate: خطی (`DLI`)، هم‌راستا (`DAL`)، زاویه (`DAN`)، شعاع (`DRA`)، قطر (`DDI`)، طول کمان (`DAR`)، مختصات (`DOR`)، مبنا (`DBA`)، ادامه (`DCO`)، سریع (`QDIM`)، ویرایشگر DimStyle (`D`) و اندازه‌گذاری Associative که با تغییر هندسه به‌طور خودکار به‌روز می‌شود.",
      ],
    },
    fixes: {
      en: [
        "Added atomic Modify undo entries in `nodera-cad` so transformations, grip edits, and associative dimension updates revert in a single step.",
      ],
      fa: [
        "افزودن ثبت اتمی Undo برای تمام عملیات ویرایش، Grips و به‌روزرسانی خودکار Dimensionها.",
      ],
    },
  },
  {
    version: "1.15.0",
    date: "2026-12-08",
    title: {
      en: "Drafting Mode (AutoCAD-faithful 2D CAD Engine — Milestone 1)",
      fa: "حالت ترسیم فنی (موتور CAD دقیق شبیه AutoCAD — فاز ۱)",
    },
    features: {
      en: [
        "New pure-Rust `nodera-cad` double-precision (`f64`) geometric kernel with zero-dependency 2D R-tree spatial index, multi-step Undo/Redo + Undo Mark, and 14 Tauri IPC commands.",
        "AutoCAD-faithful Drafting Mode workspace: dark Canvas2D viewport, full-screen Crosshair, ViewCube, adaptive Grid (F7), Zoom (Wheel, Extents `ZE`, Window `ZW`, Previous `ZP`), and Middle-Mouse Pan (`P`).",
        "Drawing & selection primitives: Line (`L`), Polyline (`PL`), Circle (`C`), 3-Point Arc (`A`), Rectangle (`REC`), Point, Erase (`E`), plus Window (blue) and Crossing (green) box selection.",
        "Precision drafting engine: Object Snap (`F3` — Endpoint, Midpoint, Center, Node, Quadrant, Intersection, Perpendicular, Nearest) with geometric markers, Ortho (`F8`), Polar Tracking (`F10`), Grid Snap (`F9`), Dynamic Input (`F12`), and real-scale coordinate entry (`x,y`, `@dx,dy`, `@dist<angle`, direct distance).",
        "AutoCAD Command Line with history (`↑`/`↓`), Tab auto-complete, standard aliases, Enter/Space repeat, Layer Manager (On/Off, Freeze, Lock, Color, Linetype, Lineweight, 9 prebuilt layers), and Properties panel.",
      ],
      fa: [
        "هسته هندسی جدید `nodera-cad` به زبان Rust با دقت `f64`، ایندکس فضایی R-tree برای کار با هزاران موجودیت، Undo/Redo چندمرحله‌ای + Undo Mark و ۱۴ فرمان Tauri IPC.",
        "محیط کامل ترسیم فنی شبیه AutoCAD: بوم تیره Canvas2D، Crosshair تمام‌صفحه، ViewCube، شبکه تطبیقی (F7)، زوم (اسکرول، `ZE`، `ZW`، `ZP`) و جابجایی با دکمه وسط موس (`P`).",
        "ابزارهای ترسیم و انتخاب: خط (`L`)، چندخطی (`PL`)، دایره (`C`)، کمان سه‌نقطه‌ای (`A`)، مستطیل (`REC`)، نقطه، پاک‌کن (`E`) و انتخاب جعبه‌ای Window (آبی) و Crossing (سبز).",
        "ابزارهای دقت مهندسی: Object Snap کامل (`F3` شامل Endpoint، Midpoint، Center، Node، Quadrant، Intersection، Perpendicular، Nearest) با نشانگر هندسی، Ortho (`F8`)، Polar Tracking (`F10`)، Grid Snap (`F9`)، Dynamic Input (`F12`) و ورود مختصات (`x,y`، `@dx,dy`، `@dist<angle` و فاصله مستقیم).",
        "خط فرمان AutoCAD با تاریخچه (`↑`/`↓`)، تکمیل خودکار با `Tab`، مخفف‌های استاندارد، تکرار دستور با `Enter`/`Space`، مدیریت لایه‌ها (۹ لایه آماده، On/Off، Freeze، Lock، رنگ، Linetype، Lineweight) و پنل Properties.",
      ],
    },
    fixes: {
      en: [
        "Unified Drafting Mode cleanly into Nodera's top mode switcher alongside Diagram and Network.",
      ],
      fa: [
        "یکپارچه‌سازی تمیز حالت ترسیم فنی در سوئیچ بالای برنامه در کنار حالت‌های نقشه و شبکه.",
      ],
    },
  },
  {
    version: "1.14.3",
    date: "2026-12-06",
    title: {
      en: "Reliable DWG SVG/DXF Decoding & Smooth AutoCAD 2D Drawing (Drag + Click)",
      fa: "رفع کامل نمایش نقشه‌های DWG و روان‌سازی کامل نقشه‌کشی معماری (کشیدن و کلیک)",
    },
    features: {
      en: [
        "Added 3-tier offline DWG decoding pipeline: XML-sanitized vector SVG (escaping `&` in AutoCAD labels like `AHU-F10&G1`), automatic LibreDWG→DXF Rust fallback, and embedded preview fallback.",
        "AutoCAD 2D mode now supports continuous wall/line chaining (continue from the previous endpoint, Right-Click or Esc to finish), green OSNAP endpoint snapping, BOTH drag & click-click drawing, and enhanced double-pane Windows with wall cutouts.",
        "Dedicated CAD Tools Right Sidebar (auto-collapsing the left Inspector in CAD mode) with Draw, Architecture (Door, Window, Column, Stair), Annotate, and Precision tools.",
        "Universal Command Line Bar (`/` or `Ctrl+K`) across all 3 modes (CAD drafting & exact meter lengths, Diagram `add`/`connect`/`import`, Network `validate`/`ping`/`nvr`/`bom`) plus full CLI Guide in Settings.",
        "Collapsible left and right sidebars: toggle either panel anytime with edge chevron tabs.",
      ],
      fa: [
        "پردازش سه‌لایه و مطمئن فایل‌های DWG: پاکسازی کامل XML (رفع باگ کاراکتر `&` در برچسب‌های نقشه)، تبدیل خودکار به DXF در صورت نیاز و پیش‌نمایش داخلی.",
        "رسم پیوسته شبیه AutoCAD (ادامه دیوار/خط از نقطه قبلی تا زدن راست‌کلیک یا Esc)، آهنربای اتصال دقیق به نقاط انتهایی (OSNAP مربع سبز)، پشتیبانی همزمان از «کشیدن موس» و «کلیک‌کلیک» و پنجره دولایه با برش دیوار.",
        "انتقال و گسترش ابزارهای نقشه‌کشی CAD به پنل سمت راست (همراه با بسته‌شدن خودکار پنل سمت چپ در حالت CAD) و افزودن ابزارهای ستون (Column) و راه‌پله (Stair).",
        "خط فرمان سراسری (کلید `/` یا `Ctrl+K`) برای هر ۳ حالت برنامه (معماری و ورود طول دقیق متری، افزودن سریع تجهیزات در نقشه، و تست پینگ/بررسی شبکه) به همراه راهنمای کامل در تنظیمات.",
        "امکان باز و بسته کردن پنل‌های چپ و راست با دکمه‌های لبه بوم در تمام حالت‌ها.",
      ],
    },
    fixes: {
      en: [
        "Fixed DWG files importing as blank due to unescaped `&` characters and percentage `width`/`stroke-width` attributes in LibreDWG's SVG output.",
        "Fixed CAD drawing mode intermittently failing when clicking over existing shapes/walls or when a locked floor-plan layer was active.",
      ],
      fa: [
        "رفع کامل نمایش ندادن نقشه‌های DWG پس از انتخاب فایل (به علت کاراکترهای `&` و مقیاس درصدی در SVG خروجی).",
        "رفع خطای «لایه فعال قفل یا مخفی است» و باگ یک‌درمیان عمل کردن رسم دیوار/اتاق در حالت معماری CAD.",
      ],
    },
  },
  {
    version: "1.14.2",
    date: "2026-12-06",
    title: {
      en: "Built-in Offline AutoCAD DWG & Binary DXF Engine (Zero External Tools)",
      fa: "موتور داخلی و آفلاین خواندن مستقیم AutoCAD DWG و Binary DXF (بدون نیاز به هیچ برنامه جانبی)",
    },
    features: {
      en: [
        "Bundled LibreDWG WebAssembly engine directly inside Nodera: open any AutoCAD .dwg (R13–R2024) or binary .dxf floor plan out-of-the-box with full vector precision and zero external converters.",
        "Automatic CAD dark/light stroke normalization and embedded thumbnail fallback for non-standard DWG files.",
      ],
      fa: [
        "تعبیه کامل موتور LibreDWG WebAssembly داخل خود Nodera: باز کردن مستقیم فایل‌های AutoCAD .dwg و Binary .dxf به‌صورت وکتور کامل و آفلاین بدون نیاز به نصب ODA یا AutoCAD.",
        "تطبیق خودکار رنگ خطوط نقشه با تم دارک و لایت و پشتیبانی از پیش‌نمایش داخلی برای فایل‌های DWG خاص.",
      ],
    },
    fixes: {
      en: [
        "Eliminated the external ODAFileConverter / dwg2dxf dependency error when importing .dwg files on Windows.",
      ],
      fa: [
        "رفع کامل خطای نیاز به نصب ODA File Converter یا dwg2dxf هنگام باز کردن فایل‌های .dwg.",
      ],
    },
  },
  {
    version: "1.14.1",
    date: "2026-12-06",
    title: {
      en: "Independent Camera FOV Cone Rotation (Fixed Upright Camera Body)",
      fa: "چرخش مستقل زاویه دید دوربین (بدون چرخش آیکون دوربین)",
    },
    features: {
      en: [
        "Added a cyan FOV Aim Handle at the tip of the camera's viewing cone: drag it to rotate only the FOV direction 360° (hold Shift for 15° steps) while the camera icon and ports stay upright.",
        "Added dedicated Camera FOV controls in the Inspector: Show/Hide FOV toggle, FOV Direction (°), FOV Opening Angle (15°–360°), and FOV Range (meters).",
      ],
      fa: [
        "افزودن دستگیره فیروزه‌ای روی نوک مخروط دید دوربین: با کشیدن آن فقط جهت دید (FOV) ۳۶۰ درجه می‌چرخد (با Shift پله‌های ۱۵ درجه) و آیکون و پورت‌های دوربین همیشه صاف و ثابت می‌مانند.",
        "افزودن تنظیمات مستقیم زاویه دید دوربین در پنل مشخصات: نمایش/مخفی کردن دید، جهت دید (°)، زاویه بازشدگی (۱۵ تا ۳۶۰ درجه) و برد دید (متر).",
      ],
    },
    fixes: {
      en: [
        "Fixed rotating cameras accidentally spinning the camera body and ports instead of aiming the viewing cone.",
        "Added full 360° circular FOV rendering on the canvas for Fisheye cameras.",
      ],
      fa: [
        "رفع چرخیدن بدنه و پورت‌های دوربین هنگام تنظیم زاویه دید.",
        "پشتیبانی کامل از رندر مخروط دایره‌ای ۳۶۰ درجه روی بوم برای دوربین‌های فیش‌آی (Fisheye).",
      ],
    },
  },
  {
    version: "1.14.0",
    date: "2026-12-06",
    title: {
      en: "Universal CAD/DWG/GIS Map Import, Manual Cable Paths & Basic AutoCAD 2D Mode",
      fa: "پشتیبانی DWG و همه فرمت‌های نقشه، مسیر دستی کابل‌ها و حالت نقشه‌کشی معماری AutoCAD",
    },
    features: {
      en: [
        "Universal Map & CAD Import: Added AutoCAD .dwg support (auto-detecting ODAFileConverter / dwg2dxf with embedded PNG preview fallback), GeoJSON/JSON site maps, plus BMP, GIF, and TIFF alongside DXF, PDF, SVG, PNG, JPG, and WEBP.",
        "Manual Cable Routing Mode: Toggle between Smart Auto and Manual Path in the Connect tool to click custom cable bends/waypoints along walls and trays, plus draggable cyan waypoint handles on selected cables.",
        "New Basic AutoCAD 2D Architectural Mode (📐 AutoCAD 2D): Draw double-line Walls (10/20/30cm), Lines, Rooms/Rectangles, Circles, Doors (90° swing arc), Windows, Metric Dimensions, and Room Labels with Ortho (90°) lock and live metric readouts.",
      ],
      fa: [
        "پشتیبانی جامع از همه فرمت‌های نقشه و CAD: افزودن پشتیبانی فایل‌های AutoCAD .dwg (با تبدیل خودکار از طریق ODA/LibreDWG و استخراج پیش‌نمایش داخلی)، نقشه‌های GIS (.geojson/.json) و فرمت‌های BMP/GIF/TIFF در کنار DXF، PDF، SVG، PNG، JPG و WEBP.",
        "حالت ترسیم دستی مسیر کابل‌ها: امکان انتخاب بین «⚡ هوشمند» و «✏️ مسیر دستی» در ابزار اتصال تا مسیر کابل را نقطه به نقطه روی دیوارها و سینی کابل بکشید و نقاط شکست را با دستگیره‌های فیروزه‌ای جابه‌جا کنید.",
        "حالت جدید نقشه‌کشی ساختمانی (📐 معماری CAD): ابزارهای پایه AutoCAD شامل دیوار دوخطی (۱۰/۲۰/۳۰ سانت)، خط، اتاق/مستطیل، دایره، درب، پنجره، اندازه‌گذاری متریک، نام اتاق و قفل عمودکش Ortho.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.13.0",
    date: "2026-12-06",
    title: {
      en: "Nodera-Identical 3-Pane Read-Only HTML Studio Viewer (Removed .exe Export)",
      fa: "بازطراحی خروجی HTML دقیقاً مشابه استودیو Nodera و حذف خروجی EXE",
    },
    features: {
      en: [
        "Redesigned the zero-install Read-Only HTML Client Viewer (.html) to match Nodera's exact 3-pane Studio UI: top header with Diagram/Network mode toggle, Dark/Light theme, FA/EN switcher, infinite dot-grid canvas with cursor-anchored zoom & floating ZoomControls, left panel (Layers with opacity, searchable Devices & Cables), and right panel (Read-Only Inspector with clickable connected links, animated Ping & Path Tracer, Camera->NVR test, Network Validation & BOM breakdown).",
      ],
      fa: [
        "بازطراحی کامل خروجی فقط‌خواندنی HTML (.html) دقیقاً مشابه محیط استودیوی Nodera: هدر بالا با سوییچ نقشه/شبکه، تم تاریک/روشن و زبان فارسی/انگلیسی، بوم نقطه‌دار با زوم روی نشانگر ماوس و کنترل زوم شناور، پنل چپ (لایه‌ها با شفافیت، لیست قابل جستجوی تجهیزات و کابل‌ها) و پنل راست (مشخصات فقط‌خواندنی با لینک‌های متصل، تست پینگ با انیمیشن مسیر، تست دوربین به NVR، بررسی خطاهای شبکه و BOM).",
      ],
    },
    fixes: {
      en: [
        "Removed standalone .exe export to keep client handoff clean, portable, and free of antivirus/SmartScreen warnings.",
      ],
      fa: [
        "حذف کامل خروجی .exe برای تحویل تمیز، سبک و بدون هشدار آنتی‌ویروس/SmartScreen به شرکت‌ها.",
      ],
    },
  },
  {
    version: "1.12.1",
    date: "2026-12-06",
    title: {
      en: "Camera FOV Lens Lockstep Fix & Photoshop-Style Active Layers",
      fa: "رفع جداشدن زاویه دید دوربین هنگام چرخش و سیستم لایه فعال شبیه فتوشاپ",
    },
    features: {
      en: [
        "Photoshop-style Active Layer Selection: click any layer to make it active (new devices are drawn directly inside the selected active layer), double-click to rename, reorder layers Up/Down (▲/▼), select all items in a layer (◎), adjust per-layer opacity, and delete layers cleanly with full Undo support.",
      ],
      fa: [
        "سیستم لایه فعال شبیه فتوشاپ: با کلیک روی هر لایه آن لایه فعال می‌شود (تجهیزات جدید مستقیم داخل همان لایه اضافه می‌شوند)، دابل‌کلیک برای تغییر نام، جابه‌جایی ترتیب لایه‌ها بالا/پایین (▲/▼)، انتخاب همه تجهیزات یک لایه (◎)، تنظیم شفافیت و حذف کامل لایه با پشتیبانی Undo.",
      ],
    },
    fixes: {
      en: [
        "Fixed camera FOV cone apex detaching from the camera lens when rotating off-center cameras (such as Bullet cameras) — the lens origin now rotates in exact lockstep with the camera on the canvas, SVG/PNG/PDF exports, and HTML Viewer.",
      ],
      fa: [
        "رفع کامل جداشدن نوک مخروط زاویه دید (FOV) از لنز دوربین هنگام چرخاندن دوربین‌هایی مثل دوربین بولت؛ اکنون راس زاویه دید دقیقاً چسبیده به لنز دوربین روی بوم، خروجی SVG/PNG/PDF و نمایشگر HTML می‌چرخد.",
      ],
    },
  },
  {
    version: "1.12.0",
    date: "2026-12-06",
    title: {
      en: "Self-Contained Read-Only Windows Executable Export (.exe)",
      fa: "خروجی فایل اجرایی مستقل و غیرقابل ویرایش ویندوز (.exe)",
    },
    features: {
      en: [
        "Added Standalone Read-Only App (.exe) export in both the top Export menu and File Backstage: packages your diagram, CAD/PDF floor plans, layers, and equipment specs into a single zero-install Windows .exe that opens directly in locked Read-Only Viewer Mode with live Ping, Path Trace, Dark/Light theme, and layer opacity controls.",
      ],
      fa: [
        "افزودن خروجی «📦 فایل اجرایی مستقل بدون نصب (.exe)» در منوی خروجی هدر و بخش فایل: کل نقشه، پلان‌های CAD/PDF، لایه‌ها و مشخصات تجهیزات را داخل یک فایل اجرایی مستقل ویندوز بسته‌بندی می‌کند تا کارفرما بدون نصب Nodera فقط با دابل‌کلیک آن را در حالت فقط‌خواندنی با لایه‌ها، مشخصات IP و تست پینگ واقعی ببیند.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.11.2",
    date: "2026-12-05",
    title: {
      en: "Enhanced Zero-Install HTML Client Viewer (Dark/Light, Cable Inspector, Search & Cam->NVR Test)",
      fa: "ارتقای نمایشگر کلاینت بدون نصب HTML (تم تاریک/روشن، انتخاب کابل‌ها، جستجو و تست دوربین‌ها)",
    },
    features: {
      en: [
        "Added Dark/Light theme switcher to the standalone zero-install HTML Client Viewer (auto-adjusting CAD/PDF floor plan inversion).",
        "Added clickable cable selection with glowing highlight, dedicated Cables list tab with live filtering, equipment/IP search, BOM summary, and one-click Camera->NVR Ping reachability test.",
      ],
      fa: [
        "افزودن دکمه تغییر تم تاریک/روشن در فایل خروجی کلاینت بدون نصب (.html) با تنظیم خودکار رنگ نقشه‌های CAD/PDF.",
        "افزودن قابلیت کلیک و انتخاب مستقیم کابل‌ها با هایلایت، تب اختصاصی لیست و فیلتر کابل‌ها، جستجوی سریع تجهیز/IP، خلاصه BOM و تست یک‌کلیک اتصال همه دوربین‌ها به NVR.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.11.1",
    date: "2026-12-05",
    title: {
      en: "Header Export Menu Shortcuts for Read-Only Viewers",
      fa: "افزودن دو خروجی فقط‌خواندنی به منوی خروجی هدر",
    },
    features: {
      en: [
        "Added Read-Only Viewer (.noderaview) and Interactive Web Viewer (.html) directly to the top header Export dropdown menu.",
      ],
      fa: [
        "افزودن مستقیم گزینه‌های «نمایشگر فقط‌خواندنی (.noderaview)» و «نمایشگر تعاملی وب (.html)» به منوی کشویی خروجی در هدر بالا.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.11.0",
    date: "2026-12-05",
    title: {
      en: "Read-Only Interactive Viewer Formats (.noderaview & Standalone .html)",
      fa: "فرمت‌های خروجی فقط‌خواندنی و تعاملی (.noderaview و نمایشگر وب .html)",
    },
    features: {
      en: [
        "Added locked Read-Only Nodera Viewer export (.noderaview): opens in strict Read-Only Viewer Mode with full access to all layers (visibility & opacity), equipment IP/MAC/model inspection, and live Ping/Path Trace/Validation — with all editing disabled.",
        "Added Standalone Interactive Web Viewer export (.html): self-contained offline HTML file that opens in any desktop or mobile browser with pan/zoom, layer visibility & opacity sliders, read-only equipment & cable specs, and built-in Ping & Path Trace simulator.",
      ],
      fa: [
        "افزودن فرمت خروجی فقط‌خواندنی (.noderaview): هنگام باز شدن در Nodera برنامه در حالت قفل‌شده (Read-Only Viewer) باز می‌شود و امکان مشاهده همه لایه‌ها و شفافیت، بررسی IP و مشخصات تجهیزات و اجرای تست پینگ و مسیریابی بدون امکان ویرایش فراهم است.",
        "افزودن خروجی نمایشگر تعاملی تحت وب (.html): یک فایل مستقل آفلاین که در هر مرورگری (ویندوز، مک، موبایل) بدون نصب Nodera باز می‌شود و شامل زوم/پن، کنترل لایه‌ها و شفافیت، مشخصات فقط‌خواندنی تجهیزات/کابل‌ها و شبیه‌ساز تست پینگ است.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.10.2",
    date: "2026-12-05",
    title: {
      en: "About & Copyright Contact Links",
      fa: "افزودن لینک تلگرام و ایمیل در بخش درباره و کپی‌رایت",
    },
    features: {
      en: [
        "Added clickable Telegram (@tha_arf) and Email (thaarfknight@gmail.com) links to the About & Copyright section.",
      ],
      fa: [
        "افزودن لینک مستقیم تلگرام (@tha_arf) و ایمیل (thaarfknight@gmail.com) در بخش درباره و کپی‌رایت برنامه.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.10.1",
    date: "2026-12-05",
    title: {
      en: "60/120fps CAD & PDF Floor Plan Performance Optimization",
      fa: "بهینه‌سازی شدید سرعت و روانی نقشه‌های PDF و CAD",
    },
    features: {
      en: [],
      fa: [],
    },
    fixes: {
      en: [
        "Eliminated UI lag when adjusting layer opacity, panning, or zooming over large PDF/CAD floor plans by stripping floor-plan image payloads from background routing/validation IPC calls and scoping route recomputation strictly to shape/connector changes.",
        "Replaced per-frame CPU CSS invert filters on floor-plan SVGs with one-time pre-baked GPU-cached ObjectURL textures and 5× lighter WebP PDF rasterization.",
      ],
      fa: [
        "رفع کامل کندی برنامه و اسلایدر شفافیت پس از ورود نقشه‌های PDF و CAD با حذف ارسال داده‌های سنگین نقشه در فراخوانی‌های مسیریابی/اعتبارسنجی IPC و جلوگیری از محاسبه مجدد کابل‌ها هنگام تغییر شفافیت یا زوم.",
        "جایگزینی فیلتر سنگین CSS معکوس‌سازی رنگ روی هر فریم با تکسچر کش‌شده GPU (ObjectURL) و فشرده‌سازی WebP باکیفیت برای نقشه‌های PDF (تا ۵ برابر سبک‌تر و کاملاً روان).",
      ],
    },
  },
  {
    version: "1.10.0",
    date: "2026-12-05",
    title: {
      en: "Unified Multi-Layer CAD/PDF Maps & Per-Layer Opacity",
      fa: "سیستم لایه‌ای یکپارچه برای نقشه‌های CAD/PDF و شفافیت تمام لایه‌ها",
    },
    features: {
      en: [
        "Every imported CAD (.dxf), PDF, SVG, or image floor plan is now added as its own dedicated Layer (supporting multiple stacked maps per page).",
        "Added per-layer Opacity sliders (5%–100%), Lock/Unlock, and Show/Hide controls to ALL layers (both equipment layers and CAD/PDF map layers), with full SVG export support.",
      ],
      fa: [
        "هر نقشه CAD (.dxf)، فایل PDF یا تصویر ساختمانی که وارد برنامه می‌شود اکنون به‌عنوان یک لایه مستقل در پنل لایه‌ها ثبت می‌شود (با امکان ورود هم‌زمان چند نقشه روی یک صفحه).",
        "افزودن کنترل کامل شفافیت (Opacity 5%–100%)، قفل/آزادسازی و نمایش/مخفی کردن برای تمام لایه‌ها (هم لایه‌های تجهیزات و هم لایه‌های نقشه CAD/PDF) همراه با پشتیبانی کامل در خروجی SVG.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.9.1",
    date: "2026-12-05",
    title: {
      en: "PDF Architectural Floor Plan Import (Multi-Page High-DPI)",
      fa: "پشتیبانی از ورود نقشه‌های ساختمانی PDF (تک‌صفحه و چندصفحه)",
    },
    features: {
      en: [
        "Added high-DPI PDF floor plan import directly inside the CAD / PDF Plan tool, with automatic dark-mode line inversion and multi-page floor switching (◀ 1/N ▶).",
      ],
      fa: [
        "افزودن امکان ورود مستقیم فایل‌های PDF نقشه ساختمان با کیفیت بالا (High-DPI) در ابزار «نقشه CAD/PDF»، به همراه معکوس‌سازی رنگ در تم تاریک و جابه‌جایی بین صفحات برای فایل‌های PDF چندطبقه.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.9.0",
    date: "2026-12-05",
    title: {
      en: "Surface Touch/Pen, CAD Floor Plans & Fiber Optic Library",
      fa: "بهینه‌سازی لمسی Surface، نقشه ساختمانی CAD و تجهیزات فیبر نوری",
    },
    features: {
      en: [
        "Touch Laptop & Surface Pen Optimization: 2-finger pinch-to-zoom and pan, 1-finger touch pan on canvas, Surface Pen palm rejection, barrel-button pan, eraser-tip delete, and Touch Mode enlarged controls.",
        "CAD & Building Floor Plan Underlay: Native pure-Rust AutoCAD ASCII .dxf parser (LINE, LWPOLYLINE, POLYLINE, CIRCLE, ARC, ELLIPSE, TEXT/MTEXT) plus .svg/.png/.jpg/.webp floor plan import with opacity, lock/drag, scaling, dark-mode invert, and SVG/Print export.",
        "Fiber Optic Equipment Library: New Fiber Optic category with 10 hardware-accurate stencils (16P GPON OLT, ONT Modem, 24P & 48P ODF Patch Panels, IP68 Splice Closure, FAT/NAP Box, PLC 1:8 Splitter, Media Converter, 24P 10G SFP+ Core Switch, and ATB Wall Outlet).",
      ],
      fa: [
        "بهینه‌سازی برای لپ‌تاپ‌های لمسی و Surface: زوم دو انگشتی (Pinch-to-Zoom)، جابه‌جایی لمسی بوم، دفع کف دست هنگام کار با قلم Surface، حذف با پاک‌کن قلم، جابه‌جایی با دکمه کناری قلم و حالت لمسی با دکمه‌های بزرگ‌تر.",
        "ورود نقشه CAD و پلان ساختمانی: پارسر اختصاصی AutoCAD .dxf به همراه پشتیبانی از .svg/.png/.jpg/.webp با کنترل شفافیت، قفل و جابه‌جایی، تغییر مقیاس، معکوس‌سازی رنگ در تم تاریک و خروجی SVG/چاپ.",
        "کتابخانه کامل تجهیزات فیبر نوری: دسته جدید فیبر نوری با ۱۰ تجهیز مهندسی (OLT ۱۶ پورت، مودم ONT، پچ پنل ODF ۲۴ و ۴۸ پورت، مفصل IP68، جعبه تقسیم FAT/NAP، اسپلیتر PLC 1:8، مبدل Media Converter، سوئیچ هسته ۲۴ پورت SFP+ و پریز دیواری ATB).",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.8.2",
    date: "2026-12-03",
    title: {
      en: "New Minimalist Network-N Brand Icon",
      fa: "لوگوی جدید، مینیمال و مدرن Nodera",
    },
    features: {
      en: [
        "Updated Nodera's desktop, taskbar, titlebar, File Backstage, and unified Setup icon pack with the new ultra-minimalist continuous Network-N brand emblem.",
      ],
      fa: [
        "جایگزینی کامل پک لوگوی Nodera (آیکون دسکتاپ، تسک‌بار، نوار بالا، صفحه فایل و نصاب اختصاصی) با لوگوی جدید و فوق‌مینیمال ترکیبی از حرف N و مسیر شبکه.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.8.1",
    date: "2026-12-03",
    title: {
      en: "Camera FOV Cone Rotation Fix",
      fa: "اصلاح چرخش زاویه دید دوربین (FOV) همراه با چرخش دوربین",
    },
    features: {
      en: [],
      fa: [],
    },
    fixes: {
      en: [
        "Fixed camera Field-of-View (FOV) cone staying static when rotating a camera — the FOV cone now rotates in lockstep with the camera on the live canvas, print preview, and SVG/PNG/PDF exports.",
        "Fixed Ctrl+P shortcut (in both English and Persian keyboard layouts) to open Nodera's built-in Print Studio page instead of the browser print dialog.",
      ],
      fa: [
        "رفع ثابت ماندن مخروط زاویه دید دوربین (FOV) هنگام چرخاندن دوربین؛ اکنون زاویه دید دقیقاً همراه با چرخش دوربین روی بوم، پیش‌نمایش چاپ و خروجی‌های SVG/PNG/PDF می‌چرخد.",
        "اصلاح کلید میانبر Ctrl+P (در هر دو چیدمان کیبورد فارسی و انگلیسی) برای باز کردن مستقیم صفحه Print Studio داخلی برنامه به‌جای پرینت خام صفحه.",
      ],
    },
  },
  {
    version: "1.8.0",
    date: "2026-12-03",
    title: {
      en: "Complete Office Print Studio (Printers, N-Up Sheets, Grayscale & Ranges)",
      fa: "استودیوی کامل چاپ آفیس (انتخاب چاپگر، چند صفحه در برگ، سیاه‌وسفید و بازه صفحات)",
    },
    features: {
      en: [
        "Added real Windows printer detection (list_system_printers) with Refresh printers button, Copies, Two-sided printing, Print Markup, and Grayscale mode.",
        "Added Pages range selector (All / Current / Custom range like 1-3, 5 + Odd/Even filter), Auto/Portrait/Landscape Orientation, Pages per sheet (1/2/4/6/9 N-Up preview), Scale to paper size (No Scaling, Fit, A4, Letter, A3, A5, Legal), and Save these pages as PDF.",
      ],
      fa: [
        "افزودن تشخیص خودکار چاپگرهای نصب‌شده ویندوز همراه با دکمه تازه‌سازی چاپگرها، تعداد نسخه‌ها، چاپ دورو، چاپ اطلاعات/نشانگرها (Print Markup) و حالت سیاه و سفید (Grayscale).",
        "افزودن انتخاب بازه صفحات (همه، صفحه فعلی، بازه دلخواه و فرد/زوج)، جهت خودکار/عمودی/افقی، چند صفحه در هر برگ (۱ تا ۹ صفحه با پیش‌نمایش زنده)، مقیاس کاغذ (A4، Letter، A3، A5، Legal) و ذخیره مستقیم صفحات به PDF.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.7.0",
    date: "2026-12-03",
    title: {
      en: "Office-Style File/Home Backstage, Print Preview & Live Version Sync",
      fa: "صفحه فایل و خانه به سبک آفیس، پیش‌نمایش چاپ و همگام‌سازی خودکار نسخه",
    },
    features: {
      en: [
        "Added a full Office/Visio-style File & Home Backstage page (Home, New & Templates, Open, Recent Files with Search & Pin, Save / Save As, Export, and Document Info).",
        "Added an interactive Print Studio (Ctrl+P) with live vector SVG preview, paper size (A4/Letter/A3), orientation, background theme, Fit-to-Page, and clean print-only CSS.",
      ],
      fa: [
        "افزودن صفحه کامل فایل و خانه (Backstage) به سبک Microsoft Office شامل خانه، سند جدید و قالب‌ها، باز کردن، فایل‌های اخیر با جستجو و سنجاق، ذخیره/ذخیره با نام، خروجی و اطلاعات سند.",
        "افزودن استودیوی چاپ زنده (Ctrl+P) با پیش‌نمایش برداری، انتخاب اندازه کاغذ (A4/Letter/A3)، جهت صفحه، پس‌زمینه مناسب چاپ و خروجی PDF.",
      ],
    },
    fixes: {
      en: [
        "Synced in-app version display directly from package.json so Settings -> About and What's New always show the exact release version (fixing stale v1.4.0 display).",
      ],
      fa: [
        "همگام‌سازی خودکار نسخه نمایش‌داده‌شده داخل برنامه با package.json و رفع نمایش نسخه قدیمی v1.4.0 در بخش درباره برنامه.",
      ],
    },
  },
  {
    version: "1.6.1",
    date: "2026-12-03",
    title: {
      en: "Release Frontend Bundle Fix",
      fa: "رفع خطای جاسازی رابط کاربری در نسخه ریلیز",
    },
    features: {
      en: [],
      fa: [],
    },
    fixes: {
      en: [
        "Enabled custom-protocol in release builds so Nodera embeds the production dist/ frontend instead of connecting to localhost:1420.",
      ],
      fa: [
        "فعال‌سازی custom-protocol در بیلد ریلیز تا رابط کاربری داخل فایل اجرایی جاسازی شود و خطای اتصال به localhost برطرف گردد.",
      ],
    },
  },
  {
    version: "1.6.0",
    date: "2026-12-03",
    title: {
      en: "Custom Unified Nodera Setup & Verified Auto-Updater",
      fa: "نصب‌کننده و آپدیتر یکپارچه و اختصاصی Nodera",
    },
    features: {
      en: [
        "Replaced NSIS and tauri-plugin-updater with one unified custom Nodera Setup & Updater window matching Nodera's exact dark glass UI, logo, and EN/FA RTL support.",
        "Sealed zstd block payload with per-file SHA-256 and whole-payload seal verification, atomic replacement, and automatic rollback.",
        "Custom updater verifies both Ed25519 minisign signature and SHA-256 before launching the unified setup in --update mode.",
        "Full per-user HKCU installation, IShellLink shortcuts, .nodera file association, silent CLI flags (/S, --update, --uninstall), and automatic NSIS migration.",
      ],
      fa: [
        "جایگزینی کامل NSIS و tauri-plugin-updater با نصب‌کننده و آپدیتر اختصاصی یکپارچه هم‌ظاهر با خود Nodera (پوسته تیره شیشه‌ای، لوگوی متحرک و پشتیبانی کامل فارسی/انگلیسی).",
        "پکیج فشرده zstd مُهرشده با بررسی SHA-256 کل بسته و تک‌تک فایل‌ها، جایگزینی اتمیک و بازگشت خودکار (Rollback) در صورت خطا.",
        "آپدیتر اختصاصی با بررسی هم‌زمان امضای Ed25519 و SHA-256 پیش از اجرا در حالت --update.",
        "نصب بدون نیاز به ادمین، میانبرهای IShellLink، ثبت پسوند .nodera، پشتیبانی کامل CLI و مهاجرت خودکار از نسخه NSIS.",
      ],
    },
    fixes: {
      en: [
        "Refreshes Windows Explorer shell icon cache automatically on install/update/uninstall via SHChangeNotify.",
      ],
      fa: [
        "به‌روزرسانی خودکار کش آیکون‌های دسکتاپ ویندوز هنگام نصب و آپدیت از طریق SHChangeNotify.",
      ],
    },
  },
  {
    version: "1.5.0",
    date: "2026-12-02",
    title: {
      en: "Zoom Controls, Wireless Networking, Smart Cable Auto-Detection & What's New",
      fa: "کنترل‌های زوم، شبکه بی‌سیم، تشخیص خودکار کابل و صفحه تغییرات دوزبانه",
    },
    features: {
      en: [
        "Floating Zoom In/Out HUD with preset percentages (25%–400%), Fit to View, cursor-centered mouse-wheel zoom, and keyboard shortcuts (Ctrl+±/0, Shift+1/2).",
        "Complete Wireless networking support in both Diagram and Network modes: Wi-Fi 6/6E Ceiling AP, Wireless Router, Outdoor PtP Dish, Mesh Node, 5G/LTE CPE, wireless clients, coverage radius rings, and SSID/band/security simulation.",
        "Explicit cable & link media types (Cat5e/Cat6/Cat6a/PoE, Fiber SM/MM, Coaxial, Console, USB, Power, Wi-Fi, Wireless PtP) with automatic detection from connected ports and distinct canvas/SVG/PNG/PDF styling.",
        "Nexora-style bilingual What's New screen in Settings, inside the Update Window, and automatically after upgrading.",
      ],
      fa: [
        "کنترل‌های کامل بزرگ‌نمایی (Zoom In/Out) روی بوم با منوی درصدها (۲۵٪ تا ۴۰۰٪)، نمای کامل، زوم نرم با چرخ ماوس روی نشانگر و میانبرهای کیبورد.",
        "پشتیبانی کامل شبکه بی‌سیم در هر دو حالت Diagram و Network: اکسس‌پوینت سقفی Wi-Fi 6/6E، روتر وایرلس، دیش PtP، نود مش، مودم 5G/LTE، کلاینت‌های بی‌سیم، حلقه‌های پوشش سیگنال و شبیه‌سازی SSID/باند/امنیت.",
        "انواع کابل و اتصال (Cat5e/Cat6/Cat6a/PoE، فیبر SM/MM، کواکسیال، کنسول، USB، برق، Wi-Fi و PtP) با تشخیص خودکار از نوع پورت‌ها و استایل متمایز در بوم و خروجی‌های SVG/PNG/PDF.",
        "صفحه تغییرات دوزبانه (شبیه Nexora) در پنجره آپدیت، بخش تنظیمات و نمایش خودکار پس از هر به‌روزرسانی.",
      ],
    },
    fixes: {
      en: [
        "Exported wireless coverage rings and cable-specific dash patterns accurately across SVG, PNG, and PDF.",
      ],
      fa: [
        "رندر دقیق حلقه‌های پوشش وایرلس و خط‌چین اختصاصی هر نوع کابل در خروجی‌های SVG، PNG و PDF.",
      ],
    },
  },
  {
    version: "1.4.0",
    date: "2026-12-02",
    title: {
      en: "Port-Accurate Cabling, Realistic Hardware & Bilingual What's New",
      fa: "کابل‌کشی دقیق پورت‌به‌پورت، تجهیزات واقعی و صفحه تغییرات دوزبانه",
    },
    features: {
      en: [
        "Port-accurate obstacle-aware routing: cables snap to real physical ports, separate parallel links into distinct lanes, and draw clean crossing bridges.",
        "Redesigned 48+ hardware stencils with realistic front-panel details including 24/48-port switches, FTTH ONT, routers, NGFW firewalls, NVR, NAS, UPS, and access-control devices.",
        "Interactive connected-port visuals with colored plug caps, live link LEDs, zoomed port labels, and port-to-port Ping packet animation.",
        "Added a clean bilingual What's New screen in Settings, inside the Update Window, and automatically after upgrading to a new version.",
      ],
      fa: [
        "مسیریابی هوشمند پورت‌به‌پورت با عبور از موانع: کابل‌ها دقیقاً روی پورت‌های فیزیکی متصل می‌شوند، لینک‌های موازی در خطوط مجزا قرار می‌گیرند و تقاطع‌ها با پل نمایش داده می‌شوند.",
        "بازطراحی بیش از ۴۸ تجهیز شبکه‌ای و امنیتی با جزئیات واقعی پنل جلو شامل سوئیچ‌های ۲۴ و ۴۸ پورت، مودم فیبر نوری، روتر، فایروال، NVR، NAS، UPS و تجهیزات کنترل تردد.",
        "نمایش زنده پورت‌های متصل با سوکت رنگی، چراغ LED وضعیت لینک، شماره پورت هنگام بزرگ‌نمایی و انیمیشن پینگ بین پورت‌ها.",
        "افزودن صفحه تغییرات نسخه جدید (دوزبانه فارسی و انگلیسی) در پنجره آپدیت، بخش تنظیمات و نمایش خودکار پس از هر به‌روزرسانی.",
      ],
    },
    fixes: {
      en: [
        "Strict port validation prevents duplicate connections on occupied ports, self-loops, and incompatible RJ45-to-SFP links.",
        "Automatic migration upgrades legacy left/right connector ports cleanly when opening older .nodera files.",
      ],
      fa: [
        "اعتبارسنجی دقیق پورت‌ها از اتصال تکراری روی پورت اشغال، اتصال به خود و لینک ناسازگار RJ45 به SFP جلوگیری می‌کند.",
        "تبدیل خودکار پورت‌های قدیمی هنگام باز کردن فایل‌های .nodera ساخته‌شده با نسخه‌های قبلی.",
      ],
    },
  },
  {
    version: "1.3.0",
    date: "2026-12-02",
    title: {
      en: "Network Simulation Mode & Frameless Equipment Labels",
      fa: "حالت شبیه‌سازی شبکه و برچسب‌های بدون کادر تجهیزات",
    },
    features: {
      en: [
        "Added Network Mode (Diagram | Network) with live connectivity validation, hop-by-hop animated Ping, path tracing, and Cameras-to-NVR pass/fail testing.",
        "Redrew all 7 CCTV camera stencils with distinct silhouettes and lens-aligned field-of-view cones.",
        "Switched equipment labels to clean frameless horizontal text with theme-matched halos across Canvas, SVG, PNG, and PDF exports.",
      ],
      fa: [
        "افزودن حالت «شبکه» (Diagram | Network) با بررسی زنده اتصالات، پینگ انیمیشنی گام‌به‌گام، ردیابی مسیر و تست دوربین‌ها تا NVR.",
        "بازطراحی کامل ۷ مدل دوربین مداربسته با شکل‌های متمایز و مخروط دید هماهنگ با لنز.",
        "تبدیل برچسب تجهیزات به متن افقی بدون کادر با هاله خوانا در تم تیره و روشن روی بوم و خروجی‌های SVG، PNG و PDF.",
      ],
    },
    fixes: {
      en: [
        "Kept equipment labels upright when shapes are rotated and preserved separate camera positions per mode.",
      ],
      fa: [
        "ثابت نگه داشتن جهت افقی برچسب تجهیزات هنگام چرخش شکل‌ها و ذخیره مستقل نمای دوربین برای هر حالت.",
      ],
    },
  },
  {
    version: "1.2.0",
    date: "2026-12-02",
    title: {
      en: "Settings Page, Nexora-Style Updater & Save Reliability",
      fa: "صفحه تنظیمات اختصاصی، پنجره آپدیت جدید و رفع خطاهای ذخیره",
    },
    features: {
      en: [
        "Added a dedicated Settings page consolidating Appearance, Language, Canvas & Grid, Auto-Update Engine, and About.",
        "Added a Nexora-style Update Window with live download progress bar, silent startup update check, and one-click Restart Now.",
        "Added a 3-button unsaved-changes confirmation dialog on exit and upgraded installer banners for High-DPI Windows displays.",
      ],
      fa: [
        "افزودن صفحه تنظیمات اختصاصی شامل ظاهر و زبان، بوم و گرید، موتور آپدیت و درباره برنامه.",
        "افزودن پنجره به‌روزرسانی با نوار پیشرفت زنده، بررسی خودکار هنگام اجرا و دکمه راه‌اندازی مجدد فوری.",
        "افزودن پنجره تایید سه‌دکمه‌ای هنگام خروج با تغییرات ذخیره‌نشده و ارتقای کیفیت بنرهای نصاب برای نمایشگرهای High-DPI.",
      ],
    },
    fixes: {
      en: [
        "Fixed save and export serialization across .nodera, VSDX, SVG, PNG, PDF, and BOM commands.",
        "Persisted language, theme, visual style, Persian digits, and grid settings across restarts and improved Light-mode contrast.",
      ],
      fa: [
        "رفع خطای ذخیره‌سازی و خروجی گرفتن در فرمت‌های .nodera، VSDX، SVG، PNG، PDF و لیست تجهیزات (BOM).",
        "ذخیره دائمی زبان، تم، سبک بصری، اعداد فارسی و تنظیمات گرید بین اجراها و بهبود کنتراست حالت روشن.",
      ],
    },
  },
  {
    version: "1.1.1",
    date: "2026-12-01",
    title: {
      en: "Signed Auto-Updates Enabled",
      fa: "فعال‌سازی به‌روزرسانی خودکار امضاشده",
    },
    features: {
      en: [
        "Configured a verified Tauri v2 minisign updater public key for signed in-app releases.",
      ],
      fa: [
        "پیکربندی کلید عمومی امضای دیجیتال برای فعال‌سازی کامل به‌روزرسانی امن داخل برنامه.",
      ],
    },
    fixes: {
      en: [],
      fa: [],
    },
  },
  {
    version: "1.1.0",
    date: "2026-12-01",
    title: {
      en: "Core Editor, Offline Fonts & Branded Windows Installer",
      fa: "ویرایشگر کامل، فونت‌های آفلاین و نصاب اختصاصی ویندوز",
    },
    features: {
      en: [
        "Added full vector stencil rendering, smart port-snapping connectors, unlimited Undo/Redo, multi-select, align/distribute, layers, and multi-page support.",
        "Bundled Vazirmatn and Exo 2 fonts offline and upgraded SVG, PNG, and vector PDF exports with full Persian BiDi text shaping.",
        "Added a branded English/Farsi Windows NSIS installer with .nodera file association.",
      ],
      fa: [
        "افزودن رندر کامل تجهیزات برداری، کانکتورهای هوشمند، Undo/Redo نامحدود، انتخاب چندتایی، تراز و توزیع، لایه‌ها و چندصفحه‌ای.",
        "تعبیه آفلاین فونت‌های Vazirmatn و Exo 2 و ارتقای خروجی‌های SVG، PNG و PDF با پشتیبانی کامل از متن فارسی.",
        "ساخت نصاب اختصاصی ویندوز با پشتیبانی زبان فارسی و انگلیسی و ثبت پسوند فایل .nodera.",
      ],
    },
    fixes: {
      en: [
        "Converted file dialogs to non-blocking async commands and fixed multi-U rack elevation numbering.",
      ],
      fa: [
        "تبدیل پنجره‌های انتخاب فایل به اجرای غیرهم‌زمان بدون قفل شدن رابط کاربری و اصلاح شماره‌گذاری یونیت‌های رک.",
      ],
    },
  },
];

const FA_DIGITS_MAP: Record<string, string> = {
  "۰": "0",
  "۱": "1",
  "۲": "2",
  "۳": "3",
  "۴": "4",
  "۵": "5",
  "۶": "6",
  "۷": "7",
  "۸": "8",
  "۹": "9",
  "٫": ".",
};

export function normalizeVersion(version?: string | null): string {
  if (!version) return "";
  const ascii = version.replace(/[۰-۹٫]/g, (ch) => FA_DIGITS_MAP[ch] ?? ch);
  return ascii.trim().replace(/^v/i, "");
}

export function compareVersions(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split(".")
    .map((part) => Number.parseInt(part.replace(/[^0-9].*$/, ""), 10) || 0);
  const pb = normalizeVersion(b)
    .split(".")
    .map((part) => Number.parseInt(part.replace(/[^0-9].*$/, ""), 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function getChangelogForVersion(version?: string | null): ChangelogEntry {
  const clean = normalizeVersion(version);
  if (clean) {
    const exact = CHANGELOG_ENTRIES.find((entry) => normalizeVersion(entry.version) === clean);
    if (exact) return exact;
  }
  return CHANGELOG_ENTRIES[0];
}

export function findExactChangelog(version?: string | null): ChangelogEntry | null {
  const clean = normalizeVersion(version);
  if (!clean) return null;
  return CHANGELOG_ENTRIES.find((entry) => normalizeVersion(entry.version) === clean) ?? null;
}

export function getLocalizedEntry(entry: ChangelogEntry, lang: ChangelogLang): LocalizedChangelog {
  return {
    version: entry.version,
    date: entry.date,
    title: entry.title[lang],
    features: [...entry.features[lang]],
    fixes: [...entry.fixes[lang]],
  };
}

const PERSIAN_SCRIPT_RE = /[\u0600-\u06FF]/;
const LATIN_LETTER_RE = /[A-Za-z]/;
const NOISE_LINE_RE =
  /^(merge pull request|merge branch|co-authored-by:|signed-off-by:|full changelog:|https?:\/\/|[0-9a-f]{7,40}$)/i;

export function cleanBulletLine(raw: string): string {
  let line = raw.trim();
  line = line.replace(/^[-*•✦✓✔]\s+/, "");
  line = line.replace(/\*\*([^*]+)\*\*/g, "$1");
  line = line.replace(/`([^`]+)`/g, "$1");
  line = line.replace(/^[0-9a-f]{7,40}\s+/i, "");
  line = line.replace(/^(feat|fix|chore|refactor|docs|ci|test|style|perf)(\([^)]+\))?:\s*/i, "");
  return line.trim();
}

export function matchesLanguage(line: string, lang: ChangelogLang): boolean {
  const hasPersian = PERSIAN_SCRIPT_RE.test(line);
  const hasLatin = LATIN_LETTER_RE.test(line);
  if (lang === "fa") {
    return hasPersian;
  }
  return hasLatin && !hasPersian;
}

interface ParsedSectionBucket {
  title: string;
  features: string[];
  fixes: string[];
}

function parseMarkdownSection(block: string, lang: ChangelogLang, enforceLangFilter: boolean): ParsedSectionBucket {
  let title = "";
  const features: string[] = [];
  const fixes: string[] = [];
  let activeBucket: "features" | "fixes" = "features";

  for (const rawLine of block.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("<!--") && trimmed.endsWith("-->")) continue;
    if (NOISE_LINE_RE.test(trimmed)) continue;

    if (/^#{1,3}\s+/.test(trimmed)) {
      const heading = trimmed.replace(/^#{1,3}\s+/, "").trim();
      if (/^(english|en|فارسی|fa)$/i.test(heading)) continue;
      if (/fix|bug|رفع باگ|اصلاح/i.test(heading)) {
        activeBucket = "fixes";
        continue;
      }
      if (/feature|new|ویژگی|امکانات|تغییرات/i.test(heading)) {
        activeBucket = "features";
        continue;
      }
      if (!title && (!enforceLangFilter || matchesLanguage(heading, lang))) {
        title = cleanBulletLine(heading);
      }
      continue;
    }

    if (/^#{4,6}\s+/.test(trimmed)) {
      const sub = trimmed.replace(/^#{4,6}\s+/, "").trim();
      if (/fix|bug|رفع باگ|اصلاح/i.test(sub)) {
        activeBucket = "fixes";
      } else {
        activeBucket = "features";
      }
      continue;
    }

    const cleaned = cleanBulletLine(trimmed);
    if (!cleaned || NOISE_LINE_RE.test(cleaned)) continue;
    if (enforceLangFilter && !matchesLanguage(cleaned, lang)) continue;

    if (activeBucket === "fixes") {
      fixes.push(cleaned);
    } else {
      features.push(cleaned);
    }
  }

  return { title, features, fixes };
}

function tryParseJsonI18n(
  rawNotes: string,
  version: string,
  lang: ChangelogLang
): LocalizedChangelog | null {
  const trimmed = rawNotes.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    const root =
      parsed.notes_i18n && typeof parsed.notes_i18n === "object"
        ? (parsed.notes_i18n as Record<string, unknown>)
        : parsed;
    const langObj = root[lang];
    if (!langObj || typeof langObj !== "object") return null;
    const rec = langObj as Record<string, unknown>;
    const title = typeof rec.title === "string" ? rec.title.trim() : "";
    const features = Array.isArray(rec.features)
      ? rec.features.filter((x): x is string => typeof x === "string").map(cleanBulletLine).filter(Boolean)
      : [];
    const fixes = Array.isArray(rec.fixes)
      ? rec.fixes.filter((x): x is string => typeof x === "string").map(cleanBulletLine).filter(Boolean)
      : [];
    if (!title && features.length === 0 && fixes.length === 0) return null;
    return {
      version,
      date: typeof parsed.date === "string" ? parsed.date : "",
      title: title || (lang === "fa" ? `نسخه ${version}` : `Nodera v${version}`),
      features,
      fixes,
    };
  } catch {
    return null;
  }
}

function extractMarkedLangBlock(rawNotes: string, lang: ChangelogLang): string | null {
  const commentRe = new RegExp(
    `<!--\\s*lang:${lang}\\s*-->([\\s\\S]*?)(?=<!--\\s*lang:(?:en|fa)\\s*-->|$)`,
    "i"
  );
  const commentMatch = rawNotes.match(commentRe);
  if (commentMatch && commentMatch[1].trim()) {
    return commentMatch[1].trim();
  }

  const headingLabel = lang === "fa" ? "(?:فارسی|fa)" : "(?:english|en)";
  const otherLabel = lang === "fa" ? "(?:english|en)" : "(?:فارسی|fa)";
  const headingRe = new RegExp(
    `^#{2,3}\\s+${headingLabel}\\s*\\n([\\s\\S]*?)(?=^#{2,3}\\s+${otherLabel}\\s*(?:\\n|$)|(?![\\s\\S]))`,
    "im"
  );
  const headingMatch = rawNotes.match(headingRe);
  if (headingMatch && headingMatch[1].trim()) {
    return headingMatch[1].trim();
  }
  return null;
}

export function parseRemoteReleaseNotes(
  rawNotes: string | null | undefined,
  version: string | null | undefined,
  lang: ChangelogLang
): LocalizedChangelog {
  const cleanVer = normalizeVersion(version) || CHANGELOG_ENTRIES[0].version;
  const fallbackTitle = lang === "fa" ? `نسخه جدید Nodera v${cleanVer}` : `Nodera v${cleanVer}`;

  if (rawNotes && rawNotes.trim()) {
    const jsonParsed = tryParseJsonI18n(rawNotes, cleanVer, lang);
    if (jsonParsed) return jsonParsed;

    const markedBlock = extractMarkedLangBlock(rawNotes, lang);
    if (markedBlock) {
      const bucket = parseMarkdownSection(markedBlock, lang, false);
      if (bucket.features.length > 0 || bucket.fixes.length > 0) {
        return {
          version: cleanVer,
          date: "",
          title: bucket.title || fallbackTitle,
          features: bucket.features,
          fixes: bucket.fixes,
        };
      }
    }
  }

  const bundled = findExactChangelog(cleanVer);
  if (bundled) {
    return getLocalizedEntry(bundled, lang);
  }

  if (rawNotes && rawNotes.trim()) {
    const filtered = parseMarkdownSection(rawNotes, lang, true);
    if (filtered.features.length > 0 || filtered.fixes.length > 0) {
      return {
        version: cleanVer,
        date: "",
        title: filtered.title || fallbackTitle,
        features: filtered.features,
        fixes: filtered.fixes,
      };
    }
  }

  return {
    version: cleanVer,
    date: "",
    title: fallbackTitle,
    features: [
      lang === "fa"
        ? `بهبود پایداری، عملکرد و رفع اشکالات در نسخه ${cleanVer}.`
        : `Performance improvements, polish, and bug fixes in version ${cleanVer}.`,
    ],
    fixes: [],
  };
}

export function shouldShowWhatsNew(
  currentVersion: string,
  storage?: Pick<Storage, "getItem"> | null
): boolean {
  const cleanCurrent = normalizeVersion(currentVersion);
  if (!cleanCurrent) return false;
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return false;
  try {
    const lastSeen = store.getItem(LAST_SEEN_VERSION_KEY);
    if (!lastSeen) return true;
    return compareVersions(cleanCurrent, lastSeen) > 0;
  } catch {
    return false;
  }
}

export function markVersionSeen(
  currentVersion: string,
  storage?: Pick<Storage, "setItem"> | null
): void {
  const cleanCurrent = normalizeVersion(currentVersion);
  if (!cleanCurrent) return;
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(LAST_SEEN_VERSION_KEY, cleanCurrent);
  } catch {
    // ignore storage errors
  }
}
