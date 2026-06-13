// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	/** Injected by Vite `define` — see vite.config.ts. */
	const __APP_VERSION__: string
	/** Injected by Vite `define` — short git commit hash (or 'dev'). */
	const __GIT_COMMIT__: string

	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {}
