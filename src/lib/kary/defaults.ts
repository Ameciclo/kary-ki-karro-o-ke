import type {
	AnimationLayer,
	AnimationTheme,
	ColorLayer,
	Countdown,
	GradientLayer,
	Metadata,
	Overlay,
	Style,
	Tempo,
	TextElement,
} from './kary'

export const defaultMetadata: Metadata = {
	title: '',
	artist: '',
	creator: '',
}

export const defaultTempo: Tempo = {
	bpm: 0,
	beatsPerMeasure: 4,
	anchor: 0,
}

export const defaultColorLayer: ColorLayer = {
	kind: 'color',
	color: '#000000',
	opacity: 1,
	backdropBlur: 0,
	backdropBlurMode: 'alpha',
}

export const defaultGradientLayer: GradientLayer = {
	kind: 'gradient',
	color1: '#000000',
	color2: '#ffffff',
	direction: 180,
	stop1: 0,
	stop2: 1,
	opacity: 1,
	backdropBlur: 0,
	backdropBlurMode: 'alpha',
}

export const defaultAnimationLayer: Omit<AnimationLayer, 'seed'> = {
	kind: 'animation',
	enabled: true,
	theme: 'aurora',
	// Ameciclo identity: teal family (#008888) as the default palette.
	color1: '#00646e',
	color2: '#008888',
	speed: 1,
	opacity: 1,
	count: 12,
	scale: 1,
	intensity: 0.5,
	dim: 0.25,
}

export const defaultOverlay: Overlay = {
	lines: 4,
	batch: 2,
	predraw: 4,
	postdraw: 2,
}

export const defaultStyle: Style = {
	fontFamily: 'Inter Display',
	fontWeight: 550,
	fontStyle: 'normal',
	textSize: 64,
	textColor: '#ffffff',
	darkTextColor: '#ffffff7f',
	outlineWidth: 0,
	outlineColor: '#000000',
	textAlign: 'center',
	verticalPosition: 'middle',
	lineSpacing: 60,
	letterSpacing: 0,
	padding: 60,
	fadeDuration: 0.3,
	rubyFontFamily: '',
	rubyFontWeight: 550,
	rubyFontStyle: 'normal',
	rubySize: 0.5,
	rubyColor: '#ffffff',
	rubyDarkColor: '#ffffff7f',
	rubyOutlineColor: '#000000',
	rubyOutlineWidth: 0,
	rubyPosition: 'above',
	rubyGap: 4,
	trFontFamily: '',
	trFontWeight: 550,
	trFontStyle: 'normal',
	trSize: 0.6,
	trColor: '#ffffff',
	trOutlineColor: '#000000',
	trOutlineWidth: 0,
	trPosition: 'below',
	trGap: 8,
}

export const defaultTextElement: Omit<TextElement, 'id' | 'start'> = {
	text: 'Text',
	duration: 5,
	fadeIn: 0.3,
	fadeOut: 0.3,
	x: 0.5,
	y: 0.5,
	fontFamily: 'Inter Display',
	fontWeight: 550,
	fontStyle: 'normal',
	fontSize: 48,
	color: '#ffffff',
	outlineWidth: 0,
	outlineColor: '#000000',
	opacity: 1,
}

export const defaultCountdown: Omit<Countdown, 'id' | 'anchor' | 'start' | 'end'> = {
	bpm: 120,
	x: 0.5,
	y: 0.5,
	fontFamily: 'Inter Display',
	fontWeight: 700,
	fontStyle: 'normal',
	fontSize: 240,
	color: '#ffffff',
	outlineWidth: 0,
	outlineColor: '#000000',
	opacity: 1,
	fadeIn: 0,
	fadeOut: 0,
}
