export type Rect = { x: number; y: number; width: number; height: number };

export type Image = { width: number; height: number; data: Uint8Array };

export type Side = "left" | "right" | "top" | "bottom";

export const SIDES = ["left", "right", "top", "bottom"] as const satisfies readonly Side[];

type Subject = { name: string; kind: "box" | "text" };

export type Measurement =
	| (Subject & { status: "measured"; side: Side; offset: number })
	| (Subject & { status: "not-found"; side: Side })
	| (Subject & { status: "unmeasurable"; side: Side })
	| (Subject & { status: "no-match" })
	| (Subject & { status: "ambiguous"; candidates: string[] });

export type Verdict = "pass" | "fail" | "unmeasurable";
