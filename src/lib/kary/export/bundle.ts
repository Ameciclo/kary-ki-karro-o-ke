// ---------------------------------------------------------------------------
// Export Bundle — packages a compiled Program + media files into a
// .kary-export zip archive for the native renderer.
// ---------------------------------------------------------------------------

import { zip, strToU8 } from 'fflate'
import type { Program } from './isa'

/**
 * Generate a .kary-export bundle containing the compiled program and all
 * referenced media files. The bundle is a zip archive with:
 *   - program.json — the compiled Program as JSON
 *   - media/<ref> — each media file (audio, video, images)
 *
 * @param program    The compiled render program.
 * @param mediaFiles Media files as ArrayBuffers, keyed by media ref (path).
 * @returns          A Blob containing the zip archive.
 */
export function generateExportBundle(
	program: Program,
	mediaFiles: Record<string, ArrayBuffer>,
): Promise<Blob> {
	const files: Record<string, Uint8Array> = {}

	// Add the compiled program
	files['program.json'] = strToU8(JSON.stringify(program))

	// Add all media files under media/
	for (const [ref, buf] of Object.entries(mediaFiles)) {
		files[`media/${ref}`] = new Uint8Array(buf)
	}

	return new Promise((resolve, reject) => {
		zip(files, { level: 1 }, (err, data) => {
			if (err) reject(err)
			else resolve(new Blob([data as unknown as ArrayBuffer], { type: 'application/zip' }))
		})
	})
}
