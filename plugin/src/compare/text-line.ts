import type { SideResult, Source } from "./box-side.ts";
import { type Color, colorAt, colorDistance, SAME_COLOR } from "./color.ts";
import type { Image, Rect, Side } from "./types.ts";

/** 画像の px。right と bottom は範囲に含まない */
type Bounds = { left: number; right: number; top: number; bottom: number };
type Span = { start: number; end: number };

function intersect(a: Bounds, b: Bounds): Bounds {
	return {
		left: Math.max(a.left, b.left),
		right: Math.min(a.right, b.right),
		top: Math.max(a.top, b.top),
		bottom: Math.min(a.bottom, b.bottom),
	};
}

function imageBounds(image: Image): Bounds {
	return { left: 0, right: image.width, top: 0, bottom: image.height };
}

function expand(bounds: Bounds, by: number): Bounds {
	return { left: bounds.left - by, right: bounds.right + by, top: bounds.top - by, bottom: bounds.bottom + by };
}

/** 範囲の中で最も多い色を背景とみなし、画素ごとに背景との色の差を持つ */
class Contrast {
	readonly area: Bounds;
	readonly max: number;
	readonly #values: Float64Array;
	readonly #width: number;

	constructor(image: Image, area: Bounds) {
		this.area = area;
		this.#width = Math.max(0, area.right - area.left);
		const colors: Color[] = [];
		const counts = new Map<string, { color: Color; count: number }>();
		for (let y = area.top; y < area.bottom; y++) {
			for (let x = area.left; x < area.right; x++) {
				const color = colorAt(image, x, y);
				colors.push(color);
				const entry = counts.get(color.join());
				if (entry) entry.count++;
				else counts.set(color.join(), { color, count: 1 });
			}
		}
		const background = [...counts.values()].reduce((a, b) => (b.count > a.count ? b : a), { color: [255, 255, 255], count: 0 }).color;
		this.#values = Float64Array.from(colors, (color) => colorDistance(color, background));
		this.max = this.#values.reduce((a, b) => Math.max(a, b), 0);
	}

	at(x: number, y: number): number {
		return this.#values[(y - this.area.top) * this.#width + (x - this.area.left)]!;
	}
}

/** within の範囲で、字のある列（または行）が続く区間を並べる */
function inkSpans(contrast: Contrast, threshold: number, within: Bounds, axis: "column" | "row"): Span[] {
	const [from, to, crossFrom, crossTo] =
		axis === "column" ? [within.left, within.right, within.top, within.bottom] : [within.top, within.bottom, within.left, within.right];
	const spans: Span[] = [];
	for (let i = from; i < to; i++) {
		let ink = false;
		for (let j = crossFrom; j < crossTo && !ink; j++) {
			ink = (axis === "column" ? contrast.at(i, j) : contrast.at(j, i)) >= threshold;
		}
		if (!ink) continue;
		const last = spans.at(-1);
		if (last?.end === i) last.end = i + 1;
		else spans.push({ start: i, end: i + 1 });
	}
	return spans;
}

function largestGap(spans: Span[]): number {
	return spans.slice(1).reduce((largest, span, i) => Math.max(largest, span.start - spans[i]!.end), 0);
}

/** maxGap 以下のすき間でつながる区間を 1 つの文字列とみなし、near と最も長く重なるものを選ぶ */
function pickSpan(spans: Span[], maxGap: number, near: Span): Span | null {
	const joined: Span[] = [];
	for (const span of spans) {
		const last = joined.at(-1);
		if (last && span.start - last.end <= maxGap) last.end = span.end;
		else joined.push({ ...span });
	}
	const overlap = (span: Span) => Math.min(span.end, near.end) - Math.max(span.start, near.start);
	const best = joined.reduce<Span | null>((a, b) => (a && overlap(a) >= overlap(b) ? a : b), null);
	return best && overlap(best) > 0 ? best : null;
}

function everySide(result: SideResult): Record<Side, SideResult> {
	return { left: result, right: result, top: result, bottom: result };
}

export function measureTextLine(line: Rect, clip: Rect | null, { design, actual, scale, range }: Source): Record<Side, SideResult> {
	// ブラウザが返す文字の範囲から、字の端がはみ出すことがある
	const lineBounds = {
		left: Math.floor((line.x - 1) * scale),
		right: Math.ceil((line.x + line.width + 1) * scale),
		top: Math.floor((line.y - 1) * scale),
		bottom: Math.ceil((line.y + line.height + 1) * scale),
	};
	const shown = clip && {
		left: Math.round(clip.x * scale),
		right: Math.round((clip.x + clip.width) * scale),
		top: Math.round(clip.y * scale),
		bottom: Math.round((clip.y + clip.height) * scale),
	};
	const actualInk = new Contrast(actual, intersect(shown ? intersect(lineBounds, shown) : lineBounds, imageBounds(actual)));
	if (actualInk.max <= SAME_COLOR) return everySide({ status: "unmeasurable" });
	const columns = inkSpans(actualInk, actualInk.max / 2, actualInk.area, "column");
	const rows = inkSpans(actualInk, actualInk.max / 2, actualInk.area, "row");
	const text: Bounds = { left: columns[0]!.start, right: columns.at(-1)!.end, top: rows[0]!.start, bottom: rows.at(-1)!.end };

	// 範囲の端まで字が続いていれば、その先にも続いているかもしれない。ちょうど range だけ離れた字と区別できるよう、1 画素広く読む
	const designInk = new Contrast(design, intersect(expand(text, range + 1), imageBounds(design)));
	if (designInk.max <= SAME_COLOR) return everySide({ status: "not-found" });
	const threshold = Math.min(designInk.max, actualInk.max) / 2;

	// 実装の文字の中にあるすき間は、デザインでも同じ文字列の中のすき間とみなす。左右は、単語の間の空白も同じ文字列に含める
	const columnGap = Math.max(largestGap(columns) + scale, (text.bottom - text.top) / 3);
	const rowGap = largestGap(rows) + scale;
	const pickColumns = (within: Bounds) =>
		pickSpan(inkSpans(designInk, threshold, within, "column"), columnGap, { start: text.left, end: text.right });
	const roughColumns = pickColumns(designInk.area);
	const foundRows =
		roughColumns &&
		pickSpan(inkSpans(designInk, threshold, { ...designInk.area, left: roughColumns.start, right: roughColumns.end }, "row"), rowGap, {
			start: text.top,
			end: text.bottom,
		});
	const foundColumns = foundRows && pickColumns({ ...designInk.area, top: foundRows.start, bottom: foundRows.end });
	if (!foundColumns) return everySide({ status: "not-found" });

	const found: Bounds = { left: foundColumns.start, right: foundColumns.end, top: foundRows.start, bottom: foundRows.end };
	const compare = (side: Side): SideResult => {
		const cutOff = shown !== null && text[side] === shown[side] && lineBounds[side] !== shown[side];
		if (cutOff) return { status: "unmeasurable" };
		if (Math.abs(text[side] - found[side]) > range) return { status: "not-found" };
		return { status: "measured", offset: (text[side] - found[side]) / scale };
	};
	return { left: compare("left"), right: compare("right"), top: compare("top"), bottom: compare("bottom") };
}
