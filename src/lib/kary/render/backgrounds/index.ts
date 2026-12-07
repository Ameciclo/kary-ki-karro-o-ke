// ---------------------------------------------------------------------------
// Background templates registry.
//
// The five basic ambient painters (aurora, waves, ...) live in ../animation.ts;
// the five composed templates live in ./templates/. This module is the single
// catalogue the UI lists and the renderer dispatches through. New templates:
// add a painter file, register it here — the editor core never changes.
// ---------------------------------------------------------------------------

import type { AnimationTheme } from '../../kary'
import type { AnimationFrame, Ctx2D } from '../animation'
import { drawAnimation } from '../animation'
import { paintCityBike } from './templates/city-bike'
import { paintNatureBike } from './templates/nature-bike'
import { paintTurnstiles } from './templates/turnstiles'
import { paintHearts } from './templates/hearts'
import { paintCyclingAbstract } from './templates/cycling-abstract'
import { beatPhase, linePulse } from './movements'
import { sampleFeature } from './audio-features'
import type { AudioFeaturesData } from '../../export/isa'
import type { SceneFrame, ScenePainter } from './scene'

export interface BackgroundCatalogueEntry {
	id: AnimationTheme
	label: string
	/** True for the composed, audio-reactive templates. */
	template: boolean
}

export const backgroundCatalogue: BackgroundCatalogueEntry[] = [
	// Basic ambient painters
	{ id: 'aurora', label: 'Aurora — cortinas de luz suaves', template: false },
	{ id: 'waves', label: 'Ondas — mar embaixo', template: false },
	{ id: 'particles', label: 'Partículas — poeira flutuante', template: false },
	{ id: 'starfield', label: 'Estrelas — céu com cintilar', template: false },
	{ id: 'bubbles', label: 'Bolhas — subindo devagar', template: false },
	// Composed templates
	{ id: 'city-bike', label: 'Cidade — bicicleta pedalando entre prédios', template: true },
	{ id: 'nature-bike', label: 'Natureza — bicicleta entre paisagens', template: true },
	{ id: 'turnstiles', label: 'Catracas — padrões geométricos girando', template: true },
	{ id: 'hearts', label: 'Corações — pulsando com a música', template: true },
	{ id: 'cycling-abstract', label: 'Abstrato — composição ciclística', template: true },
]

const templatePainters: Partial<Record<AnimationTheme, ScenePainter>> = {
	'city-bike': paintCityBike,
	'nature-bike': paintNatureBike,
	turnstiles: paintTurnstiles,
	hearts: paintHearts,
	'cycling-abstract': paintCyclingAbstract,
}

export interface ReactivityInputs {
	/** Precomputed audio features, when the host attached them. */
	features?: AudioFeaturesData
	/** Project BPM (0 = no beat sync). */
	bpm: number
	/** Beat-grid anchor in seconds. */
	anchor: number
	/** Lyric line start times for transition pulses. */
	lineStarts: number[]
}

/** Draw one animated-background frame for any theme. */
export function drawAnimatedBackground(
	theme: AnimationTheme,
	frame: AnimationFrame,
	react: ReactivityInputs,
	heroSvg: CanvasImageSource | null,
): void {
	const painter = templatePainters[theme]
	if (!painter) {
		// Basic ambient painter — no reactivity inputs.
		drawAnimation(theme, frame)
		return
	}

	const f: SceneFrame = {
		ctx: frame.ctx,
		width: frame.width,
		height: frame.height,
		time: frame.time,
		seed: frame.seed,
		speed: frame.speed,
		color1: frame.color1,
		color2: frame.color2,
		count: frame.count ?? 12,
		scale: frame.scale ?? 1,
		intensity: frame.intensity ?? 0.5,
		level: react.features
			? sampleFeature(react.features.intensity, react.features.hop, frame.time)
			: 0,
		bass: react.features ? sampleFeature(react.features.bass, react.features.hop, frame.time) : 0,
		treble: react.features
			? sampleFeature(react.features.treble, react.features.hop, frame.time)
			: 0,
		beat: beatPhase(frame.time, react.bpm, react.anchor),
		linePulse: linePulse(frame.time, react.lineStarts),
		svg: heroSvg,
	}
	painter(f)
}
