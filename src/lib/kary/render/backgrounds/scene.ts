// ---------------------------------------------------------------------------
// Scene frame — everything a template painter receives per frame.
// ---------------------------------------------------------------------------

import type { AnimationTheme } from '../../kary'
import type { Ctx2D } from '../renderer'

export interface SceneFrame {
	ctx: Ctx2D
	width: number
	height: number
	/** Absolute media time in seconds — the single source of motion. */
	time: number
	seed: number
	/** Layer speed multiplier (1 = normal). */
	speed: number
	color1: string
	color2: string
	/** Number of moving elements. */
	count: number
	/** Element size multiplier. */
	scale: number
	/** Visual intensity 0..1: movement amplitude and reactivity gain. */
	intensity: number

	// -- Audio/lyrics reactivity, all deterministic functions of `time` -------
	/** Overall loudness 0..1 (0 when no audio features). */
	level: number
	/** Low-frequency energy 0..1. */
	bass: number
	/** High-frequency energy 0..1. */
	treble: number
	/** Position within the current beat 0..1 (0 when no tempo). */
	beat: number
	/** Decaying 0..1 pulse after each lyric line transition. */
	linePulse: number

	/** Custom hero SVG (rasterized by the host), when provided. */
	svg: CanvasImageSource | null
}

export type ScenePainter = (frame: SceneFrame) => void

export interface BackgroundTemplate {
	id: AnimationTheme
	label: string
	painter: ScenePainter
}

export function frameScale(frame: SceneFrame): number {
	// Design resolution is 1920x1080; scale drawing units to the actual canvas.
	return frame.width / 1920
}
