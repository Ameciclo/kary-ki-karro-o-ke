export const WIZARD_STEPS = 6
const prefix = 'ki-karro-oke:wizard:'

export interface WizardProgress {
	step: number
	open: boolean
}

export function loadWizard(projectId: string): WizardProgress | null {
	try {
		const data = JSON.parse(localStorage.getItem(prefix + projectId) ?? 'null')
		if (
			!data ||
			!Number.isInteger(data.step) ||
			data.step < 0 ||
			data.step >= WIZARD_STEPS ||
			typeof data.open !== 'boolean'
		)
			return null
		return { step: data.step, open: data.open }
	} catch {
		return null
	}
}

export function saveWizard(projectId: string, progress: WizardProgress): void {
	localStorage.setItem(prefix + projectId, JSON.stringify(progress))
}
