import { onNavigate } from '$app/navigation'
import type { Navigation, OnNavigate } from '@sveltejs/kit'
import { onDestroy } from 'svelte'
import reducedMotion from './reduced-motion'

// eslint-disable-next-line @typescript-eslint/no-namespace
declare namespace globalThis {
	let ongoingTransition: ViewTransition | undefined
}

interface NavigationInfo {
	from: NonNullable<Navigation['from']>['url'] | null
	to: NonNullable<Navigation['to']>['url'] | null
	type: TransitionType
}

type PageTransitionCallback = (nav: NavigationInfo) => void | Promise<void>

const beforeCallbacks = new Set<PageTransitionCallback>() // before transition starts
const afterCallbacks = new Set<PageTransitionCallback>() // after transition has completed
const incomingCallbacks = new Set<PageTransitionCallback>() // when new page is loaded but transition has not completed

export function onBeforePageTransition(fn: PageTransitionCallback) {
	beforeCallbacks.add(fn)
	onDestroy(() => beforeCallbacks.delete(fn))
}

export function onIncomingPageTransition(fn: PageTransitionCallback) {
	incomingCallbacks.add(fn)
	onDestroy(() => incomingCallbacks.delete(fn))
}

export function onAfterPageTransition(fn: PageTransitionCallback) {
	afterCallbacks.add(fn)
	onDestroy(() => afterCallbacks.delete(fn))
}

function getTransitionClassName(type: TransitionType | null, detail: OnNavigate): string | null {
	if (type === TransitionType.Forward && (detail.delta ?? 0) < 0) {
		return 'transition-back'
	}

	switch (type) {
		case TransitionType.Forward:
			return 'transition-forward'
		case TransitionType.Back:
			return 'transition-back'
		case TransitionType.Other:
			return 'transition-other'
	}

	return null
}

export function setupPageTransitions(
	getType: (navigation: Navigation) => TransitionType | null = () => null,
) {
	let reducedMotionEnabled = false
	const unsubscribe = reducedMotion.subscribe((val) => {
		reducedMotionEnabled = val
	})

	onNavigate((navigationDetail) => {
		const { from, to, willUnload } = navigationDetail
		if (globalThis.ongoingTransition || willUnload) {
			return
		}
		const type = getType(navigationDetail)

		const navigationInfo: NavigationInfo = {
			from: from?.url ?? null,
			to: to?.url ?? null,
			type: type ?? TransitionType.Other,
		}
		beforeCallbacks.forEach((fn) => fn(navigationInfo))

		const className = getTransitionClassName(type, navigationDetail)

		// console.debug('[VT] starting transition', {
		// 	detail: navigationDetail,
		// 	type,
		// 	className
		// })

		const classNames: string[] = className ? [className] : []

		return new Promise((oldStateCaptureResolve) => {
			const transition = doViewTransition({
				skipTransition: reducedMotionEnabled,
				classNames,
				updateDOM: async () => {
					oldStateCaptureResolve()
					await navigationDetail.complete
					incomingCallbacks.forEach((fn) => fn(navigationInfo))
				},
			})

			transition.finished.finally(() => {
				afterCallbacks.forEach((fn) => fn(navigationInfo))
			})
		})
	})

	onDestroy(() => {
		unsubscribe()
	})
}

export type TransitionType = (typeof TransitionType)[keyof typeof TransitionType]
export const TransitionType = {
	Forward: 'forward',
	Back: 'back',
	Other: 'other',
} as const

export function getPageTransitionType(navigation: Navigation): TransitionType {
	const to = navigation.to?.url.pathname ?? ''
	const from = navigation.from?.url.pathname ?? ''

	if (from.startsWith('/new') && to === '/') {
		return TransitionType.Back
	}

	return TransitionType.Forward
}

export function doViewTransition({
	skipTransition = false,
	classNames = [],
	updateDOM,
}: {
	skipTransition?: boolean
	classNames?: string[]
	updateDOM: () => void | Promise<void>
}): ViewTransition {
	if (skipTransition || !document.startViewTransition) {
		const updateCallbackDone = Promise.resolve(updateDOM()).then(() => {})

		return {
			ready: Promise.reject(Error('View transitions unsupported')),
			updateCallbackDone,
			finished: updateCallbackDone,
			skipTransition: () => {},
			types: new ViewTransitionTypeSet(),
		}
	}

	document.documentElement.classList.add(...classNames)

	const transition = document.startViewTransition(updateDOM)

	// this bit isn't in the explainer version, but is in the HTTP-203 demo
	globalThis.ongoingTransition = transition

	transition.finished.finally(() => {
		document.documentElement.classList.remove(...classNames)
		globalThis.ongoingTransition = undefined
	})

	return transition
}
