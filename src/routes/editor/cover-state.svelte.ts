/** Keeps in-flight image work and its result when the Plugins tab unmounts. */
export const coverState = $state({
	busy: false,
	status: '',
	error: '',
	projectId: '',
	image: null as Blob | null,
	suggestion: '',
	progress: null as number | null,
})
