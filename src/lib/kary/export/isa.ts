// ---------------------------------------------------------------------------
// Export ISA — the instruction set for the compiled timeline.
//
// The compiler transforms a Project into a Program: an ordered list of typed
// instructions that the renderer evaluates frame-by-frame. This keeps the
// complex slot-batching / timing logic precomputed, while the renderer only
// needs to handle drawing, fading, and partial-fill interpolation.
//
// Design notes:
//   - All times are absolute seconds.
//   - Fades and fill progress are NOT in the instruction stream — the renderer
//     computes them per-frame from drawTime/clearTime (from DRAW/UNDRAW) and
//     fillSpec (startTime/endTime). This keeps the program compact.
//   - The render program is JSON-serializable with no browser-specific types, so a future
//     native renderer could consume the same program.
// ---------------------------------------------------------------------------

import type { AnimationTheme, BackdropBlurMode, Style } from '../kary'
import type { GapKind } from '../lyrics/ast'

// ---------------------------------------------------------------------------
// Background layer definitions (used in BG_LAYER instructions)
// ---------------------------------------------------------------------------

export interface BgColorDef {
	kind: 'color'
	color: string
	opacity: number
	backdropBlur: number
	backdropBlurMode: BackdropBlurMode
}

export interface BgGradientDef {
	kind: 'gradient'
	color1: string
	color2: string
	direction: number
	stop1: number
	stop2: number
	opacity: number
	backdropBlur: number
	backdropBlurMode: BackdropBlurMode
}

export interface BgVideoDef {
	kind: 'video'
	/** Reference to media file (path within project). */
	mediaRef: string
	volume: number
	opacity: number
	/** Start time offset in seconds. Negative = skip frames, 0 = normal, positive = freeze first frame. */
	startTime: number
}

export interface BgImageDef {
	kind: 'image'
	/** Reference to media file (path within project). */
	mediaRef: string
	opacity: number
	scale: number
	x: number
	y: number
	rotation: number
}

/**
 * Deterministic audio features, precomputed once from the decoded audio and
 * attached to animation layer defs by the host (preview and export). Sampled
 * by absolute time, so preview and export see identical values.
 */
export interface AudioFeaturesData {
	/** Seconds between feature samples. */
	hop: number
	/** Normalized overall loudness per hop (0..1). */
	intensity: number[]
	/** Normalized low-frequency energy per hop (0..1). */
	bass: number[]
	/** Normalized high-frequency energy per hop (0..1). */
	treble: number[]
}

export interface BgAnimationDef {
	kind: 'animation'
	theme: AnimationTheme
	color1: string
	color2: string
	speed: number
	seed: number
	opacity: number
	/** How many moving elements the template draws. */
	count: number
	/** Element size multiplier. */
	scale: number
	/** Visual intensity 0..1: movement amplitude and reactivity gain. */
	intensity: number
	/** Dark overlay 0..1 painted above this layer for lyric legibility. */
	dim: number
	/** Custom hero-element SVG (project media path), when provided. */
	mediaRef?: string
	/** Project tempo baked in for beat-synced motion. 0 = no beat sync. */
	bpm: number
	/** Beat-grid anchor in seconds. */
	anchor: number
	/** Line start times (seconds) for line-transition pulses. */
	lineStarts: number[]
	/** Audio features, attached by the host after compile (optional). */
	features?: AudioFeaturesData
}

export type BgLayerDef = BgColorDef | BgGradientDef | BgVideoDef | BgImageDef | BgAnimationDef

// ---------------------------------------------------------------------------
// Fill specification (partial-fill timing for a drawn line)
// ---------------------------------------------------------------------------

/** Word-level fill timing (absolute seconds). */
export interface WordFill {
	start: number
	end: number
}

/**
 * Describes how a line's text is progressively filled (bright ← dark).
 * If `words` is present, each word has its own start/end; otherwise
 * linear progress across the entire line from startTime→endTime.
 */
export interface FillSpec {
	startTime: number
	endTime: number
	/** Per-word timings. If absent, line-level linear fill. */
	words?: WordFill[]
}

// ---------------------------------------------------------------------------
// Instructions (discriminated union on `op`)
// ---------------------------------------------------------------------------

/** Canvas setup, style, overlay config, and timing constants. */
export interface SetupInstruction {
	op: 'SETUP'
	width: number
	height: number
	fps: number
	/** Total duration of the export in seconds. */
	duration: number
	style: Style
	/** Number of slots the renderer should allocate. */
	slotCount: number
}

/** Declare a background layer (composited bottom-to-top in emission order). */
export interface BgLayerInstruction {
	op: 'BG_LAYER'
	layer: BgLayerDef
}

/** Declare an audio track to mix into the final output. */
export interface AudioInstruction {
	op: 'AUDIO'
	/** Reference to media file (path within project). */
	mediaRef: string
	volume: number
}

/** Declare a font required for rendering. */
export interface FontInstruction {
	op: 'FONT'
	family: string
	weight: number
	/** Key into the media map for the font data (or null if system font). */
	mediaRef: string | null
}

/** A single subline attached to a primary lyric line. */
export interface SublineSpec {
	kind: 'ruby' | 'tr'
	/** Optional BCP 47 short code from `[tr en]`. */
	langTag?: string
	/** Escape-resolved body text. */
	text: string
	/** Whitespace-split tokens (meaningful for ruby; `_` = empty slot). */
	tokens: string[]
}

/** Place text in a slot at a given time. */
export interface DrawInstruction {
	op: 'DRAW'
	/** Absolute time in seconds when this line is drawn. */
	time: number
	/** Slot index (0-based). */
	slot: number
	/** The lyric text to display. */
	text: string
	/** Fill color for completed/active text. */
	textColor: string
	/** Fill color for upcoming text. */
	darkTextColor: string
	/** Partial-fill timing. Null if untimed (static text). */
	fill: FillSpec | null
	/** Whether `[whitespace discard]` was active at this line. */
	wsDiscard: boolean
	/** Per-boundary gap kind for discard mode (length `tokens - 1`). */
	gaps: GapKind[]
	/** Attached sublines (ruby/translation). At most one ruby + one tr. */
	sublines: SublineSpec[]
	/** Precomputed y-position (px) for this slot occupancy. */
	y: number
	/** Precomputed reserved height (px) for this slot occupancy. */
	height: number
}

/** Mark a slot for fade-out starting at the given time. */
export interface UndrawInstruction {
	op: 'UNDRAW'
	/** Absolute time in seconds when fade-out begins. */
	time: number
	/** Slot index (0-based). */
	slot: number
}

/** Announce a new segment and its effective slot count for layout. */
export interface SegmentStartInstruction {
	op: 'SEGMENT_START'
	/** Absolute time in seconds (same as the first DRAW in this segment). */
	time: number
	/** Effective number of slots for vertical layout (min(lines, overlay.lines)). */
	effectiveSlots: number
}

/** Clear all slots (at a segment/break boundary). */
export interface SegmentClearInstruction {
	op: 'SEGMENT_CLEAR'
	/** Absolute time in seconds. */
	time: number
}

/** Marks the end of the program. */
export interface EndInstruction {
	op: 'END'
	/** Final timestamp in seconds. */
	time: number
}

/** Draw an arbitrary text element at a given time and position. */
export interface TextElementDrawInstruction {
	op: 'TEXT_DRAW'
	/** Absolute time in seconds when this text element appears. */
	time: number
	/** Unique ID of the text element. */
	id: string
	/** The text content. */
	text: string
	/** Normalized x position (0-1). */
	x: number
	/** Normalized y position (0-1). */
	y: number
	/** Font family. */
	fontFamily: string
	/** Font weight. */
	fontWeight: number
	/** Font style. */
	fontStyle: 'normal' | 'italic' | 'oblique'
	/** Font size in pixels. */
	fontSize: number
	/** Text color (CSS). */
	color: string
	/** Outline width in pixels. */
	outlineWidth: number
	/** Outline color (CSS). */
	outlineColor: string
	/** Element opacity. */
	opacity: number
	/** Fade-in duration in seconds. */
	fadeIn: number
	/** Fade-out duration in seconds. */
	fadeOut: number
	/** Total duration in seconds. */
	duration: number
}

/** Remove an arbitrary text element at a given time (element ends). */
export interface TextElementUndrawInstruction {
	op: 'TEXT_UNDRAW'
	/** Absolute time in seconds when the element ends. */
	time: number
	/** Unique ID of the text element. */
	id: string
}

// ---------------------------------------------------------------------------
// Interlude widget instructions
// ---------------------------------------------------------------------------

/** Indicator style for an interlude widget. */
export type WidgetKind = 'dots' | 'progress'

/** Fill mode for the `dots` widget. */
export type WidgetFill = 'fade' | 'wipe'

/**
 * Draw an interlude widget (centered indicator shown during an instrumental
 * gap). Like DRAW/TEXT_DRAW, fade and fill progress are NOT baked in — the
 * renderer computes them per-frame: opacity fades in/out from the window edges
 * over `style.fadeDuration`, and fill progress is `(t - time)/(endTime - time)`.
 * Position follows the lyric anchor (`style.textAlign` + `verticalPosition`).
 */
export interface WidgetDrawInstruction {
	op: 'WIDGET_DRAW'
	/** Absolute time in seconds when the widget appears (fade-in starts). */
	time: number
	/** Absolute time in seconds when the widget ends (fade-out completes). */
	endTime: number
	/** Stable id (e.g. `interlude-0`). */
	id: string
	/** Indicator style. */
	kind: WidgetKind
	/** Number of dots (for `kind === 'dots'`). */
	count: number
	/** Fill mode (for `kind === 'dots'`). */
	fill?: WidgetFill
	/** Bar width as a fraction of usable width (for `kind === 'progress'`). */
	size?: number
}

/** Remove an interlude widget at the given time (window ends). */
export interface WidgetUndrawInstruction {
	op: 'WIDGET_UNDRAW'
	/** Absolute time in seconds when the widget ends. */
	time: number
	/** Stable id matching the WIDGET_DRAW. */
	id: string
}

// ---------------------------------------------------------------------------
// Union type + Program
// ---------------------------------------------------------------------------

/** A setup instruction (no timestamp, processed before the frame loop). */
export type SetupInstr = SetupInstruction | BgLayerInstruction | AudioInstruction | FontInstruction

/** A timed instruction (has a `time` field, processed during frame loop). */
export type TimedInstr =
	| DrawInstruction
	| UndrawInstruction
	| SegmentStartInstruction
	| SegmentClearInstruction
	| EndInstruction
	| TextElementDrawInstruction
	| TextElementUndrawInstruction
	| WidgetDrawInstruction
	| WidgetUndrawInstruction

/** Any instruction. */
export type Instruction = SetupInstr | TimedInstr

/** The compiled program: setup phase + sorted timed events. */
export interface Program {
	/** Instructions processed once before rendering begins. */
	setup: SetupInstr[]
	/** Instructions sorted ascending by `time`, processed during frame loop. */
	events: TimedInstr[]
}

// ---------------------------------------------------------------------------
// Renderer slot state (used by the renderer, defined here for shared access)
// ---------------------------------------------------------------------------

/** Runtime state of a single text slot in the renderer. */
export interface SlotState {
	text: string
	textColor: string
	darkTextColor: string
	/** Time when this line was drawn (for fade-in). */
	drawTime: number
	/** Time when fade-out started. -1 if still active. */
	clearTime: number
	/** Partial-fill spec, or null if untimed/static. */
	fill: FillSpec | null
	/** Whether `[whitespace discard]` was active at this line. */
	wsDiscard: boolean
	/** Per-boundary gap kind for discard mode (length `tokens - 1`). */
	gaps: GapKind[]
	/** Attached sublines (ruby/translation). */
	sublines: SublineSpec[]
	/** Precomputed y-position (px). */
	y: number
	/** Precomputed reserved height (px). */
	height: number
}

/** Runtime state of an active text element in the renderer. */
export interface TextElementState {
	id: string
	text: string
	x: number
	y: number
	fontFamily: string
	fontWeight: number
	fontStyle: 'normal' | 'italic' | 'oblique'
	fontSize: number
	color: string
	outlineWidth: number
	outlineColor: string
	opacity: number
	fadeIn: number
	fadeOut: number
	drawTime: number
	duration: number
	/** Time when the element ends. -1 if still active. */
	clearTime: number
}

/** Runtime state of an active interlude widget in the renderer. */
export interface WidgetState {
	id: string
	kind: WidgetKind
	count: number
	/** Fill mode (for `kind === 'dots'`). */
	fill?: WidgetFill
	/** Bar width as a fraction of usable width (for `kind === 'progress'`). */
	size?: number
	/** Window start (fade-in start / fill progress 0). */
	drawTime: number
	/** Window end (fade-out complete / fill progress 1). */
	endTime: number
}
