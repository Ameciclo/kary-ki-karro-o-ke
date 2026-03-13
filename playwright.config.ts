import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
	webServer: {
		command: 'bun run build && bun preview',
		port: 4173,
		reuseExistingServer: !process.env.CI,
	},
	testDir: 'e2e',
	testMatch: '**/*.test.ts',
	projects: [
		{
			name: 'chromium',
			use: { ...devices['Desktop Chrome'] },
		},
	],
})
