/**
 * Plugins panel state kept OUTSIDE the component so switching tabs (which
 * unmounts the panel) does not lose an in-flight job's follow-up options.
 */
import type { KaryPlugin, PluginResult } from '$lib/kary/plugins/types'

/** Live server-job progress, mirrored from runService polling for the panel UI. */
export interface PluginJobMirror {
	state: string
	/** 0..1 while running. */
	progress: number | null
	/** Server-side phase note, e.g. "baixando · 12,4/66 MB". */
	note: string
	/** Jobs queued ahead when state is "queued". */
	queuedAhead: number | null
}

export type PluginRunStatus = 'running' | 'done' | 'error'

export const pluginsUi = $state({
	pending: null as {
		plugin: KaryPlugin
		result: Extract<PluginResult, { kind: 'options' }>
	} | null,
	message: null as { text: string; tone: 'info' | 'success' | 'error' } | null,
	busy: false,
	job: null as PluginJobMirror | null,
	/** Per-plugin last-run marker for the sidebar list (spinner / ok / error). */
	pluginStatus: {} as Record<string, { state: PluginRunStatus; ts: number }>,
})

export function setPluginStatus(id: string, state: PluginRunStatus): void {
	pluginsUi.pluginStatus[id] = { state, ts: Date.now() }
}

export function clearPluginStatus(id: string): void {
	delete pluginsUi.pluginStatus[id]
}
