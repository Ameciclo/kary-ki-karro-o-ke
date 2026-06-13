<script lang="ts">
	import Button from '$lib/components/Button.svelte'
	import DesktopTowerIcon from 'phosphor-svelte/lib/DesktopTowerIcon'
	import WindowsLogoIcon from 'phosphor-svelte/lib/WindowsLogoIcon'
	import FileRsIcon from 'phosphor-svelte/lib/FileRsIcon'
	import {
		exportState,
		startExport,
		startNativeExport,
		cancelExport,
		downloadExportResult,
		resetExportState,
		downloadExportBundle,
		editorState,
	} from './state.svelte'
	import {
		detectNativeServer,
		fetchNativeEncoders,
		type NativeServerInfo,
	} from '$lib/kary/export/nativeClient'

	let { onclose }: { onclose?: () => void } = $props()

	let dialogEl = $state<HTMLDialogElement>()
	let fps = $state(60)

	// Native renderer settings (only used for the local daemon path).
	let crf = $state(18)
	let preset = $state('slow')
	let encoder = $state('auto')
	let scale = $state(1)
	let filename = $state('')

	let nativeServer = $state<NativeServerInfo | null>(null)
	let detecting = $state(false)
	let lastMode = $state<'wasm' | 'native'>('wasm')

	const encoderOptions = [
		{ value: 'auto', label: 'Auto (best available)' },
		{ value: 'h264', label: 'H.264 (auto)' },
		{ value: 'vaapi', label: 'H.264 VAAPI (Intel/AMD HW)' },
		{ value: 'nvenc', label: 'H.264 NVENC (NVIDIA HW)' },
		{ value: 'amf', label: 'H.264 AMF (AMD HW)' },
		{ value: 'x264', label: 'H.264 (software)' },
		{ value: 'av1', label: 'AV1 (auto)' },
		{ value: 'av1-vaapi', label: 'AV1 VAAPI (Intel/AMD HW)' },
		{ value: 'av1-nvenc', label: 'AV1 NVENC (NVIDIA HW)' },
		{ value: 'av1-amf', label: 'AV1 AMF (AMD HW)' },
		{ value: 'svtav1', label: 'AV1 (software)' },
	]
	// Encoder ids the daemon reports as working; null = unknown (show all).
	let workingEncoders = $state<string[] | null>(null)
	let availableEncoderOptions = $derived(
		workingEncoders
			? encoderOptions.filter((o) => workingEncoders!.includes(o.value))
			: encoderOptions,
	)
	const presetOptions = ['ultrafast', 'fast', 'medium', 'slow', 'veryslow']

	let progressPercent = $derived(
		exportState.progress
			? Math.round((exportState.progress.currentFrame / exportState.progress.totalFrames) * 100)
			: 0,
	)

	let etaText = $derived.by(() => {
		if (!exportState.progress || exportState.progress.estimatedRemainingMs <= 0) return ''
		const sec = Math.ceil(exportState.progress.estimatedRemainingMs / 1000)
		if (sec < 60) return `~${sec}s remaining`
		const min = Math.floor(sec / 60)
		const s = sec % 60
		return `~${min}m ${s}s remaining`
	})

	let elapsedText = $derived.by(() => {
		if (!exportState.progress) return ''
		const sec = Math.round(exportState.progress.elapsedMs / 1000)
		if (sec < 60) return `${sec}s`
		const min = Math.floor(sec / 60)
		const s = sec % 60
		return `${min}m ${s}s`
	})

	let statusLabel = $derived.by(() => {
		switch (exportState.status) {
			case 'idle':
				return 'Ready to export'
			case 'compiling':
				return 'Compiling timeline...'
			case 'preparing':
				return 'Preparing video...'
			case 'rendering':
				return `Rendering frames... ${progressPercent}%`
			case 'encoding':
				return 'Encoding video...'
			case 'done':
				return 'Export complete!'
			case 'error':
				return 'Export failed'
			case 'cancelled':
				return 'Export cancelled'
			default:
				return ''
		}
	})

	let isRunning = $derived(
		exportState.status === 'compiling' ||
			exportState.status === 'preparing' ||
			exportState.status === 'rendering' ||
			exportState.status === 'encoding',
	)

	const nativeBinaries = [
		{
			id: 'linux-x86_64',
			label: 'Linux',
			arch: 'x86_64',
			href: '/kary-render/kary-render-linux-x86_64',
			filename: 'kary-render-linux-x86_64',
			os: 'linux' as const,
		},
		{
			id: 'linux-x86_64-static',
			label: 'Linux',
			arch: 'x86_64 static (headless)',
			href: '/kary-render/kary-render-linux-x86_64-static',
			filename: 'kary-render-linux-x86_64-static',
			os: 'linux' as const,
		},
		{
			id: 'linux-aarch64-static',
			label: 'Linux',
			arch: 'ARM64 static (headless)',
			href: '/kary-render/kary-render-linux-aarch64-static',
			filename: 'kary-render-linux-aarch64-static',
			os: 'linux' as const,
		},
		{
			id: 'windows-x86_64',
			label: 'Windows',
			arch: 'x86_64',
			href: '/kary-render/kary-render-windows-x86_64.exe',
			filename: 'kary-render-windows-x86_64.exe',
			os: 'windows' as const,
		},
	]

	let detectedPlatform = $derived.by(() => {
		if (typeof navigator === 'undefined') return null
		const uaDataPlatform = (
			(navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
				?.platform ?? ''
		).toLowerCase()
		const navPlatform = (navigator.platform ?? '').toLowerCase()
		const ua = navigator.userAgent.toLowerCase()

		if (uaDataPlatform.includes('win') || navPlatform.startsWith('win')) {
			return 'windows-x86_64'
		}
		if (uaDataPlatform.includes('linux') || navPlatform.startsWith('linux')) {
			if (navPlatform.includes('aarch64') || ua.includes('aarch64') || ua.includes('arm64')) {
				return 'linux-aarch64-static'
			}
			return 'linux-x86_64'
		}
		return null
	})

	export function open() {
		resetExportState()
		fps = 60
		filename = editorState.project?.metadata.title ?? 'export'
		dialogEl?.showModal()
		void probeNative()
	}

	async function probeNative() {
		detecting = true
		try {
			nativeServer = await detectNativeServer()
			if (nativeServer) {
				workingEncoders = await fetchNativeEncoders()
				// Reset selection if the current encoder is unsupported on this machine.
				if (workingEncoders && !workingEncoders.includes(encoder)) {
					encoder = 'auto'
				}
			} else {
				workingEncoders = null
			}
		} finally {
			detecting = false
		}
	}

	function close() {
		if (isRunning) {
			cancelExport()
		}
		dialogEl?.close()
		onclose?.()
	}

	async function handleExport() {
		lastMode = 'wasm'
		await startExport(fps)
	}

	async function handleNativeExport() {
		lastMode = 'native'
		await startNativeExport({
			fps,
			crf,
			preset,
			encoder,
			scale,
			filename: filename || (editorState.project?.metadata.title ?? 'export'),
		})
	}

	function handleRetry() {
		if (lastMode === 'native') void handleNativeExport()
		else void handleExport()
	}

	async function handleBundleDownload() {
		try {
			await downloadExportBundle(fps)
		} catch (e) {
			console.error('Bundle download failed', e)
		}
	}

	function handleDownload() {
		const title = editorState.project?.metadata.title ?? 'export'
		downloadExportResult(`${title}.mp4`)
	}
</script>

<!-- eslint-disable svelte/no-navigation-without-resolve -->
<dialog
	bind:this={dialogEl}
	class="m-auto w-140 rounded-lg bg-zinc-900 p-0 text-zinc-300 shadow-xl backdrop:bg-black/60"
	closedby="none"
>
	<div class="flex flex-col gap-4 p-6">
		<h2 class="text-xl font-semibold text-white">Export Video</h2>

		{#if exportState.status === 'idle'}
			<!-- Settings -->
			<div class="flex flex-col gap-3">
				<label class="flex items-center justify-between">
					<span>Frame rate</span>
					<select bind:value={fps} class="rounded bg-zinc-800 px-3 py-1.5 text-zinc-200">
						<option value={24}>24 fps</option>
						<option value={30}>30 fps</option>
						<option value={60}>60 fps</option>
					</select>
				</label>

				<div class="text-sm text-zinc-500">
					Duration: {editorState.duration > 0 ? `${Math.round(editorState.duration)}s` : 'unknown'}
					&middot; Resolution: 1920×1080
				</div>

				{#if nativeServer}
					<!-- Native renderer settings -->
					<div
						class="flex flex-col gap-3 rounded-md border border-emerald-800/60 bg-emerald-950/20 p-3"
					>
						<div class="flex items-center gap-2 text-sm text-emerald-300">
							<DesktopTowerIcon size={16} class="shrink-0" />
							<span class="font-medium">Local renderer connected</span>
							<span class="text-emerald-500/80">v{nativeServer.version}</span>
						</div>

						<label class="flex items-center justify-between text-sm">
							<span>Quality (CRF {crf})</span>
							<input type="range" min="0" max="51" bind:value={crf} class="w-40" />
						</label>

						<label class="flex items-center justify-between text-sm">
							<span>Encoder</span>
							<select bind:value={encoder} class="rounded bg-zinc-800 px-3 py-1.5 text-zinc-200">
								{#each availableEncoderOptions as opt (opt.value)}
									<option value={opt.value}>{opt.label}</option>
								{/each}
							</select>
						</label>

						<label class="flex items-center justify-between text-sm">
							<span>Preset</span>
							<select bind:value={preset} class="rounded bg-zinc-800 px-3 py-1.5 text-zinc-200">
								{#each presetOptions as p (p)}
									<option value={p}>{p}</option>
								{/each}
							</select>
						</label>

						<label class="flex items-center justify-between text-sm">
							<span>Resolution scale</span>
							<select bind:value={scale} class="rounded bg-zinc-800 px-3 py-1.5 text-zinc-200">
								<option value={0.25}>0.25x (480×270)</option>
								<option value={0.5}>0.5x (960×540)</option>
								<option value={0.66666666}>0.67x (1280×720)</option>
								<option value={1}>1× (1920×1080)</option>
								<option value={1.33333333}>1.33× (2560×1440)</option>
								<option value={2}>2× (3840×2160)</option>
							</select>
						</label>

						{#if nativeServer.headless}
							<label class="flex items-center justify-between text-sm">
								<span>File name</span>
								<input
									type="text"
									bind:value={filename}
									placeholder="export"
									class="w-48 rounded bg-zinc-800 px-3 py-1.5 text-zinc-200"
								/>
							</label>
							<p class="text-xs text-zinc-500">
								Saved to the daemon's output directory as <code>{filename || 'export'}.mp4</code>.
							</p>
						{:else}
							<p class="text-xs text-zinc-500">A save dialog will open on your machine.</p>
						{/if}
					</div>
				{:else if detecting}
					<div class="text-xs text-zinc-500">Looking for a local renderer…</div>
				{/if}
			</div>

			<!-- Native renderer -->
			<details class="rounded-md border border-zinc-800 text-sm">
				<summary
					class="flex cursor-pointer items-center gap-2 px-3 py-2 text-zinc-300 select-none hover:text-zinc-100"
				>
					Download native renderer
				</summary>
				<div class="flex flex-col gap-2 px-3 pt-1 pb-3">
					<p class="text-xs text-zinc-500">
						For faster, hardware-accelerated export, download kary-render (uses system FFmpeg +
						hardware encoders). Run <code>kary-render serve</code> to let this dialog drive it
						directly — progress streams back here and the video is written straight to disk. Use
						<code>--out-dir DIR</code> on a server with no desktop.
					</p>
					<div class="flex flex-col gap-0.5">
						{#each nativeBinaries as bin (bin.id)}
							<a
								href={bin.href}
								download={bin.filename}
								class="flex items-center gap-2 rounded px-2 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
							>
								{#if bin.os === 'linux'}
									<DesktopTowerIcon size={14} class="shrink-0 text-zinc-400" />
								{:else}
									<WindowsLogoIcon size={14} class="shrink-0 text-zinc-400" />
								{/if}
								<span class="font-medium">{bin.label}</span>
								<span class="text-zinc-500">{bin.arch}</span>
								{#if detectedPlatform === bin.id}
									<span class="text-zinc-400">— recommended</span>
								{/if}
							</a>
						{/each}
						<a
							href="https://github.com/calico32/kary"
							target="_blank"
							class="flex items-center gap-2 rounded px-2 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
						>
							<FileRsIcon size={14} class="shrink-0 text-zinc-400" />
							Build from source
							<span class="text-zinc-500">GitHub</span>
						</a>
					</div>
				</div>
			</details>
		{:else}
			<!-- Progress -->
			<div class="flex flex-col gap-2">
				<div class="text-sm font-medium">{statusLabel}</div>

				{#if isRunning}
					<div class="h-2 overflow-hidden rounded-full bg-zinc-700">
						<div
							class="h-full rounded-full bg-blue-600 transition-[width] duration-200"
							style="width: {progressPercent}%"
						></div>
					</div>
					<div class="flex justify-between text-xs text-zinc-500">
						<span>{etaText}</span>
						<span>{elapsedText} elapsed</span>
					</div>
				{/if}

				{#if exportState.status === 'error'}
					<div class="rounded bg-red-900/40 p-2 text-sm text-red-300">
						{exportState.error}
					</div>
				{/if}

				{#if exportState.status === 'done' && exportState.outputPath}
					<div class="rounded bg-emerald-900/30 p-2 text-sm break-all text-emerald-300">
						Saved to <code>{exportState.outputPath}</code>
					</div>
				{/if}
			</div>
		{/if}

		<!-- Actions -->
		<div class="mt-2 flex justify-end gap-2">
			{#if exportState.status === 'idle'}
				<Button onclick={close}>Cancel</Button>
				<Button onclick={handleBundleDownload} disabled={editorState.bundlingExport}>
					{editorState.bundlingExport ? 'Bundling…' : 'Bundle'}
				</Button>
				{#if nativeServer}
					<Button onclick={handleExport}>Render (web)</Button>
					<Button primary onclick={handleNativeExport}>Render</Button>
				{:else}
					<Button primary onclick={handleExport}>Export</Button>
				{/if}
			{:else if isRunning}
				<Button onclick={() => cancelExport()}>Cancel Export</Button>
			{:else if exportState.status === 'done'}
				{#if exportState.outputPath}
					<Button onclick={close}>Close</Button>
					<Button primary onclick={resetExportState}>Export Another</Button>
				{:else}
					<Button onclick={close}>Close</Button>
					<Button primary onclick={handleDownload}>Download MP4</Button>
				{/if}
			{:else}
				<!-- error / cancelled -->
				<Button onclick={close}>Close</Button>
				<Button primary onclick={handleRetry}>Retry</Button>
			{/if}
		</div>
	</div>
</dialog>
