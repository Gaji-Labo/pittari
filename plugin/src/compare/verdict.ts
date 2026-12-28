import type { Measurement, Verdict } from "./types.ts";

export type Limits = { offset: number; pixelRatio: number };

const ROUNDING_ERROR = 1e-6;

export function isWithin(offset: number, limit: number): boolean {
	return Math.abs(offset) <= limit + ROUNDING_ERROR;
}

export function judge(measurements: Measurement[], pixelRatio: number | null, limits: Limits): Verdict {
	const relevant = measurements.filter((m) => m.status !== "unmeasurable");
	const misplaced = relevant.some((m) => m.status !== "measured" || !isWithin(m.offset, limits.offset));
	if (misplaced || (pixelRatio !== null && pixelRatio > limits.pixelRatio)) return "fail";
	return relevant.length === 0 || pixelRatio === null ? "unmeasurable" : "pass";
}
