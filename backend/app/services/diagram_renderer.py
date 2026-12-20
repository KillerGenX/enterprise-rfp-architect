"""Pure Offline Pillow Architecture Diagram Renderer (v6.0).

Parses Mermaid flowchart/graph definitions (nodes, labels, edges, subgraphs)
and renders crisp, print-quality PNG diagrams using a Warm Boutique Executive
palette with zero external browser, Playwright, or CDN dependencies.
"""

from __future__ import annotations

import io
import math
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

from PIL import Image, ImageDraw, ImageFont


# ---------------------------------------------------------------------------
# Color & Font Helpers
# ---------------------------------------------------------------------------

def parse_hex_rgb(hex_color: str, fallback: tuple[int, int, int] = (5, 150, 105)) -> tuple[int, int, int]:
    """Parse '#RRGGBB' or '#RGB' safely into an (R, G, B) tuple."""
    raw = (hex_color or "").strip().lstrip("#")
    if len(raw) == 3 and all(c in "0123456789abcdefABCDEF" for c in raw):
        raw = "".join(c * 2 for c in raw)
    if len(raw) == 6 and all(c in "0123456789abcdefABCDEF" for c in raw):
        return (int(raw[0:2], 16), int(raw[2:4], 16), int(raw[4:6], 16))
    return fallback


def tint_rgb(rgb: tuple[int, int, int], toward_white: float = 0.88) -> tuple[int, int, int]:
    """Lighten an RGB color toward white by `toward_white` (0..1)."""
    t = max(0.0, min(1.0, toward_white))
    return (
        int(rgb[0] + (255 - rgb[0]) * t),
        int(rgb[1] + (255 - rgb[1]) * t),
        int(rgb[2] + (255 - rgb[2]) * t),
    )


def darken_rgb(rgb: tuple[int, int, int], factor: float = 0.78) -> tuple[int, int, int]:
    f = max(0.0, min(1.0, factor))
    return (int(rgb[0] * f), int(rgb[1] * f), int(rgb[2] * f))


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates: list[str] = []
    if bold:
        candidates = [
            "C:/Windows/Fonts/segoeuib.ttf",
            "C:/Windows/Fonts/arialbd.ttf",
            "C:/Windows/Fonts/calibrib.ttf",
            "C:/Windows/Fonts/tahomabd.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
    else:
        candidates = [
            "C:/Windows/Fonts/segoeui.ttf",
            "C:/Windows/Fonts/arial.ttf",
            "C:/Windows/Fonts/calibri.ttf",
            "C:/Windows/Fonts/tahoma.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    for path_str in candidates:
        if Path(path_str).exists():
            try:
                return ImageFont.truetype(path_str, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


# ---------------------------------------------------------------------------
# Mermaid Graph AST & Parser
# ---------------------------------------------------------------------------

@dataclass
class _Node:
    node_id: str
    label: str
    shape: str = "rect"  # rect | round | diamond | stadium | db
    subgraph: str | None = None
    layer: int = 0
    order: int = 0
    x: float = 0.0
    y: float = 0.0
    w: float = 0.0
    h: float = 0.0


@dataclass
class _Edge:
    src: str
    dst: str
    label: str = ""
    dashed: bool = False


@dataclass
class _Subgraph:
    sg_id: str
    label: str
    node_ids: list[str] = field(default_factory=list)


_NODE_TOKEN_RE = re.compile(
    r"""^\s*([A-Za-z0-9_.-]+)\s*(?:
        \(\(\s*"?([^)"]*?)"?\s*\)\) |
        \(\[\s*"?([^\]"]*?)"?\s*\]\) |
        \[\(\s*"?([^)"]*?)"?\s*\)\] |
        \{\{\s*"?([^}"]*?)"?\s*\}\} |
        \[\s*"([^"]*)"\s*\] |
        \[\s*'([^']*)'\s*\] |
        \[\s*([^\]]+)\s*\] |
        \(\s*"([^"]*)"\s*\) |
        \(\s*'([^']*)'\s*\) |
        \(\s*([^)]+)\s*\) |
        \{\s*"([^"]*)"\s*\} |
        \{\s*([^}]+)\s*\}
    )?\s*$""",
    re.VERBOSE,
)

_EDGE_SPLIT_RE = re.compile(
    r"""\s*(?:
        (-->\|([^|]*)\|)|
        (-\.->\|([^|]*)\|)|
        (==>\|([^|]*)\|)|
        (--\s+([^-\n]+?)\s+-->)|
        (-\.\s+([^.\n]+?)\s+\.->)|
        (-->)|
        (-\.->)|
        (==>)|
        (---)|
        (->)
    )\s*""",
    re.VERBOSE,
)

_SUBGRAPH_RE = re.compile(
    r'^\s*subgraph\s+([A-Za-z0-9_.-]+)?\s*(?:\[\s*"?([^\]"]*)"?\s*\]|"([^"]+)"|(.+))?$',
    re.IGNORECASE,
)

_DIR_RE = re.compile(r"^\s*(?:flowchart|graph)\s+(LR|RL|TD|TB|BT)\b", re.IGNORECASE)


def _clean_label(raw: str) -> str:
    txt = (raw or "").strip().strip('"').strip("'")
    txt = re.sub(r"<br\s*/?>", "\n", txt, flags=re.IGNORECASE)
    txt = re.sub(r"</?[a-zA-Z][^>]*>", "", txt)
    txt = re.sub(r"[ \t]+", " ", txt)
    return txt.strip()


def _parse_node_token(token: str) -> tuple[str, str | None, str] | None:
    tok = token.strip().rstrip(";")
    if not tok:
        return None
    low = tok.lower()
    if low.startswith(("classdef ", "class ", "style ", "linkstyle ", "click ", "%%")):
        return None
    # Remove trailing :::className
    tok = re.sub(r":::[A-Za-z0-9_-]+$", "", tok).strip()
    m = _NODE_TOKEN_RE.match(tok)
    if not m:
        return None
    nid = m.group(1)
    if nid.lower() in {"end", "subgraph", "flowchart", "graph", "direction"}:
        return None
    groups = m.groups()
    # Map 0-based m.groups() index to shape (group 1 is node_id at index 0)
    shape_map = [
        (1, "circle"),
        (2, "stadium"),
        (3, "db"),
        (4, "hex"),
        (5, "rect"),
        (6, "rect"),
        (7, "rect"),
        (8, "round"),
        (9, "round"),
        (10, "round"),
        (11, "diamond"),
        (12, "diamond"),
    ]
    for idx, shp in shape_map:
        if groups[idx] is not None:
            return (nid, _clean_label(groups[idx]), shp)
    return (nid, None, "rect")


def _parse_mermaid(code: str) -> tuple[str, dict[str, _Node], list[_Edge], list[_Subgraph]]:
    direction = "LR"
    nodes: dict[str, _Node] = {}
    edges: list[_Edge] = []
    subgraphs: list[_Subgraph] = []
    sg_stack: list[_Subgraph] = []

    def upsert_node(nid: str, label: str | None, shape: str) -> _Node:
        existing = nodes.get(nid)
        if existing is None:
            existing = _Node(
                node_id=nid,
                label=label if label else nid.replace("_", " ").replace("-", " "),
                shape=shape,
                subgraph=sg_stack[-1].sg_id if sg_stack else None,
            )
            nodes[nid] = existing
            if sg_stack and nid not in sg_stack[-1].node_ids:
                sg_stack[-1].node_ids.append(nid)
        else:
            if label:
                existing.label = label
            if shape != "rect":
                existing.shape = shape
            if existing.subgraph is None and sg_stack:
                existing.subgraph = sg_stack[-1].sg_id
                if nid not in sg_stack[-1].node_ids:
                    sg_stack[-1].node_ids.append(nid)
        return existing

    # Normalize lines and handle inline semicolons
    raw_lines: list[str] = []
    for line in (code or "").splitlines():
        line = line.strip()
        if not line or line.startswith("%%"):
            continue
        # Remove inline fenced code markers if caller passed raw markdown
        if line.startswith("```"):
            continue
        for part in line.split(";"):
            p = part.strip()
            if p:
                raw_lines.append(p)

    for line in raw_lines:
        dm = _DIR_RE.match(line)
        if dm:
            direction = dm.group(1).upper()
            continue
        if re.match(r"^direction\s+(LR|RL|TD|TB|BT)$", line, flags=re.IGNORECASE):
            direction = line.split()[-1].upper()
            continue
        if line.lower() == "end":
            if sg_stack:
                sg_stack.pop()
            continue
        if re.match(r"^subgraph\b", line, flags=re.IGNORECASE):
            sm = _SUBGRAPH_RE.match(line)
            if sm:
                raw_id = (sm.group(1) or f"sg_{len(subgraphs)+1}").strip()
                raw_lbl = sm.group(2) or sm.group(3) or sm.group(4) or raw_id
                sg = _Subgraph(sg_id=raw_id, label=_clean_label(raw_lbl))
                subgraphs.append(sg)
                sg_stack.append(sg)
            continue
        if line.lower().startswith(("classdef ", "class ", "style ", "linkstyle ", "click ")):
            continue

        # Check for edges (supporting chained edges like A --> B -->|lbl| C)
        matches = list(_EDGE_SPLIT_RE.finditer(line))
        if matches:
            segments: list[str] = []
            edge_specs: list[tuple[str, bool]] = []
            pos = 0
            for m in matches:
                segments.append(line[pos : m.start()].strip())
                lbl = (
                    m.group(2)
                    or m.group(4)
                    or m.group(6)
                    or m.group(8)
                    or m.group(10)
                    or ""
                )
                dashed = bool(m.group(3) or m.group(9) or m.group(12))
                edge_specs.append((_clean_label(lbl), dashed))
                pos = m.end()
            segments.append(line[pos:].strip())

            # Support ampersand fan-out (A & B --> C)
            prev_ids: list[str] = []
            for seg_idx, seg in enumerate(segments):
                curr_ids: list[str] = []
                for sub_tok in seg.split("&"):
                    parsed = _parse_node_token(sub_tok)
                    if parsed:
                        nid, lbl, shp = parsed
                        upsert_node(nid, lbl, shp)
                        curr_ids.append(nid)
                if seg_idx > 0 and prev_ids and curr_ids:
                    elbl, dashed = edge_specs[seg_idx - 1]
                    for s_id in prev_ids:
                        for d_id in curr_ids:
                            if s_id != d_id:
                                edges.append(_Edge(src=s_id, dst=d_id, label=elbl, dashed=dashed))
                if curr_ids:
                    prev_ids = curr_ids
            continue

        # Standalone node declaration
        parsed = _parse_node_token(line)
        if parsed:
            nid, lbl, shp = parsed
            upsert_node(nid, lbl, shp)

    return direction, nodes, edges, subgraphs


def _build_default_enterprise_topology() -> tuple[str, dict[str, _Node], list[_Edge], list[_Subgraph]]:
    """Fallback 4-layer enterprise reference topology when Mermaid is empty/unparseable."""
    nodes = {
        "hq": _Node("hq", "Headquarters\n& Core Campus", "rect", "sg_sites"),
        "branch": _Node("branch", "Regional Branches\n& Field Sites", "rect", "sg_sites"),
        "remote": _Node("remote", "Remote Users\n& Mobile Ops", "round", "sg_sites"),
        "sdwan": _Node("sdwan", "Dual-Link SD-WAN\n& Backbone Fiber", "rect", "sg_conn"),
        "ngfw": _Node("ngfw", "NGFW / Zero Trust\n& Anti-DDoS", "rect", "sg_conn"),
        "dc": _Node("dc", "Sovereign Cloud\nTier-III Primary DC", "rect", "sg_cloud"),
        "dr": _Node("dr", "Active-Passive\nDisaster Recovery", "rect", "sg_cloud"),
        "noc": _Node("noc", "24x7 Managed NOC\n& Telemetry", "rect", "sg_ops"),
        "soc": _Node("soc", "24x7 Managed SOC\nSIEM & IR", "rect", "sg_ops"),
    }
    subgraphs = [
        _Subgraph("sg_sites", "CLIENT SITES", ["hq", "branch", "remote"]),
        _Subgraph("sg_conn", "CONNECTIVITY & SECURITY", ["sdwan", "ngfw"]),
        _Subgraph("sg_cloud", "SOVEREIGN CLOUD & DC", ["dc", "dr"]),
        _Subgraph("sg_ops", "MANAGED NOC / SOC", ["noc", "soc"]),
    ]
    edges = [
        _Edge("hq", "sdwan", "MPLS / Fiber"),
        _Edge("branch", "sdwan", "Dual-ISP"),
        _Edge("remote", "ngfw", "ZTNA"),
        _Edge("sdwan", "ngfw", "Encrypted"),
        _Edge("ngfw", "dc", "Inspect"),
        _Edge("dc", "dr", "Sync / RPO", dashed=True),
        _Edge("dc", "noc", "SNMP / Logs"),
        _Edge("ngfw", "soc", "SIEM Feed"),
    ]
    return "LR", nodes, edges, subgraphs


# ---------------------------------------------------------------------------
# Layout Engine
# ---------------------------------------------------------------------------

def _assign_layers(nodes: dict[str, _Node], edges: list[_Edge], subgraphs: list[_Subgraph]) -> list[list[_Node]]:
    if not nodes:
        return []
    incoming: dict[str, list[str]] = {nid: [] for nid in nodes}
    outgoing: dict[str, list[str]] = {nid: [] for nid in nodes}
    for e in edges:
        if e.src in nodes and e.dst in nodes:
            outgoing[e.src].append(e.dst)
            incoming[e.dst].append(e.src)

    # Cycle-safe longest-path layering
    in_deg = {nid: len(incoming[nid]) for nid in nodes}
    queue = [nid for nid, d in in_deg.items() if d == 0]
    if not queue:
        queue = [next(iter(nodes))]

    layer_map: dict[str, int] = {nid: 0 for nid in queue}
    visited_count: dict[str, int] = {nid: 0 for nid in nodes}
    order_seq: list[str] = []

    while queue:
        cur = queue.pop(0)
        if cur in order_seq:
            continue
        order_seq.append(cur)
        cur_l = layer_map.get(cur, 0)
        for nxt in outgoing[cur]:
            # Limit depth to prevent runaway cycles
            cand = min(cur_l + 1, len(nodes))
            if cand > layer_map.get(nxt, -1) and visited_count[nxt] < len(nodes):
                layer_map[nxt] = cand
            visited_count[nxt] += 1
            in_deg[nxt] -= 1
            if in_deg[nxt] <= 0 and nxt not in order_seq:
                queue.append(nxt)

    # Place any disconnected or cyclic nodes neatly
    max_l = max(layer_map.values(), default=0)
    for nid in nodes:
        if nid not in layer_map:
            layer_map[nid] = 0 if not incoming[nid] else min(max_l + 1, max(layer_map.get(p, 0) + 1 for p in incoming[nid]))

    # Keep subgraphs compact if nodes share a subgraph and have no edge separation
    buckets: dict[int, list[_Node]] = {}
    sg_order = {sg.sg_id: idx for idx, sg in enumerate(subgraphs)}
    for nid, node in nodes.items():
        node.layer = layer_map[nid]
        buckets.setdefault(node.layer, []).append(node)

    # Sort nodes inside each layer by subgraph order, then original declaration order
    decl_idx = {nid: i for i, nid in enumerate(nodes)}
    layers: list[list[_Node]] = []
    for l_idx in sorted(buckets):
        grp = sorted(
            buckets[l_idx],
            key=lambda n: (sg_order.get(n.subgraph or "", 999), decl_idx[n.node_id]),
        )
        for pos, n in enumerate(grp):
            n.order = pos
        layers.append(grp)
    return layers


# ---------------------------------------------------------------------------
# Text Wrapping & Vector Primitives
# ---------------------------------------------------------------------------

def _wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_width: float) -> list[str]:
    lines: list[str] = []
    for para in (text or "").splitlines() or [""]:
        words = para.split()
        if not words:
            continue
        cur = words[0]
        for w in words[1:]:
            test = f"{cur} {w}"
            bbox = draw.textbbox((0, 0), test, font=font)
            if (bbox[2] - bbox[0]) <= max_width:
                cur = test
            else:
                lines.append(cur)
                cur = w
        lines.append(cur)
    return lines[:4] if lines else [""]


def _draw_arrowhead(
    draw: ImageDraw.ImageDraw,
    tip: tuple[float, float],
    angle: float,
    size: float,
    color: tuple[int, int, int],
) -> None:
    tx, ty = tip
    spread = math.radians(26)
    p1 = (tx - size * math.cos(angle - spread), ty - size * math.sin(angle - spread))
    p2 = (tx - size * math.cos(angle + spread), ty - size * math.sin(angle + spread))
    draw.polygon([(tx, ty), p1, p2], fill=color)


def _cubic_bezier(
    p0: tuple[float, float],
    p1: tuple[float, float],
    p2: tuple[float, float],
    p3: tuple[float, float],
    steps: int = 28,
) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1 - t
        x = mt**3 * p0[0] + 3 * mt**2 * t * p1[0] + 3 * mt * t**2 * p2[0] + t**3 * p3[0]
        y = mt**3 * p0[1] + 3 * mt**2 * t * p1[1] + 3 * mt * t**2 * p2[1] + t**3 * p3[1]
        pts.append((x, y))
    return pts


def _draw_polyline(
    draw: ImageDraw.ImageDraw,
    pts: list[tuple[float, float]],
    color: tuple[int, int, int],
    width: int,
    dashed: bool = False,
) -> None:
    if len(pts) < 2:
        return
    if not dashed:
        draw.line(pts, fill=color, width=width, joint="curve")
        return
    for i in range(0, len(pts) - 1, 2):
        draw.line([pts[i], pts[i + 1]], fill=color, width=width)


def _draw_dashed_round_rect(
    draw: ImageDraw.ImageDraw,
    box: tuple[float, float, float, float],
    radius: float,
    fill: tuple[int, int, int],
    outline: tuple[int, int, int],
    width: int = 2,
) -> None:
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def render_architecture_diagram_png(
    mermaid_code: str,
    title: str = "Solution Architecture",
    brand_hex: str = "#059669",
    width: int = 1600,
    height: int = 760,
) -> bytes:
    """Render a Mermaid flowchart/graph into a crisp offline PNG byte buffer.

    Falls back to a 4-layer enterprise reference topology when `mermaid_code`
    is empty or contains fewer than 2 parseable nodes.
    """
    direction, nodes, edges, subgraphs = _parse_mermaid(mermaid_code or "")
    if len(nodes) < 2:
        direction, nodes, edges, subgraphs = _build_default_enterprise_topology()

    is_vertical = direction in {"TD", "TB", "BT"}
    is_reversed = direction in {"RL", "BT"}

    # Supersample 2x for print-quality antialiasing
    scale = 2
    cw = max(600, int(width)) * scale
    ch = max(360, int(height)) * scale

    # Warm Boutique Executive Palette
    c_canvas = (250, 249, 246)      # #FAF9F6
    c_grid = (229, 226, 219)        # subtle warm dot grid
    c_ink = (24, 24, 27)            # #18181B
    c_muted = (113, 113, 122)       # #71717A
    c_white = (255, 255, 255)
    c_border = (214, 211, 205)      # #D6D3CD
    c_shadow = (232, 229, 222)
    c_sg_fill = (243, 241, 236)     # #F3F1EC
    c_sg_border = (214, 209, 198)
    c_brand = parse_hex_rgb(brand_hex, (5, 150, 105))
    c_brand_soft = tint_rgb(c_brand, 0.89)
    c_brand_dark = darken_rgb(c_brand, 0.78)

    img = Image.new("RGB", (cw, ch), c_canvas)
    draw = ImageDraw.Draw(img)

    # Subtle architectural dot grid
    step = 32 * scale
    dot_r = max(1, int(1.2 * scale))
    for gx in range(step, cw, step):
        for gy in range(step, ch, step):
            draw.ellipse((gx - dot_r, gy - dot_r, gx + dot_r, gy + dot_r), fill=c_grid)

    # Top title strip
    pad_x = 46 * scale
    header_h = 74 * scale
    footer_h = 34 * scale

    # Left brand pill marker
    draw.rounded_rectangle(
        (pad_x, 22 * scale, pad_x + 8 * scale, 52 * scale),
        radius=4 * scale,
        fill=c_brand,
    )
    f_title = _load_font(24 * scale, bold=True)
    f_eyebrow = _load_font(11 * scale, bold=True)
    draw.text((pad_x + 20 * scale, 18 * scale), "REFERENCE ARCHITECTURE TOPOLOGY", font=f_eyebrow, fill=c_brand_dark)
    draw.text((pad_x + 20 * scale, 33 * scale), (title or "Solution Architecture")[:72], font=f_title, fill=c_ink)
    # Subtle rule line
    draw.line([(pad_x, header_h), (cw - pad_x, header_h)], fill=c_border, width=2 * scale // 2 or 1)

    # Layout region
    area_x0 = pad_x + 12 * scale
    area_y0 = header_h + 36 * scale
    area_x1 = cw - pad_x - 12 * scale
    area_y1 = ch - footer_h - 14 * scale
    area_w = max(200, area_x1 - area_x0)
    area_h = max(200, area_y1 - area_y0)

    layers = _assign_layers(nodes, edges, subgraphs)
    if is_reversed:
        layers.reverse()

    num_layers = max(1, len(layers))
    max_per_layer = max((len(l) for l in layers), default=1)

    if not is_vertical:
        # Left-to-Right columns
        col_gap = area_w * 0.08 if num_layers > 1 else 0
        box_w = min(240 * scale, (area_w - col_gap * max(0, num_layers - 1)) / num_layers)
        box_w = max(110 * scale, box_w)
        total_w = num_layers * box_w + max(0, num_layers - 1) * col_gap
        start_x = area_x0 + (area_w - total_w) / 2

        for li, grp in enumerate(layers):
            cnt = len(grp)
            row_gap = min(38 * scale, (area_h * 0.25) / max(1, cnt))
            box_h = min(116 * scale, (area_h - row_gap * max(0, cnt - 1) - 48 * scale) / cnt)
            box_h = max(62 * scale, box_h)
            total_h = cnt * box_h + max(0, cnt - 1) * row_gap
            start_y = area_y0 + 22 * scale + (area_h - 22 * scale - total_h) / 2
            cx = start_x + li * (box_w + col_gap)
            for ni, node in enumerate(grp):
                node.x = cx
                node.y = start_y + ni * (box_h + row_gap)
                node.w = box_w
                node.h = box_h
    else:
        # Top-to-Bottom rows
        row_gap = area_h * 0.11 if num_layers > 1 else 0
        box_h = min(104 * scale, (area_h - row_gap * max(0, num_layers - 1) - 24 * scale) / num_layers)
        box_h = max(56 * scale, box_h)
        total_h = num_layers * box_h + max(0, num_layers - 1) * row_gap
        start_y = area_y0 + 18 * scale + (area_h - 18 * scale - total_h) / 2

        for li, grp in enumerate(layers):
            cnt = len(grp)
            col_gap = min(46 * scale, (area_w * 0.18) / max(1, cnt))
            box_w = min(240 * scale, (area_w - col_gap * max(0, cnt - 1)) / cnt)
            box_w = max(110 * scale, box_w)
            total_w = cnt * box_w + max(0, cnt - 1) * col_gap
            start_x = area_x0 + (area_w - total_w) / 2
            cy = start_y + li * (box_h + row_gap)
            for ni, node in enumerate(grp):
                node.x = start_x + ni * (box_w + col_gap)
                node.y = cy
                node.w = box_w
                node.h = box_h

    # Draw subgraph enclosing zones behind connectors and nodes
    f_sg = _load_font(11 * scale, bold=True)
    for sg in subgraphs:
        members = [nodes[nid] for nid in sg.node_ids if nid in nodes]
        if not members:
            continue
        pad_sg = 16 * scale
        pad_top = 34 * scale
        sx0 = min(n.x for n in members) - pad_sg
        sy0 = min(n.y for n in members) - pad_top
        sx1 = max(n.x + n.w for n in members) + pad_sg
        sy1 = max(n.y + n.h for n in members) + pad_sg
        # Clamp safely inside canvas
        sx0 = max(pad_x * 0.6, sx0)
        sy0 = max(header_h + 10 * scale, sy0)
        sx1 = min(cw - pad_x * 0.6, sx1)
        sy1 = min(ch - footer_h - 4 * scale, sy1)
        _draw_dashed_round_rect(draw, (sx0, sy0, sx1, sy1), radius=14 * scale, fill=c_sg_fill, outline=c_sg_border, width=2 * scale // 2 or 1)
        lbl = sg.label.upper()[:34]
        tb = draw.textbbox((0, 0), lbl, font=f_sg)
        tw = tb[2] - tb[0]
        chip_x0 = sx0 + 14 * scale
        chip_y0 = sy0 + 8 * scale
        draw.rounded_rectangle(
            (chip_x0, chip_y0, chip_x0 + tw + 16 * scale, chip_y0 + 19 * scale),
            radius=6 * scale,
            fill=c_white,
            outline=c_sg_border,
            width=1 * scale,
        )
        draw.text((chip_x0 + 8 * scale, chip_y0 + 3 * scale), lbl, font=f_sg, fill=c_brand_dark)

    # Draw connectors (cubic bezier curves + arrowheads)
    edge_label_positions: list[tuple[float, float, str]] = []
    f_edge = _load_font(10 * scale, bold=False)

    for e in edges:
        s = nodes.get(e.src)
        d = nodes.get(e.dst)
        if not s or not d:
            continue
        scx, scy = s.x + s.w / 2, s.y + s.h / 2
        dcx, dcy = d.x + d.w / 2, d.y + d.h / 2

        if not is_vertical:
            if abs(scx - dcx) < 10 * scale:
                # Same column vertical link
                if scy < dcy:
                    p0 = (scx, s.y + s.h)
                    p3 = (dcx, d.y)
                    p1 = (scx, s.y + s.h + 26 * scale)
                    p2 = (dcx, d.y - 26 * scale)
                else:
                    p0 = (scx, s.y)
                    p3 = (dcx, d.y + d.h)
                    p1 = (scx, s.y - 26 * scale)
                    p2 = (dcx, d.y + d.h + 26 * scale)
            elif scx < dcx:
                p0 = (s.x + s.w, scy)
                p3 = (d.x, dcy)
                dx = max(44 * scale, (p3[0] - p0[0]) * 0.48)
                p1 = (p0[0] + dx, p0[1])
                p2 = (p3[0] - dx, p3[1])
            else:
                p0 = (s.x, scy)
                p3 = (d.x + d.w, dcy)
                dx = max(44 * scale, (p0[0] - p3[0]) * 0.48)
                p1 = (p0[0] - dx, p0[1])
                p2 = (p3[0] + dx, p3[1])
        else:
            if abs(scy - dcy) < 10 * scale:
                if scx < dcx:
                    p0 = (s.x + s.w, scy)
                    p3 = (d.x, dcy)
                    p1 = (s.x + s.w + 26 * scale, scy)
                    p2 = (d.x - 26 * scale, dcy)
                else:
                    p0 = (s.x, scy)
                    p3 = (d.x + d.w, dcy)
                    p1 = (s.x - 26 * scale, scy)
                    p2 = (d.x + d.w + 26 * scale, dcy)
            elif scy < dcy:
                p0 = (scx, s.y + s.h)
                p3 = (dcx, d.y)
                dy = max(36 * scale, (p3[1] - p0[1]) * 0.48)
                p1 = (p0[0], p0[1] + dy)
                p2 = (p3[0], p3[1] - dy)
            else:
                p0 = (scx, s.y)
                p3 = (dcx, d.y + d.h)
                dy = max(36 * scale, (p0[1] - p3[1]) * 0.48)
                p1 = (p0[0], p0[1] - dy)
                p2 = (p3[0], p3[1] + dy)

        pts = _cubic_bezier(p0, p1, p2, p3, steps=28)
        line_color = c_brand if not e.dashed else darken_rgb(c_muted, 0.92)
        _draw_polyline(draw, pts, color=line_color, width=int(2.2 * scale), dashed=e.dashed)
        # Arrowhead angle from penultimate point
        pa, pb = pts[-3], pts[-1]
        ang = math.atan2(pb[1] - pa[1], pb[0] - pa[0])
        _draw_arrowhead(draw, pb, ang, size=11 * scale, color=line_color)

        if e.label:
            mid = pts[len(pts) // 2]
            edge_label_positions.append((mid[0], mid[1], e.label[:24]))

    # Draw node cards on top of connectors
    for node in nodes.values():
        x0, y0, x1, y1 = node.x, node.y, node.x + node.w, node.y + node.h
        radius = 18 * scale if node.shape in {"round", "stadium", "circle"} else 12 * scale

        # Soft drop shadow
        draw.rounded_rectangle(
            (x0 + 3 * scale, y0 + 5 * scale, x1 + 3 * scale, y1 + 5 * scale),
            radius=radius,
            fill=c_shadow,
        )

        # Card body
        is_decision = node.shape == "diamond"
        fill_col = c_brand_soft if is_decision else c_white
        outline_col = c_brand if is_decision else c_border
        draw.rounded_rectangle(
            (x0, y0, x1, y1),
            radius=radius,
            fill=fill_col,
            outline=outline_col,
            width=int(1.6 * scale),
        )

        # Crisp brand top accent stripe inside card
        stripe_h = 5 * scale
        draw.rounded_rectangle(
            (x0 + 10 * scale, y0 + 1 * scale, x1 - 10 * scale, y0 + stripe_h + 1 * scale),
            radius=3 * scale,
            fill=c_brand,
        )

        # Auto-fit wrapped text
        max_tw = node.w - 22 * scale
        font_sz = 14 if max_per_layer <= 4 and num_layers <= 5 else 12
        f_node = _load_font(font_sz * scale, bold=True)
        lines = _wrap_text(draw, node.label, f_node, max_tw)
        line_h = int(font_sz * 1.32 * scale)
        while len(lines) * line_h > (node.h - 20 * scale) and font_sz > 9:
            font_sz -= 1
            f_node = _load_font(font_sz * scale, bold=True)
            lines = _wrap_text(draw, node.label, f_node, max_tw)
            line_h = int(font_sz * 1.28 * scale)

        total_th = len(lines) * line_h
        ty = y0 + (node.h - total_th) / 2 + 2 * scale
        for ln in lines:
            tb = draw.textbbox((0, 0), ln, font=f_node)
            lw = tb[2] - tb[0]
            tx = x0 + (node.w - lw) / 2
            draw.text((tx, ty), ln, font=f_node, fill=c_ink)
            ty += line_h

    # Draw edge label pills on top for crisp legibility
    for mx, my, elbl in edge_label_positions:
        tb = draw.textbbox((0, 0), elbl, font=f_edge)
        lw = tb[2] - tb[0]
        lh = tb[3] - tb[1]
        px = 7 * scale
        py = 3 * scale
        draw.rounded_rectangle(
            (mx - lw / 2 - px, my - lh / 2 - py, mx + lw / 2 + px, my + lh / 2 + py),
            radius=6 * scale,
            fill=c_white,
            outline=c_border,
            width=max(1, scale // 2),
        )
        draw.text((mx - lw / 2, my - lh / 2 - 1 * scale), elbl, font=f_edge, fill=c_brand_dark)

    # Bottom subtle legend strip
    f_foot = _load_font(10 * scale, bold=False)
    draw.line([(pad_x, ch - footer_h), (cw - pad_x, ch - footer_h)], fill=c_border, width=1)
    draw.text(
        (pad_x, ch - footer_h + 10 * scale),
        f"Nodes: {len(nodes)}   |   Connections: {len(edges)}   |   Orientation: {direction}   |   Solid: Primary Flow   ·   Dashed: Replication / Secondary",
        font=f_foot,
        fill=c_muted,
    )

    # Downsample to target resolution with LANCZOS for sharp typography & curves
    final_img = img.resize((max(600, int(width)), max(360, int(height))), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    final_img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()
