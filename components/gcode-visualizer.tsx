"use client"

import type { GcodeSettings, TransformState, VisualElement } from "@/lib/gcode-types"
import { Move, RotateCcw, ZoomIn, ZoomOut } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { getBounds } from "@/lib/svg-parser"

interface GcodeVisualizerProps {
    elements: VisualElement[]
    settings: GcodeSettings
    onElementTransformChange: (id: string, transform: TransformState) => void
}

interface ElementBounds {
    id: string
    canvasX: number
    canvasY: number
    canvasWidth: number
    canvasHeight: number
    transform: TransformState
    pathBounds: { minX: number, minY: number, maxX: number, maxY: number, width: number, height: number }
}

export function GcodeVisualizer({
    elements,
    settings,
    onElementTransformChange,
}: GcodeVisualizerProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const [isDragging, setIsDragging] = useState(false)
    const [isResizing, setIsResizing] = useState(false)
    const [activeElementId, setActiveElementId] = useState<string | null>(null)
    const [dragStart, setDragStart] = useState({ x: 0, y: 0 })
    const [viewZoom, setViewZoom] = useState(1)
    const [viewOffset, setViewOffset] = useState({ x: 0, y: 0 })
    const [hoverTarget, setHoverTarget] = useState<"none" | "artwork" | "handle">("none")
    const [selectedElementId, setSelectedElementId] = useState<string | null>(null)

    // Compute bed scale and position from container rect
    const getBedLayout = useCallback((containerRect: DOMRect) => {
        const padding = 40
        const availableWidth = containerRect.width - padding * 2
        const availableHeight = containerRect.height - padding * 2
        const bedScale = Math.min(
            availableWidth / settings.bedWidth,
            availableHeight / settings.bedHeight,
        ) * viewZoom

        const bedPixelWidth = settings.bedWidth * bedScale
        const bedPixelHeight = settings.bedHeight * bedScale
        const bedX = (containerRect.width - bedPixelWidth) / 2 + viewOffset.x
        const bedY = (containerRect.height - bedPixelHeight) / 2 + viewOffset.y

        return { bedScale, bedPixelWidth, bedPixelHeight, bedX, bedY }
    }, [settings.bedWidth, settings.bedHeight, viewZoom, viewOffset])

    // Compute canvas-space bounds for each element
    const getElementBounds = useCallback((element: VisualElement, bedScale: number, bedX: number, bedY: number): ElementBounds | null => {
        if (element.paths.length === 0)
            return null

        const pathBounds = getBounds(element.paths)
        const scale = element.transform.scale
        const artworkWidth = pathBounds.width * scale
        const artworkHeight = pathBounds.height * scale

        const canvasX = bedX + element.transform.x * bedScale
        const canvasY = bedY + (settings.bedHeight - element.transform.y - artworkHeight) * bedScale
        const canvasWidth = artworkWidth * bedScale
        const canvasHeight = artworkHeight * bedScale

        return {
            id: element.id,
            canvasX,
            canvasY,
            canvasWidth,
            canvasHeight,
            transform: element.transform,
            pathBounds,
        }
    }, [settings.bedHeight])

    const draw = useCallback(() => {
        const canvas = canvasRef.current
        const container = containerRef.current
        if (!canvas || !container)
            return

        const ctx = canvas.getContext("2d")
        if (!ctx)
            return

        const rect = container.getBoundingClientRect()
        const dpr = window.devicePixelRatio || 1
        canvas.width = rect.width * dpr
        canvas.height = rect.height * dpr
        canvas.style.width = `${rect.width}px`
        canvas.style.height = `${rect.height}px`
        ctx.scale(dpr, dpr)

        // Clear canvas
        ctx.fillStyle = "oklch(0.08 0 0)"
        ctx.fillRect(0, 0, rect.width, rect.height)

        const { bedScale, bedPixelWidth, bedPixelHeight, bedX, bedY } = getBedLayout(rect)

        // Draw bed background
        ctx.fillStyle = "oklch(0.12 0 0)"
        ctx.fillRect(bedX, bedY, bedPixelWidth, bedPixelHeight)

        // Draw grid
        const gridSize = 10
        ctx.strokeStyle = "oklch(0.2 0 0)"
        ctx.lineWidth = 0.5

        for (let x = 0; x <= settings.bedWidth; x += gridSize) {
            const px = bedX + x * bedScale
            ctx.beginPath()
            ctx.moveTo(px, bedY)
            ctx.lineTo(px, bedY + bedPixelHeight)
            ctx.stroke()
        }

        for (let y = 0; y <= settings.bedHeight; y += gridSize) {
            const py = bedY + y * bedScale
            ctx.beginPath()
            ctx.moveTo(bedX, py)
            ctx.lineTo(bedX + bedPixelWidth, py)
            ctx.stroke()
        }

        // Draw bed border
        ctx.strokeStyle = "oklch(0.35 0 0)"
        ctx.lineWidth = 2
        ctx.strokeRect(bedX, bedY, bedPixelWidth, bedPixelHeight)

        // Draw origin marker
        ctx.strokeStyle = "oklch(0.65 0.18 145)"
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(bedX, bedY + bedPixelHeight - 10)
        ctx.lineTo(bedX, bedY + bedPixelHeight)
        ctx.lineTo(bedX + 10, bedY + bedPixelHeight)
        ctx.stroke()

        // Draw axis labels
        ctx.fillStyle = "oklch(0.5 0 0)"
        ctx.font = "10px monospace"
        ctx.fillText("X", bedX + 15, bedY + bedPixelHeight - 3)
        ctx.fillText("Y", bedX + 3, bedY + bedPixelHeight - 15)
        ctx.fillText("0", bedX + 3, bedY + bedPixelHeight - 3)
        ctx.fillText(`${settings.bedWidth}`, bedX + bedPixelWidth - 20, bedY + bedPixelHeight - 3)
        ctx.fillText(`${settings.bedHeight}`, bedX + 3, bedY + 12)

        if (elements.length === 0) {
            ctx.fillStyle = "oklch(0.4 0 0)"
            ctx.font = "14px sans-serif"
            ctx.textAlign = "center"
            ctx.fillText("Add an element to preview", rect.width / 2, rect.height / 2)
            ctx.textAlign = "start"
            return
        }

        // Draw each element
        const colors = [
            "oklch(0.85 0 0)",
            "oklch(0.75 0.15 200)",
            "oklch(0.75 0.15 30)",
            "oklch(0.75 0.15 300)",
            "oklch(0.75 0.15 100)",
            "oklch(0.75 0.15 60)",
        ]

        const borderColors = [
            "oklch(0.65 0.18 145 / 0.5)",
            "oklch(0.65 0.15 200 / 0.5)",
            "oklch(0.65 0.15 30 / 0.5)",
            "oklch(0.65 0.15 300 / 0.5)",
            "oklch(0.65 0.15 100 / 0.5)",
            "oklch(0.65 0.15 60 / 0.5)",
        ]

        const handleColors = [
            "oklch(0.65 0.18 145)",
            "oklch(0.65 0.15 200)",
            "oklch(0.65 0.15 30)",
            "oklch(0.65 0.15 300)",
            "oklch(0.65 0.15 100)",
            "oklch(0.65 0.15 60)",
        ]

        for (let i = 0; i < elements.length; i++) {
            const element = elements[i]
            const eb = getElementBounds(element, bedScale, bedX, bedY)
            if (!eb)
                continue

            const colorIdx = i % colors.length
            const isSelected = element.id === selectedElementId

            // Draw bounding box
            ctx.strokeStyle = isSelected ? handleColors[colorIdx] : borderColors[colorIdx]
            ctx.lineWidth = isSelected ? 2 : 1
            ctx.setLineDash([4, 4])
            ctx.strokeRect(eb.canvasX, eb.canvasY, eb.canvasWidth, eb.canvasHeight)
            ctx.setLineDash([])

            // Draw resize handle
            const handleSize = 10
            const handleX = eb.canvasX + eb.canvasWidth - handleSize
            const handleY = eb.canvasY + eb.canvasHeight - handleSize
            ctx.fillStyle = handleColors[colorIdx]
            ctx.fillRect(handleX, handleY, handleSize, handleSize)

            // Draw paths
            const scale = element.transform.scale
            ctx.strokeStyle = colors[colorIdx]
            ctx.lineWidth = 1.5
            ctx.lineCap = "round"
            ctx.lineJoin = "round"

            for (const path of element.paths) {
                ctx.beginPath()
                let pathStarted = false

                for (const segment of path.segments) {
                    switch (segment.type) {
                        case "M":
                            if (segment.points.length > 0) {
                                const p = segment.points[0]
                                const x = eb.canvasX + (p.x - eb.pathBounds.minX) * scale * bedScale
                                const y = eb.canvasY + (p.y - eb.pathBounds.minY) * scale * bedScale
                                ctx.moveTo(x, y)
                                pathStarted = true
                            }
                            break

                        case "L":
                            if (segment.points.length > 0 && pathStarted) {
                                const p = segment.points[0]
                                const x = eb.canvasX + (p.x - eb.pathBounds.minX) * scale * bedScale
                                const y = eb.canvasY + (p.y - eb.pathBounds.minY) * scale * bedScale
                                ctx.lineTo(x, y)
                            }
                            break

                        case "C":
                            if (segment.points.length === 3 && pathStarted) {
                                const cp1 = segment.points[0]
                                const cp2 = segment.points[1]
                                const end = segment.points[2]
                                ctx.bezierCurveTo(
                                    eb.canvasX + (cp1.x - eb.pathBounds.minX) * scale * bedScale,
                                    eb.canvasY + (cp1.y - eb.pathBounds.minY) * scale * bedScale,
                                    eb.canvasX + (cp2.x - eb.pathBounds.minX) * scale * bedScale,
                                    eb.canvasY + (cp2.y - eb.pathBounds.minY) * scale * bedScale,
                                    eb.canvasX + (end.x - eb.pathBounds.minX) * scale * bedScale,
                                    eb.canvasY + (end.y - eb.pathBounds.minY) * scale * bedScale,
                                )
                            }
                            break

                        case "Q":
                            if (segment.points.length === 2 && pathStarted) {
                                const cp = segment.points[0]
                                const end = segment.points[1]
                                ctx.quadraticCurveTo(
                                    eb.canvasX + (cp.x - eb.pathBounds.minX) * scale * bedScale,
                                    eb.canvasY + (cp.y - eb.pathBounds.minY) * scale * bedScale,
                                    eb.canvasX + (end.x - eb.pathBounds.minX) * scale * bedScale,
                                    eb.canvasY + (end.y - eb.pathBounds.minY) * scale * bedScale,
                                )
                            }
                            break

                        case "Z":
                            ctx.closePath()
                            break
                    }
                }

                ctx.stroke()
            }
        }

        // Draw info overlay for selected element
        if (selectedElementId) {
            const selElement = elements.find(el => el.id === selectedElementId)
            if (selElement) {
                const eb = getElementBounds(selElement, bedScale, bedX, bedY)
                if (eb) {
                    const artworkWidth = eb.pathBounds.width * selElement.transform.scale
                    const artworkHeight = eb.pathBounds.height * selElement.transform.scale
                    ctx.fillStyle = "oklch(0.7 0 0)"
                    ctx.font = "11px monospace"
                    ctx.fillText(`Size: ${artworkWidth.toFixed(1)} x ${artworkHeight.toFixed(1)} mm`, 12, 20)
                    ctx.fillText(`Position: (${selElement.transform.x.toFixed(1)}, ${selElement.transform.y.toFixed(1)}) mm`, 12, 36)
                    ctx.fillText(`Scale: ${(selElement.transform.scale * 100).toFixed(0)}%`, 12, 52)
                }
            }
        }
    }, [elements, settings, viewZoom, viewOffset, selectedElementId, getBedLayout, getElementBounds])

    useEffect(() => {
        draw()
        const handleResize = () => draw()
        window.addEventListener("resize", handleResize)
        return () => window.removeEventListener("resize", handleResize)
    }, [draw])

    // Hit-test across all elements (front-to-back, last element = topmost)
    const hitTest = useCallback((mouseX: number, mouseY: number, containerRect: DOMRect): { target: "handle" | "artwork" | "none", elementId: string | null } => {
        if (elements.length === 0)
            return { target: "none", elementId: null }

        const { bedScale, bedX, bedY } = getBedLayout(containerRect)
        const handleSize = 12

        // Iterate in reverse so topmost (last) element is checked first
        for (let i = elements.length - 1; i >= 0; i--) {
            const element = elements[i]
            const eb = getElementBounds(element, bedScale, bedX, bedY)
            if (!eb)
                continue

            const handleX = eb.canvasX + eb.canvasWidth - handleSize
            const handleY = eb.canvasY + eb.canvasHeight - handleSize

            if (mouseX >= handleX && mouseX <= handleX + handleSize
                && mouseY >= handleY && mouseY <= handleY + handleSize) {
                return { target: "handle", elementId: element.id }
            }

            if (mouseX >= eb.canvasX && mouseX <= eb.canvasX + eb.canvasWidth
                && mouseY >= eb.canvasY && mouseY <= eb.canvasY + eb.canvasHeight) {
                return { target: "artwork", elementId: element.id }
            }
        }

        return { target: "none", elementId: null }
    }, [elements, getBedLayout, getElementBounds])

    const handleMouseDown = useCallback((e: React.MouseEvent) => {
        const container = containerRef.current
        if (!container || elements.length === 0)
            return

        const rect = container.getBoundingClientRect()
        const mouseX = e.clientX - rect.left
        const mouseY = e.clientY - rect.top

        const hit = hitTest(mouseX, mouseY, rect)

        if (hit.target === "handle" && hit.elementId) {
            setIsResizing(true)
            setActiveElementId(hit.elementId)
            setSelectedElementId(hit.elementId)
            setDragStart({ x: mouseX, y: mouseY })
        }
        else if (hit.target === "artwork" && hit.elementId) {
            setIsDragging(true)
            setActiveElementId(hit.elementId)
            setSelectedElementId(hit.elementId)
            setDragStart({ x: mouseX, y: mouseY })
        }
        else {
            setSelectedElementId(null)
        }
    }, [elements, hitTest])

    const handleMouseMove = useCallback((e: React.MouseEvent) => {
        const container = containerRef.current
        if (!container)
            return

        const rect = container.getBoundingClientRect()
        const mouseX = e.clientX - rect.left
        const mouseY = e.clientY - rect.top

        // Update hover cursor when not dragging
        if (!isDragging && !isResizing) {
            const hit = hitTest(mouseX, mouseY, rect)
            setHoverTarget(hit.target)
            return
        }

        if (!activeElementId)
            return

        const activeElement = elements.find(el => el.id === activeElementId)
        if (!activeElement)
            return

        const { bedScale } = getBedLayout(rect)
        const pathBounds = activeElement.paths.length > 0 ? getBounds(activeElement.paths) : null
        if (!pathBounds)
            return

        if (isDragging) {
            const dx = (mouseX - dragStart.x) / bedScale
            const dy = -(mouseY - dragStart.y) / bedScale

            const artWidth = pathBounds.width * activeElement.transform.scale
            const artHeight = pathBounds.height * activeElement.transform.scale

            onElementTransformChange(activeElementId, {
                ...activeElement.transform,
                x: Math.max(0, Math.min(settings.bedWidth - artWidth, activeElement.transform.x + dx)),
                y: Math.max(0, Math.min(settings.bedHeight - artHeight, activeElement.transform.y + dy)),
            })
            setDragStart({ x: mouseX, y: mouseY })
        }
        else if (isResizing) {
            const dx = mouseX - dragStart.x
            const dy = mouseY - dragStart.y

            const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy
            const scaleFactor = 1 + delta / 200

            const oldScale = activeElement.transform.scale
            const newScale = Math.max(0.1, Math.min(5, oldScale * scaleFactor))

            const oldHeight = pathBounds.height * oldScale
            const newHeight = pathBounds.height * newScale
            const heightDiff = newHeight - oldHeight

            const newY = Math.max(0, Math.min(settings.bedHeight - newHeight, activeElement.transform.y - heightDiff))

            onElementTransformChange(activeElementId, {
                ...activeElement.transform,
                scale: newScale,
                y: newY,
            })
            setDragStart({ x: mouseX, y: mouseY })
        }
    }, [isDragging, isResizing, dragStart, activeElementId, elements, settings, viewZoom, viewOffset, hitTest, onElementTransformChange, getBedLayout])

    const handleMouseUp = useCallback(() => {
        setIsDragging(false)
        setIsResizing(false)
        setActiveElementId(null)
    }, [])

    const handleZoomIn = () => setViewZoom(z => Math.min(3, z * 1.2))
    const handleZoomOut = () => setViewZoom(z => Math.max(0.3, z / 1.2))
    const handleReset = () => {
        setViewZoom(1)
        setViewOffset({ x: 0, y: 0 })
        setSelectedElementId(null)
    }

    return (
        <div className="relative flex h-full flex-1 flex-col bg-background">
            <div className="flex items-center justify-between border-b border-border px-4 py-2">
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Move className="size-4" />
                    <span>Drag elements to reposition, corner handle to resize</span>
                </div>
                <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={handleZoomOut}>
                        <ZoomOut className="size-4" />
                    </Button>
                    <span className="w-12 text-center text-sm text-muted-foreground">
                        {Math.round(viewZoom * 100)}
                        %
                    </span>
                    <Button variant="ghost" size="sm" onClick={handleZoomIn}>
                        <ZoomIn className="size-4" />
                    </Button>
                    <Button variant="ghost" size="sm" onClick={handleReset}>
                        <RotateCcw className="size-4" />
                    </Button>
                </div>
            </div>
            <div
                ref={containerRef}
                className={`relative flex-1 ${
                    isDragging
                        ? "cursor-grabbing"
                        : isResizing
                            ? "cursor-nwse-resize"
                            : hoverTarget === "handle"
                                ? "cursor-nwse-resize"
                                : hoverTarget === "artwork"
                                    ? "cursor-grab"
                                    : "cursor-crosshair"
                }`}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={() => { handleMouseUp(); setHoverTarget("none") }}
            >
                <canvas
                    ref={canvasRef}
                    className="absolute inset-0"
                />
            </div>
        </div>
    )
}
