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

/** Import a .kary zip file into OPFS, returning the new project ID. */
export async function importKaryFile(file: File): Promise<string> {
	const { strFromU8, unzipSync } = await import('fflate')
	const bytes = new Uint8Array(await file.arrayBuffer())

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

	const projectId = generateProjectId()
	const projects = await getProjectsDir()
	const projectDir = await projects.getDirectoryHandle(projectId, { create: true })

	try {
		for (const [name, content] of Object.entries(archive)) {
			const handle = await projectDir.getFileHandle(name, { create: true })
			const writable = await handle.createWritable()
			await writable.write(content as Uint8Array<ArrayBuffer>)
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
			})
		} catch {
			// Skip corrupted projects
			summaries.push({ id, title: '(corrupted)', artist: '', modifiedAt: 0 })
		}
	}

	return summaries
}
