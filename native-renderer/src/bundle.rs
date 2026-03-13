// ---------------------------------------------------------------------------
// Bundle reader — loads a .kary-export zip archive containing program.json
// and media files.
// ---------------------------------------------------------------------------

use std::collections::HashMap;
use std::io::Read;
use std::path::Path;

use anyhow::{Context, Result};
use zip::ZipArchive;

use crate::isa::Program;

pub struct Bundle {
    pub program: Program,
    /// Media files keyed by their ref path (e.g. "uuid.mp3").
    pub media: HashMap<String, Vec<u8>>,
}

pub fn load_bundle(path: &Path) -> Result<Bundle> {
    let file =
        std::fs::File::open(path).with_context(|| format!("Failed to open {}", path.display()))?;
    let mut archive = ZipArchive::new(file).context("Failed to read zip archive")?;

    // Read program.json
    let program: Program = {
        let mut entry = archive
            .by_name("program.json")
            .context("Bundle missing program.json")?;
        let mut json = String::new();
        entry
            .read_to_string(&mut json)
            .context("Failed to read program.json")?;
        serde_json::from_str(&json).context("Failed to parse program.json")?
    };

    // Read media files
    let mut media = HashMap::new();
    let media_names: Vec<String> = (0..archive.len())
        .filter_map(|i| {
            let entry = archive.by_index(i).ok()?;
            let name = entry.name().to_string();
            if name.starts_with("media/") && name.len() > 6 {
                Some(name)
            } else {
                None
            }
        })
        .collect();

    for name in media_names {
        let mut entry = archive
            .by_name(&name)
            .with_context(|| format!("Failed to read {name}"))?;
        let mut data = Vec::new();
        entry
            .read_to_end(&mut data)
            .with_context(|| format!("Failed to read {name}"))?;
        // Strip "media/" prefix to get the ref key
        let ref_key = name.strip_prefix("media/").unwrap().to_string();
        media.insert(ref_key, data);
    }

    Ok(Bundle { program, media })
}
