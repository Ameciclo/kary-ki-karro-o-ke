<script lang="ts">
	import Button from '$lib/components/Button.svelte'
	import DesktopTowerIcon from 'phosphor-svelte/lib/DesktopTowerIcon'
	import WindowsLogoIcon from 'phosphor-svelte/lib/WindowsLogoIcon'
	import FileRsIcon from 'phosphor-svelte/lib/FileRsIcon'
	import {
		exportState,
		startExport,
		cancelExport,
		downloadExportResult,
		resetExportState,
		downloadExportBundle,
		editorState,
	} from './state.svelte'

	let { onclose }: { onclose?: () => void } = $props()

	let dialogEl = $state<HTMLDialogElement>()
	let fps = $state(60)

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
			id: 'linux-aarch64',
			label: 'Linux',
			arch: 'ARM64',
			href: '/kary-render/kary-render-linux-aarch64',
			filename: 'kary-render-linux-aarch64',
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
				return 'linux-aarch64'
			}
			return 'linux-x86_64'
		}
		return null
	})

	export function open() {
		resetExportState()
		fps = 60
		dialogEl?.showModal()
	}

	function close() {
		if (isRunning) {
			cancelExport()
		}
		dialogEl?.close()
		onclose?.()
	}

	async function handleExport() {
		await startExport(fps)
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
	class="m-auto w-120 rounded-lg bg-zinc-900 p-0 text-zinc-300 shadow-xl backdrop:bg-black/60"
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
						For faster, hardware-accelerated export, run kary-render on the command line. It uses
						the system FFmpeg and supports hardware encoders.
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
			</div>
		{/if}

		<!-- Actions -->
		<div class="mt-2 flex justify-end gap-2">
			{#if exportState.status === 'idle'}
				<Button onclick={close}>Cancel</Button>
				<Button onclick={handleBundleDownload} disabled={editorState.bundlingExport}>
					{editorState.bundlingExport ? 'Bundling…' : 'Download Bundle'}
				</Button>
				<Button primary onclick={handleExport}>Export</Button>
			{:else if isRunning}
				<Button onclick={() => cancelExport()}>Cancel Export</Button>
			{:else if exportState.status === 'done'}
				<Button onclick={close}>Close</Button>
				<Button primary onclick={handleDownload}>Download MP4</Button>
			{:else}
				<!-- error / cancelled -->
				<Button onclick={close}>Close</Button>
				<Button primary onclick={handleExport}>Retry</Button>
			{/if}
		</div>
	</div>
</dialog>
