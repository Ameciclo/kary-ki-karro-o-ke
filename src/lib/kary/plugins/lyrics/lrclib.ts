import { parseLrc } from '$lib/kary/lyrics/lrc'
import type { KaryPlugin, PluginContext, PluginOption, PluginResult, PluginValue } from '../types'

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
		const record = option.data as LrclibRecord
		const source = record.id ? `https://lrclib.net/api/get/${record.id}` : 'LRCLIB'

		if (record.syncedLyrics?.trim()) {
			const doc = parseLrc(record.syncedLyrics)
			if (doc.text.trim()) {
				ctx.applyLyrics(
					ctx.activeLyrics,
					doc.text,
					doc.timings.length ? doc.timings : undefined,
					source,
				)
				return {
					kind: 'message',
					message: `Letra sincronizada importada (${doc.timings.length} linha(s)). Revise os tempos antes de exportar.`,
					tone: 'success',
				}
			}
		}

		if (record.plainLyrics?.trim()) {
			ctx.applyLyrics(ctx.activeLyrics, record.plainLyrics, undefined, source)
			return {
				kind: 'message',
				message: 'Letra importada sem tempos. Use a aba Sincronia para marcar as linhas.',
				tone: 'success',
			}
		}

		return {
			kind: 'message',
			message: 'Esse resultado não contém letra disponível.',
			tone: 'error',
		}
	},
}
