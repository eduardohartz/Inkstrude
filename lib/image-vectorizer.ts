import type { PathSegment, Point, VectorPath } from "./gcode-types"

export type ImageMode = "line-art" | "silhouette" | "sketch"

export interface ImageProcessingOptions {
    mode: ImageMode
    threshold: number // 0-255
    blur: number // 0-5
    simplification: number // 0.5-10 (Douglas-Peucker tolerance in pixels)
    invert: boolean
}

// --- Main entry point ---

export async function vectorizeImage(
    dataUrl: string,
    options: ImageProcessingOptions,
): Promise<VectorPath[]> {
    const img = await loadImage(dataUrl)
    const { gray, width, height } = getGrayscaleData(img, 800)

    if (options.blur > 0) {
        boxBlur(gray, width, height, Math.round(options.blur))
    }

    let binary: Uint8Array
    if (options.mode === "silhouette") {
        binary = thresholdImage(gray, width, height, options.threshold)
    }
    else {
        const gradient = sobelEdges(gray, width, height)
        // For sketch mode use a lower effective threshold to capture more detail
        const effectiveThreshold = options.mode === "sketch"
            ? options.threshold * 0.6
            : options.threshold
        binary = thresholdGradient(gradient, width, height, effectiveThreshold)
    }

    if (options.invert) {
        for (let i = 0; i < binary.length; i++) binary[i] = binary[i] ? 0 : 1
    }

    let contours: Point[][]
    if (options.mode === "silhouette") {
        contours = marchingSquares(binary, width, height)
    }
    else {
        contours = traceEdgePixels(binary, width, height)
    }

    // Simplify and filter
    const tolerance = Math.max(0.5, options.simplification)
    const simplified = contours
        .map(c => douglasPeucker(c, tolerance))
        .filter(c => c.length >= 3)

    return simplified.map((points, i) => pointsToVectorPath(points, `img-path-${i}`))
}

// --- Image loading ---

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = document.createElement("img")
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error("Failed to load image"))
        img.src = dataUrl
    })
}

function getGrayscaleData(img: HTMLImageElement, maxDim: number): { gray: Float32Array, width: number, height: number } {
    let w = img.naturalWidth
    let h = img.naturalHeight
    if (w > maxDim || h > maxDim) {
        if (w > h) { h = Math.round(h * maxDim / w); w = maxDim }
        else { w = Math.round(w * maxDim / h); h = maxDim }
    }

    const canvas = document.createElement("canvas")
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext("2d")!
    ctx.drawImage(img, 0, 0, w, h)
    const imageData = ctx.getImageData(0, 0, w, h)
    const data = imageData.data

    const gray = new Float32Array(w * h)
    for (let i = 0; i < w * h; i++) {
        const r = data[i * 4]
        const g = data[i * 4 + 1]
        const b = data[i * 4 + 2]
        gray[i] = 0.299 * r + 0.587 * g + 0.114 * b
    }

    return { gray, width: w, height: h }
}

// --- Image processing ---

function boxBlur(gray: Float32Array, width: number, height: number, radius: number): void {
    if (radius <= 0)
        return
    const temp = new Float32Array(gray.length)

    // Horizontal pass
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let sum = 0; let count = 0
            for (let dx = -radius; dx <= radius; dx++) {
                const nx = x + dx
                if (nx >= 0 && nx < width) {
                    sum += gray[y * width + nx]
                    count++
                }
            }
            temp[y * width + x] = sum / count
        }
    }

    // Vertical pass
    for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) {
            let sum = 0; let count = 0
            for (let dy = -radius; dy <= radius; dy++) {
                const ny = y + dy
                if (ny >= 0 && ny < height) {
                    sum += temp[ny * width + x]
                    count++
                }
            }
            gray[y * width + x] = sum / count
        }
    }
}

function sobelEdges(gray: Float32Array, width: number, height: number): Float32Array {
    const gradient = new Float32Array(width * height)

    for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
            const tl = gray[(y - 1) * width + (x - 1)]
            const tc = gray[(y - 1) * width + x]
            const tr = gray[(y - 1) * width + (x + 1)]
            const ml = gray[y * width + (x - 1)]
            const mr = gray[y * width + (x + 1)]
            const bl = gray[(y + 1) * width + (x - 1)]
            const bc = gray[(y + 1) * width + x]
            const br = gray[(y + 1) * width + (x + 1)]

            const gx = -tl + tr - 2 * ml + 2 * mr - bl + br
            const gy = -tl - 2 * tc - tr + bl + 2 * bc + br
            gradient[y * width + x] = Math.sqrt(gx * gx + gy * gy)
        }
    }

    // Normalize to 0-255
    let max = 0
    for (let i = 0; i < gradient.length; i++) {
        if (gradient[i] > max)
            max = gradient[i]
    }
    if (max > 0) {
        const scale = 255 / max
        for (let i = 0; i < gradient.length; i++) {
            gradient[i] *= scale
        }
    }

    return gradient
}

function thresholdImage(gray: Float32Array, width: number, height: number, threshold: number): Uint8Array {
    const binary = new Uint8Array(width * height)
    for (let i = 0; i < gray.length; i++) {
        binary[i] = gray[i] < threshold ? 1 : 0 // dark pixels = inside
    }
    return binary
}

function thresholdGradient(gradient: Float32Array, width: number, height: number, threshold: number): Uint8Array {
    const binary = new Uint8Array(width * height)
    for (let i = 0; i < gradient.length; i++) {
        binary[i] = gradient[i] >= threshold ? 1 : 0
    }
    return binary
}

// --- Marching Squares contour tracing (for silhouette mode) ---

// Exit edge lookup: exitEdge[caseIdx][entryEdge]
// Edges: 0=top, 1=right, 2=bottom, 3=left. -1 = invalid
const EXIT_EDGE: number[][] = [
    [-1, -1, -1, -1], // 0
    [-1, -1, 3, 2], // 1: bottom↔left
    [-1, 2, 1, -1], // 2: right↔bottom
    [-1, 3, -1, 1], // 3: right↔left
    [1, 0, -1, -1], // 4: top↔right
    [1, 0, 3, 2], // 5: saddle (top↔right, bottom↔left)
    [2, -1, 0, -1], // 6: top↔bottom
    [3, -1, -1, 0], // 7: top↔left
    [3, -1, -1, 0], // 8: top↔left
    [2, -1, 0, -1], // 9: top↔bottom
    [3, 2, 1, 0], // 10: saddle (top↔left, right↔bottom)
    [1, 0, -1, -1], // 11: top↔right
    [-1, 3, -1, 1], // 12: right↔left
    [-1, 2, 1, -1], // 13: right↔bottom
    [-1, -1, 3, 2], // 14: bottom↔left
    [-1, -1, -1, -1], // 15
]

// Active edges per case (edges where the contour crosses)
const CASE_EDGES: number[][] = [
    [], // 0
    [2, 3], // 1
    [1, 2], // 2
    [1, 3], // 3
    [0, 1], // 4
    [0, 1, 2, 3], // 5
    [0, 2], // 6
    [0, 3], // 7
    [0, 3], // 8
    [0, 2], // 9
    [0, 1, 2, 3], // 10
    [0, 1], // 11
    [1, 3], // 12
    [1, 2], // 13
    [2, 3], // 14
    [], // 15
]

function marchingSquares(binary: Uint8Array, width: number, height: number): Point[][] {
    const gridW = width - 1
    const gridH = height - 1
    const contours: Point[][] = []
    const visited = new Set<string>()

    function getCase(cx: number, cy: number): number {
        const tl = binary[cy * width + cx] ? 1 : 0
        const tr = binary[cy * width + (cx + 1)] ? 1 : 0
        const bl = binary[(cy + 1) * width + cx] ? 1 : 0
        const br = binary[(cy + 1) * width + (cx + 1)] ? 1 : 0
        return (tl << 3) | (tr << 2) | (br << 1) | bl
    }

    function edgePoint(cx: number, cy: number, edge: number): Point {
        switch (edge) {
            case 0: return { x: cx + 0.5, y: cy } // top
            case 1: return { x: cx + 1, y: cy + 0.5 } // right
            case 2: return { x: cx + 0.5, y: cy + 1 } // bottom
            case 3: return { x: cx, y: cy + 0.5 } // left
            default: return { x: cx, y: cy }
        }
    }

    function neighbor(cx: number, cy: number, exitE: number): [number, number, number] {
        switch (exitE) {
            case 0: return [cx, cy - 1, 2] // top → enter from bottom
            case 1: return [cx + 1, cy, 3] // right → enter from left
            case 2: return [cx, cy + 1, 0] // bottom → enter from top
            case 3: return [cx - 1, cy, 1] // left → enter from right
            default: return [cx, cy, 0]
        }
    }

    for (let cy = 0; cy < gridH; cy++) {
        for (let cx = 0; cx < gridW; cx++) {
            const caseIdx = getCase(cx, cy)
            const edges = CASE_EDGES[caseIdx]
            if (edges.length === 0)
                continue

            for (const startEdge of edges) {
                const startKey = `${cx},${cy},${startEdge}`
                if (visited.has(startKey))
                    continue

                const contour: Point[] = [edgePoint(cx, cy, startEdge)]
                let curCx = cx; let curCy = cy; let curEntry = startEdge

                for (let step = 0; step < 100000; step++) {
                    const curCase = getCase(curCx, curCy)
                    const exitE = EXIT_EDGE[curCase][curEntry]
                    if (exitE === -1)
                        break

                    visited.add(`${curCx},${curCy},${curEntry}`)
                    visited.add(`${curCx},${curCy},${exitE}`)

                    const [ncx, ncy, nEntry] = neighbor(curCx, curCy, exitE)

                    // Boundary check
                    if (ncx < 0 || ncx >= gridW || ncy < 0 || ncy >= gridH) {
                        contour.push(edgePoint(curCx, curCy, exitE))
                        break
                    }

                    // Check if we've returned to start
                    if (ncx === cx && ncy === cy && nEntry === startEdge) {
                        contour.push(edgePoint(curCx, curCy, exitE))
                        break
                    }

                    contour.push(edgePoint(curCx, curCy, exitE))
                    curCx = ncx
                    curCy = ncy
                    curEntry = nEntry
                }

                if (contour.length >= 3) {
                    contours.push(contour)
                }
            }
        }
    }

    return contours
}

// --- Edge pixel chaining (for line-art / sketch modes) ---

function traceEdgePixels(binary: Uint8Array, width: number, height: number): Point[][] {
    const contours: Point[][] = []
    const visited = new Uint8Array(width * height)

    // 8-connectivity directions (ordered to prefer straight continuations)
    const dx = [1, 0, -1, 0, 1, 1, -1, -1]
    const dy = [0, 1, 0, -1, 1, -1, 1, -1]

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = y * width + x
            if (!binary[idx] || visited[idx])
                continue

            const chain: Point[] = []
            let cx = x; let cy = y
            let lastDir = -1

            for (let step = 0; step < 200000; step++) {
                visited[cy * width + cx] = 1
                chain.push({ x: cx, y: cy })

                let found = false

                // Try continuing in a similar direction first
                const tryOrder = lastDir >= 0
                    ? [0, 1, -1, 2, -2, 3, -3, 4].map(d => ((lastDir + d) % 8 + 8) % 8)
                    : [0, 1, 2, 3, 4, 5, 6, 7]

                for (const d of tryOrder) {
                    const nx = cx + dx[d]
                    const ny = cy + dy[d]
                    if (nx >= 0 && nx < width && ny >= 0 && ny < height
                        && binary[ny * width + nx] && !visited[ny * width + nx]) {
                        cx = nx
                        cy = ny
                        lastDir = d
                        found = true
                        break
                    }
                }

                if (!found)
                    break
            }

            if (chain.length >= 3) {
                contours.push(chain)
            }
        }
    }

    return contours
}

// --- Douglas-Peucker path simplification ---

function perpendicularDistance(p: Point, lineStart: Point, lineEnd: Point): number {
    const dx = lineEnd.x - lineStart.x
    const dy = lineEnd.y - lineStart.y
    const lenSq = dx * dx + dy * dy
    if (lenSq === 0) {
        const ex = p.x - lineStart.x
        const ey = p.y - lineStart.y
        return Math.sqrt(ex * ex + ey * ey)
    }
    const t = Math.max(0, Math.min(1, ((p.x - lineStart.x) * dx + (p.y - lineStart.y) * dy) / lenSq))
    const projX = lineStart.x + t * dx
    const projY = lineStart.y + t * dy
    const ex = p.x - projX
    const ey = p.y - projY
    return Math.sqrt(ex * ex + ey * ey)
}

function douglasPeucker(points: Point[], epsilon: number): Point[] {
    if (points.length <= 2)
        return points

    let dmax = 0
    let index = 0
    const end = points.length - 1

    for (let i = 1; i < end; i++) {
        const d = perpendicularDistance(points[i], points[0], points[end])
        if (d > dmax) {
            dmax = d
            index = i
        }
    }

    if (dmax > epsilon) {
        const left = douglasPeucker(points.slice(0, index + 1), epsilon)
        const right = douglasPeucker(points.slice(index), epsilon)
        return [...left.slice(0, -1), ...right]
    }

    return [points[0], points[end]]
}

// --- Convert to VectorPath ---

function pointsToVectorPath(points: Point[], id: string): VectorPath {
    const segments: PathSegment[] = [
        { type: "M", points: [points[0]] },
        ...points.slice(1).map(p => ({ type: "L" as const, points: [p] })),
    ]

    const first = points[0]
    const last = points.at(-1)
    const closed = Math.abs(first.x - last.x) <= 1.5 && Math.abs(first.y - last.y) <= 1.5

    if (closed) {
        segments.push({ type: "Z", points: [] })
    }

    return { id, segments, closed }
}

// --- Utility: resize image file for storage ---

export function resizeImageFile(file: File, maxDim: number): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
            const img = document.createElement("img")
            img.onload = () => {
                let w = img.naturalWidth
                let h = img.naturalHeight
                if (w > maxDim || h > maxDim) {
                    if (w > h) { h = Math.round(h * maxDim / w); w = maxDim }
                    else { w = Math.round(w * maxDim / h); h = maxDim }
                }
                const canvas = document.createElement("canvas")
                canvas.width = w
                canvas.height = h
                const ctx = canvas.getContext("2d")!
                ctx.drawImage(img, 0, 0, w, h)
                resolve(canvas.toDataURL("image/png"))
            }
            img.onerror = () => reject(new Error("Failed to load image"))
            img.src = reader.result as string
        }
        reader.onerror = () => reject(new Error("Failed to read file"))
        reader.readAsDataURL(file)
    })
}
