/**
 * Plugins panel state kept OUTSIDE the component so switching tabs (which
 * unmounts the panel) does not lose an in-flight job's follow-up options.
 */
import type { KaryPlugin, PluginResult } from '$lib/kary/plugins/types'

export const pluginsUi = $state({
	pending: null as { plugin: KaryPlugin; result: Extract<PluginResult, { kind: 'options' }> } | null,
	message: null as { text: string; tone: 'info' | 'success' | 'error' } | null,
	busy: false,
})
