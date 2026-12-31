//! Registro local de eventos (`eventos.log` na pasta de dados do programa) para diagnosticar
//! perdas e falhas. Só contagens, estados e motivos de erro: nunca nomes de lojas nem valores.
//! Horários em UTC (sufixo Z). Ao passar de 256 KB, o arquivo vira `eventos.1.log`.

use std::path::Path;
use std::time::Duration;

pub const FILE: &str = "eventos.log";
pub const OLD_FILE: &str = "eventos.1.log";
pub const MAX_BYTES: u64 = 256 * 1024;
const MAX_DETAIL: usize = 300;

/// Vocabulário fixo: a tela não consegue gravar texto livre como nome de evento.
pub const EVENTS: &[&str] = &[
    "abertura",
    "segunda-instancia-bloqueada",
    "trava-indisponivel",
    "fechamento",
    "fechamento-aviso",
    "fechamento-descartado",
    "backup-ok",
    "backup-falha",
    "copia-antes-ok",
    "copia-antes-falha",
    "precificador-arquivo-ok",
    "precificador-arquivo-falha",
    "leitura-backup-falha",
    "base-carregada",
    "falha-interface",
    "base-ilegivel",
    "base-indisponivel",
    "base-zerada",
    "mes-salvo",
    "mes-atualizado",
    "mes-falha",
    "mes-excluido",
    "cliente-criado",
    "cliente-excluido",
    "importacao",
    "operacao-falha",
    "recuperacao-oferecida",
    "recuperacao-aceita",
    "recuperacao-recusada",
    "copia-invalida",
    "quarentena-ok",
    "quarentena-falha",
    "backup-pausado",
];

/// "2026-10-27T19:23:05Z" a partir do tempo desde 1970 (UTC).
pub fn utc_timestamp(since_epoch: Duration) -> String {
    let seconds = since_epoch.as_secs();
    let (year, month, day) = civil_from_days((seconds / 86_400) as i64);
    let time = seconds % 86_400;
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        time / 3600,
        time % 3600 / 60,
        time % 60
    )
}

/// Dias desde 1970-01-01 para ano/mês/dia (calendário gregoriano; algoritmo de H. Hinnant).
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let day_of_era = z - era * 146_097;
    let year_of_era = (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = (day_of_year - (153 * month_index + 2) / 5 + 1) as u32;
    let month = if month_index < 10 { month_index + 3 } else { month_index - 9 } as u32;
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

/// Uma linha, sem quebras nem caracteres de controle, com no máximo 300 caracteres.
pub fn sanitize(detail: &str) -> String {
    let single_line: String = detail
        .chars()
        .map(|character| if character.is_control() { ' ' } else { character })
        .collect();
    single_line.trim().chars().take(MAX_DETAIL).collect()
}

/// Acrescenta um evento do vocabulário. Erros não interrompem o programa: quem chama ignora.
pub fn append(dir: &Path, event: &str, detail: &str) -> Result<(), String> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    append_at(dir, event, detail, now, MAX_BYTES)
}

fn append_at(dir: &Path, event: &str, detail: &str, now: Duration, max_bytes: u64) -> Result<(), String> {
    use std::io::Write;
    if !EVENTS.contains(&event) {
        return Err("evento fora do vocabulário do registro".into());
    }
    let detail = sanitize(detail);
    let line = if detail.is_empty() {
        format!("{} {event}\n", utc_timestamp(now))
    } else {
        format!("{} {event} {detail}\n", utc_timestamp(now))
    };
    // Um processo grava por vez; a segunda instância bloqueada só grava uma linha e sai.
    static WRITING: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = WRITING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    std::fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    let path = dir.join(FILE);
    let size = std::fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
    if size > 0 && size + line.len() as u64 > max_bytes {
        let _ = std::fs::remove_file(dir.join(OLD_FILE));
        std::fs::rename(&path, dir.join(OLD_FILE)).map_err(|error| error.to_string())?;
    }
    std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .and_then(|mut file| file.write_all(line.as_bytes()))
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("cva-log-teste-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn horario_utc_inclusive_em_ano_bissexto() {
        assert_eq!(utc_timestamp(Duration::from_secs(0)), "1970-01-01T00:00:00Z");
        assert_eq!(utc_timestamp(Duration::from_secs(1_793_128_985)), "2026-10-27T19:23:05Z");
        assert_eq!(utc_timestamp(Duration::from_secs(1_709_164_800)), "2024-02-29T00:00:00Z");
    }

    #[test]
    fn detalhe_vira_uma_linha_curta() {
        assert_eq!(sanitize("a\nb\r\tc"), "a b  c");
        assert_eq!(sanitize(&"x".repeat(500)).chars().count(), 300);
        assert_eq!(sanitize("  clientes=2  "), "clientes=2");
    }

    #[test]
    fn grava_eventos_do_vocabulario_e_recusa_os_demais() {
        let dir = scratch("vocabulario");
        append_at(&dir, "abertura", "versao=0.6.0", Duration::from_secs(0), MAX_BYTES).unwrap();
        append_at(&dir, "mes-salvo", "clientes=2 meses=14", Duration::from_secs(60), MAX_BYTES).unwrap();
        assert!(append_at(&dir, "Loja Alfa", "", Duration::from_secs(0), MAX_BYTES).is_err());
        let text = fs::read_to_string(dir.join(FILE)).unwrap();
        assert_eq!(
            text,
            "1970-01-01T00:00:00Z abertura versao=0.6.0\n1970-01-01T00:01:00Z mes-salvo clientes=2 meses=14\n"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn arquivo_cheio_vira_copia_antiga_e_recomeca() {
        let dir = scratch("rotacao");
        for second in 0..10 {
            append_at(&dir, "backup-ok", "bytes=1234", Duration::from_secs(second), 200).unwrap();
        }
        let current = fs::metadata(dir.join(FILE)).unwrap().len();
        let old = fs::metadata(dir.join(OLD_FILE)).unwrap().len();
        assert!(current <= 200, "atual com {current} bytes");
        assert!(old <= 200, "antigo com {old} bytes");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 2, "nunca mais de dois arquivos");
        fs::remove_dir_all(&dir).unwrap();
    }
}
