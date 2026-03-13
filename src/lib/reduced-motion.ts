import { browser } from '$app/environment'
import { readable } from 'svelte/store'

const reducedMotionQuery = '(prefers-reduced-motion: reduce)'

function getInitialMotionPreference(): boolean {
	if (!browser) return false
	return window.matchMedia(reducedMotionQuery).matches
}

export default readable(getInitialMotionPreference(), (set) => {
	if (browser) {
		function setReducedMotion(event: { matches: boolean }) {
			set(event.matches)
		}

		const mediaQueryList = window.matchMedia(reducedMotionQuery)
		mediaQueryList.addEventListener('change', setReducedMotion)

		return () => {
			mediaQueryList.removeEventListener('change', setReducedMotion)
		}
	}
})
