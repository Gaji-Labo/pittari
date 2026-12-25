import type { DomElement } from "../compare/figma.ts";
import type { ImageElement } from "../compare/image.ts";
import type { Rect, Side } from "../compare/types.ts";

export type PageElement = ImageElement & DomElement;

export type CollectedPage = {
	screenshotClip: Rect;
	elements: PageElement[];
};

/** Playwright がこの関数のソースを文字列にしてブラウザへ送るので、関数の外の値を参照できない */
export function collectElements(root: Element): CollectedPage {
	type Edges = { left: number; right: number; top: number; bottom: number };

	const rootRect = root.getBoundingClientRect();
	// Chrome は小数の位置にある箱を、最も近い画素に合わせて描く
	const originX = Math.round(rootRect.left + scrollX);
	const originY = Math.round(rootRect.top + scrollY);
	const toRect = ({ left, right, top, bottom }: Edges): Rect => ({
		x: left + scrollX - originX,
		y: top + scrollY - originY,
		width: right - left,
		height: bottom - top,
	});
	const intersect = (a: Edges, b: Edges): Edges => {
		const left = Math.max(a.left, b.left);
		const top = Math.max(a.top, b.top);
		return { left, top, right: Math.max(left, Math.min(a.right, b.right)), bottom: Math.max(top, Math.min(a.bottom, b.bottom)) };
	};

	const nameOf = (element: Element) =>
		element.id ? `#${element.id}` : [element.localName, ...[...element.classList].slice(0, 2)].join(".");
	const isTransparent = (color: string) => color === "transparent" || /^rgba\(.*, 0\)$/.test(color) || /\/ 0\)$/.test(color);
	const REPLACED = ["img", "video", "canvas", "iframe", "input", "select", "textarea"];

	const paintedSides = (element: Element, style: CSSStyleDeclaration): Side[] => {
		const sides: Side[] = ["left", "right", "top", "bottom"];
		if (!isTransparent(style.backgroundColor) || style.backgroundImage !== "none" || REPLACED.includes(element.localName)) return sides;
		return sides.filter(
			(side) =>
				parseFloat(style.getPropertyValue(`border-${side}-width`)) > 0 && !isTransparent(style.getPropertyValue(`border-${side}-color`)),
		);
	};

	const maxCornerRadiusOf = (style: CSSStyleDeclaration, rect: DOMRect): number => {
		const longer = Math.max(rect.width, rect.height);
		const corners = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomLeftRadius, style.borderBottomRightRadius];
		const values = corners.flatMap((corner) =>
			corner.split(" ").map((value) => (value.endsWith("%") ? (parseFloat(value) / 100) * longer : parseFloat(value))),
		);
		return Math.min(Math.max(...values), Math.min(rect.width, rect.height) / 2);
	};

	const textLinesOf = (element: Element): Edges[] => {
		const lines: Edges[] = [];
		for (const node of element.childNodes) {
			if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
			const range = document.createRange();
			range.selectNodeContents(node);
			for (const { left, right, top, bottom } of range.getClientRects()) {
				if (right - left === 0) continue;
				const line = lines.find((l) => Math.min(l.bottom, bottom) - Math.max(l.top, top) > (bottom - top) / 2);
				if (!line) {
					lines.push({ left, right, top, bottom });
					continue;
				}
				line.left = Math.min(line.left, left);
				line.right = Math.max(line.right, right);
				line.top = Math.min(line.top, top);
				line.bottom = Math.max(line.bottom, bottom);
			}
		}
		return lines;
	};

	const elements: PageElement[] = [];
	const visit = (element: Element, clip: Edges | null) => {
		const style = getComputedStyle(element);
		if (style.display === "none" || style.opacity === "0") return;
		const rect = element.getBoundingClientRect();
		const clipsContent = style.overflowX !== "visible" || style.overflowY !== "visible";
		const ownClip = style.clipPath === "none" ? clip : intersect(clip ?? rect, rect);
		const contentClip = clipsContent ? intersect(ownClip ?? rect, rect) : ownClip;

		if (style.visibility === "visible" && rect.width > 0 && rect.height > 0) {
			const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
			const item: PageElement = {
				name: nameOf(element),
				text,
				box: toRect(rect),
				paintedSides: paintedSides(element, style),
				maxCornerRadius: maxCornerRadiusOf(style, rect),
				clip: contentClip && toRect(contentClip),
				textLines: textLinesOf(element).map(toRect),
			};
			if (text) {
				const range = document.createRange();
				range.selectNodeContents(element);
				const { left, right } = range.getBoundingClientRect();
				item.textBox = toRect({ left, right, top: rect.top, bottom: rect.bottom });
			}
			elements.push(item);
		}
		if (element.localName === "svg") return;
		for (const child of element.children) visit(child, contentClip);
	};
	visit(root, null);

	return {
		screenshotClip: {
			x: originX,
			y: originY,
			width: Math.round(rootRect.right + scrollX) - originX,
			height: Math.round(rootRect.bottom + scrollY) - originY,
		},
		elements,
	};
}
