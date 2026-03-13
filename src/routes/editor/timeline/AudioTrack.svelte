<script lang="ts">
	import type { WaveformData } from './waveform'

	let {
		pixelsPerSecond,
		timelineWidth,
		waveformData,
		color,
		label,
	}: {
		pixelsPerSecond: number
		timelineWidth: number
		waveformData: WaveformData | undefined
		color: string
		label: string
	} = $props()

	let canvas: HTMLCanvasElement | undefined = $state()

	$effect(() => {
		if (!canvas) return

		const ctx = canvas.getContext('2d')
		if (!ctx) return

		const width = timelineWidth
		const height = 32

		canvas.width = width
		canvas.height = height

		ctx.clearRect(0, 0, width, height)

		if (!waveformData) return

		const { peaks, peaksPerSecond } = waveformData
		const halfHeight = height / 2

		ctx.fillStyle = color

		for (let x = 0; x < width; x++) {
			const peakIndex = Math.floor((x / pixelsPerSecond) * peaksPerSecond)
			if (peakIndex >= peaks.length) break

			const peak = peaks[peakIndex]
			const barHeight = peak * halfHeight

			ctx.fillRect(x, halfHeight - barHeight, 1, barHeight * 2)
		}
	})
</script>

<div class="relative h-10 border-b border-zinc-800">
	<canvas bind:this={canvas} class="absolute top-1 left-0" width={timelineWidth} height={32}
	></canvas>
</div>
