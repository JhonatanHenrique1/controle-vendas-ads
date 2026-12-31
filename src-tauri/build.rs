fn main() {
    let commands = &[
        "save_auto_backup",
        "save_snapshot",
        "save_quarantine",
        "read_latest_backup",
        "log_event",
        "set_unsaved_changes",
        "set_backup_pending",
        "pricing_close",
        "export_monthly_pdfs",
        "save_pricing_file",
        "save_pricing_daily",
        "read_latest_pricing",
    ];
    let manifest = tauri_build::AppManifest::new().commands(commands);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("não foi possível configurar as permissões do aplicativo");
}
