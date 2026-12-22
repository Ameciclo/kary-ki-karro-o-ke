#!/usr/bin/env bun
/**
 * Batch-convert karlyriceditor projects (.kleproj / .keproj) into .kary files.
 *
 * Usage:
 *   bun scripts/convert-kleproj.ts <input-dir> [output-dir]
 *
 * Scans <input-dir> recursively, converts every project found, pairs referenced
 * audio/video/images with the available media in the same tree (including
 * renamed files), attaches a cover image matched by title when available, and
 * writes `<title>.kary` archives plus `manifest.json` into <output-dir>
 * (default: `<input-dir>/kary-output`).
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, relative, resolve } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { convertKleproj, isKleprojFile, parseKleproj } from '../src/lib/kary/import/kleproj'
import { resolveKleprojMedia } from '../src/lib/kary/import/kleproj-media'
import { parseLyrics } from '../src/lib/kary/lyrics/parser'
import { basenameFromMediaPath, mediaKindOfFileName } from '../src/lib/kary/import/media-match'
import { serializeProject } from '../src/lib/kary/kdl'

interface IndexedFile {
	path: string
	name: string
}

interface ManifestEntry {
	source: string
	output: string
	title: string
	artist: string
	lyricLines: number
	timingLines: number
	audio: string[]
	images: string[]
	videos: string[]
	matches: {
		kind: string
		source: string
		reference?: string
		matched: string
		score: number
		reason: string
	}[]
	warnings: string[]
}

interface ManifestError {
	source: string
	error: string
}

function walk(dir: string, skipDir: string, files: IndexedFile[] = []): IndexedFile[] {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name)
		if (entry.isDirectory()) {
			if (resolve(full) === skipDir) continue
			walk(full, skipDir, files)
		} else if (entry.isFile()) {
			files.push({ path: full, name: entry.name })
		}
	}
	return files
}

function slugify(value: string): string {
	return (
		value
			.normalize('NFD')
			.replace(/[\u0300-\u036f]/g, '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'projeto'
	)
}

function uniqueOutputName(base: string, used: Set<string>): string {
	let candidate = `${base}.kary`
	let counter = 2
	while (used.has(candidate.toLowerCase())) {
		candidate = `${base}-${counter}.kary`
		counter++
	}
	used.add(candidate.toLowerCase())
	return candidate
}

function round3(value: number): number {
	return Math.round(value * 1000) / 1000
}

function main(): void {
	const args = process.argv.slice(2).filter((arg) => arg !== '--')
	const [inputArg, outputArg] = args
	if (!inputArg) {
		console.error('Uso: bun scripts/convert-kleproj.ts <pasta-entrada> [pasta-saida]')
		process.exit(1)
	}

	const inputDir = resolve(inputArg)
	if (!existsSync(inputDir) || !statSync(inputDir).isDirectory()) {
		console.error(`Pasta não encontrada: ${inputDir}`)
		process.exit(1)
	}

	const outputDir = resolve(outputArg ?? join(inputDir, 'kary-output'))
	mkdirSync(outputDir, { recursive: true })

	const allFiles = walk(inputDir, outputDir)
	const projects = allFiles.filter((file) => isKleprojFile(file.name))
	if (projects.length === 0) {
		console.log('Nenhum arquivo .kleproj/.keproj encontrado.')
		return
	}

	// Index auxiliary media by basename. Projects are excluded; thumbnails are
	// still indexed for reference matching but ignored by cover title matching.
	const auxPaths = new Map<string, string>()
	for (const file of allFiles) {
		if (isKleprojFile(file.name)) continue
		if (!mediaKindOfFileName(file.name)) continue
		if (!auxPaths.has(file.name)) auxPaths.set(file.name, file.path)
	}

	const usedNames = new Set<string>()
	const manifest: {
		generatedAt: string
		projects: ManifestEntry[]
		errors: ManifestError[]
	} = {
		generatedAt: new Date().toISOString(),
		projects: [],
		errors: [],
	}

	let converted = 0
	let failed = 0
	let warningsCount = 0

	for (const projectFile of projects) {
		const sourceRel = relative(inputDir, projectFile.path)
		try {
			const bytes = new Uint8Array(readFileSync(projectFile.path))
			const data = parseKleproj(bytes)
			const fallbackTitle = basename(projectFile.name, extname(projectFile.name))
			const title = (data.fields.get(5) ?? '').trim() || fallbackTitle

			const resolvedMedia = resolveKleprojMedia(data, auxPaths, { title })
			const mediaBytes = new Map<string, Uint8Array>()
			for (const [name, filePath] of resolvedMedia.media) {
				mediaBytes.set(name, new Uint8Array(readFileSync(filePath)))
			}

			const result = convertKleproj(data, mediaBytes, fallbackTitle, {
				mediaAliases: resolvedMedia.aliases,
				cover: resolvedMedia.cover,
			})

			const outputTitle = result.project.metadata.title || fallbackTitle
			const outputName = uniqueOutputName(slugify(outputTitle), usedNames)
			const archiveEntries: Record<string, Uint8Array> = {
				'project.kdl': strToU8(serializeProject(result.project)),
			}
			for (const [name, content] of result.files) {
				archiveEntries[name] = content
			}
			writeFileSync(join(outputDir, outputName), zipSync(archiveEntries, { level: 1 }))

			const lyricLines = parseLyrics(result.project.lyrics).nodes.filter(
				(node) => node.type === 'lyric',
			).length
			const matches = resolvedMedia.matches.map((match) => ({
				kind: match.kind,
				source: match.source,
				...(match.reference ? { reference: basenameFromMediaPath(match.reference) } : {}),
				matched: match.matched,
				score: round3(match.score),
				reason: match.reason,
			}))

			manifest.projects.push({
				source: sourceRel,
				output: outputName,
				title: result.project.metadata.title,
				artist: result.project.metadata.artist,
				lyricLines,
				timingLines: result.project.timing.length,
				audio: result.project.audio.map((entry) => entry.path),
				images: result.project.layers
					.filter((layer) => layer.kind === 'image')
					.map((layer) => layer.path),
				videos: result.project.layers
					.filter((layer) => layer.kind === 'video')
					.map((layer) => layer.path),
				matches,
				warnings: result.warnings,
			})

			converted++
			warningsCount += result.warnings.length
			console.log(`✓ ${sourceRel} → ${outputName}`)
			const audioMatch = matches.find((match) => match.kind === 'audio')
			const coverMatch = matches.find((match) => match.kind === 'image' && match.source === 'cover')
			const imageMatch = matches.find(
				(match) => match.kind === 'image' && match.source === 'reference',
			)
			const parts = [
				`título: ${result.project.metadata.title || '(sem título)'}`,
				`linhas: ${lyricLines} (${result.project.timing.length} com tempo)`,
			]
			if (audioMatch) {
				parts.push(
					`áudio: ${audioMatch.matched}${audioMatch.reason === 'fuzzy' ? ` (aprox. ${audioMatch.score})` : ''}`,
				)
			}
			if (imageMatch) parts.push(`imagem: ${imageMatch.matched}`)
			if (coverMatch) {
				parts.push(
					`capa: ${coverMatch.matched}${coverMatch.reason === 'fuzzy' ? ` (aprox. ${coverMatch.score})` : ''}`,
				)
			}
			for (const warning of result.warnings) console.log(`  ! ${warning}`)
			console.log(`  ${parts.join(' · ')}`)
		} catch (error) {
			failed++
			const message = error instanceof Error ? error.message : String(error)
			manifest.errors.push({ source: sourceRel, error: message })
			console.error(`✗ ${sourceRel}: ${message}`)
		}
	}

	writeFileSync(join(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

	console.log(
		`\n${converted} projeto(s) convertido(s), ${failed} falha(s), ${warningsCount} aviso(s).`,
	)
	console.log(`Saída: ${outputDir}`)
	if (failed > 0) process.exitCode = 1
}

main()
