import { parseLrc } from '../../lyrics/lrc'
import type { KaryPlugin, PluginContext, PluginOption, PluginResult, PluginValue } from '../types'
import type { ActiveLyrics, LineTiming } from '$lib/kary/kary'

interface LrclibRecord {
	id?: number
	trackName: string
	artistName: string
	albumName?: string
	duration?: number
	instrumental?: boolean
	plainLyrics?: string | null
	syncedLyrics?: string | null
}

function formatDuration(seconds?: number): string {
	if (!seconds || !Number.isFinite(seconds)) return ''
	const m = Math.floor(seconds / 60)
	const s = Math.round(seconds % 60)
	return `${m}:${String(s).padStart(2, '0')}`
}

function toOption(record: LrclibRecord): PluginOption {
	const hasSynced = !!record.syncedLyrics?.trim()
	const hasPlain = !!record.plainLyrics?.trim()
	const detailParts = [hasSynced ? 'LRC' : '', hasPlain ? 'texto' : ''].filter(Boolean)
	if (record.instrumental) detailParts.push('instrumental')

	return {
		id: String(record.id ?? `${record.trackName}-${record.artistName}`),
		title: record.trackName,
		subtitle: [record.artistName, record.albumName, formatDuration(record.duration)]
			.filter(Boolean)
			.join(' · '),
		detail: detailParts.join(' + ') || 'sem letra disponível',
		data: record,
	}
}

async function fetchJson(url: string): Promise<unknown | null> {
	try {
		const res = await fetch(url, { headers: { Accept: 'application/json' } })
		if (!res.ok) return null
		return await res.json()
	} catch {
		return null
	}
}

export const lrclibPlugin: KaryPlugin = {
	id: 'lyrics.lrclib',
	name: 'Buscar letra no LRCLIB',
	description:
		'Busca por título/artista e importa letra sincronizada quando disponível. Envia apenas os parâmetros da busca.',
	category: 'lyrics',
	version: '1.0.0',
	runtime: ['online'],

	fields: (ctx) => [
		{
			key: 'title',
			label: 'Título',
			type: 'text',
			placeholder: 'Nome da música',
			defaultValue: ctx.project.metadata.title ?? '',
			required: true,
		},
		{
			key: 'artist',
			label: 'Artista',
			type: 'text',
			placeholder: 'Nome do artista',
			defaultValue: ctx.project.metadata.artist ?? '',
			required: true,
		},
		{
			key: 'duration',
			label: 'Duração (s)',
			type: 'number',
			placeholder: 'Opcional',
			defaultValue: ctx.durationSeconds ? Math.round(ctx.durationSeconds) : '',
		},
	],

	async run(params: Record<string, PluginValue>, _ctx: PluginContext): Promise<PluginResult> {
		const title = String(params.title ?? '').trim()
		const artist = String(params.artist ?? '').trim()
		const duration = Number(params.duration ?? 0)

		if (!title && !artist) {
			return { kind: 'message', message: 'Informe título e/ou artista.', tone: 'error' }
		}

		const encoded = (value: string) => encodeURIComponent(value)
		const records: LrclibRecord[] = []

		if (title && artist && duration >= 1 && duration <= 3600) {
			const exact = await fetchJson(
				`https://lrclib.net/api/get?track_name=${encoded(title)}&artist_name=${encoded(artist)}&duration=${Math.round(duration)}`,
			)
			if (exact && !Array.isArray(exact)) records.push(exact as LrclibRecord)
		}

		if (records.length === 0) {
			const query = new URLSearchParams()
			if (title) query.set('track_name', title)
			if (artist) query.set('artist_name', artist)
			const found = await fetchJson(`https://lrclib.net/api/search?${query.toString()}`)
			if (Array.isArray(found)) records.push(...(found as LrclibRecord[]))
		}

		if (records.length === 0) {
			return {
				kind: 'message',
				message:
					'Nenhuma letra encontrada. Verifique título/artista ou use a importação de arquivo.',
				tone: 'error',
			}
		}

		const options = records.slice(0, 20).map(toOption)
		return { kind: 'options', title: 'Resultados do LRCLIB', options }
	},

	choose(option: PluginOption, ctx: PluginContext): PluginResult {
		if (option.id === 'confirm-import') {
			const data = option.data as {
				which: ActiveLyrics
				text: string
				timings?: LineTiming[]
				source: string
			}
			ctx.applyLyrics(data.which, data.text, data.timings, data.source)
			return {
				kind: 'message',
				message: 'Letra importada. Confira a sincronia antes de exportar.',
				tone: 'success',
			}
		}
		if (option.id === 'cancel-import') return { kind: 'message', message: 'Importação cancelada.' }
		const record = option.data as LrclibRecord
		const source = record.id ? `https://lrclib.net/api/get/${record.id}` : 'LRCLIB'
		let text = ''
		let timings: LineTiming[] | undefined
		if (record.syncedLyrics?.trim()) {
			const doc = parseLrc(record.syncedLyrics)
			if (doc.text.trim()) {
				text = doc.text
				timings = doc.timings.length ? doc.timings : undefined
			}
		}
		if (!text && record.plainLyrics?.trim()) text = record.plainLyrics
		if (text) {
			return {
				kind: 'options',
				title: `Confirmar importação para ${ctx.activeLyrics === 'parody' ? 'paródia' : 'original'}?`,
				hint: `Prévia: ${text.slice(0, 1000)}${text.length > 1000 ? '…' : ''}`,
				options: [
					{
						id: 'confirm-import',
						title: timings ? 'Aplicar letra sincronizada' : 'Aplicar letra sem tempos',
						data: { which: ctx.activeLyrics, text, timings, source },
					},
					{ id: 'cancel-import', title: 'Cancelar', data: null },
				],
			}
		}

		return {
			kind: 'message',
			message: 'Esse resultado não contém letra disponível.',
			tone: 'error',
		}
	},
}
