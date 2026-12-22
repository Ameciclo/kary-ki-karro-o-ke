import type { Project } from './kary'

export type ProjectChecklistKey = 'lyrics' | 'parody' | 'timing' | 'audio' | 'cover' | 'video'

export type ChecklistFilterState = 'any' | 'done' | 'missing'

export interface ProjectChecklist {
	/** Main lyrics text written. */
	lyrics: boolean
	/** Separate parody lyrics version written. */
	parody: boolean
	/** At least one line/word timing entry exists. */
	timing: boolean
	/** At least one audio track is attached. */
	audio: boolean
	/** At least one image layer (cover/background) is attached. */
	cover: boolean
	/** At least one video layer is attached. */
	video: boolean
}

export function emptyProjectChecklist(): ProjectChecklist {
	return {
		lyrics: false,
		parody: false,
		timing: false,
		audio: false,
		cover: false,
		video: false,
	}
}

export function matchesChecklistFilter(
	checklist: ProjectChecklist,
	key: ProjectChecklistKey,
	state: ChecklistFilterState,
): boolean {
	if (state === 'any') return true
	return checklist[key] === (state === 'done')
}

export function getProjectChecklist(project: Project): ProjectChecklist {
	return {
		lyrics: project.lyrics.trim().length > 0,
		parody: project.parodyLyrics.trim().length > 0,
		timing: project.timing.length > 0,
		audio: project.audio.some((track) => track.path.trim().length > 0),
		cover: project.layers.some((layer) => layer.kind === 'image' && layer.path.trim().length > 0),
		video: project.layers.some((layer) => layer.kind === 'video' && layer.path.trim().length > 0),
	}
}
