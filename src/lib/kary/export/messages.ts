// ---------------------------------------------------------------------------
// Worker ↔ Main thread message types for the export pipeline.
// ---------------------------------------------------------------------------

import type { Program } from './isa'

// ---------------------------------------------------------------------------
// Main → Worker
// ---------------------------------------------------------------------------

export interface StartExportMessage {
	type: 'start'
	/** The compiled program to render. */
	program: Program
	/** Media files as transferable ArrayBuffers, keyed by media ref (path). */
	mediaFiles: Record<string, ArrayBuffer>
	/** Font data as ArrayBuffers, keyed by "family:weight". */
	fontData: Record<string, ArrayBuffer | string>
}

export interface CancelExportMessage {
	type: 'cancel'
}

export type MainToWorkerMessage = StartExportMessage | CancelExportMessage

// ---------------------------------------------------------------------------
// Worker → Main
// ---------------------------------------------------------------------------

export interface ExportProgressMessage {
	type: 'progress'
	phase: 'preparing' | 'rendering' | 'encoding'
	currentFrame: number
	totalFrames: number
	elapsedMs: number
	estimatedRemainingMs: number
}

export interface ExportCompleteMessage {
	type: 'complete'
	/** The final video as an ArrayBuffer (transferred, not copied). */
	videoBuffer: ArrayBuffer
	totalDurationMs: number
}

export interface ExportErrorMessage {
	type: 'error'
	message: string
}

export interface ExportCancelledMessage {
	type: 'cancelled'
}

export type WorkerToMainMessage =
	| ExportProgressMessage
	| ExportCompleteMessage
	| ExportErrorMessage
	| ExportCancelledMessage
