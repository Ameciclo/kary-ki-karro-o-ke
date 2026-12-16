/** Which lyrics version is the active/rendered one. */
export type ActiveLyrics = 'original' | 'parody'

export interface Project {
	metadata: Metadata
	layers: BackgroundLayer[]
	audio: AudioEntry[]
	overlay: Overlay
	style: Style
	/** Original lyrics (primary). Kept as `lyrics` for KDL/backward compat. */
	lyrics: string
	/** Parody/alternate lyrics authored by the user. Shares line timing with original by default. */
	parodyLyrics: string
	/** Which lyrics version is used for preview/export and timing editing. */
	activeLyrics: ActiveLyrics
	timing: LineTiming[]
	textElements: TextElement[]
	/** Optional manual timing overrides for `[interlude]` markers, keyed by ordinal. */
	interludes: InterludeTiming[]
	/** Standalone musical count-ins, each expanded into timed numerals at compile. */
	countdowns: Countdown[]
	/** Global tempo for the timeline beat/measure grid. */
	tempo: Tempo
}

export interface Metadata {
	title: string
	artist: string
	creator: string
	/** Optional name/title of the parody version, used in parody mode. */
	parodyTitle?: string
	/** Author or performer of the parody, separate from the project creator. */
	parodyArtist?: string
	/** Optional source/reference (URL, notes) for provenance. */
	source?: string
}

/** Global song tempo driving the timeline beat/measure grid. */
export interface Tempo {
	/** Beats per minute. 0 = unset (no grid). */
	bpm: number
	/** Beats per measure (time-signature numerator). */
	beatsPerMeasure: number
	/** Absolute time in seconds of a downbeat (measure start). Set by tap tempo. */
	anchor: number
}

// ---------------------------------------------------------------------------
// Background layers (visual, composited bottom-to-top)
// ---------------------------------------------------------------------------

export type BackgroundLayer = ColorLayer | GradientLayer | VideoLayer | ImageLayer | AnimationLayer

/** How a layer's backdrop blur is masked: by the layer's own alpha, or the whole screen. */
export type BackdropBlurMode = 'alpha' | 'screen'

/** Procedural background animation themes. */
export type AnimationTheme =
	// Basic ambient painters
	| 'aurora'
	| 'waves'
	| 'particles'
	| 'starfield'
	| 'bubbles'
	// Composed templates (movements + elements + audio reactivity)
	| 'city-bike'
	| 'nature-bike'
	| 'turnstiles'
	| 'hearts'
	| 'cycling-abstract'

export interface ColorLayer {
	kind: 'color'
	color: string
	opacity: number
	backdropBlur: number
	/** Whether backdrop blur follows the layer's alpha mask or covers the whole screen. */
	backdropBlurMode: BackdropBlurMode
}

export interface GradientLayer {
	kind: 'gradient'
	color1: string
	color2: string
	/** Direction in degrees (0 = top-to-bottom, 90 = left-to-right). */
	direction: number
	/** Gradient stop position for color1 (0–1). */
	stop1: number
	/** Gradient stop position for color2 (0–1). */
	stop2: number
	opacity: number
	backdropBlur: number
	/** Whether backdrop blur follows the layer's alpha mask or covers the whole screen. */
	backdropBlurMode: BackdropBlurMode
}

export interface VideoLayer {
	kind: 'video'
	path: string
	name: string
	volume: number
	enabled: boolean
	opacity: number
	/** Start time offset in seconds. Negative = skip frames from start, 0 = play from beginning, positive = freeze first frame then play. */
	startTime: number
}

export interface ImageLayer {
	kind: 'image'
	path: string
	name: string
	enabled: boolean
	opacity: number
	/** Scale multiplier (1.0 = fill width). */
	scale: number
	/** Horizontal offset from center in pixels. */
	x: number
	/** Vertical offset from center in pixels. */
	y: number
	/** Rotation in degrees. */
	rotation: number
}

/** Procedurally animated background (deterministic: same seed, same frames). */
export interface AnimationLayer {
	kind: 'animation'
	enabled: boolean
	theme: AnimationTheme
	/** Palette color the theme mixes (exact use depends on the theme). */
	color1: string
	color2: string
	/** Speed multiplier; 1 = normal. */
	speed: number
	/** Deterministic seed — same seed always renders the same animation. */
	seed: number
	opacity: number
	/** How many moving elements the template draws (templates only). */
	count?: number
	/** Element size multiplier (templates only). */
	scale?: number
	/** Visual intensity 0..1: movement amplitude and audio reactivity gain (templates only). */
	intensity?: number
	/** Dark overlay 0..1 painted above this layer to keep lyrics legible. */
	dim?: number
	/** Project media path of a custom SVG that replaces the template's hero element. */
	svgRef?: string
}

// ---------------------------------------------------------------------------
// Audio tracks (non-visual)
// ---------------------------------------------------------------------------

export interface AudioEntry {
	kind: 'audio'
	path: string
	name: string
	volume: number
	enabled: boolean
}

export interface Overlay {
	lines: number
	batch: number
	predraw: number
	postdraw: number
}

export interface Style {
	fontFamily: string
	fontWeight: number
	fontStyle: 'normal' | 'italic' | 'oblique'
	textSize: number
	textColor: string
	darkTextColor: string
	outlineWidth: number
	outlineColor: string
	textAlign: 'left' | 'center' | 'right'
	verticalPosition: 'top' | 'middle' | 'bottom'
	lineSpacing: number
	letterSpacing: number
	/** Padding in pixels from the edge of the canvas. */
	padding: number
	/** Duration in seconds for fade-in/out of lyric lines. 0 = no fade. */
	fadeDuration: number

	// -- Ruby subline (word-aligned annotation above primary) ----------------

	/** Font family for ruby. Empty string = inherit from `fontFamily`. */
	rubyFontFamily: string
	/** Font weight for ruby. */
	rubyFontWeight: number
	rubyFontStyle: 'normal' | 'italic' | 'oblique'
	/** Ruby font size as a fraction of `textSize` (e.g. 0.5 = half). */
	rubySize: number
	rubyColor: string
	rubyDarkColor: string
	rubyOutlineColor: string
	rubyOutlineWidth: number
	rubyPosition: 'above'
	/** Px between primary baseline and ruby baseline. */
	rubyGap: number

	// -- Translation subline (untimed, below primary) ------------------------

	/** Font family for translation. Empty string = inherit from `fontFamily`. */
	trFontFamily: string
	/** Font weight for translation. */
	trFontWeight: number
	trFontStyle: 'normal' | 'italic' | 'oblique'
	/** Translation font size as a fraction of `textSize`. */
	trSize: number
	trColor: string
	trOutlineColor: string
	trOutlineWidth: number
	trPosition: 'below'
	/** Px between primary baseline and translation baseline. */
	trGap: number
}

/** A single word/syllable timing within a line. */
export interface WordTiming {
	/** Offset from the line's start time, in seconds. */
	offset: number
	/** Explicit duration in seconds, if not auto-ending. */
	duration?: number
}

/** Timing data for one lyrics line. */
export interface LineTiming {
	/** Zero-based index of the lyrics line. */
	lineIndex: number
	/** Absolute start time in seconds. */
	start: number
	/** Explicit duration in seconds, if not auto-ending. */
	duration?: number
	/** Per-word/syllable timings (offsets from line start). */
	wordTimings: WordTiming[]
}

/**
 * Optional manual timing override for an `[interlude]` marker. Identified by
 * `index` — the 0-based ordinal of the marker in document order. Absent
 * `start`/`end` fields fall back to the auto-derived gap window, so an entry
 * may pin one edge and leave the other automatic. Mirrors how `LineTiming`
 * keeps timing decoupled from the lyrics text.
 */
export interface InterludeTiming {
	/** 0-based ordinal of the interlude marker in document order. */
	index: number
	/** Manual window start in seconds. Undefined = auto (gap start). */
	start?: number
	/** Manual window end in seconds. Undefined = auto (gap end). */
	end?: number
}

// ---------------------------------------------------------------------------
// Text overlay elements (arbitrary positioned text with timing)
// ---------------------------------------------------------------------------

/** A positioned text overlay element with styling and timing. */
export interface TextElement {
	/** Unique identifier for this text element. */
	id: string
	/** The text content to display. */
	text: string
	/** Start time in seconds. */
	start: number
	/** Duration in seconds. */
	duration: number
	/** Fade-in duration in seconds. 0 = instant. */
	fadeIn: number
	/** Fade-out duration in seconds. 0 = instant. */
	fadeOut: number
	/** Horizontal position (0 = left edge, 1 = right edge). */
	x: number
	/** Vertical position (0 = top edge, 1 = bottom edge). */
	y: number
	/** Font family name. */
	fontFamily: string
	/** Font weight (100-900). */
	fontWeight: number
	/** Font style. */
	fontStyle: 'normal' | 'italic' | 'oblique'
	/** Font size in pixels (at 1920x1080 canvas resolution). */
	fontSize: number
	/** Text color (CSS color string). */
	color: string
	/** Outline stroke width in pixels. 0 = no outline. */
	outlineWidth: number
	/** Outline color (CSS color string). */
	outlineColor: string
	/** Overall opacity (0-1). */
	opacity: number
}

// ---------------------------------------------------------------------------
// Countdown (standalone musical count-in)
// ---------------------------------------------------------------------------

/**
 * A standalone count-in shown as a sequence of large numerals (`count`…1) on a
 * uniform beat grid. Independent of the interlude system — it may overlap the
 * incoming lyric line. Compiles into `count` timed `TEXT_DRAW` numerals.
 */
export interface Countdown {
	/** Unique identifier. */
	id: string
	/** Beat-grid phase: the time of one grid beat in seconds. Set by tap tempo. */
	anchor: number
	/** Tempo in beats per minute. 0 = no grid. Set by tap tempo. */
	bpm: number
	/**
	 * Window start in seconds. The countdown shows the grid beats that fall
	 * within `[start, end]`; dragging/resizing the window changes which beats
	 * (and how many) are included, without moving the grid.
	 */
	start: number
	/** Window end in seconds. */
	end: number
	/** Horizontal position (0 = left edge, 1 = right edge). */
	x: number
	/** Vertical position (0 = top edge, 1 = bottom edge). */
	y: number
	/** Font family name. */
	fontFamily: string
	/** Font weight (100-900). */
	fontWeight: number
	/** Font style. */
	fontStyle: 'normal' | 'italic' | 'oblique'
	/** Font size in pixels (at 1920x1080 canvas resolution). */
	fontSize: number
	/** Text color (CSS color string). */
	color: string
	/** Outline stroke width in pixels. 0 = no outline. */
	outlineWidth: number
	/** Outline color (CSS color string). */
	outlineColor: string
	/** Overall opacity (0-1). */
	opacity: number
	/** Fade-in duration in seconds, applied only to the first numeral. 0 = instant pop. */
	fadeIn: number
	/** Fade-out duration in seconds, applied only to the last numeral. 0 = instant cut. */
	fadeOut: number
}

// Re-export the compile function from the export pipeline
export { compile } from './export/compiler'
