<script lang="ts">
	import { onDestroy } from 'svelte'
	import MicrophoneIcon from 'phosphor-svelte/lib/MicrophoneIcon'
	import { alignedWav } from '$lib/kary/audio/recording'
	import {
		addMediaFile,
		appSettings,
		editorState,
		pausePlayback,
		pushUndo,
		startPlayback,
	} from './state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)
	let open = $state(false)
	let requesting = $state(false)
	let recording = $state(false)
	let finalizing = $state(false)
	let saving = $state(false)
	let error = $state('')
	let take = $state<Blob | null>(null)
	let takeUrl = $state('')
	let takeProject = $state('')
	let takeStart = $state(0)
	let adjustment = $state(0)
	let recorder: MediaRecorder | null = null
	let stream: MediaStream | null = null
	let cancelled = false
	let mounted = true
	let chunks: Blob[] = []
	let recordedProject = ''
	let startPosition = 0
	let recordingWallTime = 0
	let finishReason = ''

	$effect(() => {
		if (!take) {
			takeUrl = ''
			return
		}
		const url = URL.createObjectURL(take)
		takeUrl = url
		return () => URL.revokeObjectURL(url)
	})

	// Do not silently produce a misplaced take after seeking, pausing or changing project.
	$effect(() => {
		if (!recording) return
		const playing = editorState.playing
		const projectId = editorState.projectId
		const time = editorState.currentTime
		const rate = editorState.playbackRate
		const expected = startPosition + (performance.now() - recordingWallTime) / 1000
		if (
			!playing ||
			projectId !== recordedProject ||
			rate !== 1 ||
			Math.abs(time - expected) > 1.5
		) {
			finishReason = t(
				'Gravação interrompida porque a reprodução mudou.',
				'Recording stopped because playback changed.',
			)
			stop()
		}
	})

	function release() {
		stream?.getTracks().forEach((track) => track.stop())
		stream = null
	}

	async function start() {
		if (requesting || recording || finalizing || saving || take) return
		if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
			error = t(
				'Gravação indisponível neste navegador. Use HTTPS ou localhost e permita o microfone.',
				'Recording is unavailable in this browser. Use HTTPS or localhost and allow microphone access.',
			)
			return
		}
		if (editorState.playbackRate !== 1) {
			error = t(
				'Selecione velocidade 1x antes de gravar.',
				'Select 1x playback speed before recording.',
			)
			return
		}
		if (!editorState.projectId || !editorState.project?.audio.length) {
			error = t(
				'Adicione uma faixa de áudio antes de gravar.',
				'Add an audio track before recording.',
			)
			return
		}
		requesting = true
		cancelled = false
		error = ''
		const requestedProject = editorState.projectId
		try {
			const requested = await navigator.mediaDevices.getUserMedia({ audio: true })
			if (!mounted || cancelled || requestedProject !== editorState.projectId) {
				requested.getTracks().forEach((track) => track.stop())
				if (mounted && !cancelled)
					error = t(
						'O projeto mudou; gravação cancelada.',
						'The project changed; recording cancelled.',
					)
				return
			}
			stream = requested
			if (editorState.playing) pausePlayback()
			if (!editorState.projectId) throw new Error(t('Projeto fechado.', 'Project closed.'))
			recordedProject = editorState.projectId
			startPosition = Math.max(0, editorState.currentTime)
			chunks = []
			finishReason = ''
			const activeRecorder = new MediaRecorder(requested)
			recorder = activeRecorder
			activeRecorder.ondataavailable = (event) => {
				if (event.data.size) chunks.push(event.data)
			}
			activeRecorder.onerror = () => {
				error = t('Erro ao gravar o microfone.', 'Microphone recording failed.')
			}
			activeRecorder.onstop = () => {
				release()
				recorder = null
				recording = false
				finalizing = false
				if (!mounted) return
				if (chunks.length) {
					take = new Blob(chunks, { type: activeRecorder.mimeType || 'audio/webm' })
					takeProject = recordedProject
					takeStart = startPosition
					adjustment = 0
				} else {
					error = t('A gravação ficou vazia.', 'The recording was empty.')
				}
				if (finishReason) error = finishReason
			}
			requested
				.getAudioTracks()
				.forEach((track) => track.addEventListener('ended', stop, { once: true }))
			activeRecorder.start()
			recordingWallTime = performance.now()
			startPlayback()
			recording = true
		} catch (cause) {
			release()
			error = cause instanceof Error ? cause.message : String(cause)
		} finally {
			requesting = false
		}
	}

	function stop() {
		if (recorder?.state === 'recording') {
			recording = false
			finalizing = true
			recorder.stop()
			if (editorState.playing) pausePlayback()
		}
	}

	async function addTake() {
		if (!take || saving || takeProject !== editorState.projectId) return
		saving = true
		error = ''
		try {
			const capturedProject = takeProject
			const ctx = new AudioContext()
			let wav: Blob
			try {
				const audio = await ctx.decodeAudioData(await take.arrayBuffer())
				const channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, i) =>
					audio.getChannelData(i),
				)
				wav = alignedWav(channels, audio.sampleRate, takeStart + Number(adjustment || 0))
			} finally {
				await ctx.close()
			}
			if (capturedProject !== editorState.projectId)
				throw new Error(
					t(
						'O projeto mudou; a tomada não foi adicionada.',
						'The project changed; the take was not added.',
					),
				)
			pushUndo()
			await addMediaFile(new File([wav], `voz-${Date.now()}.wav`, { type: 'audio/wav' }))
			take = null
			open = false
		} catch (cause) {
			error = cause instanceof Error ? cause.message : String(cause)
		} finally {
			saving = false
		}
	}

	onDestroy(() => {
		mounted = false
		cancelled = true
		stop()
		release()
	})
</script>

<button
	class="cursor-pointer rounded p-1 {recording
		? 'bg-red-900 text-red-200'
		: 'text-zinc-300 hover:bg-zinc-800'}"
	title={t('Gravar voz', 'Record voice')}
	aria-label={t('Gravar voz', 'Record voice')}
	onclick={() => (open = !open)}
>
	<MicrophoneIcon class="size-5" weight={recording ? 'fill' : 'regular'} />
</button>

{#if open}
	<div
		class="fixed right-4 bottom-52 z-50 w-[min(28rem,calc(100vw-2rem))] space-y-3 rounded border border-zinc-700 bg-zinc-900 p-4 text-sm shadow-xl"
		role="region"
		aria-label={t('Gravar voz', 'Record voice')}
	>
		<div class="flex items-center justify-between">
			<strong>{t('Gravar voz', 'Record voice')}</strong>
			<button class="text-zinc-400 hover:text-white" onclick={() => (open = false)}
				>{t('Fechar', 'Close')}</button
			>
		</div>
		<p class="text-xs text-zinc-400">
			{t(
				'Posicione o cursor na timeline, use fones e grave acompanhando a música. O microfone não é enviado a nenhum servidor.',
				'Position the timeline cursor, use headphones and sing along. Microphone audio is not sent to a server.',
			)}
		</p>
		{#if recording}
			<button class="rounded bg-red-700 px-3 py-2 text-white" onclick={stop}
				>{t('Parar gravação', 'Stop recording')}</button
			>
		{:else}
			<button
				class="rounded bg-red-700 px-3 py-2 text-white disabled:opacity-50"
				disabled={requesting || finalizing || saving || !!take}
				onclick={start}
			>
				{requesting
					? t('Aguardando microfone…', 'Waiting for microphone…')
					: finalizing
						? t('Finalizando…', 'Finishing…')
						: t('Iniciar gravação', 'Start recording')}
			</button>
		{/if}
		{#if take}
			<audio controls src={takeUrl} class="w-full"></audio>
			<p class="text-xs text-zinc-400">
				{t(
					`Início estimado: ${takeStart.toFixed(2)} s.`,
					`Estimated start: ${takeStart.toFixed(2)} s.`,
				)}
			</p>
			<label class="block text-xs text-zinc-300">
				{t(
					'Ajuste de sincronia (segundos; negativo antecipa)',
					'Sync adjustment (seconds; negative moves earlier)',
				)}
				<input
					class="mt-1 block w-28 rounded bg-zinc-800 px-2 py-1 text-white"
					type="number"
					step="0.05"
					bind:value={adjustment}
					disabled={saving}
				/>
			</label>
			<p class="text-xs text-zinc-500">
				{t(
					'O ajuste é incorporado ao áudio ao adicionar. As faixas ainda não podem ser arrastadas individualmente.',
					'The adjustment is baked into the audio on import. Tracks cannot yet be dragged individually.',
				)}
			</p>
			<div class="flex gap-2">
				<button
					class="rounded bg-sky-700 px-3 py-2 disabled:opacity-50"
					disabled={saving || takeProject !== editorState.projectId}
					onclick={addTake}
					>{saving
						? t('Adicionando…', 'Adding…')
						: t('Adicionar como faixa', 'Add as track')}</button
				>
				<button
					class="rounded bg-zinc-700 px-3 py-2"
					disabled={saving}
					onclick={() => (take = null)}>{t('Descartar', 'Discard')}</button
				>
			</div>
			{#if takeProject !== editorState.projectId}<p class="text-xs text-amber-300">
					{t(
						'Volte ao projeto original para adicionar esta tomada.',
						'Return to the original project to add this take.',
					)}
				</p>{/if}
		{/if}
		{#if error}<p role="alert" class="text-xs text-amber-300">{error}</p>{/if}
	</div>
{/if}
