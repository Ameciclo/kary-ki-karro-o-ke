/**
 * OPFS-based project storage.
 *
 * Projects live under a root "projects/" directory in OPFS, each identified
 * by a random UUID. Structure:
 *
 *   projects/<uuid>/
 *     project.kdl   — serialized Project data
 *     <media-uuid>.<ext>  — media files
 *
 * The most-recently-opened project ID is persisted in localStorage so the
 * app can resume on reload.
 */

import { browser } from '$app/environment'
import type { Project } from './kary'
import { deserializeProject, serializeProject } from './kdl'
import {
	acervoEntryToProject,
	acervoSourceId,
	applyAcervoEntryToProject,
	findAcervoAsset,
	parseAcervoEntries,
	type AcervoEntry,
} from './import/acervo'
import { convertKleproj, isKleprojFile, parseKleproj } from './import/kleproj'
import { resolveKleprojMedia } from './import/kleproj-media'
import { looksLikeLrc, parseLrc } from './lyrics/lrc'
import { emptyProjectChecklist, getProjectChecklist, type ProjectChecklist } from './checklist'

const PROJECTS_DIR = 'projects'
const PROJECT_FILE = 'project.kdl'
const LAST_PROJECT_KEY = 'lastOpenedProject'

// ---------------------------------------------------------------------------
// Directory helpers
// ---------------------------------------------------------------------------

/**
 * Whether the browser allows the origin-private filesystem this app depends on.
 * Private/incognito windows (notably Firefox) may block it with a SecurityError.
 */
export async function opfsAvailable(): Promise<boolean> {
	try {
		await navigator.storage.getDirectory()
		return true
	} catch {
		return false
	}
}

async function getProjectsDir(): Promise<FileSystemDirectoryHandle> {
	const root = await navigator.storage.getDirectory()
	return root.getDirectoryHandle(PROJECTS_DIR, { create: true })
}

async function getProjectDir(projectId: string): Promise<FileSystemDirectoryHandle> {
	const projects = await getProjectsDir()
	return projects.getDirectoryHandle(projectId, { create: true })
}

// ---------------------------------------------------------------------------
// Project CRUD
// ---------------------------------------------------------------------------

export function generateProjectId(): string {
	return crypto.randomUUID()
}

/** Create a new project directory and write the initial project.kdl. */
export async function createProject(projectId: string, project: Project): Promise<void> {
	const dir = await getProjectDir(projectId)
	const handle = await dir.getFileHandle(PROJECT_FILE, { create: true })
	const writable = await handle.createWritable()
	await writable.write(serializeProject(project))
	await writable.close()
}

/** Save (overwrite) the project.kdl for an existing project. */
export async function saveProject(projectId: string, project: Project): Promise<void> {
	const dir = await getProjectDir(projectId)
	const handle = await dir.getFileHandle(PROJECT_FILE, { create: true })
	const writable = await handle.createWritable()
	await writable.write(serializeProject(project))
	await writable.close()
}

/** Load a project from OPFS by ID. Returns null if not found. */
export async function loadProject(
	projectId: string,
): Promise<{ project: Project; mediaFiles: Map<string, File> } | null> {
	try {
		const dir = await getProjectDir(projectId)
		const handle = await dir.getFileHandle(PROJECT_FILE)
		const file = await handle.getFile()
		const text = await file.text()
		const project = deserializeProject(text)

		// Collect media files from the directory
		const mediaFiles = new Map<string, File>()
		for await (const [name, entry] of dir.entries()) {
			if (name === PROJECT_FILE) continue
			if (entry.kind === 'file') {
				const mediaFile = await (entry as FileSystemFileHandle).getFile()
				mediaFiles.set(name, mediaFile)
			}
		}

		return { project, mediaFiles }
	} catch {
		return null
	}
}

/** List all project IDs stored in OPFS. */
export async function listProjects(): Promise<string[]> {
	const projects = await getProjectsDir()
	const ids: string[] = []
	for await (const [name, entry] of projects.entries()) {
		if (entry.kind === 'directory') {
			ids.push(name)
		}
	}
	return ids
}

/** Delete a project directory and all its contents. */
export async function deleteProject(projectId: string): Promise<void> {
	const projects = await getProjectsDir()
	await projects.removeEntry(projectId, { recursive: true })
	if (getLastOpenedProject() === projectId) {
		clearLastOpenedProject()
	}
}

// ---------------------------------------------------------------------------
// Media file management
// ---------------------------------------------------------------------------

/** Copy a file into a project directory under the given filename. */
export async function addMediaToProject(
	projectId: string,
	filename: string,
	data: File | Blob,
): Promise<void> {
	const dir = await getProjectDir(projectId)
	const handle = await dir.getFileHandle(filename, { create: true })
	const writable = await handle.createWritable()
	await writable.write(data)
	await writable.close()
}

/**
 * Move temp OPFS files (from wizard) into a project directory.
 * Returns a mapping of old temp paths to new project-relative paths.
 */
export async function moveTempMediaToProject(
	projectId: string,
	tempFiles: { path: string; name: string; type: string; kind: string }[],
): Promise<void> {
	const root = await navigator.storage.getDirectory()
	const dir = await getProjectDir(projectId)

	for (const tf of tempFiles) {
		try {
			const tempHandle = await root.getFileHandle(tf.path)
			const tempFile = await tempHandle.getFile()

			// Write to project directory
			const projHandle = await dir.getFileHandle(tf.path, { create: true })
			const writable = await projHandle.createWritable()
			await writable.write(tempFile)
			await writable.close()

			// Remove the temp file
			await root.removeEntry(tf.path)
		} catch (e) {
			console.error(`Failed to move temp file ${tf.path}:`, e)
		}
	}
}

// ---------------------------------------------------------------------------
// Last-opened project tracking
// ---------------------------------------------------------------------------

export function getLastOpenedProject(): string | null {
	if (!browser) return null
	return localStorage.getItem(LAST_PROJECT_KEY)
}

export function setLastOpenedProject(projectId: string): void {
	if (!browser) return
	localStorage.setItem(LAST_PROJECT_KEY, projectId)
}

export function clearLastOpenedProject(): void {
	if (!browser) return
	localStorage.removeItem(LAST_PROJECT_KEY)
}

// ---------------------------------------------------------------------------
// Export / import .kary archive
// ---------------------------------------------------------------------------

/**
 * Package a project from OPFS into a .kary zip archive (Blob).
 * Reads project.kdl + all media files from the project directory.
 */
export async function exportProjectAsKary(projectId: string): Promise<Blob> {
	const { zip } = await import('fflate')
	const dir = await getProjectDir(projectId)
	const files: Record<string, Uint8Array> = {}

	for await (const [name, entry] of dir.entries()) {
		if (entry.kind === 'file') {
			const file = await (entry as FileSystemFileHandle).getFile()
			files[name] = new Uint8Array(await file.arrayBuffer())
		}
	}

	return new Promise((resolve, reject) => {
		zip(files, { level: 1 }, (err, data) => {
			if (err) reject(err)
			else resolve(new Blob([data as unknown as ArrayBuffer], { type: 'application/zip' }))
		})
	})
}

function isFlatFileName(path: string): boolean {
	if (!path) return false
	if (path === '.' || path === '..') return false
	if (path.includes('/') || path.includes('\\')) return false
	return true
}

function getRequiredMediaPaths(project: Project): string[] {
	const refs = new Set<string>()

	for (const layer of project.layers) {
		if ((layer.kind === 'video' || layer.kind === 'image') && layer.path) {
			refs.add(layer.path)
		}
	}

	for (const track of project.audio) {
		if (track.path) {
			refs.add(track.path)
		}
	}

	return [...refs]
}

async function writeProjectToOpfs(
	project: Project,
	media: Map<string, Uint8Array | Blob> = new Map(),
): Promise<string> {
	const projectId = generateProjectId()
	const projects = await getProjectsDir()
	const projectDir = await projects.getDirectoryHandle(projectId, { create: true })

	try {
		const kdlBytes = new TextEncoder().encode(serializeProject(project))
		const projectHandle = await projectDir.getFileHandle(PROJECT_FILE, { create: true })
		const projectWritable = await projectHandle.createWritable()
		await projectWritable.write(kdlBytes as Uint8Array<ArrayBuffer>)
		await projectWritable.close()

		for (const [name, content] of media) {
			if (!isFlatFileName(name)) {
				throw new Error(`Nome de arquivo de mídia inválido: ${name}`)
			}
			const handle = await projectDir.getFileHandle(name, { create: true })
			const writable = await handle.createWritable()
			if (content instanceof Blob) {
				await writable.write(content)
			} else {
				await writable.write(content as Uint8Array<ArrayBuffer>)
			}
			await writable.close()
		}
	} catch (error) {
		await projects.removeEntry(projectId, { recursive: true }).catch(() => {
			// Ignore cleanup failures and surface the original error below.
		})
		throw error
	}

	return projectId
}

interface KaryArchiveData {
	project: Project
	files: Map<string, Uint8Array>
}

async function readKaryArchive(bytes: Uint8Array): Promise<KaryArchiveData> {
	const { strFromU8, unzipSync } = await import('fflate')

	let archive: Record<string, Uint8Array>
	try {
		archive = unzipSync(bytes)
	} catch {
		throw new Error('Invalid .kary archive: failed to read zip contents.')
	}

	if (!(PROJECT_FILE in archive)) {
		throw new Error('Invalid .kary archive: missing project.kdl.')
	}

	for (const name of Object.keys(archive)) {
		if (!isFlatFileName(name)) {
			throw new Error(`Invalid .kary archive entry: ${name}`)
		}
	}

	let project: Project
	try {
		project = deserializeProject(strFromU8(archive[PROJECT_FILE]))
	} catch {
		throw new Error('Invalid .kary archive: project.kdl is malformed.')
	}

	const requiredMediaPaths = getRequiredMediaPaths(project)
	const missing = requiredMediaPaths.filter((path) => !(path in archive))
	if (missing.length > 0) {
		const preview = missing.slice(0, 3).join(', ')
		const suffix = missing.length > 3 ? ` (+${missing.length - 3} more)` : ''
		throw new Error(`Invalid .kary archive: missing media files (${preview}${suffix}).`)
	}

	const files = new Map<string, Uint8Array>()
	for (const [name, content] of Object.entries(archive)) {
		if (name === PROJECT_FILE) continue
		files.set(name, content)
	}
	return { project, files }
}

async function importKaryBytes(bytes: Uint8Array): Promise<string> {
	const { project, files } = await readKaryArchive(bytes)
	return writeProjectToOpfs(project, files)
}

/** Import a .kary zip file into OPFS, returning the new project ID. */
export async function importKaryFile(file: File): Promise<string> {
	const bytes = new Uint8Array(await file.arrayBuffer())
	return importKaryBytes(bytes)
}

// ---------------------------------------------------------------------------
// karlyriceditor .kleproj / .keproj import
// ---------------------------------------------------------------------------

function flatBasename(path: string): string {
	const normalized = path.replace(/\\/g, '/')
	const idx = normalized.lastIndexOf('/')
	return idx >= 0 ? normalized.slice(idx + 1) : normalized
}

function collectAuxMedia(auxFiles: File[]): Promise<Map<string, Uint8Array>> {
	return (async () => {
		const media = new Map<string, Uint8Array>()
		for (const file of auxFiles) {
			const name = flatBasename(file.name)
			if (!name) continue
			media.set(name, new Uint8Array(await file.arrayBuffer()))
		}
		return media
	})()
}

async function importKleprojBytes(
	bytes: Uint8Array,
	auxMedia: Map<string, Uint8Array>,
	fallbackTitle?: string,
): Promise<{ projectId: string; warnings: string[] }> {
	const data = parseKleproj(bytes)
	const title = (data.fields.get(5) ?? '').trim() || fallbackTitle
	const matched = resolveKleprojMedia(data, auxMedia, { title })
	const result = convertKleproj(data, matched.media, fallbackTitle, {
		mediaAliases: matched.aliases,
		cover: matched.cover,
	})
	const projectId = await writeProjectToOpfs(result.project, result.files)
	return { projectId, warnings: result.warnings }
}

/** Import a .kleproj/.keproj file, attaching matching auxiliary media files. */
export async function importKleprojFile(
	projectFile: File,
	auxFiles: File[] = [],
): Promise<{ projectId: string; warnings: string[] }> {
	const bytes = new Uint8Array(await projectFile.arrayBuffer())
	const auxMedia = await collectAuxMedia(auxFiles)
	const fallbackTitle = projectFile.name.replace(/\.(kleproj|keproj)$/i, '')
	return importKleprojBytes(bytes, auxMedia, fallbackTitle)
}

// ---------------------------------------------------------------------------
// Acervo (catalog.json / acervo zip) import
// ---------------------------------------------------------------------------

export interface AcervoImportResult {
	created: string[]
	skipped: number
	total: number
	errors: { name: string; message: string }[]
}

function normalizeArchivePath(path: string): string {
	return path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
}

function findCatalogPath(archive: Map<string, Uint8Array>): string | null {
	if (archive.has('catalog.json')) return 'catalog.json'
	const matches = [...archive.keys()]
		.filter((path) => path.toLowerCase().endsWith('/catalog.json') || path === 'catalog.json')
		.sort((a, b) => a.split('/').length - b.split('/').length)
	return matches[0] ?? null
}

function findArchiveAsset(
	archive: Map<string, Uint8Array>,
	assetPath: string | undefined,
	slug: string | undefined,
): string | null {
	if (!assetPath) return null
	const clean = normalizeArchivePath(assetPath)
	const candidates: string[] = []
	if (slug) {
		candidates.push(`parodies/${slug}/${clean}`)
		if (!clean.startsWith('assets/')) candidates.push(`parodies/${slug}/assets/${clean}`)
	}
	candidates.push(clean)
	for (const candidate of candidates) {
		if (archive.has(candidate)) return candidate
	}
	const suffixMatches = [...archive.keys()].filter(
		(path) => path === clean || path.endsWith(`/${clean}`),
	)
	if (suffixMatches.length > 0) {
		return suffixMatches.sort((a, b) => a.length - b.length)[0]
	}
	const base = clean.split('/').pop()?.toLowerCase()
	if (!base) return null
	const baseMatches = [...archive.keys()].filter((path) => {
		const parts = path.split('/')
		return parts[parts.length - 1].toLowerCase() === base
	})
	return baseMatches.length === 1 ? baseMatches[0] : null
}

function uniqueFlatMediaName(desired: string, used: Set<string>): string {
	const base = flatBasename(desired) || 'media'
	const dot = base.lastIndexOf('.')
	const stem = dot > 0 ? base.slice(0, dot) : base
	const ext = dot > 0 ? base.slice(dot) : ''
	let candidate = base
	let counter = 2
	while (used.has(candidate.toLowerCase())) {
		candidate = `${stem}-${counter}${ext}`
		counter++
	}
	used.add(candidate.toLowerCase())
	return candidate
}

async function getExistingProjectSources(): Promise<Map<string, string>> {
	const result = new Map<string, string>()
	const ids = await listProjects()
	const projects = await getProjectsDir()
	for (const id of ids) {
		try {
			const dir = await projects.getDirectoryHandle(id)
			const handle = await dir.getFileHandle(PROJECT_FILE)
			const file = await handle.getFile()
			const project = deserializeProject(await file.text())
			if (project.metadata.source) result.set(project.metadata.source, id)
		} catch {
			// Ignore unreadable entries; they will be treated as new projects.
		}
	}
	return result
}

async function importAcervoBytes(bytes: Uint8Array): Promise<AcervoImportResult> {
	const { strFromU8, unzipSync } = await import('fflate')
	const isZip = bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b

	let entries: AcervoEntry[]
	let archive: Map<string, Uint8Array> | null = null

	if (isZip) {
		let rawArchive: Record<string, Uint8Array>
		try {
			rawArchive = unzipSync(bytes)
		} catch {
			throw new Error('ZIP inválido: não foi possível ler o acervo.')
		}
		archive = new Map()
		for (const [path, content] of Object.entries(rawArchive)) {
			const normalized = normalizeArchivePath(path)
			if (!rawArchive[path].length && path.endsWith('/')) continue
			archive.set(normalized, content)
		}

		const catalogPath = findCatalogPath(archive)
		if (catalogPath) {
			const content = archive.get(catalogPath)
			if (!content) throw new Error('Não foi possível ler catalog.json do acervo.')
			entries = parseAcervoEntries(strFromU8(content))
		} else {
			const collected: AcervoEntry[] = []
			for (const [path, content] of archive) {
				if (!/(^|\/)metadata\.json$/i.test(path)) continue
				try {
					collected.push(...parseAcervoEntries(strFromU8(content)))
				} catch {
					// Skip unrelated metadata.json files.
				}
			}
			if (collected.length === 0) {
				throw new Error('O ZIP não contém catalog.json nem fichas do acervo.')
			}
			entries = collected
		}
	} else {
		entries = parseAcervoEntries(new TextDecoder().decode(bytes))
	}

	const existingSources = await getExistingProjectSources()
	const result: AcervoImportResult = {
		created: [],
		skipped: 0,
		total: entries.length,
		errors: [],
	}

	for (const entry of entries) {
		const source = acervoSourceId(entry)
		if (existingSources.has(source)) {
			result.skipped++
			continue
		}

		try {
			// A ready-made .kary project inside the archive takes precedence, but
			// extras present in the archive (cover, audio, LRC) still enrich it.
			let imported: KaryArchiveData | null = null
			const karyAsset = findAcervoAsset(entry, ['kary_project'])
			const karyPath = archive ? findArchiveAsset(archive, karyAsset?.path, entry.slug) : null
			if (archive && karyPath) {
				const karyBytes = archive.get(karyPath)
				if (karyBytes) imported = await readKaryArchive(karyBytes)
			}

			const usedNames = new Set<string>()
			if (imported) {
				for (const name of imported.files.keys()) usedNames.add(name.toLowerCase())
			}

			const media = new Map<string, Uint8Array>()
			let lyrics: string | undefined
			let timing: ReturnType<typeof parseLrc>['timings'] | undefined
			let audio: { path: string; name: string } | undefined
			let cover: { path: string; name: string } | undefined

			if (archive) {
				const timedAsset = findAcervoAsset(entry, ['timed_lyrics'])
				const timedPath = findArchiveAsset(archive, timedAsset?.path, entry.slug)
				if (timedPath) {
					const content = archive.get(timedPath)
					if (content) {
						const text = strFromU8(content)
						if (looksLikeLrc(text)) {
							const doc = parseLrc(text)
							lyrics = doc.text || entry.lyrics
							timing = doc.timings
						} else if (!entry.lyrics && text.trim()) {
							lyrics = text
						}
					}
				}

				const audioAsset = findAcervoAsset(entry, [
					'instrumental',
					'karaoke_audio',
					'sung_audio',
					'original_audio',
				])
				const audioPath = findArchiveAsset(archive, audioAsset?.path, entry.slug)
				if (audioPath) {
					const content = archive.get(audioPath)
					if (content) {
						const name = uniqueFlatMediaName(audioPath, usedNames)
						media.set(name, content)
						audio = { path: name, name: flatBasename(audioPath) }
					}
				}

				const coverAsset = findAcervoAsset(entry, ['cover'])
				const coverPath = findArchiveAsset(archive, coverAsset?.path, entry.slug)
				if (coverPath) {
					const content = archive.get(coverPath)
					if (content) {
						const name = uniqueFlatMediaName(coverPath, usedNames)
						media.set(name, content)
						cover = { path: name, name: flatBasename(coverPath) }
					}
				}
			}

			let project: Project
			let files: Map<string, Uint8Array>
			if (imported) {
				project = imported.project
				files = imported.files
				applyAcervoEntryToProject(project, entry, { lyrics, timing, audio, cover })
				for (const [name, content] of media) {
					if (!files.has(name)) files.set(name, content)
				}
			} else {
				project = acervoEntryToProject(entry, { lyrics, timing, audio, cover })
				files = media
			}

			const projectId = await writeProjectToOpfs(project, files)
			existingSources.set(source, projectId)
			result.created.push(projectId)
		} catch (error) {
			result.errors.push({
				name: entry.title || entry.slug || 'paródia',
				message: error instanceof Error ? error.message : String(error),
			})
		}
	}
	return result
}

/** Import an acervo catalog.json (or zip with catalog/metadata + assets). */
export async function importAcervoFile(file: File): Promise<AcervoImportResult> {
	const bytes = new Uint8Array(await file.arrayBuffer())
	return importAcervoBytes(bytes)
}

// ---------------------------------------------------------------------------
// Unified project file import
// ---------------------------------------------------------------------------

export interface ProjectImportResult {
	created: string[]
	skipped: number
	warnings: string[]
	errors: { name: string; message: string }[]
}

function isZipBytes(bytes: Uint8Array): boolean {
	return bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b
}

/**
 * Import one or more project files: `.kary`, `.kleproj`/`.keproj` (with any
 * selected auxiliary media files) or an acervo `.zip`. Multiple files can be
 * selected together, e.g. a `.kleproj` plus its audio/video/image assets.
 */
export async function importProjectFiles(files: File[]): Promise<ProjectImportResult> {
	const projectExtensions = /\.(kary|kleproj|keproj|zip)$/i
	const auxFiles = files.filter((file) => !projectExtensions.test(file.name))
	const primaryFiles = files.filter((file) => projectExtensions.test(file.name))

	const result: ProjectImportResult = {
		created: [],
		skipped: 0,
		warnings: [],
		errors: [],
	}

	if (primaryFiles.length === 0) {
		const message = 'Selecione um arquivo .kary, .kleproj, .keproj ou um ZIP do acervo.'
		result.errors.push({
			name: files[0]?.name ?? '',
			message,
		})
		return result
	}

	const auxMedia = await collectAuxMedia(auxFiles)

	for (const file of primaryFiles) {
		try {
			const lower = file.name.toLowerCase()
			if (isKleprojFile(file.name)) {
				const bytes = new Uint8Array(await file.arrayBuffer())
				const fallbackTitle = file.name.replace(/\.(kleproj|keproj)$/i, '')
				const imported = await importKleprojBytes(bytes, auxMedia, fallbackTitle)
				result.created.push(imported.projectId)
				result.warnings.push(...imported.warnings)
			} else if (lower.endsWith('.kary')) {
				const projectId = await importKaryFile(file)
				result.created.push(projectId)
			} else if (lower.endsWith('.zip')) {
				const bytes = new Uint8Array(await file.arrayBuffer())
				if (!isZipBytes(bytes)) {
					throw new Error('Arquivo ZIP inválido.')
				}
				const { unzipSync } = await import('fflate')
				let isKary = false
				try {
					const archive = unzipSync(bytes)
					isKary = PROJECT_FILE in archive
				} catch {
					throw new Error('ZIP inválido: não foi possível ler o arquivo.')
				}
				if (isKary) {
					const projectId = await importKaryBytes(bytes)
					result.created.push(projectId)
				} else {
					const acervo = await importAcervoBytes(bytes)
					result.created.push(...acervo.created)
					result.skipped += acervo.skipped
					result.errors.push(...acervo.errors)
				}
			} else {
				throw new Error('Formato de projeto não suportado.')
			}
		} catch (error) {
			result.errors.push({
				name: file.name,
				message: error instanceof Error ? error.message : String(error),
			})
		}
	}

	return result
}

// ---------------------------------------------------------------------------
// Project metadata summary (for listing on home page)
// ---------------------------------------------------------------------------

export interface ProjectSummary {
	id: string
	title: string
	artist: string
	parodyTitle?: string
	parodyArtist?: string
	/** Last-modified time of project.kdl in OPFS (epoch ms). 0 if unknown. */
	modifiedAt: number
	/** Content checklist shown as icons in the project list. */
	checklist: ProjectChecklist
}

/** Load just the metadata for all projects (for the home page listing). */
export async function listProjectSummaries(): Promise<ProjectSummary[]> {
	const ids = await listProjects()
	const summaries: ProjectSummary[] = []

	for (const id of ids) {
		try {
			const projects = await getProjectsDir()
			const dir = await projects.getDirectoryHandle(id)
			const handle = await dir.getFileHandle(PROJECT_FILE)
			const file = await handle.getFile()
			const text = await file.text()
			const project = deserializeProject(text)
			summaries.push({
				id,
				title: project.metadata.title,
				artist: project.metadata.artist,
				parodyTitle: project.metadata.parodyTitle,
				parodyArtist: project.metadata.parodyArtist,
				modifiedAt: file.lastModified,
				checklist: getProjectChecklist(project),
			})
		} catch {
			// Skip corrupted projects
			summaries.push({
				id,
				title: '(corrupted)',
				artist: '',
				modifiedAt: 0,
				checklist: emptyProjectChecklist(),
			})
		}
	}

	return summaries
}
