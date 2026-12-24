import { useEffect, useId, useRef, useState } from "react";
import { chartIndexAt } from "./lib/chartScrubber.js";

export default function ChartScrubber({
  label, width, height, plotTop, plotBottom, points, children, className = "",
  preserveAspectRatio = "xMidYMid meet", pinnedIndex = null, onCommit, onHover, onClear,
}) {
  const id = useId();
  const root = useRef(null);
  const svg = useRef(null);
  const gesture = useRef(null);
  const current = useRef(null);
  const [selection, setSelection] = useState(null);
  const selectedIndex = selection?.index ?? pinnedIndex;
  const point = points[selectedIndex];
  const select = (index, mode) => {
    const last = current.current;
    if (last?.index === index && last?.mode === mode) return;
    const next = index == null ? null : { index, mode };
    current.current = next;
    setSelection(next);
    if (mode === "hover" || last?.mode === "hover") onHover?.(mode === "hover" ? index : null);
  };
  useEffect(() => {
    if (selection?.mode !== "touch") return;
    const dismiss = event => {
      if (!root.current?.contains(event.target)) {
        current.current = null;
        setSelection(null);
      }
    };
    document.addEventListener("pointerdown", dismiss, true);
    return () => document.removeEventListener("pointerdown", dismiss, true);
  }, [selection?.mode]);

  function indexFor(event) {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return null;
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return chartIndexAt(position.x, points.length, points[0].x, points.at(-1).x);
  }
  function pointerDown(event) {
    if (event.button !== 0 || !event.isPrimary || gesture.current) return;
    const index = indexFor(event);
    if (index === null) return;
    gesture.current = { id: event.pointerId, type: event.pointerType };
    event.currentTarget.setPointerCapture(event.pointerId);
    select(index, "press");
  }
  function pointerMove(event) {
    if (gesture.current?.id === event.pointerId) {
      select(indexFor(event), "press");
    } else if (!gesture.current && event.pointerType === "mouse" && event.buttons === 0) {
      select(indexFor(event), "hover");
    }
  }
  function pointerUp(event) {
    if (gesture.current?.id !== event.pointerId) return;
    const { type } = gesture.current;
    const index = indexFor(event);
    gesture.current = null;
    select(index, type === "mouse" ? "hover" : "touch");
    if (index != null) onCommit?.(index);
  }
  function cancel(event) {
    if (gesture.current?.id !== event.pointerId) return;
    gesture.current = null;
    select(null);
  }
  function keyboard(event) {
    if (event.key === "Escape") {
      if (selection || pinnedIndex != null) {
        event.preventDefault();
        event.stopPropagation();
        select(null);
        onClear?.();
      }
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && onCommit) {
      if (selectedIndex != null) {
        event.preventDefault();
        onCommit(selectedIndex);
      }
      return;
    }
    const edge = event.key === "Home" ? 0 : event.key === "End" ? points.length - 1 : null;
    const delta = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (edge === null && !delta) return;
    event.preventDefault();
    const from = selectedIndex ?? (delta < 0 ? points.length : -1);
    select(edge ?? Math.max(0, Math.min(points.length - 1, from + delta)), "keyboard");
  }

  return <div
    ref={root}
    className="admin-chart-scrub"
    role="group"
    tabIndex={0}
    aria-label={label}
    aria-describedby={id}
    onFocus={event => {
      if (event.currentTarget.matches(":focus-visible") && !gesture.current && current.current?.mode !== "press") {
        select(pinnedIndex ?? points.findLastIndex(p => p.y != null), "keyboard");
      }
    }}
    onBlur={() => { if (current.current?.mode === "keyboard") select(null); }}
    onKeyDown={keyboard}
    onPointerDown={pointerDown}
    onPointerMove={pointerMove}
    onPointerUp={pointerUp}
    onPointerCancel={cancel}
    onLostPointerCapture={cancel}
    onPointerLeave={() => { if (current.current?.mode === "hover") select(null); }}
    onContextMenu={event => event.preventDefault()}
  >
    <svg ref={svg} className={className} viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio={preserveAspectRatio} aria-hidden="true">
      {children}
      {point && <g className="admin-chart-guide" pointerEvents="none">
        <line x1={point.x} x2={point.x} y1={plotTop} y2={plotBottom} />
        {point.y != null && <circle cx={point.x} cy={point.y} r="4.5" />}
      </g>}
    </svg>
    <span id={id} className="admin-chart-sr">按住或左右滑动查看对应节点；键盘使用左右方向键，也可跳到首尾。</span>
    {point && <div className={`admin-chart-readout ${point.x > width / 2 ? "is-start" : "is-end"}`}
      aria-hidden="true" data-point-index={selectedIndex}>
      <span>{point.label}</span><strong>{point.value ?? "未显示"}</strong>
      {point.detail && <span>{point.detail}</span>}
    </div>}
    <span className="admin-chart-sr" role="status" aria-atomic="true">
      {selection?.mode === "keyboard" && point
        ? [point.label, point.value ?? "未显示", point.detail].filter(Boolean).join("，") : ""}
    </span>
  </div>;
}
