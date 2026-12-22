/**
 * App-wide settings persisted in localStorage.
 */

import { browser } from '$app/environment'

const SETTINGS_KEY = 'appSettings'

export type AppLanguage = 'pt' | 'en'

export type AppTheme = 'dark' | 'light' | 'ameciclo'

export interface AppSettings {
	/** UI language (default: pt-BR). */
	language: AppLanguage
	/** Visual theme (default: ameciclo). */
	theme: AppTheme
	/** Whether the editor exposes the second (parody) lyrics version and its tools. */
	parodyMode: boolean
	/** Audio offset in milliseconds (positive = audio behind video). */
	audioOffsetMs: number
	/** Left panel width in pixels. */
	leftPanelWidth: number
	/** Timeline height in pixels. */
	timelineHeight: number
	/** Problems panel height in pixels. */
	problemsPanelHeight: number
	/** Whether the problems panel is minimized. */
	problemsPanelMinimized: boolean
	/** Whether the debug overlay is shown on the preview canvas. */
	debugView: boolean
	/** Timeline zoom in pixels per second. */
	timelineZoom: number
	/** Whether the beat/measure grid is shown on the timeline. */
	showBeatGrid: boolean
	/** Space/ripple tool: dragging a line slides every later line with it. */
	rippleMode: boolean
	/** Whether the metronome click track plays during playback. */
	metronomeEnabled: boolean
	/** Metronome click volume (0–1). */
	metronomeVolume: number
}

const defaults: AppSettings = {
	language: 'pt',
	theme: 'ameciclo',
	parodyMode: false,
	audioOffsetMs: 0,
	leftPanelWidth: 480,
	timelineHeight: 192,
	problemsPanelHeight: 150,
	problemsPanelMinimized: false,
	debugView: false,
	timelineZoom: 50,
	showBeatGrid: true,
	rippleMode: false,
	metronomeEnabled: false,
	metronomeVolume: 0.7,
}

export function loadSettings(): AppSettings {
	if (!browser) return { ...defaults }
	try {
		const raw = localStorage.getItem(SETTINGS_KEY)
		if (!raw) return { ...defaults }
		const parsed = JSON.parse(raw) as Partial<AppSettings>
		const theme: AppTheme =
			parsed.theme === 'light' || parsed.theme === 'ameciclo' || parsed.theme === 'dark'
				? parsed.theme
				: defaults.theme
		return { ...defaults, ...parsed, theme }
	} catch {
		return { ...defaults }
	}
}

export function saveSettings(settings: AppSettings): void {
	if (!browser) return
	localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
}

export function resetSettings(): AppSettings {
	if (browser) localStorage.removeItem(SETTINGS_KEY)
	return { ...defaults }
}
