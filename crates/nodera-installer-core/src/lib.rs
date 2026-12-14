//! Pure-Rust installer/updater engine shared by `nodera-setup` and `nodera-app`.

pub mod crypto;
pub mod engine;
pub mod payload;
pub mod process;
pub mod registry;
pub mod shortcuts;

use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum SetupMode {
    Install,
    Installed,
    Update,
    Uninstall,
}

#[derive(Debug, Clone, Default)]
pub struct CliArgs {
    pub silent: bool,
    pub update: bool,
    pub uninstall: bool,
    pub install_dir: Option<PathBuf>,
    pub no_desktop: bool,
    pub no_autostart: bool,
    pub remove_data: bool,
    pub relaunched_from_temp: bool,
}

pub fn parse_cli_args<I: IntoIterator<Item = String>>(args: I) -> CliArgs {
    let mut parsed = CliArgs::default();
    let mut iter = args.into_iter().skip(1);
    while let Some(arg) = iter.next() {
        match arg.as_str() {
            "/S" | "/s" | "--silent" => parsed.silent = true,
            "--update" => parsed.update = true,
            "--uninstall" => parsed.uninstall = true,
            "--no-desktop" => parsed.no_desktop = true,
            "--no-autostart" => parsed.no_autostart = true,
            "--remove-data" => parsed.remove_data = true,
            "--from-temp" => parsed.relaunched_from_temp = true,
            "--dir" => {
                if let Some(dir) = iter.next() {
                    parsed.install_dir = Some(PathBuf::from(dir));
                }
            }
            _ => {}
        }
    }
    parsed
}

/// Compare two semantic versions (`1.5.0`, `v1.6.0`).
pub fn compare_semver(a: &str, b: &str) -> Ordering {
    let parse = |s: &str| -> (u64, u64, u64) {
        let clean = s
            .trim()
            .trim_start_matches('v')
            .split('-')
            .next()
            .unwrap_or("");
        let mut parts = clean.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
        (
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
            parts.next().unwrap_or(0),
        )
    };
    parse(a).cmp(&parse(b))
}

pub fn detect_setup_mode(
    cli: &CliArgs,
    installed_ver: Option<&str>,
    bundled_ver: &str,
) -> SetupMode {
    if cli.uninstall {
        return SetupMode::Uninstall;
    }
    if cli.update {
        return SetupMode::Update;
    }
    match installed_ver {
        None => SetupMode::Install,
        Some(iv) => match compare_semver(iv, bundled_ver) {
            Ordering::Less => SetupMode::Update,
            Ordering::Equal | Ordering::Greater => SetupMode::Installed,
        },
    }
}

pub fn nodera_spec() -> engine::AppInstallSpec {
    engine::AppInstallSpec {
        app_name: "Nodera".into(),
        exe_name: "nodera.exe".into(),
        setup_exe_name: "Nodera-Setup.exe".into(),
        publisher: "Taha Arefi".into(),
        description: "Nodera — Think. Connect. Visualize.".into(),
        uninstall_key: "Nodera".into(),
        file_extension: Some(".nodera".into()),
        file_prog_id: Some("Nodera.Diagram".into()),
        file_friendly_name: Some("Nodera Diagram".into()),
        file_mime_type: Some("application/vnd.nodera.diagram".into()),
        extra_file_associations: vec![
            engine::FileAssocSpec {
                extension: ".nodera3d".into(),
                prog_id: "Nodera.Scene3D".into(),
                friendly_name: "Nodera 3D Scene".into(),
                mime_type: "application/vnd.nodera.scene3d".into(),
            },
            engine::FileAssocSpec {
                extension: ".noderaview".into(),
                prog_id: "Nodera.ReadOnlyView".into(),
                friendly_name: "Nodera Read-Only Viewer".into(),
                mime_type: "application/vnd.nodera.view".into(),
            },
        ],
        data_dir_name: "com.nodera.app".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_and_mode_detection_work() {
        assert_eq!(compare_semver("1.5.0", "1.6.0"), Ordering::Less);
        assert_eq!(compare_semver("v1.6.0", "1.6.0"), Ordering::Equal);
        assert_eq!(compare_semver("2.0.0", "1.9.9"), Ordering::Greater);

        let cli = parse_cli_args([
            "Nodera-Setup.exe".into(),
            "/S".into(),
            "--no-desktop".into(),
            "--dir".into(),
            r"C:\Tools\Nodera".into(),
        ]);
        assert!(cli.silent);
        assert!(cli.no_desktop);
        assert_eq!(cli.install_dir, Some(PathBuf::from(r"C:\Tools\Nodera")));
        assert_eq!(detect_setup_mode(&cli, None, "1.6.0"), SetupMode::Install);
        assert_eq!(
            detect_setup_mode(&cli, Some("1.5.0"), "1.6.0"),
            SetupMode::Update
        );
        assert_eq!(
            detect_setup_mode(&cli, Some("1.6.0"), "1.6.0"),
            SetupMode::Installed
        );
    }

    #[test]
    fn nodera_spec_registers_nodera3d_and_noderaview_associations() {
        let spec = nodera_spec();
        assert_eq!(spec.file_extension.as_deref(), Some(".nodera"));
        assert!(spec
            .extra_file_associations
            .iter()
            .any(|a| a.extension == ".nodera3d" && a.prog_id == "Nodera.Scene3D"));
        assert!(spec
            .extra_file_associations
            .iter()
            .any(|a| a.extension == ".noderaview" && a.prog_id == "Nodera.ReadOnlyView"));
    }
}
