import { describe, expect, it } from 'vitest'
import { deserializeProject, serializeProject } from './kdl'

describe('parody metadata', () => {
	it('preserves the parody title and author independently of the creator', () => {
		const project = deserializeProject(
			'meta { title "Original"; artist "Artist"; creator "Producer" }',
		)
		project.metadata.parodyTitle = 'Parody'
		project.metadata.parodyArtist = 'Author'
		expect(deserializeProject(serializeProject(project)).metadata).toMatchObject({
			title: 'Original',
			artist: 'Artist',
			creator: 'Producer',
			parodyTitle: 'Parody',
			parodyArtist: 'Author',
		})
	})
})

const sampleKdl = `\
meta {
    title "Skyfall"
    artist "Adele"
}

layers {
    color {
        color "#000000"
    }
    video {
        path "skyfall.mp4"
        name "skyfall.mp4"
        volume 0.0
    }
    animation {
        theme "waves"
        color1 "#312e81"
        color2 "#0e7490"
        speed 1.5
        seed 424242
        count 9
        scale 1.2
        intensity 0.8
        dim 0.1
        svg-ref "hero.svg"
    }
}

audio {
    track {
        name "skyfall.mp3"
        path "f19ce33f-1539-4e65-9147-7c7a09466241.mp3"
        volume 1.0
    }
}

overlay {
    lines 4
    batch 2
    predraw 5
}

style {
    text-size 48.0
    text-color "#05df72"
    dark-text-color "#016630"
    outline-width 0.0
    outline-color "#000000"
}

lyrics "Hello world"

timings {
    line 1 0.512 (e)5.0000 + 0.000 0.500 (e)0.250 1.000
}

`

const legacyKdl = `\
meta {
    title "Legacy"
    artist "Test"
}

media {
    background {
        color "#111111"
    }
    audio {
        name "song.mp3"
        path "abc.mp3"
        volume 1.0
    }
    video {
        path "vid.mp4"
        name "vid.mp4"
        volume 0.0
    }
}

overlay {
    lines 4
    batch 2
    predraw 5
}

style {
    text-size 48.0
    text-color "#ffffff"
    dark-text-color "#888888"
    outline-width 0.0
    outline-color "#000000"
}

lyrics ""
`

describe('KDL serialization', () => {
	it('deserializes metadata', () => {
		const project = deserializeProject(sampleKdl)
		expect(project.metadata.title).toBe('Skyfall')
		expect(project.metadata.artist).toBe('Adele')
	})

	it('deserializes layers', () => {
		const project = deserializeProject(sampleKdl)
		expect(project.layers).toHaveLength(3)
		expect(project.layers[0]).toEqual({
			kind: 'color',
			color: '#000000',
			opacity: 1,
			backdropBlur: 0,
			backdropBlurMode: 'alpha',
		})
		expect(project.layers[1]).toEqual({
			kind: 'video',
			path: 'skyfall.mp4',
			name: 'skyfall.mp4',
			volume: 0,
			enabled: true,
			opacity: 1,
			startTime: 0,
		})
		expect(project.layers[2]).toEqual({
			kind: 'animation',
			enabled: true,
			theme: 'waves',
			color1: '#312e81',
			color2: '#0e7490',
			speed: 1.5,
			seed: 424242,
			opacity: 1,
			count: 9,
			scale: 1.2,
			intensity: 0.8,
			dim: 0.1,
			svgRef: 'hero.svg',
		})
	})

	it('falls back to the aurora theme for unknown animation themes', () => {
		const project = deserializeProject(sampleKdl.replace('theme "waves"', 'theme "does-not-exist"'))
		const animation = project.layers.find((l) => l.kind === 'animation')
		expect(animation && animation.kind === 'animation' ? animation.theme : null).toBe('aurora')
	})

	it('deserializes audio', () => {
		const project = deserializeProject(sampleKdl)
		expect(project.audio).toHaveLength(1)
		expect(project.audio[0]).toEqual({
			kind: 'audio',
			path: 'f19ce33f-1539-4e65-9147-7c7a09466241.mp3',
			name: 'skyfall.mp3',
			volume: 1,
			enabled: true,
		})
	})

	it('deserializes overlay', () => {
		const project = deserializeProject(sampleKdl)
		expect(project.overlay).toEqual({ lines: 4, batch: 2, predraw: 5, postdraw: 2 })
	})

	it('deserializes style', () => {
		const project = deserializeProject(sampleKdl)
		expect(project.style.textSize).toBe(48)
		expect(project.style.textColor).toBe('#05df72')
	})

	it('deserializes lyrics', () => {
		const project = deserializeProject(sampleKdl)
		expect(project.lyrics).toBe('Hello world')
	})

	it('deserializes timings with word-level data', () => {
		const project = deserializeProject(sampleKdl)
		expect(project.timing).toHaveLength(1)
		const lt = project.timing[0]
		expect(lt.lineIndex).toBe(1)
		expect(lt.start).toBe(0.512)
		expect(lt.duration).toBe(5)
		expect(lt.wordTimings).toHaveLength(3)
		expect(lt.wordTimings[0]).toEqual({ offset: 0, duration: undefined })
		expect(lt.wordTimings[1]).toEqual({ offset: 0.5, duration: 0.25 })
		expect(lt.wordTimings[2]).toEqual({ offset: 1, duration: undefined })
	})

	it('round-trips a project', () => {
		const project = deserializeProject(sampleKdl)
		const output = serializeProject(project)
		const roundTripped = deserializeProject(output)
		expect(roundTripped.metadata).toEqual(project.metadata)
		expect(roundTripped.layers).toEqual(project.layers)
		expect(roundTripped.audio).toEqual(project.audio)
		expect(roundTripped.overlay).toEqual(project.overlay)
		expect(roundTripped.style).toEqual(project.style)
		expect(roundTripped.lyrics).toEqual(project.lyrics)
	})

	it('migrates legacy media format', () => {
		const project = deserializeProject(legacyKdl)
		expect(project.layers).toHaveLength(2)
		expect(project.layers[0]).toEqual({
			kind: 'color',
			color: '#111111',
			opacity: 1,
			backdropBlur: 0,
			backdropBlurMode: 'alpha',
		})
		expect(project.layers[1]).toEqual({
			kind: 'video',
			path: 'vid.mp4',
			name: 'vid.mp4',
			volume: 0,
			enabled: true,
			opacity: 1,
			startTime: 0,
		})
		expect(project.audio).toHaveLength(1)
		expect(project.audio[0]).toEqual({
			kind: 'audio',
			path: 'abc.mp3',
			name: 'song.mp3',
			volume: 1,
			enabled: true,
		})
	})

	it('serializes gradient layers', () => {
		const project = deserializeProject(sampleKdl)
		project.layers.push({
			kind: 'gradient',
			color1: '#ff0000',
			color2: '#0000ff',
			direction: 90,
			stop1: 0,
			stop2: 1,
			opacity: 0.5,
			backdropBlur: 10,
			backdropBlurMode: 'alpha',
		})
		const output = serializeProject(project)
		const roundTripped = deserializeProject(output)
		const gradient = roundTripped.layers.find((l) => l.kind === 'gradient')
		expect(gradient).toEqual({
			kind: 'gradient',
			color1: '#ff0000',
			color2: '#0000ff',
			direction: 90,
			stop1: 0,
			stop2: 1,
			opacity: 0.5,
			backdropBlur: 10,
			backdropBlurMode: 'alpha',
		})
	})

	// -------------------------------------------------------------------------
	// Multi-line lyrics
	// -------------------------------------------------------------------------

	describe('multi-line lyrics serialization', () => {
		function makeLyricsProject(lyrics: string) {
			const project = deserializeProject(sampleKdl)
			project.lyrics = lyrics
			return project
		}

		it('serializes lyrics using triple-quote multi-line syntax', () => {
			const project = makeLyricsProject('Hello\nworld')
			const output = serializeProject(project)
			expect(output).toContain('lyrics """')
		})

		it('round-trips empty lyrics', () => {
			const project = makeLyricsProject('')
			const rt = deserializeProject(serializeProject(project))
			expect(rt.lyrics).toBe('')
		})

		it('round-trips single-line lyrics (no newlines)', () => {
			const project = makeLyricsProject('Just one line')
			const rt = deserializeProject(serializeProject(project))
			expect(rt.lyrics).toBe('Just one line')
		})

		it('round-trips multi-line lyrics', () => {
			const lyrics = 'Line one\nLine two\nLine three'
			const project = makeLyricsProject(lyrics)
			const rt = deserializeProject(serializeProject(project))
			expect(rt.lyrics).toBe(lyrics)
		})

		it('preserves blank lines between verses', () => {
			const lyrics = 'Verse one\n\nVerse two'
			const project = makeLyricsProject(lyrics)
			const rt = deserializeProject(serializeProject(project))
			expect(rt.lyrics).toBe(lyrics)
		})

		it('preserves a trailing newline', () => {
			const lyrics = 'Last line\n'
			const project = makeLyricsProject(lyrics)
			const rt = deserializeProject(serializeProject(project))
			expect(rt.lyrics).toBe(lyrics)
		})

		it('preserves a leading newline', () => {
			const lyrics = '\nFirst line'
			const project = makeLyricsProject(lyrics)
			const rt = deserializeProject(serializeProject(project))
			expect(rt.lyrics).toBe(lyrics)
		})

		it('preserves multiple consecutive blank lines', () => {
			const lyrics = 'A\n\n\nB'
			const project = makeLyricsProject(lyrics)
			const rt = deserializeProject(serializeProject(project))
			expect(rt.lyrics).toBe(lyrics)
		})

		it('preserves leading whitespace on lines', () => {
			const lyrics = '  indented line\n    doubly indented'
			const project = makeLyricsProject(lyrics)
			const rt = deserializeProject(serializeProject(project))
			expect(rt.lyrics).toBe(lyrics)
		})

		it('reads legacy single-quoted lyrics (backward compat)', () => {
			const project = deserializeProject(sampleKdl) // uses `lyrics "Hello world"`
			expect(project.lyrics).toBe('Hello world')
		})

		it('reads a multi-line KDL string written by an external tool', () => {
			const kdl = sampleKdl.replace('lyrics "Hello world"', 'lyrics """\nLine one\nLine two\n"""')
			const project = deserializeProject(kdl)
			expect(project.lyrics).toBe('Line one\nLine two')
		})
	})

	it('serializes image layers', () => {
		const project = deserializeProject(sampleKdl)
		project.layers.push({
			kind: 'image',
			path: 'logo.png',
			name: 'logo.png',
			enabled: true,
			opacity: 0.8,
			scale: 0.5,
			x: 100,
			y: -50,
			rotation: 45,
		})
		const output = serializeProject(project)
		const roundTripped = deserializeProject(output)
		const image = roundTripped.layers.find((l) => l.kind === 'image')
		expect(image).toEqual({
			kind: 'image',
			path: 'logo.png',
			name: 'logo.png',
			enabled: true,
			opacity: 0.8,
			scale: 0.5,
			x: 100,
			y: -50,
			rotation: 45,
		})
	})

	it('round-trips countdowns', () => {
		const project = deserializeProject(sampleKdl)
		const countdown = {
			id: 'cd-1',
			anchor: 12.5,
			bpm: 120,
			start: 12.5,
			end: 14.5,
			x: 0.5,
			y: 0.5,
			fontFamily: 'Inter Display',
			fontWeight: 700,
			fontStyle: 'normal' as const,
			fontSize: 240,
			color: '#ffffff',
			outlineWidth: 3,
			outlineColor: '#000000',
			opacity: 1,
			fadeIn: 0,
			fadeOut: 0,
		}
		project.countdowns.push(countdown)
		const roundTripped = deserializeProject(serializeProject(project))
		expect(roundTripped.countdowns).toEqual([countdown])
	})

	it('round-trips tempo', () => {
		const project = deserializeProject(sampleKdl)
		project.tempo = { bpm: 128.5, beatsPerMeasure: 3, anchor: 1.25 }
		const roundTripped = deserializeProject(serializeProject(project))
		expect(roundTripped.tempo).toEqual(project.tempo)
	})

	it('defaults tempo when absent', () => {
		const project = deserializeProject(sampleKdl)
		expect(project.tempo).toEqual({ bpm: 0, beatsPerMeasure: 4, anchor: 0 })
	})
})
