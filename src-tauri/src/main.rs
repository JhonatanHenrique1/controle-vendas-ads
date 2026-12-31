// Sem janela de console no Windows na versão instalada.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod backup;
mod eventlog;
mod instance;
mod pdf_export;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// Pasta de dados do programa (WebView2, trava de instância e `eventos.log`).
struct DataDir(Option<PathBuf>);

fn log(data: &DataDir, event: &str, detail: &str) {
    if let Some(dir) = &data.0 {
        let _ = eventlog::append(dir, event, detail); // o registro nunca impede o uso
    }
}

/// Documentos\Controle de Vendas e Ads. `CONTROLE_BACKUP_DIR` troca a pasta só em compilações
/// de desenvolvimento (testes automatizados); o programa instalado ignora a variável.
fn backup_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    #[cfg(debug_assertions)]
    if let Some(custom) = std::env::var_os("CONTROLE_BACKUP_DIR") {
        return Ok(PathBuf::from(custom));
    }
    app.path()
        .document_dir()
        .map(|documents| documents.join(backup::FOLDER))
        .map_err(|error| format!("pasta Documentos não encontrada: {error}"))
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

async fn disk_job<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|error| format!("operação de arquivo interrompida: {error}"))?
}

#[tauri::command]
async fn export_monthly_pdfs(
    window: tauri::Window,
    files: Vec<(String, Vec<u8>)>,
) -> Result<Option<Vec<Result<String, String>>>, String> {
    if files.is_empty() || files.len() > 500
        || files.iter().map(|(_, bytes)| bytes.len()).sum::<usize>() > 32 * 1024 * 1024
    {
        return Err("Lote vazio ou acima do limite de exportação.".into());
    }
    disk_job(move || {
        let Some(folder) = window.dialog().file().set_parent(&window)
            .set_title("Escolher pasta para os PDFs").blocking_pick_folder() else {
            return Ok(None);
        };
        let folder = folder.into_path().map_err(|_| "Pasta não disponível para gravação local.")?;
        Ok(Some(pdf_export::write_batch(&folder, files)))
    }).await
}

// Inclui tarefas na fila, antes mesmo de obterem a trava de disco.
static BACKUP_JOBS: AtomicUsize = AtomicUsize::new(0);
struct BackupJob;
impl Drop for BackupJob {
    fn drop(&mut self) {
        BACKUP_JOBS.fetch_sub(1, Ordering::SeqCst);
    }
}

async fn backup_job<T: Send + 'static>(
    job: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    BACKUP_JOBS.fetch_add(1, Ordering::SeqCst);
    let ticket = BackupJob;
    disk_job(move || {
        let _ticket = ticket;
        // Leitura, troca e retenção não devem concorrer sobre a mesma pasta de backups.
        static BACKUP_IO: Mutex<()> = Mutex::new(());
        let _guard = BACKUP_IO
            .lock()
            .map_err(|_| "pasta de backup indisponível")?;
        job()
    })
    .await
}

/// Grava o backup automático do dia. A tela só envia o conteúdo e a data; a pasta é decidida
/// aqui, sem dar à tela acesso geral a arquivos.
#[tauri::command]
async fn save_auto_backup(
    app: tauri::AppHandle,
    data: tauri::State<'_, DataDir>,
    day: String,
    content: String,
) -> Result<String, String> {
    let data = DataDir(data.0.clone());
    backup_job(move || {
        let result = backup_dir(&app).and_then(|dir| backup::write_backup(&dir, &day, &content));
        match &result {
            Ok(path) => log(
                &data,
                "backup-ok",
                &format!("arquivo={} bytes={}", file_name(path), content.len()),
            ),
            Err(reason) => log(&data, "backup-falha", &format!("motivo={reason}")),
        }
        result.map(|path| path.display().to_string())
    })
    .await
}

/// Cópia tirada antes de excluir, importar ou recusar a cópia automática na abertura.
/// `stamp` é a hora local "AAAA-MM-DD-HHMMSS"; `reason` só vai para o registro.
#[tauri::command]
async fn save_snapshot(
    app: tauri::AppHandle,
    data: tauri::State<'_, DataDir>,
    stamp: String,
    reason: String,
    content: String,
) -> Result<String, String> {
    let data = DataDir(data.0.clone());
    backup_job(move || {
        let result =
            backup_dir(&app).and_then(|dir| backup::write_snapshot(&dir, &stamp, &content));
        let reason = eventlog::sanitize(&reason);
        match &result {
            Ok(path) => log(
                &data,
                "copia-antes-ok",
                &format!("operacao={reason} arquivo={}", file_name(path)),
            ),
            Err(error) => log(
                &data,
                "copia-antes-falha",
                &format!("operacao={reason} motivo={error}"),
            ),
        }
        result.map(|path| path.display().to_string())
    })
    .await
}

/// Arquivos salvos pela área Precificador: subpasta própria dentro da pasta de backups.
#[tauri::command]
async fn save_pricing_file(
    app: tauri::AppHandle,
    data: tauri::State<'_, DataDir>,
    name: String,
    content: String,
) -> Result<String, String> {
    let data = DataDir(data.0.clone());
    backup_job(move || {
        let result = backup_dir(&app).and_then(|dir| {
            backup::write_pricing_file(&dir.join(backup::PRICING_FOLDER), &name, &content)
        });
        match &result {
            Ok(path) => log(
                &data,
                "precificador-arquivo-ok",
                &format!("arquivo={} bytes={}", file_name(path), content.len()),
            ),
            Err(reason) => log(&data, "precificador-arquivo-falha", &format!("motivo={reason}")),
        }
        result.map(|path| path.display().to_string())
    })
    .await
}

/// Backup automático do dia da área Precificador: refeito a cada gravação, um arquivo por dia.
/// `keep_previous`: houve exclusão, importação ou começo vazio desde a última gravação.
#[tauri::command]
async fn save_pricing_daily(
    app: tauri::AppHandle,
    data: tauri::State<'_, DataDir>,
    name: String,
    content: String,
    keep_previous: bool,
) -> Result<String, String> {
    let data = DataDir(data.0.clone());
    backup_job(move || {
        let result = backup_dir(&app).and_then(|dir| {
            backup::write_pricing_daily(
                &dir.join(backup::PRICING_FOLDER),
                &name,
                &content,
                keep_previous,
            )
        });
        match &result {
            Ok(path) => log(
                &data,
                "precificador-arquivo-ok",
                &format!("arquivo={} bytes={}", file_name(path), content.len()),
            ),
            Err(reason) => log(
                &data,
                "precificador-arquivo-falha",
                &format!("automatico motivo={reason}"),
            ),
        }
        result.map(|path| path.display().to_string())
    })
    .await
}

/// Backup mais recente do Precificador, só leitura: [nome, modificação em ms desde 1970, conteúdo].
#[tauri::command]
async fn read_latest_pricing(
    app: tauri::AppHandle,
    data: tauri::State<'_, DataDir>,
) -> Result<Option<(String, u64, String)>, String> {
    let data = DataDir(data.0.clone());
    backup_job(move || {
        let result = backup_dir(&app)
            .and_then(|dir| backup::read_latest_pricing(&dir.join(backup::PRICING_FOLDER)));
        if let Err(reason) = &result {
            log(&data, "leitura-backup-falha", &format!("precificador motivo={reason}"));
        }
        result
    })
    .await
}

/// Guarda o texto bruto de uma base ilegível, exatamente como estava, antes de substituí-la.
#[tauri::command]
async fn save_quarantine(
    app: tauri::AppHandle,
    data: tauri::State<'_, DataDir>,
    stamp: String,
    raw: String,
) -> Result<String, String> {
    let data = DataDir(data.0.clone());
    backup_job(move || {
        let result = backup_dir(&app).and_then(|dir| backup::write_quarantine(&dir, &stamp, &raw));
        match &result {
            Ok(path) => log(
                &data,
                "quarentena-ok",
                &format!("arquivo={} bytes={}", file_name(path), raw.len()),
            ),
            Err(error) => log(&data, "quarentena-falha", &format!("motivo={error}")),
        }
        result.map(|path| path.display().to_string())
    })
    .await
}

/// Cópia automática diária mais recente: [nome do arquivo, modificação em ms desde 1970, conteúdo].
#[tauri::command]
async fn read_latest_backup(
    app: tauri::AppHandle,
    data: tauri::State<'_, DataDir>,
) -> Result<Option<(String, u64, String)>, String> {
    let data = DataDir(data.0.clone());
    backup_job(move || {
        let result = backup_dir(&app).and_then(|dir| backup::read_latest(&dir));
        if let Err(reason) = &result {
            log(&data, "leitura-backup-falha", &format!("motivo={reason}"));
        }
        result
    })
    .await
}

/// Eventos da tela para o registro local (vocabulário fixo, sem nomes nem valores).
#[tauri::command]
async fn log_event(
    data: tauri::State<'_, DataDir>,
    event: String,
    detail: String,
) -> Result<(), String> {
    match data.0.clone() {
        Some(dir) => disk_job(move || eventlog::append(&dir, &event, &detail)).await,
        None => Ok(()),
    }
}

/// O fechamento da janela é decidido aqui, não na tela. A tela só informa se há alterações
/// não salvas no formulário. Sem alterações (ou se a tela não conseguir informar), a janela
/// fecha direto; com alterações, um aviso nativo do Windows pergunta antes.
#[derive(Default)]
struct CloseGuard {
    unsaved: AtomicBool,
    backup_pending: AtomicBool,
    pricing_listener: AtomicBool,
    resume_close: AtomicBool,
    asking: AtomicBool,
}

#[tauri::command]
fn set_unsaved_changes(guard: tauri::State<'_, CloseGuard>, unsaved: bool) {
    guard.unsaved.store(unsaved, Ordering::SeqCst);
}

#[tauri::command]
fn set_backup_pending(guard: tauri::State<'_, CloseGuard>, pending: bool) {
    guard.backup_pending.store(pending, Ordering::SeqCst);
}

fn backup_busy(guard: &CloseGuard) -> bool {
    guard.backup_pending.load(Ordering::SeqCst) || BACKUP_JOBS.load(Ordering::SeqCst) != 0
}

// O WebView confere a planilha no instante da solicitação, inclusive quando oculta.
#[tauri::command]
fn pricing_close(window: tauri::Window, guard: tauri::State<'_, CloseGuard>, resume: bool) -> Result<(), String> {
    if resume {
        guard.resume_close.store(true, Ordering::SeqCst);
        if let Err(err) = window.close() {
            guard.resume_close.store(false, Ordering::SeqCst);
            return Err(err.to_string());
        }
    } else {
        guard.pricing_listener.store(true, Ordering::SeqCst);
    }
    Ok(())
}

fn check_pricing(guard: &CloseGuard) -> bool {
    guard.pricing_listener.load(Ordering::SeqCst) && !guard.resume_close.swap(false, Ordering::SeqCst)
}

fn confirm_close(window: &tauri::Window, api: &tauri::CloseRequestApi) {
    let guard = window.state::<CloseGuard>();
    if check_pricing(&guard) {
        api.prevent_close();
        if window.emit("pricing-close-request", ()).is_err() {
            window.dialog().message("Confira as alterações do Precificador e tente fechar novamente.").show(|_| {});
        }
        return;
    }
    if backup_busy(&guard) {
        api.prevent_close();
        if !guard.asking.swap(true, Ordering::SeqCst) {
            let target = window.clone();
            window.dialog().message("Aguarde o backup terminar e tente fechar novamente.")
                .title("Backup em andamento").parent(window)
                .show(move |_| target.state::<CloseGuard>().asking.store(false, Ordering::SeqCst));
        }
        return;
    }
    if !guard.unsaved.load(Ordering::SeqCst) {
        log(&window.state::<DataDir>(), "fechamento", "");
        return; // fecha normalmente
    }
    api.prevent_close();
    if guard.asking.swap(true, Ordering::SeqCst) {
        return; // o aviso já está aberto
    }
    log(&window.state::<DataDir>(), "fechamento-aviso", "");
    let target = window.clone();
    window
        .dialog()
        .message(
            "Os valores digitados no formulário ainda não foram salvos. Fechar agora descarta essas alterações.",
        )
        .title("Descartar alterações e fechar?")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(
            "Descartar e fechar".into(),
            "Continuar editando".into(),
        ))
        .parent(window)
        .show(move |discard| {
            let guard = target.state::<CloseGuard>();
            guard.asking.store(false, Ordering::SeqCst);
            if discard && !backup_busy(&guard) {
                guard.unsaved.store(false, Ordering::SeqCst);
                log(&target.state::<DataDir>(), "fechamento-descartado", "");
                let _ = target.destroy();
            }
        });
}

// A tela (dist/) guarda os dados no localStorage do WebView2; os comandos nativos são o backup
// automático, as cópias antes de excluir/importar, o registro de eventos e o aviso de alterações
// não salvas.
fn main() {
    let context = tauri::generate_context!();
    let data_dir = instance::data_dir(&context.config().identifier);
    // Uma janela só por base: a trava fica com este processo até ele terminar. Sem como
    // garantir a exclusividade, o programa não abre (nunca apaga a trava de outro processo).
    let _single_instance = match instance::check(data_dir.as_deref()) {
        instance::Instance::Acquired(lock) => lock,
        instance::Instance::AlreadyRunning => {
            if let Some(dir) = &data_dir {
                let _ = eventlog::append(dir, "segunda-instancia-bloqueada", "");
            }
            instance::notify_already_running();
            return;
        }
        instance::Instance::Unavailable(reason) => {
            if let Some(dir) = &data_dir {
                let _ = eventlog::append(dir, "trava-indisponivel", &format!("motivo={reason}"));
            }
            instance::notify_cannot_guarantee(&reason, data_dir.as_deref());
            return;
        }
    };
    if let Some(dir) = &data_dir {
        let _ = eventlog::append(
            dir,
            "abertura",
            &format!("versao={}", context.package_info().version),
        );
    }
    tauri::Builder::default()
        .setup(|app| {
            // Aplica o ícone da janela explicitamente, inclusive na barra de tarefas.
            if let (Some(window), Some(icon)) = (app.get_webview_window("main"), app.default_window_icon()) {
                if let Err(error) = window.set_icon(icon.clone()) {
                    log(&app.state::<DataDir>(), "icone-indisponivel", &error.to_string());
                }
            }
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .manage(CloseGuard::default())
        .manage(DataDir(data_dir))
        .invoke_handler(tauri::generate_handler![
            save_auto_backup,
            save_snapshot,
            save_quarantine,
            read_latest_backup,
            log_event,
            set_unsaved_changes,
            set_backup_pending,
            pricing_close,
            export_monthly_pdfs,
            save_pricing_file,
            save_pricing_daily,
            read_latest_pricing
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                confirm_close(window, api);
            }
        })
        .run(context)
        .expect("não foi possível iniciar o Controle de Vendas & Ads");
}

#[cfg(test)]
mod close_tests {
    use super::*;
    #[test]
    fn consentimento_de_saida_vale_uma_unica_vez() {
        let guard = CloseGuard::default();
        assert!(!check_pricing(&guard));
        guard.pricing_listener.store(true, Ordering::SeqCst);
        assert!(check_pricing(&guard));
        guard.resume_close.store(true, Ordering::SeqCst);
        assert!(!check_pricing(&guard));
        assert!(check_pricing(&guard));
    }

    #[test]
    fn fechamento_aguarda_fila_e_gravacao() {
        let guard = CloseGuard::default();
        guard.backup_pending.store(true, Ordering::SeqCst);
        assert!(backup_busy(&guard));
        BACKUP_JOBS.fetch_add(1, Ordering::SeqCst);
        let job = BackupJob;
        guard.backup_pending.store(false, Ordering::SeqCst);
        assert!(backup_busy(&guard));
        drop(job);
        assert!(!backup_busy(&guard));
    }
}
