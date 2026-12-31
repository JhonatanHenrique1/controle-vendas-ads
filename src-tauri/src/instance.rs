//! Instância única: uma trava exclusiva na pasta de dados impede que duas janelas usem a mesma
//! base ao mesmo tempo. Só biblioteca padrão; o Windows libera a trava quando o processo termina,
//! inclusive se for encerrado à força.

use std::ffi::OsString;
use std::fs::File;
use std::path::{Path, PathBuf};

pub const LOCK_FILE: &str = "instancia.lock";

/// Pasta de dados do programa: a do WebView2 indicada por `WEBVIEW2_USER_DATA_FOLDER` (testes com
/// perfil isolado) ou `%LOCALAPPDATA%\<identificador>`, onde o Tauri guarda o WebView2.
pub fn data_dir(identifier: &str) -> Option<PathBuf> {
    data_dir_from(
        std::env::var_os("WEBVIEW2_USER_DATA_FOLDER"),
        std::env::var_os("LOCALAPPDATA"),
        identifier,
    )
}

fn data_dir_from(webview: Option<OsString>, local: Option<OsString>, identifier: &str) -> Option<PathBuf> {
    match webview.filter(|value| !value.is_empty()) {
        Some(folder) => Some(PathBuf::from(folder)),
        None => local.filter(|value| !value.is_empty()).map(|folder| PathBuf::from(folder).join(identifier)),
    }
}

/// `Some(trava)` se esta é a única instância; `None` se outra já está aberta.
/// A trava vale enquanto o arquivo devolvido estiver aberto.
pub fn acquire(dir: &Path) -> std::io::Result<Option<File>> {
    std::fs::create_dir_all(dir)?;
    let path = dir.join(LOCK_FILE);
    let file = match std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(&path)
    {
        Ok(file) => file,
        // Arquivo marcado como somente leitura: a trava também funciona com acesso só de leitura.
        Err(error) if error.kind() == std::io::ErrorKind::PermissionDenied && path.is_file() => {
            std::fs::File::open(&path)?
        }
        Err(error) => return Err(error),
    };
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(std::fs::TryLockError::WouldBlock) => Ok(None),
        Err(std::fs::TryLockError::Error(error)) => Err(error),
    }
}

/// Aviso nativo para a segunda abertura (a primeira janela continua como estava).
pub fn notify_already_running() {
    message_box(
        "O programa já está aberto",
        "O Controle de Vendas & Ads já está aberto.\n\nUse a janela que já está aberta (procure na barra de tarefas). Abrir duas janelas ao mesmo tempo poderia fazer uma desfazer o que a outra salvou.",
        false,
    );
}

/// Sem trava, duas janelas poderiam gravar a mesma base: o programa não abre.
pub fn notify_cannot_guarantee(reason: &str, dir: Option<&Path>) {
    let file = dir.map(|dir| dir.join(LOCK_FILE).display().to_string()).unwrap_or_default();
    message_box(
        "Não foi possível abrir o programa",
        &format!(
            "O Controle de Vendas & Ads não conseguiu confirmar que está aberto uma única vez ({reason}).\n\nPara proteger seus dados, ele não foi aberto. Feche o programa se ele estiver aberto e tente de novo. Se o problema continuar com o programa fechado, verifique as permissões do arquivo:\n{file}"
        ),
        true,
    );
}

#[cfg(windows)]
fn message_box(caption: &str, text: &str, error: bool) {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(window: *mut core::ffi::c_void, text: *const u16, caption: *const u16, kind: u32) -> i32;
    }
    const MB_ICONERROR: u32 = 0x10;
    const MB_ICONINFORMATION: u32 = 0x40;
    const MB_SETFOREGROUND: u32 = 0x1_0000;
    let wide = |text: &str| text.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (text, caption) = (wide(text), wide(caption));
    let icon = if error { MB_ICONERROR } else { MB_ICONINFORMATION };
    // SAFETY: textos terminados em zero que vivem até o fim da chamada; sem janela-mãe.
    unsafe {
        MessageBoxW(std::ptr::null_mut(), text.as_ptr(), caption.as_ptr(), icon | MB_SETFOREGROUND);
    }
}

#[cfg(not(windows))]
fn message_box(caption: &str, text: &str, _error: bool) {
    eprintln!("{caption}: {text}");
}

/// Resultado da verificação de instância única na abertura.
pub enum Instance {
    /// Esta é a única instância; a trava vale enquanto o arquivo estiver aberto.
    Acquired(File),
    /// Outra janela do programa já está aberta sobre a mesma base.
    AlreadyRunning,
    /// Não dá para garantir exclusividade: o programa não deve abrir.
    Unavailable(String),
}

pub fn check(dir: Option<&Path>) -> Instance {
    let Some(dir) = dir else {
        return Instance::Unavailable("pasta de dados do programa não encontrada".into());
    };
    match acquire(dir) {
        Ok(Some(lock)) => Instance::Acquired(lock),
        Ok(None) => Instance::AlreadyRunning,
        Err(error) => Instance::Unavailable(error.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set_readonly(path: &Path, readonly: bool) {
        let mut permissions = std::fs::metadata(path).unwrap().permissions();
        permissions.set_readonly(readonly);
        std::fs::set_permissions(path, permissions).unwrap();
    }

    #[test]
    fn trava_somente_leitura_ainda_reconhece_a_primeira_instancia() {
        let dir = std::env::temp_dir().join(format!("cva-trava-leitura-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let Instance::Acquired(first) = check(Some(&dir)) else { panic!("a primeira abre") };
        set_readonly(&dir.join(LOCK_FILE), true);
        assert!(matches!(check(Some(&dir)), Instance::AlreadyRunning), "a segunda é recusada");
        drop(first);
        assert!(matches!(check(Some(&dir)), Instance::Acquired(_)), "sem outra instância, abre");
        set_readonly(&dir.join(LOCK_FILE), false);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn sem_como_garantir_exclusividade_nao_abre() {
        let file = std::env::temp_dir().join(format!("cva-trava-arquivo-{}", std::process::id()));
        std::fs::write(&file, "não é pasta").unwrap();
        assert!(matches!(check(Some(&file)), Instance::Unavailable(_)));
        assert!(matches!(check(None), Instance::Unavailable(_)));
        std::fs::remove_file(&file).unwrap();
    }

    #[test]
    fn usa_a_pasta_do_webview_isolado_quando_indicada() {
        let isolated = data_dir_from(Some("C:\\teste\\perfil".into()), Some("C:\\Local".into()), "app.id");
        assert_eq!(isolated, Some(PathBuf::from("C:\\teste\\perfil")));
        let normal = data_dir_from(None, Some("C:\\Local".into()), "app.id");
        assert_eq!(normal, Some(PathBuf::from("C:\\Local").join("app.id")));
        assert_eq!(data_dir_from(None, None, "app.id"), None);
    }

    #[test]
    fn segunda_trava_e_recusada_ate_a_primeira_ser_liberada() {
        let dir = std::env::temp_dir().join(format!("cva-trava-teste-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let first = acquire(&dir).unwrap();
        assert!(first.is_some(), "a primeira instância abre");
        assert!(acquire(&dir).unwrap().is_none(), "a segunda é recusada");
        drop(first);
        assert!(acquire(&dir).unwrap().is_some(), "depois de fechar, abre de novo");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
