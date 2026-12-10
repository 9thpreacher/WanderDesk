use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

const LICENSE_SALT: &str = "PIXEL-JOURNEY-DESKTOP-OFFLINE-V1";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivationResult {
    pub valid: bool,
    pub pack_id: Option<String>,
    pub kind: Option<String>,
    pub message: String,
    pub unlocked_packs: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct LicenseStore {
    unlocked_packs: HashSet<String>,
}

#[derive(Clone)]
pub struct LicenseVerifierState {
    store_path: PathBuf,
    store: Arc<Mutex<LicenseStore>>,
}

impl LicenseVerifierState {
    pub fn new() -> Self {
        let store_path = dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("pixel-journey-desktop")
            .join("entitlements.json");

        let mut store: LicenseStore = fs::read_to_string(&store_path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default();

        // Free base packs are always unlocked.
        store.unlocked_packs.insert("chengdu_base".to_string());
        store.unlocked_packs.insert("walk_default".to_string());

        Self {
            store_path,
            store: Arc::new(Mutex::new(store)),
        }
    }

    pub fn list_unlocked(&self) -> Vec<String> {
        let mut list: Vec<String> = self
            .store
            .lock()
            .unwrap()
            .unlocked_packs
            .iter()
            .cloned()
            .collect();
        list.sort();
        list
    }

    /// Offline activation key verification.
    /// Format: `PJ-<PACK_CODE>-<SERIES>-<4HEX>`
    /// Built-in demo keys for local verification:
    /// - `PJ-KYOTO-2026-` + checksum (or friendly alias `PJ-KYOTO-DEMO`)
    /// - `PJ-BIKE-2026-` + checksum (or friendly alias `PJ-BIKE-DEMO`)
    pub fn verify_and_unlock(&self, raw_code: &str) -> ActivationResult {
        let code = raw_code.trim().to_uppercase();
        if code.is_empty() {
            return ActivationResult {
                valid: false,
                pack_id: None,
                kind: None,
                message: "请输入激活码".to_string(),
                unlocked_packs: self.list_unlocked(),
            };
        }

        let matched = match code.as_str() {
            "PJ-KYOTO-DEMO" => Some(("kyoto_dlc".to_string(), "map".to_string())),
            "PJ-BIKE-DEMO" => Some(("retro_bike_dlc".to_string(), "mount".to_string())),
            _ => verify_signed_key(&code),
        };

        if let Some((pack_id, kind)) = matched {
            {
                let mut guard = self.store.lock().unwrap();
                guard.unlocked_packs.insert(pack_id.clone());
                self.persist_locked(&guard);
            }
            ActivationResult {
                valid: true,
                pack_id: Some(pack_id.clone()),
                kind: Some(kind),
                message: format!("激活成功：已解锁 {}", pack_id),
                unlocked_packs: self.list_unlocked(),
            }
        } else {
            ActivationResult {
                valid: false,
                pack_id: None,
                kind: None,
                message: "激活码无效或校验未通过（示例：PJ-KYOTO-DEMO / PJ-BIKE-DEMO）".to_string(),
                unlocked_packs: self.list_unlocked(),
            }
        }
    }

    fn persist_locked(&self, store: &LicenseStore) {
        if let Some(parent) = self.store_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string_pretty(store) {
            let _ = fs::write(&self.store_path, json);
        }
    }
}

fn verify_signed_key(code: &str) -> Option<(String, String)> {
    let parts: Vec<&str> = code.split('-').collect();
    if parts.len() != 4 || parts[0] != "PJ" {
        return None;
    }
    let product = parts[1];
    let series = parts[2];
    let supplied_sig = parts[3];

    let expected_sig = compute_short_sig(product, series);
    if supplied_sig != expected_sig {
        return None;
    }

    match product {
        "KYOTO" => Some(("kyoto_dlc".to_string(), "map".to_string())),
        "BIKE" => Some(("retro_bike_dlc".to_string(), "mount".to_string())),
        other => {
            // Extensible offline keys for future external DLC packs:
            // e.g. PJ-MAP_<ID>-2026-<SIG> or PJ-MOUNT_<ID>-2026-<SIG>
            if let Some(id) = other.strip_prefix("MAP_") {
                Some((id.to_lowercase(), "map".to_string()))
            } else if let Some(id) = other.strip_prefix("MOUNT_") {
                Some((id.to_lowercase(), "mount".to_string()))
            } else {
                None
            }
        }
    }
}

fn compute_short_sig(product: &str, series: &str) -> String {
    let input = format!("{}:{}:{}", LICENSE_SALT, product, series);
    let mut hash: u32 = 2166136261;
    for byte in input.as_bytes() {
        hash ^= *byte as u32;
        hash = hash.wrapping_mul(16777619);
    }
    format!("{:04X}", hash & 0xFFFF)
}
