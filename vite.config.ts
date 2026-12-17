import { execSync } from 'node:child_process'
import { sveltekit } from '@sveltejs/kit/vite'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import devtoolsJson from 'vite-plugin-devtools-json'
import { VitePWA } from 'vite-plugin-pwa'
import pkg from './package.json' with { type: 'json' }

function gitCommit(): string {
	try {
		return execSync('git rev-parse --short HEAD').toString().trim()
	} catch {
		return 'dev'
	}
}

export default defineConfig({
	define: {
		__APP_VERSION__: JSON.stringify(pkg.version),
		__GIT_COMMIT__: JSON.stringify(gitCommit()),
	},
	plugins: [
		sveltekit(),
		tailwindcss(),
		devtoolsJson(),
		VitePWA({
			// Use injectManifest so the custom SW (src/sw.ts) can add COEP/COEP
			// headers to every cached response — required for SharedArrayBuffer to
			// remain available once the app is installed as a PWA.
			strategies: 'injectManifest',
			srcDir: 'src',
			filename: 'sw.ts',
			registerType: 'autoUpdate',
			injectRegister: 'auto',
			injectManifest: {
				// Precache every build artifact: JS chunks (including lazy async chunks
				// and the export worker entry), CSS, HTML, fonts, images, and any WASM
				// files emitted by Vite (e.g., from future local FFmpeg bundling).
				globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm,woff2,webp}'],
				// Raise the ceiling so large WASM files are included if present.
				maximumFileSizeToCacheInBytes: 50 * 1024 * 1024,
			},
			manifest: {
				name: 'Ki-Karro-Okê',
				short_name: 'Ki-Karro-Okê',
				description: 'Editor de karaokês e paródias no navegador',
				theme_color: '#18181b',
				background_color: '#18181b',
				display: 'standalone',
				start_url: '/',
				scope: '/',
				icons: [
					{
						src: '/favicon-ameciclo.svg',
						sizes: 'any',
						type: 'image/svg+xml',
						purpose: 'any',
					},
				],
			},
			devOptions: { enabled: false },
		}),
	],
	optimizeDeps: {
		exclude: ['@ffmpeg/ffmpeg'],
	},
	server: {
		headers: {
			'Cross-Origin-Opener-Policy': 'same-origin',
			'Cross-Origin-Embedder-Policy': 'require-corp',
		},
		watch: {
			ignored: [
				'**/node_modules/**',
				'**/.git/**',
				'**/dist/**',
				'**/build/**',
				'**/native-renderer/**',
			],
		},
	},
})
