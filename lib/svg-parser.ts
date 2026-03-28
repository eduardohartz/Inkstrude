import type { PathSegment, Point, VectorPath } from "./gcode-types"

// --- Transform matrix utilities ---
// A 2D affine transform matrix [a, b, c, d, e, f] represents:
//   | a c e |
//   | b d f |
//   | 0 0 1 |

type Matrix = [number, number, number, number, number, number]

const IDENTITY_MATRIX: Matrix = [1, 0, 0, 1, 0, 0]

function multiplyMatrices(a: Matrix, b: Matrix): Matrix {
    return [
        a[0] * b[0] + a[2] * b[1],
        a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3],
        a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4],
        a[1] * b[4] + a[3] * b[5] + a[5],
    ]
}

function applyMatrix(m: Matrix, p: Point): Point {
    return {
        x: m[0] * p.x + m[2] * p.y + m[4],
        y: m[1] * p.x + m[3] * p.y + m[5],
    }
}

const TRANSFORM_REGEX = /(matrix|translate|scale|rotate)\s*\(([^)]+)\)/g
const TRANSFORM_ARGS_REGEX = /[\s,]+/

function parseTransformToMatrix(transform: string | null): Matrix {
    if (!transform)
        return IDENTITY_MATRIX

    let result: Matrix = IDENTITY_MATRIX

    let match: RegExpExecArray | null
    TRANSFORM_REGEX.lastIndex = 0
    while ((match = TRANSFORM_REGEX.exec(transform)) !== null) {
        const fn = match[1]
        const args = match[2].trim().split(TRANSFORM_ARGS_REGEX).filter(Boolean).map(Number)
        let m: Matrix

        switch (fn) {
            case "matrix":
                m = [args[0], args[1], args[2], args[3], args[4], args[5]]
                break
            case "translate":
                m = [1, 0, 0, 1, args[0] || 0, args[1] || 0]
                break
            case "scale": {
                const sx = args[0] ?? 1
                const sy = args[1] ?? sx
                m = [sx, 0, 0, sy, 0, 0]
                break
            }
            case "rotate": {
                const angle = (args[0] || 0) * Math.PI / 180
                const cos = Math.cos(angle)
                const sin = Math.sin(angle)
                if (args.length >= 3) {
                    const cx = args[1]
                    const cy = args[2]
                    // rotate(angle, cx, cy) = translate(cx,cy) * rotate(angle) * translate(-cx,-cy)
                    m = [cos, sin, -sin, cos, cx - cx * cos + cy * sin, cy - cx * sin - cy * cos]
                }
                else {
                    m = [cos, sin, -sin, cos, 0, 0]
                }
                break
            }
            default:
                m = IDENTITY_MATRIX
        }
        result = multiplyMatrices(result, m)
    }

    return result
}

// --- Arc to cubic bezier conversion ---

function arcToCubicBeziers(
    x1: number,
    y1: number,
    rx: number,
    ry: number,
    xAxisRotationDeg: number,
    largeArcFlag: number,
    sweepFlag: number,
    x2: number,
    y2: number,
): PathSegment[] {
    // Handle degenerate cases
    if (rx === 0 || ry === 0) {
        return [{ type: "L", points: [{ x: x2, y: y2 }] }]
    }

    rx = Math.abs(rx)
    ry = Math.abs(ry)

    const phi = xAxisRotationDeg * Math.PI / 180
    const cosPhi = Math.cos(phi)
    const sinPhi = Math.sin(phi)

    // Step 1: Compute (x1', y1') - transformed midpoint
    const dx2 = (x1 - x2) / 2
    const dy2 = (y1 - y2) / 2
    const x1p = cosPhi * dx2 + sinPhi * dy2
    const y1p = -sinPhi * dx2 + cosPhi * dy2

    // Step 2: Compute (cx', cy') - transformed center
    let rxSq = rx * rx
    let rySq = ry * ry
    const x1pSq = x1p * x1p
    const y1pSq = y1p * y1p

    // Correct radii if too small
    const lambda = x1pSq / rxSq + y1pSq / rySq
    if (lambda > 1) {
        const lambdaSqrt = Math.sqrt(lambda)
        rx *= lambdaSqrt
        ry *= lambdaSqrt
        rxSq = rx * rx
        rySq = ry * ry
    }

    let sq = (rxSq * rySq - rxSq * y1pSq - rySq * x1pSq) / (rxSq * y1pSq + rySq * x1pSq)
    if (sq < 0)
        sq = 0
    let root = Math.sqrt(sq)
    if (largeArcFlag === sweepFlag)
        root = -root

    const cxp = root * rx * y1p / ry
    const cyp = -root * ry * x1p / rx

    // Step 3: Compute (cx, cy) from (cx', cy')
    const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2
    const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2

    // Step 4: Compute theta1 and dtheta
    const vectorAngle = (ux: number, uy: number, vx: number, vy: number): number => {
        const sign = (ux * vy - uy * vx) < 0 ? -1 : 1
        const dot = ux * vx + uy * vy
        const len = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy))
        let cosVal = dot / len
        if (cosVal < -1)
            cosVal = -1
        if (cosVal > 1)
            cosVal = 1
        return sign * Math.acos(cosVal)
    }

    const theta1 = vectorAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
    let dtheta = vectorAngle(
        (x1p - cxp) / rx,
        (y1p - cyp) / ry,
        (-x1p - cxp) / rx,
        (-y1p - cyp) / ry,
    )

    if (sweepFlag === 0 && dtheta > 0)
        dtheta -= 2 * Math.PI
    if (sweepFlag === 1 && dtheta < 0)
        dtheta += 2 * Math.PI

    // Step 5: Split into cubic bezier segments (max 90 degrees each)
    const numSegs = Math.max(1, Math.ceil(Math.abs(dtheta) / (Math.PI / 2)))
    const delta = dtheta / numSegs
    const alpha = 4 / 3 * Math.tan(delta / 4)

    const segments: PathSegment[] = []
    let currentAngle = theta1

    for (let i = 0; i < numSegs; i++) {
        const cosA = Math.cos(currentAngle)
        const sinA = Math.sin(currentAngle)
        const nextAngle = currentAngle + delta
        const cosB = Math.cos(nextAngle)
        const sinB = Math.sin(nextAngle)

        // Control points in unit-circle space
        const ep1x = cosA - alpha * sinA
        const ep1y = sinA + alpha * cosA
        const ep2x = cosB + alpha * sinB
        const ep2y = sinB - alpha * cosB

        // Transform back: scale by rx/ry, rotate by phi, translate by cx/cy
        const transformPoint = (px: number, py: number): Point => {
            const scaledX = px * rx
            const scaledY = py * ry
            return {
                x: cosPhi * scaledX - sinPhi * scaledY + cx,
                y: sinPhi * scaledX + cosPhi * scaledY + cy,
            }
        }

        const cp1 = transformPoint(ep1x, ep1y)
        const cp2 = transformPoint(ep2x, ep2y)
        const end = transformPoint(cosB, sinB)

        segments.push({ type: "C", points: [cp1, cp2, end] })
        currentAngle = nextAngle
    }

    return segments
}

// --- Path d attribute parser ---

const NUMBERS_REGEX = /-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi
const ARC_ARGS_REGEX = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i
const COMMANDS_REGEX = /[MLHVCSQTAZ][^MLHVCSQTAZ]*/gi

// Tokenize SVG path number arguments properly.
// Handles compact notation: "-1.5-2.3" → [-1.5, -2.3], ".5.3" → [0.5, 0.3]
function tokenizeNumbers(s: string): number[] {
    const nums = s.match(NUMBERS_REGEX)
    if (!nums)
        return []
    return nums.map(Number).filter(n => !Number.isNaN(n))
}

// Specialized tokenizer for arc arguments where flags (0/1) can be packed
// without separators. Arc params: rx ry x-rotation large-arc-flag sweep-flag x y
function tokenizeArcArgs(s: string): number[][] {
    const result: number[][] = []
    let pos = 0

    function skipSep() {
        while (pos < s.length && " ,\t\n\r".includes(s[pos])) pos++
    }

    function readNumber(): number | null {
        skipSep()
        if (pos >= s.length)
            return null
        const match = s.slice(pos).match(ARC_ARGS_REGEX)
        if (!match)
            return null
        pos += match[0].length
        return Number(match[0])
    }

    function readFlag(): number | null {
        skipSep()
        if (pos < s.length && (s[pos] === "0" || s[pos] === "1")) {
            const val = Number(s[pos])
            pos++
            return val
        }
        return null
    }

    while (pos < s.length) {
        skipSep()
        if (pos >= s.length)
            break
        const rx = readNumber()
        const ry = readNumber()
        const xRot = readNumber()
        const largeArc = readFlag()
        const sweep = readFlag()
        const x = readNumber()
        const y = readNumber()
        if (rx === null || ry === null || xRot === null || largeArc === null
            || sweep === null || x === null || y === null) {
            break
        }
        result.push([rx, ry, xRot, largeArc, sweep, x, y])
    }

    return result
}

function parsePathD(d: string): PathSegment[] {
    const segments: PathSegment[] = []
    const commands = d.match(COMMANDS_REGEX) || []

    let currentX = 0
    let currentY = 0
    let startX = 0
    let startY = 0
    // For smooth curves
    let lastControlX = 0
    let lastControlY = 0
    let lastCommandType = ""

    for (const cmd of commands) {
        const type = cmd[0]
        const args = tokenizeNumbers(cmd.slice(1))

        switch (type) {
            case "M":
                currentX = args[0]
                currentY = args[1]
                startX = currentX
                startY = currentY
                segments.push({ type: "M", points: [{ x: currentX, y: currentY }] })
                for (let i = 2; i < args.length; i += 2) {
                    currentX = args[i]
                    currentY = args[i + 1]
                    segments.push({ type: "L", points: [{ x: currentX, y: currentY }] })
                }
                lastCommandType = "M"
                lastControlX = currentX
                lastControlY = currentY
                break

            case "m":
                currentX += args[0]
                currentY += args[1]
                startX = currentX
                startY = currentY
                segments.push({ type: "M", points: [{ x: currentX, y: currentY }] })
                for (let i = 2; i < args.length; i += 2) {
                    currentX += args[i]
                    currentY += args[i + 1]
                    segments.push({ type: "L", points: [{ x: currentX, y: currentY }] })
                }
                lastCommandType = "m"
                lastControlX = currentX
                lastControlY = currentY
                break

            case "L":
                for (let i = 0; i < args.length; i += 2) {
                    currentX = args[i]
                    currentY = args[i + 1]
                    segments.push({ type: "L", points: [{ x: currentX, y: currentY }] })
                }
                lastCommandType = "L"
                lastControlX = currentX
                lastControlY = currentY
                break

            case "l":
                for (let i = 0; i < args.length; i += 2) {
                    currentX += args[i]
                    currentY += args[i + 1]
                    segments.push({ type: "L", points: [{ x: currentX, y: currentY }] })
                }
                lastCommandType = "l"
                lastControlX = currentX
                lastControlY = currentY
                break

            case "H":
                for (const x of args) {
                    currentX = x
                    segments.push({ type: "L", points: [{ x: currentX, y: currentY }] })
                }
                lastCommandType = "H"
                lastControlX = currentX
                lastControlY = currentY
                break

            case "h":
                for (const dx of args) {
                    currentX += dx
                    segments.push({ type: "L", points: [{ x: currentX, y: currentY }] })
                }
                lastCommandType = "h"
                lastControlX = currentX
                lastControlY = currentY
                break

            case "V":
                for (const y of args) {
                    currentY = y
                    segments.push({ type: "L", points: [{ x: currentX, y: currentY }] })
                }
                lastCommandType = "V"
                lastControlX = currentX
                lastControlY = currentY
                break

            case "v":
                for (const dy of args) {
                    currentY += dy
                    segments.push({ type: "L", points: [{ x: currentX, y: currentY }] })
                }
                lastCommandType = "v"
                lastControlX = currentX
                lastControlY = currentY
                break

            case "C":
                for (let i = 0; i < args.length; i += 6) {
                    const points: Point[] = [
                        { x: args[i], y: args[i + 1] },
                        { x: args[i + 2], y: args[i + 3] },
                        { x: args[i + 4], y: args[i + 5] },
                    ]
                    segments.push({ type: "C", points })
                    lastControlX = args[i + 2]
                    lastControlY = args[i + 3]
                    currentX = args[i + 4]
                    currentY = args[i + 5]
                }
                lastCommandType = "C"
                break

            case "c":
                for (let i = 0; i < args.length; i += 6) {
                    const points: Point[] = [
                        { x: currentX + args[i], y: currentY + args[i + 1] },
                        { x: currentX + args[i + 2], y: currentY + args[i + 3] },
                        { x: currentX + args[i + 4], y: currentY + args[i + 5] },
                    ]
                    lastControlX = currentX + args[i + 2]
                    lastControlY = currentY + args[i + 3]
                    segments.push({ type: "C", points })
                    currentX += args[i + 4]
                    currentY += args[i + 5]
                }
                lastCommandType = "c"
                break

            case "S":
                for (let i = 0; i < args.length; i += 4) {
                    let cp1x: number, cp1y: number
                    if ("CcSs".includes(lastCommandType)) {
                        cp1x = 2 * currentX - lastControlX
                        cp1y = 2 * currentY - lastControlY
                    }
                    else {
                        cp1x = currentX
                        cp1y = currentY
                    }
                    const cp2x = args[i]
                    const cp2y = args[i + 1]
                    const ex = args[i + 2]
                    const ey = args[i + 3]
                    segments.push({ type: "C", points: [{ x: cp1x, y: cp1y }, { x: cp2x, y: cp2y }, { x: ex, y: ey }] })
                    lastControlX = cp2x
                    lastControlY = cp2y
                    currentX = ex
                    currentY = ey
                    lastCommandType = "S"
                }
                break

            case "s":
                for (let i = 0; i < args.length; i += 4) {
                    let cp1x: number, cp1y: number
                    if ("CcSs".includes(lastCommandType)) {
                        cp1x = 2 * currentX - lastControlX
                        cp1y = 2 * currentY - lastControlY
                    }
                    else {
                        cp1x = currentX
                        cp1y = currentY
                    }
                    const cp2x = currentX + args[i]
                    const cp2y = currentY + args[i + 1]
                    const ex = currentX + args[i + 2]
                    const ey = currentY + args[i + 3]
                    segments.push({ type: "C", points: [{ x: cp1x, y: cp1y }, { x: cp2x, y: cp2y }, { x: ex, y: ey }] })
                    lastControlX = cp2x
                    lastControlY = cp2y
                    currentX = ex
                    currentY = ey
                    lastCommandType = "s"
                }
                break

            case "Q":
                for (let i = 0; i < args.length; i += 4) {
                    const points: Point[] = [
                        { x: args[i], y: args[i + 1] },
                        { x: args[i + 2], y: args[i + 3] },
                    ]
                    segments.push({ type: "Q", points })
                    lastControlX = args[i]
                    lastControlY = args[i + 1]
                    currentX = args[i + 2]
                    currentY = args[i + 3]
                }
                lastCommandType = "Q"
                break

            case "q":
                for (let i = 0; i < args.length; i += 4) {
                    const cpx = currentX + args[i]
                    const cpy = currentY + args[i + 1]
                    const points: Point[] = [
                        { x: cpx, y: cpy },
                        { x: currentX + args[i + 2], y: currentY + args[i + 3] },
                    ]
                    segments.push({ type: "Q", points })
                    lastControlX = cpx
                    lastControlY = cpy
                    currentX += args[i + 2]
                    currentY += args[i + 3]
                }
                lastCommandType = "q"
                break

            case "T":
                for (let i = 0; i < args.length; i += 2) {
                    let cpx: number, cpy: number
                    if ("QqTt".includes(lastCommandType)) {
                        cpx = 2 * currentX - lastControlX
                        cpy = 2 * currentY - lastControlY
                    }
                    else {
                        cpx = currentX
                        cpy = currentY
                    }
                    const ex = args[i]
                    const ey = args[i + 1]
                    segments.push({ type: "Q", points: [{ x: cpx, y: cpy }, { x: ex, y: ey }] })
                    lastControlX = cpx
                    lastControlY = cpy
                    currentX = ex
                    currentY = ey
                    lastCommandType = "T"
                }
                break

            case "t":
                for (let i = 0; i < args.length; i += 2) {
                    let cpx: number, cpy: number
                    if ("QqTt".includes(lastCommandType)) {
                        cpx = 2 * currentX - lastControlX
                        cpy = 2 * currentY - lastControlY
                    }
                    else {
                        cpx = currentX
                        cpy = currentY
                    }
                    const ex = currentX + args[i]
                    const ey = currentY + args[i + 1]
                    segments.push({ type: "Q", points: [{ x: cpx, y: cpy }, { x: ex, y: ey }] })
                    lastControlX = cpx
                    lastControlY = cpy
                    currentX = ex
                    currentY = ey
                    lastCommandType = "t"
                }
                break

            case "A":
            case "a": {
                const isRelative = type === "a"
                const arcArgs = tokenizeArcArgs(cmd.slice(1))
                for (const [rx, ry, xRot, largeArc, sweep, ax, ay] of arcArgs) {
                    const endX = isRelative ? currentX + ax : ax
                    const endY = isRelative ? currentY + ay : ay

                    if (currentX === endX && currentY === endY) {
                        // Zero-length arc, skip
                    }
                    else {
                        const arcSegs = arcToCubicBeziers(currentX, currentY, rx, ry, xRot, largeArc, sweep, endX, endY)
                        segments.push(...arcSegs)
                    }

                    currentX = endX
                    currentY = endY
                }
                lastCommandType = type
                lastControlX = currentX
                lastControlY = currentY
                break
            }

            case "Z":
            case "z":
                if (currentX !== startX || currentY !== startY) {
                    segments.push({ type: "L", points: [{ x: startX, y: startY }] })
                }
                segments.push({ type: "Z", points: [] })
                currentX = startX
                currentY = startY
                lastCommandType = "Z"
                lastControlX = currentX
                lastControlY = currentY
                break
        }
    }

    return segments
}

// --- Point parsing for polyline/polygon ---

function parsePoints(pointsStr: string): Point[] {
    const nums = tokenizeNumbers(pointsStr)
    const points: Point[] = []
    for (let i = 0; i + 1 < nums.length; i += 2) {
        points.push({ x: nums[i], y: nums[i + 1] })
    }
    return points
}

// --- Apply transform matrix to segments ---

function transformSegments(segments: PathSegment[], matrix: Matrix): PathSegment[] {
    return segments.map(seg => ({
        ...seg,
        points: seg.points.map(p => applyMatrix(matrix, p)),
    }))
}

// --- Get accumulated transform from an element up through parent <g> elements ---

function getAccumulatedTransform(el: Element): Matrix {
    const chain: Element[] = []
    let node: Element | null = el
    while (node) {
        if (node.tagName === "g" || node === el) {
            chain.push(node)
        }
        node = node.parentElement
    }
    // chain is from el -> ... -> root g, we need root -> el order
    chain.reverse()

    let matrix: Matrix = IDENTITY_MATRIX
    for (const ancestor of chain) {
        const t = parseTransformToMatrix(ancestor.getAttribute("transform"))
        matrix = multiplyMatrices(matrix, t)
    }
    return matrix
}

// --- Main parseSVG ---

export function parseSVG(svgContent: string): VectorPath[] {
    const parser = new DOMParser()
    const doc = parser.parseFromString(svgContent, "image/svg+xml")
    const paths: VectorPath[] = []

    // Parse path elements
    const pathElements = doc.querySelectorAll("path")
    pathElements.forEach((el, index) => {
        const d = el.getAttribute("d")
        if (d) {
            const matrix = getAccumulatedTransform(el)
            const segments = transformSegments(parsePathD(d), matrix)

            paths.push({
                id: `path-${index}`,
                segments,
                closed: segments.some(s => s.type === "Z"),
            })
        }
    })

    // Parse rect elements
    const rectElements = doc.querySelectorAll("rect")
    rectElements.forEach((el, index) => {
        const x = Number.parseFloat(el.getAttribute("x") || "0")
        const y = Number.parseFloat(el.getAttribute("y") || "0")
        const width = Number.parseFloat(el.getAttribute("width") || "0")
        const height = Number.parseFloat(el.getAttribute("height") || "0")

        if (width > 0 && height > 0) {
            const matrix = getAccumulatedTransform(el)
            const segments = transformSegments([
                { type: "M", points: [{ x, y }] },
                { type: "L", points: [{ x: x + width, y }] },
                { type: "L", points: [{ x: x + width, y: y + height }] },
                { type: "L", points: [{ x, y: y + height }] },
                { type: "L", points: [{ x, y }] },
                { type: "Z", points: [] },
            ], matrix)

            paths.push({
                id: `rect-${index}`,
                segments,
                closed: true,
            })
        }
    })

    // Parse circle elements
    const circleElements = doc.querySelectorAll("circle")
    circleElements.forEach((el, index) => {
        const cx = Number.parseFloat(el.getAttribute("cx") || "0")
        const cy = Number.parseFloat(el.getAttribute("cy") || "0")
        const r = Number.parseFloat(el.getAttribute("r") || "0")

        if (r > 0) {
            const rawSegments: PathSegment[] = []
            const numSegments = 36
            for (let i = 0; i <= numSegments; i++) {
                const angle = (i / numSegments) * Math.PI * 2
                const px = cx + r * Math.cos(angle)
                const py = cy + r * Math.sin(angle)
                rawSegments.push({ type: i === 0 ? "M" : "L", points: [{ x: px, y: py }] })
            }
            rawSegments.push({ type: "Z", points: [] })

            const matrix = getAccumulatedTransform(el)
            const segments = transformSegments(rawSegments, matrix)

            paths.push({
                id: `circle-${index}`,
                segments,
                closed: true,
            })
        }
    })

    // Parse ellipse elements
    const ellipseElements = doc.querySelectorAll("ellipse")
    ellipseElements.forEach((el, index) => {
        const cx = Number.parseFloat(el.getAttribute("cx") || "0")
        const cy = Number.parseFloat(el.getAttribute("cy") || "0")
        const rx = Number.parseFloat(el.getAttribute("rx") || "0")
        const ry = Number.parseFloat(el.getAttribute("ry") || "0")

        if (rx > 0 && ry > 0) {
            const rawSegments: PathSegment[] = []
            const numSegments = 36
            for (let i = 0; i <= numSegments; i++) {
                const angle = (i / numSegments) * Math.PI * 2
                const px = cx + rx * Math.cos(angle)
                const py = cy + ry * Math.sin(angle)
                rawSegments.push({ type: i === 0 ? "M" : "L", points: [{ x: px, y: py }] })
            }
            rawSegments.push({ type: "Z", points: [] })

            const matrix = getAccumulatedTransform(el)
            const segments = transformSegments(rawSegments, matrix)

            paths.push({
                id: `ellipse-${index}`,
                segments,
                closed: true,
            })
        }
    })

    // Parse line elements
    const lineElements = doc.querySelectorAll("line")
    lineElements.forEach((el, index) => {
        const x1 = Number.parseFloat(el.getAttribute("x1") || "0")
        const y1 = Number.parseFloat(el.getAttribute("y1") || "0")
        const x2 = Number.parseFloat(el.getAttribute("x2") || "0")
        const y2 = Number.parseFloat(el.getAttribute("y2") || "0")

        const matrix = getAccumulatedTransform(el)
        const segments = transformSegments([
            { type: "M", points: [{ x: x1, y: y1 }] },
            { type: "L", points: [{ x: x2, y: y2 }] },
        ], matrix)

        paths.push({
            id: `line-${index}`,
            segments,
            closed: false,
        })
    })

    // Parse polyline elements
    const polylineElements = doc.querySelectorAll("polyline")
    polylineElements.forEach((el, index) => {
        const points = parsePoints(el.getAttribute("points") || "")

        if (points.length > 1) {
            const rawSegments: PathSegment[] = [
                { type: "M", points: [points[0]] },
                ...points.slice(1).map(p => ({ type: "L" as const, points: [p] })),
            ]

            const matrix = getAccumulatedTransform(el)
            const segments = transformSegments(rawSegments, matrix)

            paths.push({
                id: `polyline-${index}`,
                segments,
                closed: false,
            })
        }
    })

    // Parse polygon elements
    const polygonElements = doc.querySelectorAll("polygon")
    polygonElements.forEach((el, index) => {
        const points = parsePoints(el.getAttribute("points") || "")

        if (points.length > 1) {
            const rawSegments: PathSegment[] = [
                { type: "M", points: [points[0]] },
                ...points.slice(1).map(p => ({ type: "L" as const, points: [p] })),
                { type: "L", points: [points[0]] },
                { type: "Z", points: [] },
            ]

            const matrix = getAccumulatedTransform(el)
            const segments = transformSegments(rawSegments, matrix)

            paths.push({
                id: `polygon-${index}`,
                segments,
                closed: true,
            })
        }
    })

    return paths
}

export function getBounds(paths: VectorPath[]): { minX: number, minY: number, maxX: number, maxY: number, width: number, height: number } {
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity

    for (const path of paths) {
        for (const segment of path.segments) {
            for (const point of segment.points) {
                minX = Math.min(minX, point.x)
                minY = Math.min(minY, point.y)
                maxX = Math.max(maxX, point.x)
                maxY = Math.max(maxY, point.y)
            }
        }
    }

    if (!Number.isFinite(minX)) {
        return { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 }
    }

    return {
        minX,
        minY,
        maxX,
        maxY,
        width: maxX - minX,
        height: maxY - minY,
    }
}
