import type { HatchSettings, Point, VectorPath } from "./gcode-types"

interface Edge {
    x1: number
    y1: number
    x2: number
    y2: number
}

// Flatten a cubic bezier to line segments
function flattenCubic(
    p0: Point,
    p1: Point,
    p2: Point,
    p3: Point,
    tolerance: number = 0.5,
): Point[] {
    const points: Point[] = []
    const steps = Math.max(4, Math.ceil(
        Math.max(
            Math.abs(p3.x - p0.x),
            Math.abs(p3.y - p0.y),
        ) / tolerance,
    ))
    for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const mt = 1 - t
        const mt2 = mt * mt
        const mt3 = mt2 * mt
        const t2 = t * t
        const t3 = t2 * t
        points.push({
            x: mt3 * p0.x + 3 * mt2 * t * p1.x + 3 * mt * t2 * p2.x + t3 * p3.x,
            y: mt3 * p0.y + 3 * mt2 * t * p1.y + 3 * mt * t2 * p2.y + t3 * p3.y,
        })
    }
    return points
}

// Flatten a quadratic bezier to line segments
function flattenQuadratic(
    p0: Point,
    p1: Point,
    p2: Point,
    tolerance: number = 0.5,
): Point[] {
    const points: Point[] = []
    const steps = Math.max(4, Math.ceil(
        Math.max(
            Math.abs(p2.x - p0.x),
            Math.abs(p2.y - p0.y),
        ) / tolerance,
    ))
    for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const mt = 1 - t
        points.push({
            x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
            y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
        })
    }
    return points
}

// Convert a VectorPath's segments into polygon edges (flattened line segments)
function pathToEdges(path: VectorPath): Edge[] {
    const edges: Edge[] = []
    let cx = 0; let cy = 0 // current point
    let sx = 0; let sy = 0 // subpath start

    for (const seg of path.segments) {
        switch (seg.type) {
            case "M":
                if (seg.points.length > 0) {
                    cx = seg.points[0].x
                    cy = seg.points[0].y
                    sx = cx; sy = cy
                }
                break

            case "L":
                if (seg.points.length > 0) {
                    const p = seg.points[0]
                    edges.push({ x1: cx, y1: cy, x2: p.x, y2: p.y })
                    cx = p.x; cy = p.y
                }
                break

            case "C":
                if (seg.points.length === 3) {
                    const pts = flattenCubic(
                        { x: cx, y: cy },
                        seg.points[0],
                        seg.points[1],
                        seg.points[2],
                    )
                    let px = cx; let py = cy
                    for (const p of pts) {
                        edges.push({ x1: px, y1: py, x2: p.x, y2: p.y })
                        px = p.x; py = p.y
                    }
                    cx = seg.points[2].x; cy = seg.points[2].y
                }
                break

            case "Q":
                if (seg.points.length === 2) {
                    const pts = flattenQuadratic(
                        { x: cx, y: cy },
                        seg.points[0],
                        seg.points[1],
                    )
                    let px = cx; let py = cy
                    for (const p of pts) {
                        edges.push({ x1: px, y1: py, x2: p.x, y2: p.y })
                        px = p.x; py = p.y
                    }
                    cx = seg.points[1].x; cy = seg.points[1].y
                }
                break

            case "Z":
                // Close subpath
                if (cx !== sx || cy !== sy) {
                    edges.push({ x1: cx, y1: cy, x2: sx, y2: sy })
                }
                cx = sx; cy = sy
                break
        }
    }

    return edges
}

// Rotate a point around origin
function rotatePoint(x: number, y: number, cos: number, sin: number): { x: number, y: number } {
    return {
        x: x * cos - y * sin,
        y: x * sin + y * cos,
    }
}

// Generate hatch fill lines for a single set of edges at a given angle
function generateHatchLines(
    edges: Edge[],
    spacing: number,
    angleDeg: number,
    idPrefix: string,
): VectorPath[] {
    if (edges.length === 0 || spacing <= 0)
        return []

    const angleRad = (angleDeg * Math.PI) / 180
    const cos = Math.cos(angleRad)
    const sin = Math.sin(angleRad)

    // Rotate all edges so hatch lines become horizontal
    const rotatedEdges: Edge[] = edges.map((e) => {
        const p1 = rotatePoint(e.x1, e.y1, cos, sin)
        const p2 = rotatePoint(e.x2, e.y2, cos, sin)
        return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }
    })

    // Find bounding box in rotated space
    let minY = Infinity; let maxY = -Infinity
    for (const e of rotatedEdges) {
        minY = Math.min(minY, e.y1, e.y2)
        maxY = Math.max(maxY, e.y1, e.y2)
    }

    const paths: VectorPath[] = []
    const cosNeg = Math.cos(-angleRad)
    const sinNeg = Math.sin(-angleRad)

    // Scan horizontal lines in rotated space
    const startY = Math.ceil(minY / spacing) * spacing
    for (let scanY = startY; scanY <= maxY; scanY += spacing) {
    // Find all intersections with this horizontal scan line
        const intersections: number[] = []

        for (const e of rotatedEdges) {
            const yMin = Math.min(e.y1, e.y2)
            const yMax = Math.max(e.y1, e.y2)

            // Skip if edge doesn't cross this scan line
            if (scanY < yMin || scanY >= yMax)
                continue
            // Skip horizontal edges
            if (e.y1 === e.y2)
                continue

            // Calculate x intersection
            const t = (scanY - e.y1) / (e.y2 - e.y1)
            const ix = e.x1 + t * (e.x2 - e.x1)
            intersections.push(ix)
        }

        // Sort intersections left to right
        intersections.sort((a, b) => a - b)

        // Pair up intersections (even-odd fill rule)
        for (let i = 0; i + 1 < intersections.length; i += 2) {
            const x1 = intersections[i]
            const x2 = intersections[i + 1]

            // Rotate back to original coordinate space
            const p1 = rotatePoint(x1, scanY, cosNeg, sinNeg)
            const p2 = rotatePoint(x2, scanY, cosNeg, sinNeg)

            paths.push({
                id: `${idPrefix}-${paths.length}`,
                segments: [
                    { type: "M", points: [{ x: p1.x, y: p1.y }] },
                    { type: "L", points: [{ x: p2.x, y: p2.y }] },
                ],
                closed: false,
            })
        }
    }

    return paths
}

// Generate hatch fill for all closed paths
export function generateHatchFill(
    paths: VectorPath[],
    settings: HatchSettings,
): VectorPath[] {
    if (!settings.enabled || settings.spacing <= 0)
        return []

    const hatchPaths: VectorPath[] = []

    for (let i = 0; i < paths.length; i++) {
        const path = paths[i]
        if (!path.closed)
            continue

        const edges = pathToEdges(path)
        if (edges.length < 3)
            continue

        // Primary hatch
        const primary = generateHatchLines(
            edges,
            settings.spacing,
            settings.angle,
            `hatch-${i}`,
        )
        hatchPaths.push(...primary)

        // Cross hatch (perpendicular)
        if (settings.crossHatch) {
            const cross = generateHatchLines(
                edges,
                settings.spacing,
                settings.angle + 90,
                `xhatch-${i}`,
            )
            hatchPaths.push(...cross)
        }
    }

    return hatchPaths
}
