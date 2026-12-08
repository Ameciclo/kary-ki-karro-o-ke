/**
 * Shared audio-track selection for server plugins: a smart default
 * (isolated vocals when present, else the first enabled track) that the user
 * can override in the plugin form.
 */

import type { AudioEntry, Project } from '../../kary'

/** Tracks whose names mark them as isolated vocals — better AI input. */
const VOCALS_RE = /voz|vocals/i

/** The plugin-suggested track: vocals first, else first enabled, else first. */
export function suggestedAudio(project: Project): AudioEntry | undefined {
	const enabled = project.audio.filter((a) => a.enabled)
	return enabled.find((a) => VOCALS_RE.test(a.name ?? '')) ?? enabled[0] ?? project.audio[0]
}

/** Select choices for the audio field (paths as values, names as labels). */
export function audioChoices(project: Project): { value: string; label: string }[] {
	return project.audio.map((a) => ({
		value: a.path,
		label: `${a.name || a.path}${a.enabled ? '' : ' (desativada)'}`,
	}))
}

/** Resolve the track to use: the user's pick, or the suggested default. */
export function resolveAudio(project: Project, picked?: string): AudioEntry | undefined {
	if (picked) {
		const found = project.audio.find((a) => a.path === picked)
		if (found) return found
	}
	return suggestedAudio(project)
}
