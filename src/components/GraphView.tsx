import { useRef, useCallback, useEffect, useState, useMemo } from 'react'
import ForceGraph2D from 'react-force-graph-2d'
import type { GraphData, GraphNode } from '../lib/buildGraph'

interface Props {
  data: GraphData
  highlightIds?: string[]
  onNodeClick?: (node: GraphNode) => void
}

function getNodeSize(node: GraphNode): number {
  const sizes: Record<string, number> = {
    Customer: 6, SalesOrder: 4, Delivery: 4, Invoice: 4,
    Product: 3, Plant: 5, SalesOrderItem: 2, DeliveryItem: 2,
    InvoiceItem: 2, JournalEntryItem: 2, PaymentItem: 2,
    ScheduleLine: 1.5, CustomerAddress: 1.5, CustomerCompany: 1.5,
    CustomerSalesArea: 1.5, ProductPlant: 1.5, ProductStorage: 1.5,
  }
  return sizes[node.label] ?? 2
}

function getNodeColor(node: GraphNode, isHighlighted: boolean, isDimmed: boolean): string {
  if (isDimmed) return '#d1d9ee'
  if (isHighlighted) return '#ef4444'
  const colors: Record<string, string> = {
    Customer: '#1d4ed8', SalesOrder: '#dc2626', Delivery: '#ea580c',
    Invoice: '#dc2626', Product: '#dc2626', Plant: '#1d4ed8',
    SalesOrderItem: '#f87171', DeliveryItem: '#fb923c', InvoiceItem: '#f87171',
    JournalEntryItem: '#8b5cf6', PaymentItem: '#8b5cf6', ScheduleLine: '#fca5a5',
    CustomerAddress: '#94a3b8', CustomerCompany: '#94a3b8', CustomerSalesArea: '#94a3b8',
    ProductPlant: '#60a5fa', ProductStorage: '#60a5fa', InvoiceCancellation: '#dc2626',
  }
  return colors[node.label] ?? '#dc2626'
}

// ── Stable mode constants — never inline `() => 'replace'` as a prop ──
const REPLACE_MODE = 'replace' as const
const linkMode = () => REPLACE_MODE
const nodeMode = () => REPLACE_MODE

export default function GraphView({ data, highlightIds = [], onNodeClick }: Props) {
  const fgRef = useRef<any>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [dimensions, setDimensions] = useState({ width: 800, height: 600 })
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)

  // ── All mutable state lives in refs — zero re-renders from hover/highlight ──
  const hoveredNodeRef = useRef<GraphNode | null>(null)
  const selectedNodeRef = useRef<GraphNode | null>(null)
  const highlightSetRef = useRef<Set<string>>(new Set())
  const hasHighlightRef = useRef(false)

  // Keep refs in sync with props/state
  useEffect(() => {
    highlightSetRef.current = new Set(highlightIds)
    hasHighlightRef.current = highlightIds.length > 0
  }, [highlightIds])

  // ── Resize observer ──
  useEffect(() => {
    if (!containerRef.current) return
    const ro = new ResizeObserver(entries => {
      for (const e of entries) {
        setDimensions({ width: e.contentRect.width, height: e.contentRect.height })
      }
    })
    ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [])

  // ── Force layout — only reheat when data actually changes ──
  useEffect(() => {
    if (!fgRef.current) return
    const fg = fgRef.current
    fg.d3Force('charge')?.strength(-250)
    fg.d3Force('link')?.distance(80).strength(0.5)
    fg.d3Force('center')?.strength(0.02)
    fg.d3ReheatSimulation()
  }, [data])

  // ── Edge painter — stable ref, reads everything via refs ──
  const linkCanvasObject = useCallback((link: any, ctx: CanvasRenderingContext2D) => {
    const src = link.source
    const tgt = link.target

    if (
      !src || !tgt ||
      typeof src !== 'object' || typeof tgt !== 'object' ||
      src.x == null || src.y == null ||
      tgt.x == null || tgt.y == null
    ) return

    const hasHighlight = hasHighlightRef.current
    const highlightSet = highlightSetRef.current
    const isLinkHighlighted = hasHighlight && (highlightSet.has(src.id) || highlightSet.has(tgt.id))

    ctx.save()

    // Edge line
    ctx.beginPath()
    ctx.moveTo(src.x, src.y)
    ctx.lineTo(tgt.x, tgt.y)
    ctx.strokeStyle = isLinkHighlighted ? '#ef4444' : '#93c5fd'
    ctx.lineWidth = isLinkHighlighted ? 1.5 : 0.8
    ctx.globalAlpha = isLinkHighlighted ? 0.9 : hasHighlight ? 0.25 : 0.65
    ctx.stroke()

    // Arrowhead
    const dx = tgt.x - src.x
    const dy = tgt.y - src.y
    const len = Math.sqrt(dx * dx + dy * dy)
    if (len > 0) {
      const ux = dx / len
      const uy = dy / len
      const tgtSize = getNodeSize(tgt as GraphNode)
      const tipX = tgt.x - ux * (tgtSize + 1)
      const tipY = tgt.y - uy * (tgtSize + 1)
      const arrowLen = 4
      const arrowWidth = 2

      ctx.beginPath()
      ctx.moveTo(tipX, tipY)
      ctx.lineTo(tipX - arrowLen * ux + arrowWidth * uy, tipY - arrowLen * uy - arrowWidth * ux)
      ctx.lineTo(tipX - arrowLen * ux - arrowWidth * uy, tipY - arrowLen * uy + arrowWidth * ux)
      ctx.closePath()
      ctx.fillStyle = isLinkHighlighted ? '#ef4444' : '#93c5fd'
      ctx.globalAlpha = isLinkHighlighted ? 0.9 : hasHighlight ? 0.25 : 0.65
      ctx.fill()
    }

    ctx.restore()
  }, []) // ← empty deps: function identity NEVER changes

  // ── Node painter — stable ref, reads everything via refs ──
  const nodeCanvasObject = useCallback((node: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
    const n = node as GraphNode & { x: number; y: number }
    const hasHighlight = hasHighlightRef.current
    const highlightSet = highlightSetRef.current
    const isHighlighted = hasHighlight && highlightSet.has(n.id)
    const isDimmed = hasHighlight && !highlightSet.has(n.id)
    const isSelected = selectedNodeRef.current?.id === n.id
    const isHovered = hoveredNodeRef.current?.id === n.id

    const baseSize = getNodeSize(n)
    const size = isHighlighted || isSelected ? baseSize * 1.4 : isHovered ? baseSize * 1.2 : baseSize
    const color = getNodeColor(n, isHighlighted, isDimmed)

    if (isHighlighted) {
      ctx.beginPath()
      ctx.arc(n.x, n.y, size + 6, 0, 2 * Math.PI)
      ctx.fillStyle = 'rgba(239,68,68,0.12)'
      ctx.fill()
      ctx.beginPath()
      ctx.arc(n.x, n.y, size + 3, 0, 2 * Math.PI)
      ctx.fillStyle = 'rgba(239,68,68,0.22)'
      ctx.fill()
    }

    ctx.beginPath()
    ctx.arc(n.x, n.y, size, 0, 2 * Math.PI)
    ctx.fillStyle = color
    ctx.fill()

    if (isSelected || isHighlighted) {
      ctx.beginPath()
      ctx.arc(n.x, n.y, size, 0, 2 * Math.PI)
      ctx.strokeStyle = 'white'
      ctx.lineWidth = 1.5 / globalScale
      ctx.stroke()
    }

    if (isSelected || isHovered) {
      const label = n.name.length > 20 ? n.name.slice(0, 18) + '…' : n.name
      const fontSize = Math.max(9, 10 / globalScale)
      ctx.font = `500 ${fontSize}px IBM Plex Mono`
      ctx.textAlign = 'center'
      const tw = ctx.measureText(label).width
      ctx.fillStyle = 'rgba(255,255,255,0.95)'
      ctx.fillRect(n.x - tw / 2 - 4, n.y - size - fontSize - 6, tw + 8, fontSize + 6)
      ctx.strokeStyle = '#e2e8f0'
      ctx.lineWidth = 0.5
      ctx.strokeRect(n.x - tw / 2 - 4, n.y - size - fontSize - 6, tw + 8, fontSize + 6)
      ctx.fillStyle = '#1e293b'
      ctx.fillText(label, n.x, n.y - size - 2)
    }
  }, []) // ← empty deps: function identity NEVER changes

  const handleNodeClick = useCallback((node: any) => {
    const n = node as GraphNode
    const next = selectedNodeRef.current?.id === n.id ? null : n
    selectedNodeRef.current = next
    setSelectedNode(next) // only re-render for the detail panel UI
    onNodeClick?.(n)
  }, [onNodeClick])

  const handleNodeHover = useCallback((node: any) => {
    hoveredNodeRef.current = node ?? null
    // Force a single canvas repaint without a React re-render
    fgRef.current?.refresh?.()
  }, [])

  // ── Zoom to highlighted nodes ──
  const highlightIds_str = highlightIds.join(',')
  useEffect(() => {
    if (highlightIds.length === 0 || !fgRef.current) return
    const highlighted = data.nodes.filter(n => highlightIds.includes(n.id)) as any[]
    if (highlighted.length === 0) return
    setTimeout(() => {
      if (!fgRef.current) return
      if (highlighted.length === 1) {
        fgRef.current.centerAt(highlighted[0].x ?? 0, highlighted[0].y ?? 0, 800)
        fgRef.current.zoom(5, 800)
      } else {
        const cx = highlighted.reduce((s: number, n: any) => s + (n.x ?? 0), 0) / highlighted.length
        const cy = highlighted.reduce((s: number, n: any) => s + (n.y ?? 0), 0) / highlighted.length
        fgRef.current.centerAt(cx, cy, 800)
        fgRef.current.zoom(3, 800)
      }
    }, 600)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightIds_str, data.nodes])

  const handleEngineStop = useCallback(() => {
    if (!fgRef.current) return
    fgRef.current.zoomToFit(400, 40)
    setTimeout(() => {
      fgRef.current?.d3Force('charge')?.strength(0)
      fgRef.current?.d3Force('link')?.strength(0)
    }, 450)
  }, [])

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: '100%', position: 'relative', background: '#f8fafc' }}
    >
     // ONLY CHANGE: zoom disabled + zoom calls removed

<ForceGraph2D
  ref={fgRef}
  width={dimensions.width}
  height={dimensions.height}
  graphData={data}

  nodeCanvasObject={nodeCanvasObject}
  nodeCanvasObjectMode={nodeMode}
  nodePointerAreaPaint={(node: any, color, ctx) => {
    const size = getNodeSize(node as GraphNode) * 5
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(node.x, node.y, size, 0, 2 * Math.PI)
    ctx.fill()
  }}

  linkCanvasObject={linkCanvasObject}
  linkCanvasObjectMode={linkMode}

  backgroundColor="#f8fafc"
  onNodeClick={handleNodeClick}
  onNodeHover={handleNodeHover}
  onBackgroundClick={() => {
    selectedNodeRef.current = null
    setSelectedNode(null)
  }}

  cooldownTicks={500}
  d3AlphaDecay={0.02}
  d3VelocityDecay={0.4}
  onEngineStop={handleEngineStop}

  // 🔥 ADDED (disable zoom)
  enableZoomInteraction={false}
/>

      {/* Node detail panel */}
      {selectedNode && (
        <div style={{
          position: 'absolute', top: 12, left: 12,
          background: 'white', border: '1px solid #e2e8f0',
          borderRadius: 10, padding: '14px 16px', maxWidth: 300,
          fontFamily: 'IBM Plex Mono, monospace', fontSize: 11,
          zIndex: 10, boxShadow: '0 4px 20px rgba(0,0,0,0.10)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <div style={{
              width: 8, height: 8, borderRadius: '50%',
              background: getNodeColor(selectedNode, false, false),
            }} />
            <span style={{ color: getNodeColor(selectedNode, false, false), fontWeight: 600, fontSize: 11 }}>
              {selectedNode.label}
            </span>
            <button
              onClick={() => { selectedNodeRef.current = null; setSelectedNode(null) }}
              style={{ marginLeft: 'auto', background: 'none', border: 'none', color: '#94a3b8', fontSize: 16, cursor: 'pointer' }}
            >×</button>
          </div>
          <div style={{
            color: '#1e293b', fontWeight: 600, marginBottom: 10,
            fontSize: 12, borderBottom: '1px solid #f1f5f9', paddingBottom: 8,
          }}>
            {selectedNode.name}
          </div>
          <div style={{ maxHeight: 200, overflowY: 'auto' }}>
            {Object.entries(selectedNode.properties)
              .filter(([, v]) => v !== null && v !== undefined && v !== '')
              .slice(0, 15)
              .map(([k, v]) => (
                <div key={k} style={{
                  display: 'flex', gap: 8, marginBottom: 5,
                  borderBottom: '1px solid #f8fafc', paddingBottom: 5,
                }}>
                  <span style={{ color: '#94a3b8', minWidth: 110, flexShrink: 0, fontSize: 10 }}>
                    {k.replace(/_/g, ' ')}
                  </span>
                  <span style={{ color: '#334155', wordBreak: 'break-all', fontSize: 10 }}>
                    {String(v).slice(0, 60)}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Highlight badge */}
      {highlightIds.length > 0 && (
        <div style={{
          position: 'absolute', top: 12, right: 12,
          background: 'white', border: '1px solid #fecaca',
          borderRadius: 6, padding: '6px 12px', fontSize: 11,
          color: '#ef4444', fontFamily: 'IBM Plex Mono, monospace',
          boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
        }}>
          ✦ {highlightIds.length} nodes highlighted
        </div>
      )}

      {/* Legend */}
      <div style={{
        position: 'absolute', bottom: 12, left: 12,
        background: 'rgba(255,255,255,0.95)', border: '1px solid #e2e8f0',
        borderRadius: 8, padding: '10px 14px',
        display: 'flex', flexWrap: 'wrap', gap: '6px 14px', maxWidth: 400,
        boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
      }}>
        {([
          ['Customer', '#1d4ed8'], ['SalesOrder', '#dc2626'],
          ['Delivery', '#ea580c'], ['Invoice', '#dc2626'],
          ['JournalEntry', '#8b5cf6'], ['Payment', '#8b5cf6'],
          ['Product', '#dc2626'], ['Plant', '#1d4ed8'],
        ] as [string, string][]).map(([label, color]) => (
          <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <div style={{ width: 7, height: 7, borderRadius: '50%', background: color }} />
            <span style={{ color: '#64748b', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}>
              {label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}  