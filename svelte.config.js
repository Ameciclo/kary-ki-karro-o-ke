import adapter from '@sveltejs/adapter-static'

/** @type {import('@sveltejs/kit').Config} */
const config = {
	kit: {
		adapter: adapter(),
		alias: {
			$assets: 'src/assets',
		},
	},
	compilerOptions: {
		experimental: {
			async: true,
		},
	},
}

export default config
