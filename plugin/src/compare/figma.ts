import { type Measurement, type Rect, type Side, SIDES } from "./types.ts";
import { isWithin } from "./verdict.ts";

/** x と y は親の左上からの位置 */
export type FigmaNode = Rect & { name: string; text?: string; hidden?: boolean; children: FigmaNode[] };

/** textBox は、左右だけを文字の範囲に合わせた箱。位置は比較対象の左上を原点とする CSS px */
export type DomElement = { name: string; text: string; box: Rect; textBox?: Rect };

type Candidate = { element: DomElement; box: Rect; distance: number };

export function measureByFigma(root: FigmaNode, elements: DomElement[], tolerance: number): Measurement[] {
	return placedNodes(root).flatMap((node) => measureNode(node, elements, tolerance));
}

/** 返すノードの x と y は root の左上からの位置 */
export function placedNodes(root: FigmaNode): FigmaNode[] {
	return flatten({ ...root, x: 0, y: 0 }, 0, 0);
}

function flatten(node: FigmaNode, parentX: number, parentY: number): FigmaNode[] {
	if (node.hidden) return [];
	const placed = { ...node, x: parentX + node.x, y: parentY + node.y };
	return [placed, ...node.children.flatMap((child) => flatten(child, placed.x, placed.y))];
}

function measureNode(node: FigmaNode, elements: DomElement[], tolerance: number): Measurement[] {
	const subject = { name: node.name, kind: "box" } as const;
	const text = node.text === undefined ? null : normalize(node.text);
	const candidates = elements
		.filter((element) => text === null || normalize(element.text) === text)
		.map((element) => nearestBox(node, element))
		.filter(({ distance }) => text !== null || distance <= Math.max(16, (node.width + node.height) / 2))
		.sort((a, b) => a.distance - b.distance);
	const [best, ...others] = candidates;
	if (!best) return [{ ...subject, status: "no-match" }];

	const offsets = sideOffsets(best.box, node);
	const placedAsDesigned = SIDES.every((side) => isWithin(offsets[side], tolerance));
	const rivals = others.filter(
		(other) =>
			other.distance - best.distance <= tolerance * 2 &&
			distance(other.box, best.box) > 0 &&
			!(text !== null && isNested(other.element.box, best.element.box)),
	);
	if (!placedAsDesigned && rivals.length > 0) {
		return [{ ...subject, status: "ambiguous", candidates: [best, ...rivals].map(({ element }) => element.name) }];
	}
	return SIDES.map((side) => ({ ...subject, status: "measured", side, offset: offsets[side] }));
}

function normalize(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

function nearestBox(node: Rect, element: DomElement): Candidate {
	const boxes = element.textBox ? [element.box, element.textBox] : [element.box];
	return boxes.map((box) => ({ element, box, distance: distance(box, node) })).reduce((a, b) => (b.distance < a.distance ? b : a));
}

function distance(a: Rect, b: Rect): number {
	return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height);
}

function isNested(a: Rect, b: Rect): boolean {
	return contains(a, b) || contains(b, a);
}

function contains(outer: Rect, inner: Rect): boolean {
	return (
		outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height
	);
}

function sideOffsets(actual: Rect, design: Rect): Record<Side, number> {
	return {
		left: actual.x - design.x,
		right: actual.x + actual.width - (design.x + design.width),
		top: actual.y - design.y,
		bottom: actual.y + actual.height - (design.y + design.height),
	};
}
