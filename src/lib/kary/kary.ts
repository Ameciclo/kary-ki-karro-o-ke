export interface Project {
	metadata: Metadata
	layers: BackgroundLayer[]
	audio: AudioEntry[]
	overlay: Overlay
	style: Style
	lyrics: string
	timing: LineTiming[]
	textElements: TextElement[]
}

export interface Metadata {
	title: string
	artist: string
	creator: string
}

// ---------------------------------------------------------------------------
// Background layers (visual, composited bottom-to-top)
// ---------------------------------------------------------------------------

export type BackgroundLayer = ColorLayer | GradientLayer | VideoLayer | ImageLayer

export interface ColorLayer {
	kind: 'color'
	color: string
	opacity: number
	backdropBlur: number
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

// Re-export the compile function from the export pipeline
export { compile } from './export/compiler'
