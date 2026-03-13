import type { ColorLayer, GradientLayer, Metadata, Overlay, Style, TextElement } from './kary'

export const defaultMetadata: Metadata = {
	title: '',
	artist: '',
	creator: '',
}

export const defaultColorLayer: ColorLayer = {
	kind: 'color',
	color: '#000000',
	opacity: 1,
	backdropBlur: 0,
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
	fontSize: 48,
	color: '#ffffff',
	outlineWidth: 0,
	outlineColor: '#000000',
	opacity: 1,
}
