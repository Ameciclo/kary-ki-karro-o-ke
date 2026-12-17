/** Encode a mono or stereo recording as PCM WAV, aligned to project time. */
export function alignedWav(
	channels: readonly Float32Array[],
	sampleRate: number,
	startSeconds: number,
): Blob {
	if (!channels.length || channels.length > 2 || !Number.isFinite(sampleRate) || sampleRate <= 0)
		throw new Error('Invalid audio')
	if (!Number.isFinite(startSeconds)) throw new Error('Invalid start time')
	const inputLength = channels[0].length
	if (channels.some((channel) => channel.length !== inputLength))
		throw new Error('Invalid channels')
	const startSamples = Math.round(startSeconds * sampleRate)
	const trim = Math.min(inputLength, Math.max(0, -startSamples))
	const silence = Math.max(0, startSamples)
	const frames = silence + inputLength - trim
	const bytes = frames * channels.length * 2
	if (bytes > 0xffffffff - 36) throw new Error('Recording is too large')
	const buffer = new ArrayBuffer(44 + bytes)
	const view = new DataView(buffer)
	const text = (offset: number, value: string) => {
		for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
	}
	text(0, 'RIFF')
	view.setUint32(4, 36 + bytes, true)
	text(8, 'WAVE')
	text(12, 'fmt ')
	view.setUint32(16, 16, true)
	view.setUint16(20, 1, true)
	view.setUint16(22, channels.length, true)
	view.setUint32(24, sampleRate, true)
	view.setUint32(28, sampleRate * channels.length * 2, true)
	view.setUint16(32, channels.length * 2, true)
	view.setUint16(34, 16, true)
	text(36, 'data')
	view.setUint32(40, bytes, true)
	for (let frame = 0; frame < inputLength - trim; frame++) {
		for (let channel = 0; channel < channels.length; channel++) {
			const sample = Math.max(-1, Math.min(1, channels[channel][frame + trim]))
			view.setInt16(
				44 + ((silence + frame) * channels.length + channel) * 2,
				sample < 0 ? sample * 32768 : sample * 32767,
				true,
			)
		}
	}
	return new Blob([buffer], { type: 'audio/wav' })
}
