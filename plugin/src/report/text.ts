import type { PixelDifference } from "../compare/pixels.ts";
import type { Measurement, Side } from "../compare/types.ts";
import { isWithin, type Limits } from "../compare/verdict.ts";

const SIDE_NAMES: Record<Side, string> = { left: "左辺", right: "右辺", top: "上辺", bottom: "下辺" };

/** 例: 右へ 3px。左右の辺は右か左、上下の辺は下か上で書く */
function direction(side: Side, offset: number): string {
	const horizontal = side === "left" || side === "right";
	const toward = horizontal ? (offset > 0 ? "右" : "左") : offset > 0 ? "下" : "上";
	return `${toward}へ ${Math.round(Math.abs(offset) * 100) / 100}px`;
}

/** 許容範囲に収まらない要素を 1 行ずつ書く。測れなかった辺は数だけを書くので、ここには出さない */
export function describeOffsets(measurements: Measurement[], limits: Limits): string[] {
	const bySubject = new Map<string, string[]>();
	for (const m of measurements) {
		const problem = describeProblem(m, limits);
		if (problem === null) continue;
		const subject = m.kind === "text" ? `${m.name} の文字` : m.name;
		bySubject.set(subject, [...(bySubject.get(subject) ?? []), problem]);
	}
	return [...bySubject].map(([subject, problems]) => `${subject}: ${problems.join("、")}`);
}

function describeProblem(m: Measurement, limits: Limits): string | null {
	switch (m.status) {
		case "measured":
			return isWithin(m.offset, limits.offset) ? null : `${SIDE_NAMES[m.side]}が${direction(m.side, m.offset)}`;
		case "not-found":
			return `${SIDE_NAMES[m.side]}がデザインの近くに見つからない`;
		case "no-match":
			return "対応する実装の要素が無い";
		case "ambiguous":
			return `対応する実装の要素を 1 つに絞れない（${m.candidates.join("、")}）`;
		case "unmeasurable":
			return null;
	}
}

export function describePixels({ ratio, areas }: PixelDifference, scale: number): string[] {
	if (ratio === null) return ["画素の差分: 比べた画素が無い"];
	const css = (value: number) => Math.round((value / scale) * 10) / 10;
	return [
		`画素の差分: ${(ratio * 100).toFixed(2)}%`,
		...areas.slice(0, 5).map((area) => `  x ${css(area.x)}, y ${css(area.y)}, 幅 ${css(area.width)}, 高さ ${css(area.height)}（CSS px）`),
		...(areas.length > 5 ? [`  ほか ${areas.length - 5} か所`] : []),
	];
}
