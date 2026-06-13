use cosmic_text::{Fallback, PlatformFallback};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::sync::OnceLock;
use unicode_script::Script;

fn get_interned_strings() -> &'static Mutex<HashSet<&'static str>> {
    static INTERNED_STRINGS: OnceLock<Mutex<HashSet<&'static str>>> = OnceLock::new();
    INTERNED_STRINGS.get_or_init(|| Mutex::new(HashSet::new()))
}

pub fn intern_string(s: &str) -> &'static str {
    let mut set = get_interned_strings().lock().unwrap();
    if let Some(&interned) = set.get(s) {
        return interned;
    }
    let leaked: &'static str = Box::leak(s.to_string().into_boxed_str());
    set.insert(leaked);
    leaked
}

/// Fallback strategy used by the renderer.
///
/// `user_fonts` is the union of all font families referenced by the program
/// (style + ruby + tr + per-element). They are returned from both
/// `common_fallback` and `script_fallback` so that user-provided CJK fonts win
/// over system defaults — cosmic-text otherwise consults its platform
/// `script_fallback` (which on Linux/Windows points at system CJK fonts)
/// before `common_fallback`, hiding the user choice.
///
/// `Fallbacks` inside `FontSystem` snapshots `common_fallback()` once at
/// construction and caches `script_fallback(script)` on first use — so the
/// previous per-call AtomicPtr swap was a no-op. Set the full list up-front
/// instead.
pub struct DynamicFallback {
    user_fonts: Vec<&'static str>,
    combined_common: Vec<&'static str>,
    default: PlatformFallback,
    script_cache: Mutex<HashMap<Script, &'static [&'static str]>>,
}

impl DynamicFallback {
    pub fn new(user_fonts: Vec<&'static str>) -> Self {
        let default = PlatformFallback;
        let mut combined_common: Vec<&'static str> = user_fonts.clone();
        for &c in default.common_fallback() {
            if !combined_common.contains(&c) {
                combined_common.push(c);
            }
        }
        Self {
            user_fonts,
            combined_common,
            default,
            script_cache: Mutex::new(HashMap::new()),
        }
    }
}

impl Fallback for DynamicFallback {
    fn common_fallback(&self) -> &[&'static str] {
        &self.combined_common
    }

    fn forbidden_fallback(&self) -> &[&'static str] {
        self.default.forbidden_fallback()
    }

    fn script_fallback(&self, script: Script, locale: &str) -> &[&'static str] {
        let mut cache = self.script_cache.lock().unwrap();
        if let Some(slice) = cache.get(&script) {
            return slice;
        }
        let platform = self.default.script_fallback(script, locale);
        let mut combined: Vec<&'static str> = self.user_fonts.clone();
        for &c in platform {
            if !combined.contains(&c) {
                combined.push(c);
            }
        }
        let leaked: &'static [&'static str] = Box::leak(combined.into_boxed_slice());
        cache.insert(script, leaked);
        leaked
    }
}
