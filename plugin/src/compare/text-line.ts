import type { SideResult, Source } from "./box-side.ts";
import { type Color, colorAt, colorDistance, SAME_COLOR_MAX_DISTANCE } from "./color.ts";
import { median } from "./median.ts";
import type { Image, Rect, Side } from "./types.ts";

/** 画像の px。right と bottom は範囲に含まない */
type Bounds = { left: number; right: number; top: number; bottom: number };
type Span = { start: number; end: number };

// ブラウザが返す文字の範囲から、字の端がはみ出すことがある
const GLYPH_OVERHANG_CSS_PX = 1;

const SAME_BACKGROUND_MIN_SHARE = 1 / 4;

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

function colorsIn(image: Image, { left, right, top, bottom }: Bounds): Color[] {
	const colors: Color[] = [];
	for (let y = top; y < bottom; y++) {
		for (let x = left; x < right; x++) colors.push(colorAt(image, x, y));
	}
	return colors;
}

function medianColor(colors: Color[]): Color {
	return [median(colors.map((c) => c[0])), median(colors.map((c) => c[1])), median(colors.map((c) => c[2]))];
}

function colorAroundText(image: Image, area: Bounds): Color {
	const perimeter = [
		{ ...area, bottom: area.top + 1 },
		{ ...area, top: area.bottom - 1 },
		{ ...area, right: area.left + 1 },
		{ ...area, left: area.right - 1 },
	];
	return medianColor(perimeter.flatMap((edge) => colorsIn(image, edge)));
}

function designBackground(design: Image, area: Bounds, actualBackground: Color): Color {
	const colors = colorsIn(design, area);
	const same = colors.filter((color) => colorDistance(color, actualBackground) <= SAME_COLOR_MAX_DISTANCE);
	const isRecolored = same.length < colors.length * SAME_BACKGROUND_MIN_SHARE;
	return isRecolored ? colorAroundText(design, area) : actualBackground;
}

class ContrastToBackground {
	readonly area: Bounds;
	readonly max: number;
	readonly #values: Float64Array;
	readonly #width: number;

	constructor(image: Image, area: Bounds, background: Color) {
		this.area = area;
		this.#width = Math.max(0, area.right - area.left);
		this.#values = Float64Array.from(colorsIn(image, area), (color) => colorDistance(color, background));
		this.max = this.#values.reduce((a, b) => Math.max(a, b), 0);
	}

	at(x: number, y: number): number {
		return this.#values[(y - this.area.top) * this.#width + (x - this.area.left)]!;
	}
}

function inkSpans(contrast: ContrastToBackground, threshold: number, within: Bounds, axis: "column" | "row"): Span[] {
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

function joinSpans(spans: Span[], maxGap: number): Span[] {
	const joined: Span[] = [];
	for (const span of spans) {
		const last = joined.at(-1);
		if (last && span.start - last.end <= maxGap) last.end = span.end;
		else joined.push({ ...span });
	}
	return joined;
}

function mostOverlapping(spans: Span[], near: Span): Span | null {
	const overlap = (span: Span) => Math.min(span.end, near.end) - Math.max(span.start, near.start);
	const best = spans.reduce<Span | null>((a, b) => (a && overlap(a) >= overlap(b) ? a : b), null);
	return best && overlap(best) > 0 ? best : null;
}

function everySide(result: SideResult): Record<Side, SideResult> {
	return { left: result, right: result, top: result, bottom: result };
}

export function measureTextLine(line: Rect, clip: Rect | null, { design, actual, scale, searchRangeImagePx }: Source): Record<Side, SideResult> {
	const lineBounds = {
		left: Math.floor((line.x - GLYPH_OVERHANG_CSS_PX) * scale),
		right: Math.ceil((line.x + line.width + GLYPH_OVERHANG_CSS_PX) * scale),
		top: Math.floor((line.y - GLYPH_OVERHANG_CSS_PX) * scale),
		bottom: Math.ceil((line.y + line.height + GLYPH_OVERHANG_CSS_PX) * scale),
	};
	const shown = clip && {
		left: Math.round(clip.x * scale),
		right: Math.round((clip.x + clip.width) * scale),
		top: Math.round(clip.y * scale),
		bottom: Math.round((clip.y + clip.height) * scale),
	};
	const actualArea = intersect(shown ? intersect(lineBounds, shown) : lineBounds, imageBounds(actual));
	const actualBackground = colorAroundText(actual, actualArea);
	const actualInk = new ContrastToBackground(actual, actualArea, actualBackground);
	if (actualInk.max <= SAME_COLOR_MAX_DISTANCE) return everySide({ status: "unmeasurable" });
	const columns = inkSpans(actualInk, actualInk.max / 2, actualInk.area, "column");
	const rows = inkSpans(actualInk, actualInk.max / 2, actualInk.area, "row");
	const text: Bounds = { left: columns[0]!.start, right: columns.at(-1)!.end, top: rows[0]!.start, bottom: rows.at(-1)!.end };

	const designArea = intersect(expand(text, searchRangeImagePx + 1), imageBounds(design));
	const designInk = new ContrastToBackground(design, designArea, designBackground(design, intersect(actualArea, imageBounds(design)), actualBackground));
	if (designInk.max <= SAME_COLOR_MAX_DISTANCE) return everySide({ status: "not-found" });
	const threshold = Math.min(designInk.max, actualInk.max) / 2;

	const wordSpace = (text.bottom - text.top) / 3;
	const maxColumnGap = Math.max(largestGap(columns) + scale, wordSpace);
	const maxRowGap = largestGap(rows) + scale;
	const pickColumns = (within: Bounds) =>
		mostOverlapping(joinSpans(inkSpans(designInk, threshold, within, "column"), maxColumnGap), { start: text.left, end: text.right });
	const pickRows = ({ start, end }: Span) =>
		mostOverlapping(joinSpans(inkSpans(designInk, threshold, { ...designArea, left: start, right: end }, "row"), maxRowGap), { start: text.top, end: text.bottom });
	const roughColumns = pickColumns(intersect(designArea, { ...designArea, top: text.top, bottom: text.bottom }));
	const roughRows = roughColumns && pickRows(roughColumns);
	const foundColumns = roughRows && pickColumns({ ...designArea, top: roughRows.start, bottom: roughRows.end });
	const foundRows = foundColumns && pickRows(foundColumns);
	if (!foundRows) return everySide({ status: "not-found" });

	const found: Bounds = { left: foundColumns.start, right: foundColumns.end, top: foundRows.start, bottom: foundRows.end };
	const compare = (side: Side): SideResult => {
		const cutOff = shown !== null && text[side] === shown[side] && lineBounds[side] !== shown[side];
		if (cutOff) return { status: "unmeasurable" };
		if (Math.abs(text[side] - found[side]) > searchRangeImagePx) return { status: "not-found" };
		return { status: "measured", offset: (text[side] - found[side]) / scale };
	};
	return { left: compare("left"), right: compare("right"), top: compare("top"), bottom: compare("bottom") };
}
