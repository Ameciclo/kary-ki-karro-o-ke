export interface DragCallbacks {
	/** Called on each mousemove with the cumulative pixel delta from the drag start. */
	onMove: (e: MouseEvent, deltaX: number, deltaY: number) => void
	/** Called on mouseup when the drag ends. */
	onEnd?: (e: MouseEvent) => void
}

/**
 * Start a drag operation from a mousedown event.
 * Attaches document-level mousemove/mouseup listeners and cleans up on release.
 */
export function startDrag(initialEvent: MouseEvent, callbacks: DragCallbacks): void {
	initialEvent.preventDefault()
	const startX = initialEvent.clientX
	const startY = initialEvent.clientY

	function onMove(e: MouseEvent) {
		callbacks.onMove(e, e.clientX - startX, e.clientY - startY)
	}

	function onUp(e: MouseEvent) {
		document.removeEventListener('mousemove', onMove)
		document.removeEventListener('mouseup', onUp)
		callbacks.onEnd?.(e)
	}

	document.addEventListener('mousemove', onMove)
	document.addEventListener('mouseup', onUp)
}
