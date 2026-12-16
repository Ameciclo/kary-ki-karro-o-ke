import { browser } from '$app/environment'
import { writable } from 'svelte/store'

export const newProjectData = $state({
	title: '',
	artist: '',
	creator: '',
	parodyTitle: '',
	parodyArtist: '',
})

export interface TempOpfsFile {
	id: string
	path: string
	name: string
	type: string
	kind: 'audio' | 'video' | 'image'
	size: number
}

const tempOpfsFilesKey = 'tempOpfsFiles'

function loadTempOpfsFiles(): Record<string, TempOpfsFile> {
	if (browser) {
		const stored = localStorage.getItem(tempOpfsFilesKey)
		if (stored) {
			try {
				return JSON.parse(stored)
			} catch (e) {
				console.error('Failed to parse temp OPFS files from localStorage:', e)
			}
		}
	}
	return {}
}

export const tempOpfsFiles = writable<Record<string, TempOpfsFile>>(loadTempOpfsFiles())

tempOpfsFiles.subscribe((value) => {
	if (browser) {
		localStorage.setItem(tempOpfsFilesKey, JSON.stringify(value))
	}
})

const mimeToExtension: Record<string, string> = {
	'audio/mpeg': 'mp3',
	'audio/wav': 'wav',
	'audio/flac': 'flac',
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/gif': 'gif',
	'video/mp4': 'mp4',
	'video/webm': 'webm',
}

export function newTempOpfsFile(file: File): TempOpfsFile {
	const id = crypto.randomUUID()
	const ext =
		mimeToExtension[file.type] ?? file.name.split('.').pop() ?? file.type.split('/')[1] ?? 'bin'
	const tempFile: TempOpfsFile = {
		id,
		path: `${id}.${ext}`,
		name: file.name,
		type: file.type,
		kind: file.type.split('/')[0] as 'audio' | 'video' | 'image',
		size: file.size,
	}
	return tempFile
}
