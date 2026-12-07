<script lang="ts">
	import { appSettings } from '../../editor/state.svelte'

	const t = (pt: string, en: string) => (appSettings.language === 'pt' ? pt : en)

	import XIcon from 'phosphor-svelte/lib/XIcon'
	import { tempOpfsFiles, type TempOpfsFile } from '../state.svelte'

	let dialog = $state<HTMLDialogElement>()
	let opfsFile = $state<TempOpfsFile>()
	let file = $state<File>()

	async function removeOpfsFile(id: string) {
		const file = $tempOpfsFiles[id]
		if (!file) return
		const opfs = await navigator.storage.getDirectory()
		await opfs.removeEntry(file.path).catch(() => {
			// ignore error, maybe the file was already removed
		})
		tempOpfsFiles.update((files) => {
			delete files[id]
			return files
		})
		dialog?.close()
	}

	export async function open(f: TempOpfsFile) {
		dialog?.showModal()
		opfsFile = f
		if (!opfsFile) {
			file = undefined
		} else {
			const opfs = await navigator.storage.getDirectory()
			const handle = await opfs.getFileHandle(opfsFile.path)
			file = await handle.getFile()
		}
	}
</script>

<dialog
	bind:this={dialog}
	closedby="any"
	class="top-1/2 left-1/2 min-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-zinc-700 bg-zinc-900 p-4 text-zinc-300"
>
	<div class="">
		{#if !file}
			<p>{t('Carregando...', 'Loading...')}</p>
		{:else}
			<div class="mb-8 flex justify-between">
				<h1 class="text-2xl font-semibold">{opfsFile!.name}</h1>
				<button
					class="transition-filter flex cursor-pointer items-center justify-center text-zinc-500 duration-75 hover:brightness-150"
					onclick={() => dialog?.close()}
				>
					<XIcon class="size-5" />
				</button>
			</div>
			{#if file?.type.startsWith('image/')}
				<img src={URL.createObjectURL(file)} alt={file.name} class="max-h-[80vh] max-w-[80vw]" />
			{:else if file?.type.startsWith('video/')}
				<!-- svelte-ignore a11y_media_has_caption -->
				<video controls src={URL.createObjectURL(file)} class="max-h-[80vh] max-w-[80vw]"> </video>
			{:else if file?.type.startsWith('audio/')}
				<audio controls src={URL.createObjectURL(file)} class="w-full"></audio>
			{:else}
				<p>{t('Tipo de arquivo não suportado', 'Unsupported file type')}</p>
			{/if}

			<div class="mt-4 flex items-center justify-end">
				<button
					class="transition-filter cursor-pointer rounded bg-red-500/50 px-4 py-1.5 font-semibold text-red-50 duration-75 hover:brightness-85"
					onclick={() => removeOpfsFile(opfsFile!.id)}
				>
					{t('Excluir', 'Delete')}
				</button>
			</div>
		{/if}
	</div>
</dialog>
