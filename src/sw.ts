/// <reference lib="webworker" />
// ---------------------------------------------------------------------------
// kary service worker
//
// Strategy: injectManifest — vite-plugin-pwa replaces __WB_MANIFEST with the
// full list of precacheable assets at build time.
//
// All same-origin responses get Cross-Origin-Opener-Policy / Embedder-Policy
// headers so SharedArrayBuffer (needed for FFmpeg WASM) keeps working inside
// the installed PWA, where the server headers are not served.
// ---------------------------------------------------------------------------
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, matchPrecache, precache } from 'workbox-precaching'
import { CacheFirst } from 'workbox-strategies'
import { registerRoute } from 'workbox-routing'
import { ExpirationPlugin } from 'workbox-expiration'

declare const self: ServiceWorkerGlobalScope & {
	// Injected at build time by vite-plugin-pwa (replaces the token with the
	// full list of versioned asset URLs from the Vite build manifest).
	__WB_MANIFEST: Array<{ url: string; revision: string | null } | string>
}

self.skipWaiting()
clientsClaim()

// Populate the precache with every asset emitted by the build.
precache(self.__WB_MANIFEST)

cleanupOutdatedCaches()

// ---------------------------------------------------------------------------
// Runtime cache: FFmpeg WASM assets served from unpkg CDN
// ---------------------------------------------------------------------------
// These are not part of the build output so they can't be precached, but we
// cache them on first use so subsequent exports work fully offline.
registerRoute(
	({ url }) => url.hostname === 'unpkg.com' && url.pathname.includes('@ffmpeg'),
	new CacheFirst({
		cacheName: 'ffmpeg-cdn',
		plugins: [
			new ExpirationPlugin({
				maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
				maxEntries: 20,
			}),
		],
	}),
)

// ---------------------------------------------------------------------------
// Cross-origin isolation header injection
// ---------------------------------------------------------------------------
// When serving from the SW cache, browser-injected response headers from the
// origin server are absent. We re-add them here so COOP/COEP requirements for
// SharedArrayBuffer remain satisfied for the installed PWA.

function withCrossOriginIsolation(response: Response): Response {
	if (response.type === 'opaque') return response
	const headers = new Headers(response.headers)
	headers.set('Cross-Origin-Opener-Policy', 'same-origin')
	headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	})
}

// ---------------------------------------------------------------------------
// Fetch handler — same-origin requests
// ---------------------------------------------------------------------------

self.addEventListener('fetch', (event) => {
	const { request } = event

	if (request.method !== 'GET') return
	// Only handle same-origin requests; CDN routes are handled by registerRoute above
	if (!request.url.startsWith(self.location.origin)) return

	event.respondWith(
		(async () => {
			// Try precache first (covers all build assets + workers + WASM)
			const cached = await matchPrecache(request)
			if (cached) return withCrossOriginIsolation(cached)

			// Navigation fallback: serve app shell
			if (request.mode === 'navigate') {
				const shell = await matchPrecache('/')
				if (shell) return withCrossOriginIsolation(shell)
			}

			// Network fallback
			const response = await fetch(request)
			return withCrossOriginIsolation(response)
		})(),
	)
})
