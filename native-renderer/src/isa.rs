// ---------------------------------------------------------------------------
// ISA types — mirrors the TypeScript definitions in src/lib/kary/export/isa.ts
//
// All types derive Deserialize so the compiled program.json can be loaded
// directly.
// ---------------------------------------------------------------------------

use serde::Deserialize;

// ---------------------------------------------------------------------------
// Background layer definitions
// ---------------------------------------------------------------------------

/// How a layer's backdrop blur is masked: by the layer's own alpha, or the whole screen.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum BackdropBlurMode {
    #[default]
    Alpha,
    Screen,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "kind")]
pub enum BgLayerDef {
    #[serde(rename = "color")]
    Color {
        color: String,
        opacity: f64,
        #[serde(rename = "backdropBlur")]
        backdrop_blur: f64,
        #[serde(rename = "backdropBlurMode", default)]
        backdrop_blur_mode: BackdropBlurMode,
    },
    #[serde(rename = "gradient")]
    Gradient {
        color1: String,
        color2: String,
        direction: f64,
        stop1: f64,
        stop2: f64,
        opacity: f64,
        #[serde(rename = "backdropBlur")]
        backdrop_blur: f64,
        #[serde(rename = "backdropBlurMode", default)]
        backdrop_blur_mode: BackdropBlurMode,
    },
    #[serde(rename = "video")]
    Video {
        #[serde(rename = "mediaRef")]
        media_ref: String,
        volume: f64,
        opacity: f64,
        #[serde(rename = "startTime", default)]
        start_time: f64,
    },
    #[serde(rename = "image")]
    Image {
        #[serde(rename = "mediaRef")]
        media_ref: String,
        opacity: f64,
        scale: f64,
        x: f64,
        y: f64,
        rotation: f64,
    },
}

// ---------------------------------------------------------------------------
// Fill specification
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
pub struct WordFill {
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FillSpec {
    #[serde(rename = "startTime")]
    pub start_time: f64,
    #[serde(rename = "endTime")]
    pub end_time: f64,
    pub words: Option<Vec<WordFill>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SublineSpec {
    pub kind: String, // "ruby" | "tr"
    #[serde(rename = "langTag")]
    #[allow(dead_code)]
    pub lang_tag: Option<String>,
    pub text: String,
    pub tokens: Vec<String>,
}

/// Per-boundary whitespace handling in `[whitespace discard]` mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum GapKind {
    Auto,
    Tight,
    Space,
}

// ---------------------------------------------------------------------------
// Style (embedded in SETUP instruction)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
#[allow(dead_code)]
pub struct Style {
    #[serde(rename = "fontFamily")]
    pub font_family: String,
    #[serde(rename = "fontWeight")]
    pub font_weight: f64,
    #[serde(rename = "fontStyle")]
    pub font_style: String,
    #[serde(rename = "textSize")]
    pub text_size: f64,
    #[serde(rename = "textColor")]
    pub text_color: String,
    #[serde(rename = "darkTextColor")]
    pub dark_text_color: String,
    #[serde(rename = "outlineWidth")]
    pub outline_width: f64,
    #[serde(rename = "outlineColor")]
    pub outline_color: String,
    #[serde(rename = "textAlign")]
    pub text_align: TextAlign,
    #[serde(rename = "verticalPosition")]
    pub vertical_position: VerticalPosition,
    #[serde(rename = "lineSpacing")]
    pub line_spacing: f64,
    #[serde(rename = "letterSpacing")]
    pub letter_spacing: f64,
    pub padding: f64,
    #[serde(rename = "fadeDuration")]
    pub fade_duration: f64,
    #[serde(rename = "rubyFontFamily")]
    pub ruby_font_family: String,
    #[serde(rename = "rubyFontWeight")]
    pub ruby_font_weight: f64,
    #[serde(rename = "rubyFontStyle")]
    pub ruby_font_style: String,
    #[serde(rename = "rubySize")]
    pub ruby_size: f64,
    #[serde(rename = "rubyColor")]
    pub ruby_color: String,
    #[serde(rename = "rubyDarkColor")]
    pub ruby_dark_color: String,
    #[serde(rename = "rubyOutlineColor")]
    pub ruby_outline_color: String,
    #[serde(rename = "rubyOutlineWidth")]
    pub ruby_outline_width: f64,
    #[serde(rename = "rubyPosition")]
    pub ruby_position: String,
    #[serde(rename = "rubyGap")]
    pub ruby_gap: f64,
    #[serde(rename = "trFontFamily")]
    pub tr_font_family: String,
    #[serde(rename = "trFontWeight")]
    pub tr_font_weight: f64,
    #[serde(rename = "trFontStyle")]
    pub tr_font_style: String,
    #[serde(rename = "trSize")]
    pub tr_size: f64,
    #[serde(rename = "trColor")]
    pub tr_color: String,
    #[serde(rename = "trOutlineColor")]
    pub tr_outline_color: String,
    #[serde(rename = "trOutlineWidth")]
    pub tr_outline_width: f64,
    #[serde(rename = "trPosition")]
    pub tr_position: String,
    #[serde(rename = "trGap")]
    pub tr_gap: f64,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
pub enum TextAlign {
    #[serde(rename = "left")]
    Left,
    #[serde(rename = "center")]
    Center,
    #[serde(rename = "right")]
    Right,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
pub enum VerticalPosition {
    #[serde(rename = "top")]
    Top,
    #[serde(rename = "middle")]
    Middle,
    #[serde(rename = "bottom")]
    Bottom,
}

// ---------------------------------------------------------------------------
// Instructions (discriminated union on `op`)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op")]
#[allow(dead_code)]
pub enum SetupInstr {
    SETUP {
        width: u32,
        height: u32,
        fps: u32,
        duration: f64,
        style: Box<Style>,
        #[serde(rename = "slotCount")]
        slot_count: u32,
    },
    BG_LAYER {
        layer: BgLayerDef,
    },
    AUDIO {
        #[serde(rename = "mediaRef")]
        media_ref: String,
        volume: f64,
    },
    FONT {
        family: String,
        weight: f64,
        #[serde(rename = "mediaRef")]
        media_ref: Option<String>,
    },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op")]
pub enum TimedInstr {
    DRAW {
        time: f64,
        slot: u32,
        text: String,
        #[serde(rename = "textColor")]
        text_color: String,
        #[serde(rename = "darkTextColor")]
        dark_text_color: String,
        fill: Option<FillSpec>,
        #[serde(rename = "wsDiscard")]
        ws_discard: bool,
        #[serde(default)]
        gaps: Vec<GapKind>,
        sublines: Vec<SublineSpec>,
        y: f64,
        height: f64,
    },
    UNDRAW {
        time: f64,
        slot: u32,
    },
    SEGMENT_START {
        time: f64,
        #[serde(rename = "effectiveSlots")]
        effective_slots: u32,
    },
    SEGMENT_CLEAR {
        time: f64,
    },
    END {
        time: f64,
    },
    TEXT_DRAW {
        time: f64,
        id: String,
        text: String,
        x: f64,
        y: f64,
        #[serde(rename = "fontFamily")]
        font_family: String,
        #[serde(rename = "fontWeight")]
        font_weight: f64,
        #[serde(rename = "fontSize")]
        font_size: f64,
        #[serde(rename = "fontStyle")]
        font_style: String,
        color: String,
        #[serde(rename = "outlineWidth")]
        outline_width: f64,
        #[serde(rename = "outlineColor")]
        outline_color: String,
        opacity: f64,
        #[serde(rename = "fadeIn")]
        fade_in: f64,
        #[serde(rename = "fadeOut")]
        fade_out: f64,
        duration: f64,
    },
    TEXT_UNDRAW {
        time: f64,
        id: String,
    },
    WIDGET_DRAW {
        time: f64,
        #[serde(rename = "endTime")]
        end_time: f64,
        id: String,
        kind: String,
        count: u32,
        #[serde(default)]
        fill: Option<String>,
        #[serde(default)]
        size: Option<f64>,
    },
    WIDGET_UNDRAW {
        time: f64,
        id: String,
    },
}

impl TimedInstr {
    pub fn time(&self) -> f64 {
        match self {
            TimedInstr::DRAW { time, .. } => *time,
            TimedInstr::UNDRAW { time, .. } => *time,
            TimedInstr::SEGMENT_START { time, .. } => *time,
            TimedInstr::SEGMENT_CLEAR { time, .. } => *time,
            TimedInstr::END { time, .. } => *time,
            TimedInstr::TEXT_DRAW { time, .. } => *time,
            TimedInstr::TEXT_UNDRAW { time, .. } => *time,
            TimedInstr::WIDGET_DRAW { time, .. } => *time,
            TimedInstr::WIDGET_UNDRAW { time, .. } => *time,
        }
    }
}

// ---------------------------------------------------------------------------
// Renderer state types
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct TextElementState {
    #[allow(dead_code)]
    pub id: String,
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub font_family: String,
    pub font_weight: f64,
    pub font_size: f64,
    pub font_style: String,
    pub color: String,
    pub outline_width: f64,
    pub outline_color: String,
    pub opacity: f64,
    pub fade_in: f64,
    pub fade_out: f64,
    pub draw_time: f64,
    pub duration: f64,
    pub clear_time: f64, // -1.0 if still active
}

#[derive(Debug, Clone)]
pub struct WidgetState {
    #[allow(dead_code)]
    pub id: String,
    pub kind: String,
    pub count: u32,
    pub fill: Option<String>,
    pub size: Option<f64>,
    pub draw_time: f64,
    pub end_time: f64,
}

#[derive(Debug, Clone)]
pub struct SlotState {
    pub text: String,
    pub text_color: String,
    pub dark_text_color: String,
    pub draw_time: f64,
    pub clear_time: f64, // -1.0 if still active
    pub fill: Option<FillSpec>,
    pub ws_discard: bool,
    pub gaps: Vec<GapKind>,
    pub sublines: Vec<SublineSpec>,
    pub y: f64,
    #[allow(dead_code)]
    pub height: f64,
}

// ---------------------------------------------------------------------------
// Program
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
pub struct Program {
    pub setup: Vec<SetupInstr>,
    pub events: Vec<TimedInstr>,
}
