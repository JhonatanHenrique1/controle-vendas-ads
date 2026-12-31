//! Backup automático: grava a base em `Documentos\Controle de Vendas e Ads`, um arquivo por dia
//! (o do dia é sobrescrito a cada alteração) e mantém só os mais recentes.
//! Usa apenas a biblioteca padrão para poder ser testado sem o Tauri.

use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

pub const FOLDER: &str = "Controle de Vendas e Ads";
pub const KEEP: usize = 60;
const PREFIX: &str = "controle-vendas-ads-backup-";
const SUFFIX: &str = ".json";
const MAX_BYTES: usize = 5 * 1024 * 1024;
const SNAPSHOT_PREFIX: &str = "controle-vendas-ads-antes-";
const QUARANTINE_PREFIX: &str = "controle-vendas-ads-quarentena-";

/// Só datas reais fazem parte da gravação, recuperação e retenção.
fn valid_day(day: &str) -> bool {
    let bytes = day.as_bytes();
    let shape = bytes.len() == 10
        && bytes.iter().enumerate().all(|(index, byte)| {
            if index == 4 || index == 7 {
                *byte == b'-'
            } else {
                byte.is_ascii_digit()
            }
        });
    if !shape {
        return false;
    }
    let Ok(year) = day[0..4].parse::<u32>() else {
        return false;
    };
    let Ok(month) = day[5..7].parse::<u32>() else {
        return false;
    };
    let Ok(day) = day[8..10].parse::<u32>() else {
        return false;
    };
    let leap = year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400));
    let last = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return false,
    };
    (1900..=2200).contains(&year) && (1..=last).contains(&day)
}

/// Valida o envelope no limite do IPC. As regras de negócio ficam no domínio TypeScript.
fn valid_envelope(content: &str) -> bool {
    if content.len() > MAX_BYTES {
        return false;
    }
    let json = content.strip_prefix('\u{feff}').unwrap_or(content);
    let Ok(serde_json::Value::Object(base)) = serde_json::from_str(json) else {
        return false;
    };
    if base
        .get("app")
        .is_some_and(|app| app.as_str() != Some("controle-vendas-ads"))
        || !base.get("records").is_some_and(serde_json::Value::is_array)
    {
        return false;
    }
    let clients = base.get("clients").is_some_and(serde_json::Value::is_array);
    match base
        .get("schemaVersion")
        .and_then(serde_json::Value::as_u64)
    {
        Some(1) => true,
        Some(2) => clients,
        Some(version @ (3 | 4 | 5 | 6)) => {
            let links_valid = match base.get("pricingLinks") {
                None => true,
                Some(links) if version == 6 => links.as_object().is_some_and(|map| {
                    let mut ids = std::collections::HashSet::new();
                    map.iter().all(|(id, link)| !id.is_empty() && link.as_str()
                        .is_some_and(|value| !value.is_empty() && value.len() <= 1024 && ids.insert(value)))
                }),
                _ => false,
            };
            clients
                && links_valid
                && base
                    .get("marketplaces")
                    .is_some_and(serde_json::Value::is_array)
                && base.get("limits").and_then(serde_json::Value::as_object).is_some_and(|limits| {
                    limits.values().all(|limit| {
                        limit.as_u64().is_some_and(|cents| cents <= 99_999_999_999_999)
                            || (version >= 5 && limit["mode"] == "percent"
                                && limit["units"].as_u64().is_some_and(|units| units <= 1_000_000))
                    })
                })
                && (version == 3
                    || base.get("dailyRecords").is_some_and(serde_json::Value::is_array))
        }
        _ => false,
    }
}

/// Temporário exclusivo por gravação (processo + contador): duas gravações simultâneas nunca
/// escrevem no mesmo arquivo temporário.
fn unique_temporary(dir: &Path, name: &str) -> PathBuf {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    dir.join(format!(".{name}.{}.{id}.tmp", std::process::id()))
}

/// Reserva o nome final de forma atômica (`create_new`): se outra gravação já pegou o nome, tenta
/// o próximo. O arquivo reservado é depois substituído pelo conteúdo completo.
fn reserve(candidates: impl Iterator<Item = PathBuf>) -> Result<PathBuf, String> {
    for path in candidates {
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(_) => return Ok(path),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("não foi possível reservar o arquivo: {error}")),
        }
    }
    Err("muitas cópias com o mesmo nome".into())
}

/// Restos de uma gravação interrompida (queda ou falta de energia) com mais de 10 minutos:
/// temporários deste programa e reservas vazias de cópias. Gravações em andamento não são tocadas.
fn clean_leftovers(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let limit = std::time::Duration::from_secs(600);
    for entry in entries.filter_map(Result::ok) {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let temporary = is_managed_temporary(&name);
        let reservation = snapshot_order(&name).is_some() || quarantine_stamp(&name).is_some();
        if !temporary && !reservation {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        let old = meta
            .modified()
            .ok()
            .and_then(|time| time.elapsed().ok())
            .is_some_and(|age| age > limit);
        if meta.is_file() && old && (temporary || meta.len() == 0) {
            let _ = fs::remove_file(entry.path());
        }
    }
}

fn is_managed_temporary(name: &str) -> bool {
    let Some((base_and_pid, counter)) = name
        .strip_prefix('.')
        .and_then(|name| name.strip_suffix(".tmp"))
        .and_then(|name| name.rsplit_once('.'))
    else {
        return false;
    };
    let Some((base, pid)) = base_and_pid.rsplit_once('.') else {
        return false;
    };
    pid.parse::<u32>().is_ok()
        && counter.parse::<u64>().is_ok()
        && (backup_day(base).is_some()
            || pricing_day(base).is_some()
            || snapshot_order(base).is_some()
            || quarantine_stamp(base).is_some())
}

fn backup_day(name: &str) -> Option<&str> {
    let day = name.strip_prefix(PREFIX)?.strip_suffix(SUFFIX)?;
    valid_day(day).then_some(day)
}

/// Grava em arquivo temporário e renomeia: um backup nunca fica pela metade.
pub fn write_backup(dir: &Path, day: &str, content: &str) -> Result<PathBuf, String> {
    if !valid_day(day) {
        return Err("data do backup inválida".into());
    }
    if !valid_envelope(content) {
        return Err("conteúdo do backup inválido".into());
    }
    fs::create_dir_all(dir).map_err(|error| format!("não foi possível criar a pasta: {error}"))?;
    clean_leftovers(dir);
    let name = format!("{PREFIX}{day}{SUFFIX}");
    let target = dir.join(&name);
    // O temporário é apagado se a gravação ou a troca falhar: não sobra lixo na pasta.
    write_then_rename(&unique_temporary(dir, &name), &target, content)
        .map_err(|error| format!("não foi possível gravar o backup: {error}"))?;
    remove_old(dir, KEEP, Some(&name));
    Ok(target)
}

/// Apaga só arquivos de backup deste programa além dos `keep` dias mais recentes.
fn remove_old(dir: &Path, keep: usize, protect: Option<&str>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut names: Vec<String> = entries
        .filter_map(Result::ok)
        .filter(regular_file)
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| backup_day(name).is_some())
        .collect();
    names.sort();
    let excess = names.len().saturating_sub(keep);
    for name in names
        .iter()
        .filter(|name| Some(name.as_str()) != protect)
        .take(excess)
    {
        let _ = fs::remove_file(dir.join(name));
    }
}

/// O localStorage guarda até ~5 milhões de caracteres; em UTF-8 isso pode passar de 5 MiB.
const MAX_QUARANTINE_BYTES: usize = 16 * 1024 * 1024;
/// Cópias tiradas antes de excluir ou importar (e da cópia automática recusada na abertura).
pub const KEEP_SNAPSHOTS: usize = 20;

/// "AAAA-MM-DD-HHMMSS" com data e hora que existem (a tela envia a hora local).
fn valid_stamp(stamp: &str) -> bool {
    let bytes = stamp.as_bytes();
    let shape = bytes.len() == 17
        && bytes.iter().enumerate().all(|(index, byte)| match index {
            4 | 7 | 10 => *byte == b'-',
            _ => byte.is_ascii_digit(),
        });
    if !shape {
        return false;
    }
    let number = |range: std::ops::Range<usize>| stamp[range].parse::<u32>().unwrap_or(u32::MAX);
    let (hour, minute, second) = (number(11..13), number(13..15), number(15..17));
    valid_day(&stamp[..10]) && hour < 24 && minute < 60 && second < 60
}

/// Ordem cronológica de uma cópia "antes": horário e, se houver, o sufixo `-N` da mesma hora.
fn snapshot_order(name: &str) -> Option<(String, u32)> {
    let rest = name.strip_prefix(SNAPSHOT_PREFIX)?.strip_suffix(SUFFIX)?;
    let (stamp, copy) = numbered_stamp(rest)?;
    Some((stamp.to_string(), copy))
}

fn quarantine_stamp(name: &str) -> Option<(&str, u32)> {
    numbered_stamp(name.strip_prefix(QUARANTINE_PREFIX)?.strip_suffix(".txt")?)
}

fn numbered_stamp(rest: &str) -> Option<(&str, u32)> {
    let stamp = rest.get(..17)?;
    let suffix = rest.get(17..)?;
    let copy = if suffix.is_empty() {
        1
    } else {
        suffix
            .strip_prefix('-')?
            .parse::<u32>()
            .ok()
            .filter(|n| (2..=99).contains(n))?
    };
    valid_stamp(stamp).then_some((stamp, copy))
}

/// Grava a cópia "antes" sem substituir nenhuma outra e mantém só as 20 mais recentes.
pub fn write_snapshot(dir: &Path, stamp: &str, content: &str) -> Result<PathBuf, String> {
    if !valid_stamp(stamp) {
        return Err("data e hora da cópia inválidas".into());
    }
    if !valid_envelope(content) {
        return Err("conteúdo da cópia inválido".into());
    }
    fs::create_dir_all(dir).map_err(|error| format!("não foi possível criar a pasta: {error}"))?;
    // Na mesma hora, o sufixo só cresce (nunca reaproveita um apagado): a ordem continua cronológica.
    let used = fs::read_dir(dir)
        .map_err(|error| format!("não foi possível ler a pasta: {error}"))?
        .filter_map(Result::ok)
        .filter(regular_file)
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter_map(|name| snapshot_order(&name))
        .filter(|(existing, _)| existing == stamp)
        .map(|(_, copy)| copy)
        .max();
    let first = used.map_or(1, |last| last + 1);
    let target = reserve((first..=99).map(|copy| match copy {
        1 => dir.join(format!("{SNAPSHOT_PREFIX}{stamp}{SUFFIX}")),
        _ => dir.join(format!("{SNAPSHOT_PREFIX}{stamp}-{copy}{SUFFIX}")),
    }))?;
    let name = target
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
        .to_string();
    if let Err(error) = write_then_rename(&unique_temporary(dir, &name), &target, content) {
        let _ = fs::remove_file(&target); // libera a reserva vazia
        return Err(format!("não foi possível gravar a cópia: {error}"));
    }
    remove_old_snapshots(dir, KEEP_SNAPSHOTS, Some(&name));
    Ok(target)
}

/// Mantém `keep` cópias "antes": a recém-gravada (`protect`) nunca sai, mesmo que o relógio do
/// computador tenha voltado e ela pareça a mais antiga.
pub fn remove_old_snapshots(dir: &Path, keep: usize, protect: Option<&str>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut copies: Vec<((String, u32), String)> = entries
        .filter_map(Result::ok)
        .filter(regular_file)
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter_map(|name| snapshot_order(&name).map(|order| (order, name)))
        .collect();
    copies.sort();
    let mut excess = copies.len().saturating_sub(keep);
    for (_, name) in &copies {
        if excess == 0 {
            break;
        }
        if Some(name.as_str()) == protect {
            continue;
        }
        let _ = fs::remove_file(dir.join(name));
        excess -= 1;
    }
}

/// A cópia automática diária mais recente (pela data do nome), se existir.
pub fn latest_backup(dir: &Path) -> std::io::Result<Option<PathBuf>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    // Só arquivos comuns: um atalho (symlink/junção) com nome de backup nunca é seguido.
    Ok(entries
        .filter_map(Result::ok)
        .filter(regular_file)
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| backup_day(name).is_some())
        .max()
        .map(|name| dir.join(name)))
}

fn regular_file(entry: &fs::DirEntry) -> bool {
    entry.file_type().is_ok_and(|kind| kind.is_file())
}

pub fn read_latest(dir: &Path) -> Result<Option<(String, u64, String)>, String> {
    let Some(path) = latest_backup(dir).map_err(|error| error.to_string())? else {
        return Ok(None);
    };
    let (modified, content) = read_limited(&path, MAX_BYTES)?;
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
        .to_owned();
    Ok(Some((name, modified, content)))
}

/// Texto de um arquivo de até `max` bytes e a data dele em ms desde 1970.
fn read_limited(path: &Path, max: usize) -> Result<(u64, String), String> {
    let file = fs::File::open(path).map_err(|error| error.to_string())?;
    let meta = file.metadata().map_err(|error| error.to_string())?;
    if meta.len() > max as u64 {
        return Err("cópia automática grande demais".into());
    }
    let mut content = Vec::new();
    file.take(max as u64 + 1)
        .read_to_end(&mut content)
        .map_err(|error| error.to_string())?;
    if content.len() > max {
        return Err("cópia automática grande demais".into());
    }
    let modified = meta.modified().map_or(0, unix_millis);
    let content = String::from_utf8(content)
        .map_err(|_| "a cópia automática não contém texto UTF-8 válido")?;
    Ok((modified, content))
}

fn unix_millis(time: std::time::SystemTime) -> u64 {
    time.duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as u64)
}

fn write_then_rename(
    temporary: &Path,
    target: &Path,
    content: impl AsRef<[u8]>,
) -> io::Result<()> {
    // Só apaga o temporário se foi esta chamada que o criou.
    let mut file = fs::File::create_new(temporary)?;
    let written = file
        .write_all(content.as_ref())
        .and_then(|()| file.sync_all())
        .and_then(|()| {
            if file.metadata()?.len() == content.as_ref().len() as u64 {
                Ok(())
            } else {
                Err(io::Error::new(io::ErrorKind::WriteZero, "cópia incompleta"))
            }
        });
    drop(file);
    let result = written.and_then(|()| fs::rename(temporary, target));
    if result.is_err() {
        let _ = fs::remove_file(temporary);
    }
    result
}

/// Guarda, sem alterar, o texto bruto de uma base ilegível antes de substituí-la.
/// `controle-vendas-ads-quarentena-AAAA-MM-DD-HHMMSS.txt`: não é backup (a importação e a
/// retenção não o tratam como tal) e nunca substitui outro arquivo.
pub fn write_quarantine(dir: &Path, stamp: &str, raw: &str) -> Result<PathBuf, String> {
    if !valid_stamp(stamp) {
        return Err("data e hora da quarentena inválidas".into());
    }
    if raw.len() > MAX_QUARANTINE_BYTES {
        return Err("conteúdo grande demais para guardar".into());
    }
    fs::create_dir_all(dir).map_err(|error| format!("não foi possível criar a pasta: {error}"))?;
    let target = reserve((1..=99).map(|copy| match copy {
        1 => dir.join(format!("{QUARANTINE_PREFIX}{stamp}.txt")),
        _ => dir.join(format!("{QUARANTINE_PREFIX}{stamp}-{copy}.txt")),
    }))?;
    let name = target
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or_default()
        .to_string();
    if let Err(error) = write_then_rename(&unique_temporary(dir, &name), &target, raw) {
        let _ = fs::remove_file(&target); // libera a reserva vazia
        return Err(format!(
            "não foi possível guardar o conteúdo ilegível: {error}"
        ));
    }
    Ok(target)
}

/// Arquivos da área Precificador do mesmo app (backups, cópias antes de importar e histórico
/// preservado). Ficam numa subpasta própria, com nome gerado pela tela, e nunca substituem outro
/// arquivo: se o nome existir, grava `-2`, `-3`... O conteúdo é validado pelo Precificador ao importar.
pub const PRICING_FOLDER: &str = "Precificador";
const PRICING_PREFIX: &str = "precificador-";
const PRICING_MAX_BYTES: usize = 64 * 1024 * 1024;

fn valid_pricing_name(name: &str) -> bool {
    name.len() <= 100
        && name.len() > PRICING_PREFIX.len() + SUFFIX.len()
        && name.starts_with(PRICING_PREFIX)
        && name.ends_with(SUFFIX)
        && !name.contains("..")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

pub fn write_pricing_file(dir: &Path, name: &str, content: &str) -> Result<PathBuf, String> {
    if !valid_pricing_name(name) {
        return Err("nome de arquivo do Precificador inválido".into());
    }
    if content.is_empty() || content.len() > PRICING_MAX_BYTES {
        return Err("conteúdo do arquivo do Precificador inválido".into());
    }
    fs::create_dir_all(dir).map_err(|error| format!("não foi possível criar a pasta: {error}"))?;
    if name.starts_with("precificador-seguranca-") {
        let value: serde_json::Value = serde_json::from_str(content)
            .map_err(|_| "cópia de segurança ilegível".to_string())?;
        if value["formato"] != "precificador-rapido-backup"
            || !value["dados"]["clients"].is_array()
            || !value["rascunhosLocais"].is_object()
        {
            return Err("cópia de segurança incompleta".into());
        }
    }
    let stem = &name[..name.len() - SUFFIX.len()];
    let target = reserve((1..=99).map(|copy| match copy {
        1 => dir.join(name),
        _ => dir.join(format!("{stem}-{copy}{SUFFIX}")),
    }))?;
    let reserved = target
        .file_name()
        .and_then(|file| file.to_str())
        .unwrap_or_default()
        .to_string();
    if let Err(error) = write_then_rename(&unique_temporary(dir, &reserved), &target, content) {
        let _ = fs::remove_file(&target); // libera a reserva vazia
        return Err(format!("não foi possível gravar o arquivo: {error}"));
    }
    Ok(target)
}

const PRICING_BACKUP_PREFIX: &str = "precificador-backup-";
const PRICING_DAILY_PREFIX: &str = "precificador-backup-automatico-";
const PRICING_KEPT_PREFIX: &str = "precificador-seguranca-automatico-";

/// Dia do backup automático do Precificador, o único arquivo dele que pode ser substituído.
fn pricing_day(name: &str) -> Option<&str> {
    let day = name.strip_prefix(PRICING_DAILY_PREFIX)?.strip_suffix(SUFFIX)?;
    valid_day(day).then_some(day)
}

/// Backup pedido na tela: `precificador-backup-AAAA-MM-DDTHH-MM-SS.json`, com ou sem `-N`.
fn pricing_manual(name: &str) -> bool {
    let Some(rest) = name
        .strip_prefix(PRICING_BACKUP_PREFIX)
        .and_then(|rest| rest.strip_suffix(SUFFIX))
    else {
        return false;
    };
    let (Some(day), Some("T"), Some(time), Some(copy)) =
        (rest.get(..10), rest.get(10..11), rest.get(11..19), rest.get(19..))
    else {
        return false;
    };
    numbered_stamp(&format!("{day}-{}{copy}", time.replace('-', ""))).is_some()
}

fn valid_pricing_backup(content: &str) -> bool {
    content.len() <= PRICING_MAX_BYTES
        && serde_json::from_str::<serde_json::Value>(content).is_ok_and(|value| {
            value.get("formato").and_then(serde_json::Value::as_str)
                == Some("precificador-rapido-backup")
        })
}

/// Backup automático do dia do Precificador: troca o arquivo do mesmo dia por temporário e
/// renomeação, e nunca toca nas cópias manuais e de segurança. Com `keep_previous`, o arquivo que
/// seria trocado é guardado à parte antes; se isso falhar, ele fica como está.
pub fn write_pricing_daily(
    dir: &Path,
    name: &str,
    content: &str,
    keep_previous: bool,
) -> Result<PathBuf, String> {
    let Some(day) = pricing_day(name) else {
        return Err("nome do backup automático do Precificador inválido".into());
    };
    if !valid_pricing_backup(content) {
        return Err("conteúdo do backup do Precificador inválido".into());
    }
    fs::create_dir_all(dir).map_err(|error| format!("não foi possível criar a pasta: {error}"))?;
    clean_leftovers(dir);
    let target = dir.join(name);
    let kept = if keep_previous {
        keep_pricing_daily(dir, name, day).map_err(|error| {
            format!("o arquivo anterior do dia não pôde ser guardado à parte e não foi trocado: {error}")
        })?
    } else {
        None
    };
    if let Err(error) = write_then_rename(&unique_temporary(dir, name), &target, content) {
        // O arquivo do dia continua lá: sem isto, cada nova tentativa deixaria mais uma cópia.
        if let Some(kept) = kept {
            let _ = fs::remove_file(kept);
        }
        return Err(format!("não foi possível gravar o backup: {error}"));
    }
    Ok(target)
}

/// Copia o arquivo do dia, byte a byte, para `precificador-seguranca-automatico-AAAA-MM-DD.json`
/// (ou `-2`, `-3`...), que nunca é substituído. `None` quando ainda não há arquivo no dia.
fn keep_pricing_daily(dir: &Path, name: &str, day: &str) -> Result<Option<PathBuf>, String> {
    let previous = match fs::read(dir.join(name)) {
        Ok(previous) => previous,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    };
    let kept = reserve((1..=999).map(|copy| match copy {
        1 => dir.join(format!("{PRICING_KEPT_PREFIX}{day}{SUFFIX}")),
        _ => dir.join(format!("{PRICING_KEPT_PREFIX}{day}-{copy}{SUFFIX}")),
    }))?;
    if let Err(error) = write_then_rename(&unique_temporary(dir, name), &kept, &previous) {
        let _ = fs::remove_file(&kept); // libera a reserva vazia
        return Err(error.to_string());
    }
    Ok(Some(kept))
}

/// Backup do Precificador mais novo que abre (automático ou manual): nome, data em ms e conteúdo.
/// Cópias de segurança ficam fora: guardam os dados de antes de uma importação.
pub fn read_latest_pricing(dir: &Path) -> Result<Option<(String, u64, String)>, String> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    };
    let mut files: Vec<(u64, String)> = entries
        .filter_map(Result::ok)
        .filter(regular_file)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let modified = entry.metadata().ok()?.modified().ok()?;
            (pricing_day(&name).is_some() || pricing_manual(&name))
                .then(|| (unix_millis(modified), name))
        })
        .collect();
    files.sort();
    Ok(files.into_iter().rev().find_map(|(_, name)| {
        let (modified, content) = read_limited(&dir.join(&name), PRICING_MAX_BYTES).ok()?;
        valid_pricing_backup(&content).then_some((name, modified, content))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const EMPTY: &str =
        r#"{"schemaVersion":3,"clients":[],"marketplaces":[],"records":[],"limits":{}}"#;

    fn fixture(marker: u32) -> String {
        format!(r#"{{"schemaVersion":1,"records":[],"marker":{marker}}}"#)
    }

    #[test]
    fn envelope_v6_preserva_vinculos_e_recusa_destino_duplicado() {
        let doc = r#"{"schemaVersion":6,"clients":[],"marketplaces":[],"records":[],"dailyRecords":[],"limits":{},"pricingLinks":{"a":"p","b":"q"}}"#;
        assert!(valid_envelope(doc));
        assert!(!valid_envelope(&doc.replace(r#""b":"q""#, r#""b":"p""#)));
        assert!(!valid_envelope(&doc.replace("Version\":6", "Version\":5")));
    }

    #[test]
    fn envelope_v5_aceita_percentual_valido_e_preserva_tetos_antigos() {
        let v5 = r#"{"schemaVersion":5,"clients":[],"marketplaces":[],"records":[],"dailyRecords":[],"limits":{"a":250,"b":{"mode":"percent","units":21255}}}"#;
        assert!(valid_envelope(v5));
        assert!(!valid_envelope(&v5.replace("21255", "1000001")));
        assert!(!valid_envelope(&v5.replace("21255", "2.5")));
        assert!(!valid_envelope(&v5.replace("Version\":5", "Version\":4")));
    }

    #[test]
    fn envelope_v4_preserva_diarios_e_recusa_colecao_ausente() {
        let dir = scratch("diarios-v4");
        let content = r#"{"schemaVersion":4,"clients":[],"marketplaces":[],"records":[],"limits":{},"dailyRecords":[{"date":"2026-11-02","revenueCents":10001}]}"#;
        let path = write_backup(&dir, "2026-11-06", content).unwrap();
        assert_eq!(fs::read_to_string(path).unwrap(), content);
        assert!(!valid_envelope(r#"{"schemaVersion":4,"clients":[],"marketplaces":[],"records":[],"limits":{}}"#));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn restos_antigos_de_queda_sao_limpos_e_recentes_ficam() {
        let dir = scratch("restos");
        fs::create_dir_all(&dir).unwrap();
        let hour_ago = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
        let old_tmp = dir.join(".controle-vendas-ads-backup-2026-11-03.json.1.0.tmp");
        let old_reservation = dir.join("controle-vendas-ads-antes-2026-11-03-100000.json");
        let recent_tmp = dir.join(".controle-vendas-ads-antes-2026-11-04-120000.json.1.1.tmp");
        let foreign = dir.join(".outro-programa.tmp");
        for path in [&old_tmp, &old_reservation, &foreign] {
            fs::File::create(path)
                .unwrap()
                .set_modified(hour_ago)
                .unwrap();
        }
        fs::File::create(&recent_tmp).unwrap();
        write_backup(&dir, "2026-11-04", EMPTY).unwrap();
        assert!(
            !old_tmp.exists() && !old_reservation.exists(),
            "restos antigos removidos"
        );
        assert!(recent_tmp.exists(), "gravação recente em andamento intacta");
        assert!(foreign.exists(), "arquivo de outro programa intacto");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn copias_simultaneas_no_mesmo_segundo_nunca_se_sobrescrevem() {
        let dir = scratch("simultaneas");
        let threads: Vec<_> = (0..12)
            .map(|copy| {
                let dir = dir.clone();
                std::thread::spawn(move || {
                    let content = fixture(copy);
                    let path = write_snapshot(&dir, "2026-11-04-120000", &content).unwrap();
                    (path, content)
                })
            })
            .collect();
        let written: Vec<(PathBuf, String)> =
            threads.into_iter().map(|t| t.join().unwrap()).collect();
        let mut paths: Vec<&PathBuf> = written.iter().map(|(path, _)| path).collect();
        paths.sort();
        paths.dedup();
        assert_eq!(paths.len(), 12, "cada gravação tem o próprio arquivo");
        for (path, content) in &written {
            assert_eq!(
                &fs::read_to_string(path).unwrap(),
                content,
                "conteúdo íntegro em {path:?}"
            );
        }
        assert!(fs::read_dir(&dir).unwrap().all(|e| !e
            .unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".tmp")));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn backups_simultaneos_do_dia_ficam_inteiros_e_sem_temporarios() {
        let dir = scratch("dia-simultaneo");
        let threads: Vec<_> = (0..8)
            .map(|copy| {
                let dir = dir.clone();
                std::thread::spawn(move || {
                    write_backup(&dir, "2026-11-04", &fixture(copy)).unwrap()
                })
            })
            .collect();
        for thread in threads {
            thread.join().unwrap();
        }
        let content =
            fs::read_to_string(dir.join("controle-vendas-ads-backup-2026-11-04.json")).unwrap();
        assert!(
            serde_json::from_str::<serde_json::Value>(&content).is_ok(),
            "o arquivo final é um JSON inteiro"
        );
        assert!(fs::read_dir(&dir).unwrap().all(|e| !e
            .unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".tmp")));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn falha_ao_concluir_o_backup_nao_deixa_temporario() {
        let dir = scratch("falha-rename");
        // Um diretório com o nome do backup impede a troca do temporário pelo arquivo final.
        fs::create_dir_all(dir.join("controle-vendas-ads-backup-2026-11-04.json")).unwrap();
        assert!(write_backup(&dir, "2026-11-04", EMPTY).is_err());
        assert!(fs::read_dir(&dir).unwrap().all(|e| !e
            .unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".tmp")));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn json_incompleto_ou_que_nao_e_objeto_nunca_vira_backup() {
        let dir = scratch("json");
        for bad in [
            "{",
            "{\"a\":",
            "[1]",
            "{} lixo",
            "",
            "{}",
            r#"{"schemaVersion":3,"records":[]}"#,
            r#"{"app":"outro","schemaVersion":1,"records":[]}"#,
        ] {
            assert!(
                write_backup(&dir, "2026-11-04", bad).is_err(),
                "backup {bad:?}"
            );
            assert!(
                write_snapshot(&dir, "2026-11-04-120000", bad).is_err(),
                "cópia {bad:?}"
            );
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn mais_recente_ignora_pastas_com_nome_de_backup() {
        let dir = scratch("pasta-com-nome");
        write_backup(&dir, "2026-11-03", EMPTY).unwrap();
        fs::create_dir_all(dir.join("controle-vendas-ads-backup-2026-11-04.json")).unwrap();
        let latest = latest_backup(&dir).unwrap().unwrap();
        assert!(latest.ends_with("controle-vendas-ads-backup-2026-11-03.json"));
        fs::remove_dir_all(&dir).unwrap();
    }

    fn snapshot_names(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .filter(|name| name.starts_with(SNAPSHOT_PREFIX))
            .collect();
        names.sort();
        names
    }

    #[test]
    fn copia_antes_com_relogio_atrasado_continua_existindo() {
        let dir = scratch("relogio");
        for minute in 0..KEEP_SNAPSHOTS {
            write_snapshot(&dir, &format!("2026-10-28-10{minute:02}00"), EMPTY).unwrap();
        }
        let current = write_snapshot(&dir, "2026-10-27-235959", &fixture(1)).unwrap();
        assert_eq!(
            fs::read_to_string(&current).unwrap(),
            fixture(1),
            "a cópia anunciada existe"
        );
        assert_eq!(snapshot_names(&dir).len(), KEEP_SNAPSHOTS);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn muitas_copias_no_mesmo_segundo_nunca_apagam_a_recem_gravada() {
        let dir = scratch("mesmo-segundo");
        for copy in 0..22 {
            let content = fixture(copy);
            let path = write_snapshot(&dir, "2026-10-27-120000", &content).unwrap();
            assert_eq!(fs::read_to_string(&path).unwrap(), content, "cópia {copy}");
        }
        let kept: Vec<String> = snapshot_names(&dir)
            .iter()
            .map(|name| fs::read_to_string(dir.join(name)).unwrap())
            .collect();
        assert_eq!(kept.len(), KEEP_SNAPSHOTS);
        for copy in 2..22 {
            assert!(
                kept.contains(&fixture(copy)),
                "mantém as 20 mais recentes ({copy})"
            );
        }
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn quarentena_guarda_o_texto_exato_sem_substituir_nada() {
        let dir = scratch("quarentena");
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join(format!("{PREFIX}2026-10-27{SUFFIX}")),
            "{\"diaria\":1}",
        )
        .unwrap();
        let raw = "{\"schemaVersion\":2,\"clients\":[{\"id\":\"a\",\"name\":\"Loja\"}],\"records\":[{\"clientId\":\"a\",\"year\":2026,\"month\":13}]} ção 😀\r\nfim";
        let first = write_quarantine(&dir, "2026-10-27-120000", raw).unwrap();
        let second = write_quarantine(&dir, "2026-10-27-120000", "não é json").unwrap();
        assert_ne!(first, second, "nunca substitui outra quarentena");
        assert_eq!(
            fs::read(&first).unwrap(),
            raw.as_bytes(),
            "texto idêntico ao original"
        );
        assert_eq!(fs::read_to_string(&second).unwrap(), "não é json");
        let name = first.file_name().unwrap().to_str().unwrap().to_string();
        assert_eq!(name, "controle-vendas-ads-quarentena-2026-10-27-120000.txt");
        assert_eq!(
            fs::read_to_string(dir.join(format!("{PREFIX}2026-10-27{SUFFIX}"))).unwrap(),
            "{\"diaria\":1}"
        );
        assert_eq!(
            latest_backup(&dir).unwrap(),
            Some(dir.join(format!("{PREFIX}2026-10-27{SUFFIX}")))
        );
        assert!(write_quarantine(&dir, "2026-02-30-120000", "x").is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn copia_antes_tem_data_e_hora_e_nunca_substitui_outra() {
        let dir = scratch("antes");
        let first = write_snapshot(&dir, "2026-10-27-162305", &fixture(1)).unwrap();
        let second = write_snapshot(&dir, "2026-10-27-162305", &fixture(2)).unwrap();
        assert_ne!(first, second);
        assert_eq!(
            first.file_name().unwrap().to_str().unwrap(),
            "controle-vendas-ads-antes-2026-10-27-162305.json"
        );
        assert_eq!(fs::read_to_string(&first).unwrap(), fixture(1));
        assert_eq!(fs::read_to_string(&second).unwrap(), fixture(2));
        assert_eq!(
            fs::read_dir(&dir).unwrap().count(),
            2,
            "sem temporário sobrando"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn copia_antes_recusa_horario_impossivel_ou_conteudo_invalido() {
        let dir = scratch("antes-invalido");
        for stamp in [
            "2026-02-30-120000",
            "2026-13-01-120000",
            "2026-10-27-246000",
            "../x",
            "2026-10-27",
        ] {
            assert!(write_snapshot(&dir, stamp, EMPTY).is_err(), "{stamp}");
        }
        assert!(write_snapshot(&dir, "2026-10-27-120000", "texto").is_err());
        assert!(
            write_snapshot(&dir, "2024-02-29-235959", EMPTY).is_ok(),
            "29/02 em ano bissexto"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn copias_antes_ficam_so_as_mais_recentes_sem_tocar_nas_diarias() {
        let dir = scratch("antes-rotacao");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(format!("{PREFIX}2026-10-01{SUFFIX}")), EMPTY).unwrap();
        for minute in 0..5 {
            write_snapshot(&dir, &format!("2026-10-27-10{minute:02}00"), EMPTY).unwrap();
        }
        write_snapshot(&dir, "2026-10-27-100400", EMPTY).unwrap(); // mesma hora: sufixo -2
        remove_old_snapshots(&dir, 3, None);
        let mut names: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        assert_eq!(
            names,
            vec![
                "controle-vendas-ads-antes-2026-10-27-100300.json".to_string(),
                "controle-vendas-ads-antes-2026-10-27-100400-2.json".to_string(),
                "controle-vendas-ads-antes-2026-10-27-100400.json".to_string(),
                format!("{PREFIX}2026-10-01{SUFFIX}"),
            ]
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn mais_recente_e_a_diaria_de_maior_data() {
        let dir = scratch("recente");
        assert_eq!(latest_backup(&dir).unwrap(), None, "pasta inexistente");
        fs::create_dir_all(&dir).unwrap();
        assert_eq!(latest_backup(&dir).unwrap(), None, "pasta vazia");
        for day in ["2026-09-30", "2026-10-27", "2026-10-02"] {
            fs::write(dir.join(format!("{PREFIX}{day}{SUFFIX}")), EMPTY).unwrap();
        }
        write_snapshot(&dir, "2026-12-31-235959", EMPTY).unwrap();
        fs::write(
            dir.join("controle-vendas-ads-backup-2099-01-01.json.tmp"),
            EMPTY,
        )
        .unwrap();
        assert_eq!(
            latest_backup(&dir).unwrap(),
            Some(dir.join(format!("{PREFIX}2026-10-27{SUFFIX}")))
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    fn scratch(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("cva-backup-teste-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn grava_o_arquivo_do_dia_e_sobrescreve_na_mesma_data() {
        let dir = scratch("dia");
        let first = write_backup(&dir, "2026-10-27", &fixture(1)).unwrap();
        let second = write_backup(&dir, "2026-10-27", &fixture(2)).unwrap();
        assert_eq!(first, second);
        assert_eq!(fs::read_to_string(&second).unwrap(), fixture(2));
        assert_eq!(
            fs::read_dir(&dir).unwrap().count(),
            1,
            "sem temporário sobrando"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn recusa_data_ou_conteudo_invalidos() {
        let dir = scratch("invalido");
        assert!(write_backup(&dir, "../../x", EMPTY).is_err());
        assert!(write_backup(&dir, "2026-10-2", EMPTY).is_err());
        assert!(write_backup(&dir, "2026-02-29", EMPTY).is_err());
        assert!(write_backup(&dir, "2026-10-27", "não é json").is_err());
        assert!(!dir.exists());
    }

    #[test]
    fn arquivo_invalido_nao_substitui_uma_copia_valida() {
        let dir = scratch("envelope");
        let path = write_backup(&dir, "2028-02-29", EMPTY).unwrap();
        assert!(write_backup(&dir, "2028-02-29", "{}").is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), EMPTY);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn retencao_preserva_copia_nova_com_relogio_atrasado_e_ignora_datas_falsas() {
        let dir = scratch("dia-atrasado");
        write_backup(&dir, "2026-10-30", EMPTY).unwrap();
        let new = write_backup(&dir, "2026-10-01", EMPTY).unwrap();
        let bad = dir.join(format!("{PREFIX}2026-99-99{SUFFIX}"));
        fs::write(&bad, EMPTY).unwrap();
        remove_old(&dir, 1, new.file_name().unwrap().to_str());
        assert_eq!(latest_backup(&dir).unwrap(), Some(new));
        assert!(bad.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn colisoes_de_temporario_e_nomes_nao_gerenciados_sao_preservadas() {
        let dir = scratch("colisao-temp");
        fs::create_dir_all(&dir).unwrap();
        let other = dir.join(".controle-vendas-ads-antes-manual.tmp");
        let empty = dir.join("controle-vendas-ads-antes-manual.json");
        for path in [&other, &empty] {
            fs::File::create(path)
                .unwrap()
                .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(3600))
                .unwrap();
        }
        assert!(write_then_rename(&other, &dir.join("x"), EMPTY).is_err());
        write_backup(&dir, "2026-10-01", EMPTY).unwrap();
        assert!(other.exists() && empty.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn leitura_limita_bytes_e_preserva_texto_ilegivel_para_quarentena() {
        let dir = scratch("leitura");
        let path = write_backup(&dir, "2026-10-01", EMPTY).unwrap();
        fs::write(&path, "{incompleto").unwrap();
        assert_eq!(read_latest(&dir).unwrap().unwrap().2, "{incompleto");
        fs::File::create(&path)
            .unwrap()
            .set_len(MAX_BYTES as u64 + 1)
            .unwrap();
        assert!(read_latest(&dir).unwrap_err().contains("grande demais"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn mantem_so_os_mais_recentes_e_nao_toca_em_outros_arquivos() {
        let dir = scratch("rotacao");
        fs::create_dir_all(&dir).unwrap();
        for day in 1..=9 {
            fs::write(dir.join(format!("{PREFIX}2026-09-0{day}{SUFFIX}")), EMPTY).unwrap();
        }
        fs::write(dir.join("minhas-anotacoes.json"), EMPTY).unwrap();
        remove_old(&dir, 3, None);
        let mut names: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        assert_eq!(
            names,
            vec![
                format!("{PREFIX}2026-09-07{SUFFIX}"),
                format!("{PREFIX}2026-09-08{SUFFIX}"),
                format!("{PREFIX}2026-09-09{SUFFIX}"),
                "minhas-anotacoes.json".to_string(),
            ]
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn copia_previa_exige_base_e_rascunhos() {
        let dir = scratch("antes-precificador");
        let name = "precificador-seguranca-2026-12-18T10-00-00.json";
        let text = r#"{"formato":"precificador-rapido-backup","dados":{"clients":[]},"rascunhosLocais":{}}"#;
        assert!(write_pricing_file(&dir, name, "{}").is_err());
        assert!(!dir.join(name).exists());
        let path = write_pricing_file(&dir, name, text).unwrap();
        assert_eq!(fs::read_to_string(path).unwrap(), text);
        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn arquivo_travado_preserva_diaria_e_limpa_temporario() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = scratch("backup-travado");
        let day = "2026-12-18";
        let path = write_backup(&dir, day, EMPTY).unwrap();
        let lock = fs::OpenOptions::new().read(true).share_mode(1).open(&path).unwrap();
        assert!(write_backup(&dir, day, &fixture(9)).is_err());
        drop(lock);
        assert_eq!(fs::read_to_string(&path).unwrap(), EMPTY);
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        assert!(write_backup(&dir, day, &fixture(9)).is_ok());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn precificador_grava_sem_sobrescrever_arquivo_existente() {
        let dir = scratch("precificador-novo");
        let first = write_pricing_file(&dir, "precificador-backup-2026-12-04T10-00-00.json", "{\"a\":1}").unwrap();
        let second = write_pricing_file(&dir, "precificador-backup-2026-12-04T10-00-00.json", "{\"a\":2}").unwrap();
        assert_eq!(first.file_name().unwrap(), "precificador-backup-2026-12-04T10-00-00.json");
        assert_eq!(second.file_name().unwrap(), "precificador-backup-2026-12-04T10-00-00-2.json");
        assert_eq!(fs::read_to_string(&first).unwrap(), "{\"a\":1}");
        assert_eq!(fs::read_to_string(&second).unwrap(), "{\"a\":2}");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn precificador_recusa_nome_fora_do_padrao_e_conteudo_vazio() {
        let dir = scratch("precificador-recusa");
        for name in [
            "../precificador-backup.json",
            "controle-vendas-ads-backup-2026-12-04.json",
            "precificador-backup.txt",
            "precificador-a b.json",
            "precificador-..json",
        ] {
            assert!(write_pricing_file(&dir, name, "{}").is_err(), "{name}");
        }
        assert!(write_pricing_file(&dir, "precificador-backup-x.json", "").is_err());
        assert!(!dir.exists() || fs::read_dir(&dir).unwrap().next().is_none());
    }

    fn pricing(marker: u32) -> String {
        format!(
            r#"{{"formato":"precificador-rapido-backup","versao":1,"dados":{{"marca":{marker},"clients":[]}},"rascunhosLocais":{{}}}}"#
        )
    }

    #[test]
    fn automatico_do_precificador_troca_so_o_arquivo_do_dia() {
        let dir = scratch("precificador-dia");
        let name = "precificador-backup-automatico-2026-12-14.json";
        let first = write_pricing_daily(&dir, name, &pricing(1), false).unwrap();
        let second = write_pricing_daily(&dir, name, &pricing(2), false).unwrap();
        assert_eq!(first, second, "um arquivo por dia");
        assert_eq!(fs::read_to_string(&second).unwrap(), pricing(2));
        assert_eq!(
            fs::read_dir(&dir).unwrap().count(),
            1,
            "sem temporário sobrando"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn automatico_do_precificador_nunca_substitui_copia_manual_nem_aceita_lixo() {
        let dir = scratch("precificador-dia-recusa");
        let name = "precificador-backup-automatico-2026-12-14.json";
        let manual = "precificador-backup-2026-12-14T10-00-00.json";
        let safety = "precificador-seguranca-2026-12-14T10-00-00.json";
        for file in [manual, safety] {
            write_pricing_file(&dir, file, &pricing(1)).unwrap();
            assert!(
                write_pricing_daily(&dir, file, &pricing(2), false).is_err(),
                "{file}"
            );
            assert_eq!(fs::read_to_string(dir.join(file)).unwrap(), pricing(1));
        }
        for bad_name in [
            "precificador-backup-automatico-2026-02-30.json",
            "precificador-backup-automatico-2026-12-14-2.json",
            "precificador-backup-automatico-../x.json",
        ] {
            assert!(
                write_pricing_daily(&dir, bad_name, &pricing(2), false).is_err(),
                "{bad_name}"
            );
        }
        write_pricing_daily(&dir, name, &pricing(1), false).unwrap();
        for bad in ["", "{", "{}", r#"{"formato":"outro"}"#] {
            assert!(write_pricing_daily(&dir, name, bad, false).is_err(), "{bad:?}");
        }
        assert_eq!(
            fs::read_to_string(dir.join(name)).unwrap(),
            pricing(1),
            "conteúdo inválido não substitui a cópia boa"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn arquivo_do_dia_e_guardado_a_parte_antes_de_ser_trocado() {
        let dir = scratch("precificador-guardar");
        let name = "precificador-backup-automatico-2026-12-14.json";
        let kept = "precificador-seguranca-automatico-2026-12-14.json";
        let kept_again = "precificador-seguranca-automatico-2026-12-14-2.json";
        let text = |file: &str| fs::read_to_string(dir.join(file)).unwrap();
        write_pricing_daily(&dir, name, &pricing(1), true).unwrap();
        assert!(!dir.join(kept).exists(), "sem arquivo no dia, nada a guardar");
        write_pricing_daily(&dir, name, &pricing(2), true).unwrap();
        assert_eq!((text(name), text(kept)), (pricing(2), pricing(1)));
        write_pricing_daily(&dir, name, &pricing(3), false).unwrap();
        write_pricing_daily(&dir, name, &pricing(4), true).unwrap();
        assert_eq!(text(kept), pricing(1), "a primeira cópia nunca é trocada");
        assert_eq!(text(kept_again), pricing(3));
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 3, "sem temporário sobrando");
        // A cópia à parte não concorre com o arquivo do dia na tela inicial.
        assert_eq!(read_latest_pricing(&dir).unwrap().unwrap().0, name);
        // Um arquivo do dia que nem abre também é guardado, byte a byte.
        fs::write(dir.join(name), [0xff, 0x00, 0x7b]).unwrap();
        write_pricing_daily(&dir, name, &pricing(5), true).unwrap();
        let third = dir.join("precificador-seguranca-automatico-2026-12-14-3.json");
        assert_eq!(fs::read(third).unwrap(), [0xff, 0x00, 0x7b]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn sem_a_copia_a_parte_o_arquivo_do_dia_nao_e_trocado() {
        let dir = scratch("precificador-guardar-falha");
        let name = "precificador-backup-automatico-2026-12-14.json";
        // Uma pasta no lugar do arquivo do dia não pode ser lida nem trocada.
        fs::create_dir_all(dir.join(name)).unwrap();
        let error = write_pricing_daily(&dir, name, &pricing(2), true).unwrap_err();
        assert!(error.contains("não foi trocado"), "{error}");
        assert!(dir.join(name).is_dir());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1, "sem reserva vazia sobrando");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn troca_recusada_nao_deixa_uma_copia_a_cada_tentativa() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = scratch("precificador-guardar-preso");
        let name = "precificador-backup-automatico-2026-12-14.json";
        write_pricing_daily(&dir, name, &pricing(1), false).unwrap();
        // Aberto em outro programa só para leitura: dá para copiar, não dá para trocar.
        let open = fs::OpenOptions::new().read(true).share_mode(1).open(dir.join(name)).unwrap();
        for _ in 0..3 {
            assert!(write_pricing_daily(&dir, name, &pricing(2), true).is_err());
        }
        drop(open);
        assert_eq!(fs::read_to_string(dir.join(name)).unwrap(), pricing(1));
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(&dir).unwrap();
    }

    fn pricing_at(dir: &Path, name: &str, content: &str, minutes_ago: u64) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join(name), content).unwrap();
        fs::OpenOptions::new()
            .write(true)
            .open(dir.join(name))
            .unwrap()
            .set_modified(
                std::time::SystemTime::now() - std::time::Duration::from_secs(minutes_ago * 60),
            )
            .unwrap();
    }

    #[test]
    fn ultimo_backup_do_precificador_e_o_mais_novo_que_abre() {
        let dir = scratch("precificador-ultimo");
        assert_eq!(read_latest_pricing(&dir).unwrap(), None, "pasta inexistente");
        pricing_at(&dir, "precificador-backup-automatico-2026-12-12.json", &pricing(1), 90);
        pricing_at(&dir, "precificador-backup-2026-12-13T10-00-00-2.json", &pricing(2), 60);
        // Mais novos que os dois acima, mas nenhum deles serve para restaurar.
        pricing_at(&dir, "precificador-backup-automatico-2026-12-14.json", "{pela metade", 30);
        pricing_at(&dir, "precificador-seguranca-2026-12-14T09-00-00.json", &pricing(3), 20);
        pricing_at(&dir, "precificador-historico-preservado.json", "qualquer coisa", 15);
        pricing_at(&dir, "precificador-backup-meu.json", &pricing(4), 10);
        pricing_at(&dir, "controle-vendas-ads-backup-2026-12-14.json", &pricing(5), 5);
        fs::create_dir_all(dir.join("precificador-backup-automatico-2026-12-15.json")).unwrap();
        let (name, modified, content) = read_latest_pricing(&dir).unwrap().unwrap();
        assert_eq!(name, "precificador-backup-2026-12-13T10-00-00-2.json");
        assert_eq!(content, pricing(2));
        assert!(modified > 0);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn ultimo_backup_do_precificador_ignora_arquivo_grande_demais() {
        let dir = scratch("precificador-grande");
        pricing_at(&dir, "precificador-backup-automatico-2026-12-12.json", &pricing(1), 90);
        let big = dir.join("precificador-backup-automatico-2026-12-13.json");
        fs::File::create(&big)
            .unwrap()
            .set_len(PRICING_MAX_BYTES as u64 + 1)
            .unwrap();
        assert_eq!(
            read_latest_pricing(&dir).unwrap().unwrap().0,
            "precificador-backup-automatico-2026-12-12.json"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn restos_de_backup_automatico_do_precificador_sao_limpos() {
        let dir = scratch("precificador-restos");
        fs::create_dir_all(&dir).unwrap();
        let old = dir.join(".precificador-backup-automatico-2026-12-13.json.1.0.tmp");
        let foreign = dir.join(".outro-programa.tmp");
        for path in [&old, &foreign] {
            fs::File::create(path)
                .unwrap()
                .set_modified(std::time::SystemTime::now() - std::time::Duration::from_secs(3600))
                .unwrap();
        }
        write_pricing_daily(
            &dir,
            "precificador-backup-automatico-2026-12-14.json",
            &pricing(1),
            false,
        )
        .unwrap();
        assert!(!old.exists() && foreign.exists());
        fs::remove_dir_all(&dir).unwrap();
    }
}
