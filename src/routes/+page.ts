import { redirect } from '@sveltejs/kit'
import { browser } from '$app/environment'
import { getLastOpenedProject } from '$lib/kary/storage'

export function load({ url }: { url: URL }) {
	if (browser && !url.searchParams.has('home')) {
		const lastProject = getLastOpenedProject()
		if (lastProject) {
			redirect(302, '/editor')
		}
	}
}
