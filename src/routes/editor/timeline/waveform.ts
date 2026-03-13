/** Precomputed waveform peak data for timeline visualization. */
export interface WaveformData {
	/** Normalized peak amplitudes (0..1), one per time window. */
	peaks: Float32Array
	/** Number of peaks per second of audio. */
	peaksPerSecond: number
	/** Audio duration in seconds. */
	duration: number
}

/**
 * Decode an audio file and extract peak amplitude data for waveform rendering.
 *
 * @param file      The audio File to process.
 * @param peaksPerSecond  Resolution of the output (default 200 peaks/s).
 * @returns Precomputed waveform data.
 */
export async function extractWaveform(
	file: File,
	peaksPerSecond: number = 200,
): Promise<WaveformData> {
	const arrayBuffer = await file.arrayBuffer()
	const audioCtx = new AudioContext()
	try {
		const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer)
		const { sampleRate, numberOfChannels, duration } = audioBuffer

		// Mix down to mono
		const length = audioBuffer.length
		const mono = new Float32Array(length)
		for (let ch = 0; ch < numberOfChannels; ch++) {
			const channelData = audioBuffer.getChannelData(ch)
			for (let i = 0; i < length; i++) {
				mono[i] += channelData[i]
			}
		}
		if (numberOfChannels > 1) {
			for (let i = 0; i < length; i++) {
				mono[i] /= numberOfChannels
			}
		}

		// Compute peak amplitudes per window
		const samplesPerPeak = Math.floor(sampleRate / peaksPerSecond)
		const peakCount = Math.ceil(length / samplesPerPeak)
		const peaks = new Float32Array(peakCount)

		for (let p = 0; p < peakCount; p++) {
			const start = p * samplesPerPeak
			const end = Math.min(start + samplesPerPeak, length)
			let max = 0
			for (let i = start; i < end; i++) {
				const abs = Math.abs(mono[i])
				if (abs > max) max = abs
			}
			peaks[p] = max
		}

		return { peaks, peaksPerSecond, duration }
	} finally {
		await audioCtx.close()
	}
}
