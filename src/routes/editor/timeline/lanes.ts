// Per-lane vertical metrics, matching the original single-element track rows
// (h-10 row, top-1 box offset, h-8 box).
export const LANE_HEIGHT = 40
export const LANE_GAP = 4

const EPSILON = 1e-6

export interface LanePacking<T> {
	assignments: { item: T; lane: number }[]
	laneCount: number
}

// Greedy first-fit: each item lands on the first lane whose previous item has
// already ended, else opens a new lane. Items are processed in start order.
export function packLanes<T>(
	items: T[],
	getStart: (it: T) => number,
	getEnd: (it: T) => number,
): LanePacking<T> {
	const sorted = items
		.map((item, index) => ({ item, index }))
		.sort((a, b) => getStart(a.item) - getStart(b.item) || a.index - b.index)

	const laneEnds: number[] = []
	const laneOf = new Map<number, number>()

	for (const { item, index } of sorted) {
		const start = getStart(item)
		let lane = laneEnds.findIndex((end) => end <= start + EPSILON)
		if (lane === -1) {
			lane = laneEnds.length
			laneEnds.push(getEnd(item))
		} else {
			laneEnds[lane] = getEnd(item)
		}
		laneOf.set(index, lane)
	}

	return {
		assignments: items.map((item, index) => ({ item, lane: laneOf.get(index) ?? 0 })),
		laneCount: Math.max(1, laneEnds.length),
	}
}
