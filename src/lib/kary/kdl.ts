/**
 * KDL v2 serialization/deserialization for .kary project files.
 *
 * Uses @bgotink/kdl for format-preserving round-trips.
 * See project.kary for the reference KDL structure.
 */

import { Document, Node, format, parse } from '@bgotink/kdl'
import { defaultMetadata, defaultOverlay, defaultStyle, defaultTextElement } from './defaults'
import type {
	AudioEntry,
	BackgroundLayer,
	ColorLayer,
	GradientLayer,
	ImageLayer,
	LineTiming,
	Metadata,
	Overlay,
	Project,
	Style,
	TextElement,
	VideoLayer,
	WordTiming,
} from './kary'

// ---------------------------------------------------------------------------
// Deserialization (KDL string → Project)
// ---------------------------------------------------------------------------

export function deserializeProject(kdlText: string): Project {
	const doc = parse(kdlText)

	// Support both new format (layers + audio) and legacy format (media)
	const hasLayers = !!doc.findNodeByName('layers')
	let layers: BackgroundLayer[]
	let audio: AudioEntry[]

	if (hasLayers) {
		layers = readLayers(doc)
		audio = readAudio(doc)
	} else {
		// Legacy migration: convert old media {} block
		const migrated = readLegacyMedia(doc)
		layers = migrated.layers
		audio = migrated.audio
	}

	return {
		metadata: readMetadata(doc),
		layers,
		audio,
		overlay: readOverlay(doc),
		style: readStyle(doc),
		lyrics: readLyrics(doc),
		timing: readTimings(doc),
		textElements: readTextElements(doc),
	}
}

function readMetadata(doc: Document): Metadata {
	const meta = doc.findNodeByName('meta')
	if (!meta?.children) return { ...defaultMetadata }
	return {
		title: String(meta.children.findNodeByName('title')?.getArgument(0) ?? ''),
		artist: String(meta.children.findNodeByName('artist')?.getArgument(0) ?? ''),
		creator: String(meta.children.findNodeByName('creator')?.getArgument(0) ?? ''),
	}
}

function readLayers(doc: Document): BackgroundLayer[] {
	const layersNode = doc.findNodeByName('layers')
	if (!layersNode?.children) return []

	const result: BackgroundLayer[] = []

	for (const node of layersNode.children.nodes) {
		const name = node.getName()
		if (name === 'color') {
			const layer: ColorLayer = {
				kind: 'color',
				color: String(node.children?.findNodeByName('color')?.getArgument(0) ?? '#000000'),
				opacity: Number(node.children?.findNodeByName('opacity')?.getArgument(0) ?? 1),
				backdropBlur: Number(node.children?.findNodeByName('backdrop-blur')?.getArgument(0) ?? 0),
			}
			result.push(layer)
		} else if (name === 'gradient') {
			const layer: GradientLayer = {
				kind: 'gradient',
				color1: String(node.children?.findNodeByName('color1')?.getArgument(0) ?? '#000000'),
				color2: String(node.children?.findNodeByName('color2')?.getArgument(0) ?? '#ffffff'),
				direction: Number(node.children?.findNodeByName('direction')?.getArgument(0) ?? 180),
				stop1: Number(node.children?.findNodeByName('stop1')?.getArgument(0) ?? 0),
				stop2: Number(node.children?.findNodeByName('stop2')?.getArgument(0) ?? 1),
				opacity: Number(node.children?.findNodeByName('opacity')?.getArgument(0) ?? 1),
				backdropBlur: Number(node.children?.findNodeByName('backdrop-blur')?.getArgument(0) ?? 0),
			}
			result.push(layer)
		} else if (name === 'video') {
			const layer: VideoLayer = {
				kind: 'video',
				path: String(node.children?.findNodeByName('path')?.getArgument(0) ?? ''),
				name: String(node.children?.findNodeByName('name')?.getArgument(0) ?? ''),
				volume: Number(node.children?.findNodeByName('volume')?.getArgument(0) ?? 0),
				enabled: node.children?.findNodeByName('enabled')?.getArgument(0) !== false,
				opacity: Number(node.children?.findNodeByName('opacity')?.getArgument(0) ?? 1),
				startTime: Number(node.children?.findNodeByName('start-time')?.getArgument(0) ?? 0),
			}
			result.push(layer)
		} else if (name === 'image') {
			const layer: ImageLayer = {
				kind: 'image',
				path: String(node.children?.findNodeByName('path')?.getArgument(0) ?? ''),
				name: String(node.children?.findNodeByName('name')?.getArgument(0) ?? ''),
				enabled: node.children?.findNodeByName('enabled')?.getArgument(0) !== false,
				opacity: Number(node.children?.findNodeByName('opacity')?.getArgument(0) ?? 1),
				scale: Number(node.children?.findNodeByName('scale')?.getArgument(0) ?? 1),
				x: Number(node.children?.findNodeByName('x')?.getArgument(0) ?? 0),
				y: Number(node.children?.findNodeByName('y')?.getArgument(0) ?? 0),
				rotation: Number(node.children?.findNodeByName('rotation')?.getArgument(0) ?? 0),
			}
			result.push(layer)
		}
	}

	return result
}

function readAudio(doc: Document): AudioEntry[] {
	const audioNode = doc.findNodeByName('audio')
	if (!audioNode?.children) return []

	const result: AudioEntry[] = []

	for (const node of audioNode.children.findNodesByName('track')) {
		const entry: AudioEntry = {
			kind: 'audio',
			path: String(node.children?.findNodeByName('path')?.getArgument(0) ?? ''),
			name: String(node.children?.findNodeByName('name')?.getArgument(0) ?? ''),
			volume: Number(node.children?.findNodeByName('volume')?.getArgument(0) ?? 1),
			enabled: node.children?.findNodeByName('enabled')?.getArgument(0) !== false,
		}
		result.push(entry)
	}

	return result
}

/** Migrate legacy `media {}` block to new layers + audio format. */
function readLegacyMedia(doc: Document): { layers: BackgroundLayer[]; audio: AudioEntry[] } {
	const mediaNode = doc.findNodeByName('media')
	if (!mediaNode?.children) return { layers: [], audio: [] }

	const layers: BackgroundLayer[] = []
	const audio: AudioEntry[] = []

	for (const node of mediaNode.children.nodes) {
		const name = node.getName()
		if (name === 'background') {
			layers.push({
				kind: 'color',
				color: String(node.children?.findNodeByName('color')?.getArgument(0) ?? '#000000'),
				opacity: 1,
				backdropBlur: 0,
			})
		} else if (name === 'audio') {
			audio.push({
				kind: 'audio',
				path: String(node.children?.findNodeByName('path')?.getArgument(0) ?? ''),
				name: String(node.children?.findNodeByName('name')?.getArgument(0) ?? ''),
				volume: Number(node.children?.findNodeByName('volume')?.getArgument(0) ?? 1),
				enabled: node.children?.findNodeByName('enabled')?.getArgument(0) !== false,
			})
		} else if (name === 'video') {
			layers.push({
				kind: 'video',
				path: String(node.children?.findNodeByName('path')?.getArgument(0) ?? ''),
				name: String(node.children?.findNodeByName('name')?.getArgument(0) ?? ''),
				volume: Number(node.children?.findNodeByName('volume')?.getArgument(0) ?? 0),
				enabled: node.children?.findNodeByName('enabled')?.getArgument(0) !== false,
				opacity: 1,
				startTime: 0,
			})
		}
	}

	return { layers, audio }
}

function readOverlay(doc: Document): Overlay {
	const node = doc.findNodeByName('overlay')
	if (!node?.children) return { ...defaultOverlay }
	return {
		lines: Number(node.children.findNodeByName('lines')?.getArgument(0) ?? defaultOverlay.lines),
		batch: Number(node.children.findNodeByName('batch')?.getArgument(0) ?? defaultOverlay.batch),
		predraw: Number(
			node.children.findNodeByName('predraw')?.getArgument(0) ?? defaultOverlay.predraw,
		),
		postdraw: Number(
			node.children.findNodeByName('postdraw')?.getArgument(0) ?? defaultOverlay.postdraw,
		),
	}
}

function readStyle(doc: Document): Style {
	const d = defaultStyle
	const node = doc.findNodeByName('style')
	if (!node?.children) return { ...d }
	return {
		fontFamily: String(node.children.findNodeByName('font-family')?.getArgument(0) ?? d.fontFamily),
		fontWeight: Number(node.children.findNodeByName('font-weight')?.getArgument(0) ?? d.fontWeight),
		textSize: Number(node.children.findNodeByName('text-size')?.getArgument(0) ?? d.textSize),
		textColor: String(node.children.findNodeByName('text-color')?.getArgument(0) ?? d.textColor),
		darkTextColor: String(
			node.children.findNodeByName('dark-text-color')?.getArgument(0) ?? d.darkTextColor,
		),
		outlineWidth: Number(
			node.children.findNodeByName('outline-width')?.getArgument(0) ?? d.outlineWidth,
		),
		outlineColor: String(
			node.children.findNodeByName('outline-color')?.getArgument(0) ?? d.outlineColor,
		),
		textAlign: String(
			node.children.findNodeByName('text-align')?.getArgument(0) ?? d.textAlign,
		) as Style['textAlign'],
		verticalPosition: String(
			node.children.findNodeByName('vertical-position')?.getArgument(0) ?? d.verticalPosition,
		) as Style['verticalPosition'],
		lineSpacing: Number(
			node.children.findNodeByName('line-spacing')?.getArgument(0) ?? d.lineSpacing,
		),
		letterSpacing: Number(
			node.children.findNodeByName('letter-spacing')?.getArgument(0) ?? d.letterSpacing,
		),
		padding: Number(node.children.findNodeByName('padding')?.getArgument(0) ?? d.padding),
		fadeDuration: Number(
			node.children.findNodeByName('fade-duration')?.getArgument(0) ?? d.fadeDuration,
		),
	}
}

function readLyrics(doc: Document): string {
	const node = doc.findNodeByName('lyrics')
	if (!node) return ''
	return String(node.getArgument(0) ?? '')
}

function readTimings(doc: Document): LineTiming[] {
	const node = doc.findNodeByName('timings')
	if (!node?.children) return []

	const timings: LineTiming[] = []
	for (const lineNode of node.children.findNodesByName('line')) {
		const entries = lineNode.getArgumentEntries()
		// line <lineIndex> <start> [(e)<duration>] [+ <wordOffset> [(e)<wordDuration>] ...]
		if (entries.length < 2) continue

		const lineIndex = Number(entries[0].getValue())
		let i = 1

		// Parse line start time and optional explicit duration
		const start = Number(entries[i++].getValue())
		let duration: number | undefined
		if (i < entries.length && entries[i].getTag() === 'e') {
			duration = Number(entries[i].getValue())
			i++
		}

		// Skip the "+" separator
		const wordTimings: WordTiming[] = []
		if (i < entries.length && entries[i].getValue() === '+') {
			i++
			// Parse word timings
			while (i < entries.length) {
				const offset = Number(entries[i++].getValue())
				let wordDuration: number | undefined
				if (i < entries.length && entries[i].getTag() === 'e') {
					wordDuration = Number(entries[i].getValue())
					i++
				}
				wordTimings.push({ offset, duration: wordDuration })
			}
		}

		timings.push({ lineIndex, start, duration, wordTimings })
	}
	return timings
}

function readTextElements(doc: Document): TextElement[] {
	const node = doc.findNodeByName('text-elements')
	if (!node?.children) return []

	const d = defaultTextElement
	const elements: TextElement[] = []

	for (const child of node.children.findNodesByName('element')) {
		const c = child.children
		if (!c) continue

		const element: TextElement = {
			id: String(c.findNodeByName('id')?.getArgument(0) ?? crypto.randomUUID()),
			text: String(c.findNodeByName('text')?.getArgument(0) ?? d.text),
			start: Number(c.findNodeByName('start')?.getArgument(0) ?? 0),
			duration: Number(c.findNodeByName('duration')?.getArgument(0) ?? d.duration),
			fadeIn: Number(c.findNodeByName('fade-in')?.getArgument(0) ?? d.fadeIn),
			fadeOut: Number(c.findNodeByName('fade-out')?.getArgument(0) ?? d.fadeOut),
			x: Number(c.findNodeByName('x')?.getArgument(0) ?? d.x),
			y: Number(c.findNodeByName('y')?.getArgument(0) ?? d.y),
			fontFamily: String(c.findNodeByName('font-family')?.getArgument(0) ?? d.fontFamily),
			fontWeight: Number(c.findNodeByName('font-weight')?.getArgument(0) ?? d.fontWeight),
			fontSize: Number(c.findNodeByName('font-size')?.getArgument(0) ?? d.fontSize),
			color: String(c.findNodeByName('color')?.getArgument(0) ?? d.color),
			outlineWidth: Number(c.findNodeByName('outline-width')?.getArgument(0) ?? d.outlineWidth),
			outlineColor: String(c.findNodeByName('outline-color')?.getArgument(0) ?? d.outlineColor),
			opacity: Number(c.findNodeByName('opacity')?.getArgument(0) ?? d.opacity),
		}
		elements.push(element)
	}

	return elements
}

// ---------------------------------------------------------------------------
// Serialization (Project → KDL string)
// ---------------------------------------------------------------------------

export function serializeProject(project: Project): string {
	const doc = new Document()

	doc.appendNode(buildMetadata(project.metadata))
	doc.appendNode(buildLayers(project.layers))
	doc.appendNode(buildAudioNode(project.audio))
	doc.appendNode(buildOverlay(project.overlay))
	doc.appendNode(buildStyle(project.style))
	doc.appendNode(buildLyrics(project.lyrics))
	doc.appendNode(buildTimings(project.timing))
	if (project.textElements.length > 0) {
		doc.appendNode(buildTextElements(project.textElements))
	}

	return format(doc)
}

function nodeWithArg(name: string, value: string | number | boolean): Node {
	const node = Node.create(name)
	node.addArgument(value)
	return node
}

/** Round a number to 4 decimal places to avoid FP noise in KDL output. */
function r4(n: number): number {
	return parseFloat(n.toFixed(4))
}

function buildMetadata(meta: Metadata): Node {
	const node = Node.create('meta')
	node.children = new Document()
	node.appendNode(nodeWithArg('title', meta.title))
	node.appendNode(nodeWithArg('artist', meta.artist))
	if (meta.creator) {
		node.appendNode(nodeWithArg('creator', meta.creator))
	}
	return node
}

function buildLayers(layers: BackgroundLayer[]): Node {
	const node = Node.create('layers')
	node.children = new Document()

	for (const layer of layers) {
		switch (layer.kind) {
			case 'color': {
				const child = Node.create('color')
				child.children = new Document()
				child.appendNode(nodeWithArg('color', layer.color))
				if (layer.opacity !== 1) child.appendNode(nodeWithArg('opacity', layer.opacity))
				if (layer.backdropBlur) child.appendNode(nodeWithArg('backdrop-blur', layer.backdropBlur))
				node.appendNode(child)
				break
			}
			case 'gradient': {
				const child = Node.create('gradient')
				child.children = new Document()
				child.appendNode(nodeWithArg('color1', layer.color1))
				child.appendNode(nodeWithArg('color2', layer.color2))
				child.appendNode(nodeWithArg('direction', layer.direction))
				child.appendNode(nodeWithArg('stop1', layer.stop1))
				child.appendNode(nodeWithArg('stop2', layer.stop2))
				if (layer.opacity !== 1) child.appendNode(nodeWithArg('opacity', layer.opacity))
				if (layer.backdropBlur) child.appendNode(nodeWithArg('backdrop-blur', layer.backdropBlur))
				node.appendNode(child)
				break
			}
			case 'video': {
				const child = Node.create('video')
				child.children = new Document()
				child.appendNode(nodeWithArg('path', layer.path))
				if (layer.name) child.appendNode(nodeWithArg('name', layer.name))
				child.appendNode(nodeWithArg('volume', layer.volume))
				if (!layer.enabled) child.appendNode(nodeWithArg('enabled', false))
				if (layer.opacity !== 1) child.appendNode(nodeWithArg('opacity', layer.opacity))
				if (layer.startTime !== 0) child.appendNode(nodeWithArg('start-time', layer.startTime))
				node.appendNode(child)
				break
			}
			case 'image': {
				const child = Node.create('image')
				child.children = new Document()
				child.appendNode(nodeWithArg('path', layer.path))
				if (layer.name) child.appendNode(nodeWithArg('name', layer.name))
				if (!layer.enabled) child.appendNode(nodeWithArg('enabled', false))
				if (layer.opacity !== 1) child.appendNode(nodeWithArg('opacity', layer.opacity))
				if (layer.scale !== 1) child.appendNode(nodeWithArg('scale', layer.scale))
				if (layer.x) child.appendNode(nodeWithArg('x', layer.x))
				if (layer.y) child.appendNode(nodeWithArg('y', layer.y))
				if (layer.rotation) child.appendNode(nodeWithArg('rotation', layer.rotation))
				node.appendNode(child)
				break
			}
		}
	}

	return node
}

function buildAudioNode(audio: AudioEntry[]): Node {
	const node = Node.create('audio')
	node.children = new Document()

	for (const entry of audio) {
		const child = Node.create('track')
		child.children = new Document()
		child.appendNode(nodeWithArg('path', entry.path))
		if (entry.name) child.appendNode(nodeWithArg('name', entry.name))
		child.appendNode(nodeWithArg('volume', entry.volume))
		if (!entry.enabled) child.appendNode(nodeWithArg('enabled', false))
		node.appendNode(child)
	}

	return node
}

function buildOverlay(overlay: Overlay): Node {
	const node = Node.create('overlay')
	node.children = new Document()
	node.appendNode(nodeWithArg('lines', overlay.lines))
	node.appendNode(nodeWithArg('batch', overlay.batch))
	node.appendNode(nodeWithArg('predraw', overlay.predraw))
	if (overlay.postdraw) {
		node.appendNode(nodeWithArg('postdraw', overlay.postdraw))
	}
	return node
}

function buildStyle(style: Style): Node {
	const node = Node.create('style')
	node.children = new Document()
	node.appendNode(nodeWithArg('font-family', style.fontFamily))
	if (style.fontWeight !== defaultStyle.fontWeight) {
		node.appendNode(nodeWithArg('font-weight', style.fontWeight))
	}
	node.appendNode(nodeWithArg('text-size', style.textSize))
	node.appendNode(nodeWithArg('text-color', style.textColor))
	node.appendNode(nodeWithArg('dark-text-color', style.darkTextColor))
	node.appendNode(nodeWithArg('outline-width', style.outlineWidth))
	node.appendNode(nodeWithArg('outline-color', style.outlineColor))
	node.appendNode(nodeWithArg('text-align', style.textAlign))
	node.appendNode(nodeWithArg('vertical-position', style.verticalPosition))
	node.appendNode(nodeWithArg('line-spacing', style.lineSpacing))
	node.appendNode(nodeWithArg('letter-spacing', style.letterSpacing))
	if (style.padding !== defaultStyle.padding) {
		node.appendNode(nodeWithArg('padding', style.padding))
	}
	if (style.fadeDuration) {
		node.appendNode(nodeWithArg('fade-duration', style.fadeDuration))
	}
	return node
}

function buildLyrics(lyrics: string): Node {
	const node = Node.create('lyrics')
	node.addArgument(lyrics)
	// Use KDL v2 multi-line string syntax for clean, human-readable output.
	// representation is the raw source text; format() uses it directly.
	node.entries[node.entries.length - 1].value.representation = `"""\n${lyrics}\n"""`
	return node
}

function buildTimings(timing: LineTiming[]): Node {
	const node = Node.create('timings')
	node.children = new Document()
	for (const lt of timing) {
		const line = Node.create('line')
		line.addArgument(lt.lineIndex)
		line.addArgument(r4(lt.start))
		if (lt.duration != null) {
			line.addArgument(r4(lt.duration), 'e')
		}
		if (lt.wordTimings.length > 0) {
			line.addArgument('+')
			for (const wt of lt.wordTimings) {
				line.addArgument(r4(wt.offset))
				if (wt.duration != null) {
					line.addArgument(r4(wt.duration), 'e')
				}
			}
		}
		node.appendNode(line)
	}
	return node
}

function buildTextElements(elements: TextElement[]): Node {
	const node = Node.create('text-elements')
	node.children = new Document()
	const d = defaultTextElement

	for (const el of elements) {
		const child = Node.create('element')
		child.children = new Document()
		child.appendNode(nodeWithArg('id', el.id))
		child.appendNode(nodeWithArg('text', el.text))
		child.appendNode(nodeWithArg('start', r4(el.start)))
		child.appendNode(nodeWithArg('duration', r4(el.duration)))
		if (el.fadeIn !== d.fadeIn) child.appendNode(nodeWithArg('fade-in', r4(el.fadeIn)))
		if (el.fadeOut !== d.fadeOut) child.appendNode(nodeWithArg('fade-out', r4(el.fadeOut)))
		child.appendNode(nodeWithArg('x', el.x))
		child.appendNode(nodeWithArg('y', el.y))
		if (el.fontFamily !== d.fontFamily) child.appendNode(nodeWithArg('font-family', el.fontFamily))
		if (el.fontWeight !== d.fontWeight) child.appendNode(nodeWithArg('font-weight', el.fontWeight))
		if (el.fontSize !== d.fontSize) child.appendNode(nodeWithArg('font-size', el.fontSize))
		child.appendNode(nodeWithArg('color', el.color))
		if (el.outlineWidth) child.appendNode(nodeWithArg('outline-width', el.outlineWidth))
		if (el.outlineWidth) child.appendNode(nodeWithArg('outline-color', el.outlineColor))
		if (el.opacity !== d.opacity) child.appendNode(nodeWithArg('opacity', el.opacity))
		node.appendNode(child)
	}

	return node
}
