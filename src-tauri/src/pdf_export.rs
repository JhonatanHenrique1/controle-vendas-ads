use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::Path;

pub fn write_batch(folder: &Path, files: Vec<(String, Vec<u8>)>) -> Vec<Result<String, String>> {
    files.into_iter().map(|(name, bytes)| write_pdf(folder, &name, &bytes)).collect()
}

fn write_pdf(folder: &Path, name: &str, bytes: &[u8]) -> Result<String, String> {
    let Some(stem) = name.strip_suffix(".pdf") else {
        return Err("Nome de PDF inválido.".into());
    };
    if name.len() > 150 || !stem.starts_with("relatorio-")
        || !stem.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
        || !bytes.starts_with(b"%PDF-") || bytes.len() > 4 * 1024 * 1024
    {
        return Err("Nome ou conteúdo de PDF inválido.".into());
    }
    for index in 1..=999 {
        let candidate = if index == 1 { name.to_owned() } else { format!("{stem}-{index}.pdf") };
        let path = folder.join(&candidate);
        // create_new garante que nenhuma exportação existente seja sobrescrita, mesmo com concorrência.
        let mut file = match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(file) => file,
            Err(err) if err.kind() == ErrorKind::AlreadyExists => continue,
            Err(_) => return Err("Não foi possível criar o PDF na pasta escolhida.".into()),
        };
        let result = file.write_all(bytes).and_then(|()| file.sync_all());
        drop(file);
        if result.is_err() {
            let _ = fs::remove_file(path);
            return Err("Não foi possível concluir a gravação do PDF.".into());
        }
        return Ok(candidate);
    }
    Err("Há muitas cópias deste PDF na pasta escolhida.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mantem_pdf_existente_e_relata_falhas_individuais() {
        let folder = std::env::temp_dir().join(format!("cva-pdf-{}", std::process::id()));
        fs::create_dir(&folder).unwrap();
        let name = "relatorio-loja-geral-2026-12.pdf";
        fs::write(folder.join(name), b"%PDF-original").unwrap();
        let results = write_batch(&folder, vec![
            ("../relatorio-invalido.pdf".into(), b"%PDF-invalido".to_vec()),
            (name.into(), b"%PDF-novo".to_vec()),
            (name.into(), b"nao e pdf".to_vec()),
        ]);
        assert!(results[0].is_err());
        assert_eq!(results[1].as_deref(), Ok("relatorio-loja-geral-2026-12-2.pdf"));
        assert!(results[2].is_err());
        assert_eq!(fs::read(folder.join(name)).unwrap(), b"%PDF-original");
        assert_eq!(fs::read(folder.join(results[1].as_ref().unwrap())).unwrap(), b"%PDF-novo");
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 2);
        fs::remove_dir_all(folder).unwrap();
    }
}
