// ---------------------------------------------------------------------------
// Template: bike crossing natural landscapes — parallax mountains, hills and
// trees, drifting clouds, treble-reactive foliage sway.
// ---------------------------------------------------------------------------

import { oscillation, parallaxFactor, repetition } from '../movements'
import { drawCloud, drawHeroBike, drawMountain, drawTree, hash01, rgba } from '../elements'
import { frameScale, type SceneFrame } from '../scene'

export function paintNatureBike(f: SceneFrame): void {
	const { ctx, width, height, seed, time } = f
	const s = frameScale(f)
	const t = time * f.speed

	// Sky
	const sky = ctx.createLinearGradient(0, 0, 0, height)
	sky.addColorStop(0, f.color1)
	sky.addColorStop(1, rgba(f.color2, 0.4))
	ctx.fillStyle = sky
	ctx.fillRect(0, 0, width, height)

	// Sun with a soft halo reacting to overall loudness
	const sunR = 70 * s * (1 + 0.15 * f.level * f.intensity)
	ctx.fillStyle = rgba(f.color2, 0.12 + 0.2 * f.level * f.intensity)
	ctx.beginPath()
	ctx.arc(width * 0.24, height * 0.2, sunR * 2.2, 0, Math.PI * 2)
	ctx.fill()
	ctx.fillStyle = rgba(f.color2, 0.9)
	ctx.beginPath()
	ctx.arc(width * 0.24, height * 0.2, sunR, 0, Math.PI * 2)
	ctx.fill()

	// Far mountains (slowest band)
	const mountainSpan = width * 1.4
	const mountainDrift = repetition(t, 14 * s * parallaxFactor(0.2), mountainSpan)
	for (let i = 0; i < 5; i++) {
		let x = i * (mountainSpan / 4) - mountainDrift
		x = (((x % mountainSpan) + mountainSpan) % mountainSpan) - width * 0.25
		drawMountain(ctx, {
			x,
			baseY: height * 0.68,
			width: width * (0.4 + 0.2 * hash01(i, seed)),
			height: height * (0.2 + 0.12 * hash01(i + 3, seed)),
			color: rgba(f.color1, 0.55),
		})
	}

	// Mid hills
	ctx.fillStyle = rgba(f.color2, 0.35)
	ctx.beginPath()
	ctx.moveTo(0, height)
	for (let x = 0; x <= width; x += 24 * s) {
		const y =
			height * 0.74 +
			Math.sin((x / width) * 6 + t * 0.15) * height * 0.025 +
			Math.sin((x / width) * 13 + 1) * height * 0.012
		ctx.lineTo(x, y)
	}
	ctx.lineTo(width, height)
	ctx.closePath()
	ctx.fill()

	// Near trees, faster parallax + treble sway
	const groundY = height * 0.88
	const treeSpan = width * 1.2
	const treeDrift = repetition(t, 120 * s * parallaxFactor(1), treeSpan)
	const trees = Math.max(3, Math.min(24, f.count))
	for (let i = 0; i < trees + 2; i++) {
		const idx = i + 500
		let x = i * (treeSpan / trees) - treeDrift
		x = (((x % treeSpan) + treeSpan) % treeSpan) - width * 0.15
		const sway = oscillation(t, 0.8 + hash01(idx, seed), 4 * s * f.treble * (0.5 + f.intensity))
		drawTree(ctx, {
			x: x + sway,
			groundY,
			size: (30 + 26 * hash01(idx, seed)) * s * f.scale,
			color: rgba(f.color1, 0.7),
		})
	}

	// Clouds drifting with loudness
	const cloudSpan = width * 1.5
	const cloudDrift = repetition(t, (10 + 20 * f.level) * s, cloudSpan)
	for (let i = 0; i < 4; i++) {
		let x = i * (cloudSpan / 4) - cloudDrift
		x = (((x % cloudSpan) + cloudSpan) % cloudSpan) - width * 0.2
		drawCloud(ctx, {
			x,
			y: height * (0.12 + 0.16 * hash01(i + 90, seed)),
			size: (50 + 40 * hash01(i + 21, seed)) * s * f.scale,
			color: rgba(f.color2, 0.3),
		})
	}

	// Road strip
	ctx.fillStyle = rgba(f.color1, 0.85)
	ctx.fillRect(0, groundY, width, height - groundY)

	// Hero bike riding right of center, wheels locked to the tree band speed.
	const roadSpeed = 120 * s
	const wheelAngle = (t * roadSpeed) / (46 * s)
	const bob = oscillation(t, 1.3, 3 * s * (0.4 + f.intensity)) - f.linePulse * 8 * s
	drawHeroBike(ctx, f.svg, {
		x: width * 0.62,
		y: groundY + bob,
		size: 46 * s * f.scale,
		color: rgba(f.color2, 0.95),
		wheelAngle,
		pedalAngle: wheelAngle * 0.55 + f.beat * Math.PI,
	})
}
