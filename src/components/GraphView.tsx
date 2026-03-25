import { useRef, useCallback, useEffect, useState } from 'react'
import ForceGraph2D from 'react-force-graph-2d'
import type { GraphData, GraphNode } from '../lib/buildGraph'

interface Props {
  data: GraphData
  highlightIds?: string[]
  highlightSummary?: string        // ← the full chat response text from App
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

function getNodeColor(node: GraphNode, isDimmed: boolean): string {
  if (isDimmed) return '#d1d9ee'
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

// Unique blink color — lime, not present anywhere in the graph palette
const BLINK_COLOR = '#aaff00'

const REPLACE_MODE = 'replace' as const
const linkMode = () => REPLACE_MODE
const nodeMode = () => REPLACE_MODE

export default function GraphView({ data, highlightIds = [], highlightSummary = '', onNodeClick }: Props) {
  const fgRef = useRef<any>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [dimensions, setDimensions] = useState({ width: 800, height: 600 })
  const [selectedNode, setSelectedNode] = useState<GraphNode | null>(null)
  const [popupVisible, setPopupVisible] = useState(false)

  // All mutable state in refs → zero re-renders during animation
  const hoveredNodeRef = useRef<GraphNode | null>(null)
  const selectedNodeRef = useRef<GraphNode | null>(null)
  const highlightSetRef = useRef<Set<string>>(new Set())
  const hasHighlightRef = useRef(false)
  const blinkPhaseRef = useRef(0)
  const rafRef = useRef<number | null>(null)

  // Sync highlight set + start/stop blink RAF
  useEffect(() => {
    highlightSetRef.current = new Set(highlightIds)
    hasHighlightRef.current = highlightIds.length > 0

    if (highlightIds.length > 0) {
      setPopupVisible(true)

      let startTs: number | null = null
      const PERIOD = 900

      const tick = (ts: number) => {
        if (startTs === null) startTs = ts
        const t = ((ts - startTs) % PERIOD) / PERIOD
        blinkPhaseRef.current = Math.sin(t * Math.PI * 2) * 0.5 + 0.5
        fgRef.current?.refresh?.()
        rafRef.current = requestAnimationFrame(tick)
      }

      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      rafRef.current = requestAnimationFrame(tick)
    } else {
      setPopupVisible(false)
      if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null }
      blinkPhaseRef.current = 0
    }

    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current) }
  }, [highlightIds])

  // Resize observer
  useEffect(() => {
    if (!containerRef.current) return
    const ro = new ResizeObserver(entries => {
      for (const e of entries)
        setDimensions({ width: e.contentRect.width, height: e.contentRect.height })
    })
    ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [])

  // Force layout reheat on data change
  useEffect(() => {
    if (!fgRef.current) return
    fgRef.current.d3Force('charge')?.strength(-250)
    fgRef.current.d3Force('link')?.distance(80).strength(0.5)
    fgRef.current.d3Force('center')?.strength(0.02)
    fgRef.current.d3ReheatSimulation()
  }, [data])

  // ── Edge painter ──────────────────────────────────────────────────────────
  const linkCanvasObject = useCallback((link: any, ctx: CanvasRenderingContext2D) => {
    const src = link.source
    const tgt = link.target
    if (!src || !tgt || typeof src !== 'object' || typeof tgt !== 'object'
      || src.x == null || tgt.x == null) return

    const hasHL = hasHighlightRef.current
    const hlSet = highlightSetRef.current
    const isHL  = hasHL && (hlSet.has(src.id) || hlSet.has(tgt.id))
    const phase = blinkPhaseRef.current

    ctx.save()
    ctx.beginPath()
    ctx.moveTo(src.x, src.y)
    ctx.lineTo(tgt.x, tgt.y)
    ctx.strokeStyle = isHL ? BLINK_COLOR : '#93c5fd'
    ctx.lineWidth   = isHL ? 1.5 : 0.8
    ctx.globalAlpha = isHL ? 0.35 + phase * 0.55 : hasHL ? 0.18 : 0.65
    ctx.stroke()

    const dx = tgt.x - src.x, dy = tgt.y - src.y
    const len = Math.sqrt(dx * dx + dy * dy)
    if (len > 0) {
      const ux = dx / len, uy = dy / len
      const tip = getNodeSize(tgt as GraphNode) + 1
      const tx = tgt.x - ux * tip, ty = tgt.y - uy * tip
      ctx.beginPath()
      ctx.moveTo(tx, ty)
      ctx.lineTo(tx - 4 * ux + 2 * uy, ty - 4 * uy - 2 * ux)
      ctx.lineTo(tx - 4 * ux - 2 * uy, ty - 4 * uy + 2 * ux)
      ctx.closePath()
      ctx.fillStyle   = isHL ? BLINK_COLOR : '#93c5fd'
      ctx.globalAlpha = isHL ? 0.35 + phase * 0.55 : hasHL ? 0.18 : 0.65
      ctx.fill()
    }
    ctx.restore()
  }, [])

  // ── Node painter ──────────────────────────────────────────────────────────
  const nodeCanvasObject = useCallback((node: any, ctx: CanvasRenderingContext2D, globalScale: number) => {
    const n = node as GraphNode & { x: number; y: number }
    const hasHL    = hasHighlightRef.current
    const hlSet    = highlightSetRef.current
    const isHL     = hasHL && hlSet.has(n.id)
    const isDimmed = hasHL && !hlSet.has(n.id)
    const isSelected = selectedNodeRef.current?.id === n.id
    const isHovered  = hoveredNodeRef.current?.id === n.id
    const phase    = blinkPhaseRef.current

    const base = getNodeSize(n)
    const size = isSelected ? base * 1.4 : isHovered ? base * 1.2 : base

    // Blinking halo
    if (isHL) {
      ctx.beginPath()
      ctx.arc(n.x, n.y, size + 7 + phase * 3, 0, 2 * Math.PI)
      ctx.fillStyle = BLINK_COLOR
      ctx.globalAlpha = 0.07 + phase * 0.16
      ctx.fill()

      ctx.beginPath()
      ctx.arc(n.x, n.y, size + 3 + phase * 1.5, 0, 2 * Math.PI)
      ctx.fillStyle = BLINK_COLOR
      ctx.globalAlpha = 0.14 + phase * 0.28
      ctx.fill()

      ctx.globalAlpha = 1
    }

    // Node body
    ctx.globalAlpha = isDimmed ? 0.28 : 1
    ctx.beginPath()
    ctx.arc(n.x, n.y, size, 0, 2 * Math.PI)
    ctx.fillStyle = isHL ? BLINK_COLOR : getNodeColor(n, isDimmed)
    ctx.fill()
    ctx.globalAlpha = 1

    // White ring
    if (isSelected || isHL) {
      ctx.beginPath()
      ctx.arc(n.x, n.y, size, 0, 2 * Math.PI)
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth   = isHL ? (0.8 + phase * 1.2) / globalScale : 1.5 / globalScale
      ctx.globalAlpha = isHL ? 0.45 + phase * 0.55 : 1
      ctx.stroke()
      ctx.globalAlpha = 1
    }

    // Hover / selected label
    if (isSelected || isHovered) {
      const label    = n.name.length > 20 ? n.name.slice(0, 18) + '…' : n.name
      const fontSize = Math.max(9, 10 / globalScale)
      ctx.font       = `500 ${fontSize}px IBM Plex Mono`
      ctx.textAlign  = 'center'
      const tw = ctx.measureText(label).width
      ctx.globalAlpha = 1
      ctx.fillStyle   = 'rgba(255,255,255,0.95)'
      ctx.fillRect(n.x - tw / 2 - 4, n.y - size - fontSize - 6, tw + 8, fontSize + 6)
      ctx.strokeStyle = '#e2e8f0'
      ctx.lineWidth   = 0.5
      ctx.strokeRect(n.x - tw / 2 - 4, n.y - size - fontSize - 6, tw + 8, fontSize + 6)
      ctx.fillStyle   = '#1e293b'
      ctx.fillText(label, n.x, n.y - size - 2)
    }
  }, [])

  const handleNodeClick = useCallback((node: any) => {
    const n = node as GraphNode
    const next = selectedNodeRef.current?.id === n.id ? null : n
    selectedNodeRef.current = next
    setSelectedNode(next)
    onNodeClick?.(n)
  }, [onNodeClick])

  const handleNodeHover = useCallback((node: any) => {
    hoveredNodeRef.current = node ?? null
    fgRef.current?.refresh?.()
  }, [])

  const handleEngineStop = useCallback(() => {
    if (!fgRef.current) return
    fgRef.current.zoomToFit(400, 40)
    setTimeout(() => {
      fgRef.current?.d3Force('charge')?.strength(0)
      fgRef.current?.d3Force('link')?.strength(0)
    }, 450)
  }, [])

  // Strip markdown for readable plain text
  const cleanSummary = highlightSummary
    .replace(/```[\s\S]*?```/g, '[SQL query]')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  // Node type breakdown
  const nodeGroups = highlightIds.reduce((acc, id) => {
    const type = id.split(':')[0]
    acc[type] = (acc[type] ?? 0) + 1
    return acc
  }, {} as Record<string, number>)

  return (
    <div ref={containerRef} style={{ width: '100%', height: '100%', position: 'relative', background: '#f8fafc' }}>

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
        onBackgroundClick={() => { selectedNodeRef.current = null; setSelectedNode(null) }}
        cooldownTicks={500}
        d3AlphaDecay={0.02}
        d3VelocityDecay={0.4}
        onEngineStop={handleEngineStop}
        enableZoomInteraction={false}
      />

      {/* ── Response popup — top-left of graph ───────────────────────────── */}
      {popupVisible && highlightIds.length > 0 && (
        <div style={{
          position: 'absolute', top: 14, left: 14,
          width: 298,
          background: 'rgba(9, 12, 20, 0.94)',
          border: `1px solid ${BLINK_COLOR}50`,
          borderRadius: 10,
          fontFamily: 'IBM Plex Mono, monospace',
          zIndex: 30,
          boxShadow: `0 0 28px ${BLINK_COLOR}14, 0 8px 32px rgba(0,0,0,0.4)`,
          backdropFilter: 'blur(10px)',
          overflow: 'hidden',
          animation: 'g-popup-in 0.22s cubic-bezier(.22,1,.36,1)',
        }}>
          <style>{`
            @keyframes g-popup-in {
              from { opacity: 0; transform: translateY(-8px) scale(0.97); }
              to   { opacity: 1; transform: translateY(0) scale(1); }
            }
            @keyframes g-blink-pip {
              0%, 100% { opacity: 1; box-shadow: 0 0 7px 2px ${BLINK_COLOR}cc; }
              50%       { opacity: 0.2; box-shadow: none; }
            }
          `}</style>

          {/* Header */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 7,
            padding: '9px 12px 8px',
            borderBottom: `1px solid ${BLINK_COLOR}25`,
            background: `${BLINK_COLOR}0a`,
          }}>
            <div style={{
              width: 7, height: 7, borderRadius: '50%',
              background: BLINK_COLOR, flexShrink: 0,
              animation: 'g-blink-pip 0.9s ease-in-out infinite',
            }} />
            <span style={{ color: BLINK_COLOR, fontWeight: 700, fontSize: 9.5, letterSpacing: '0.1em', flex: 1 }}>
              GRAPH RESULT
            </span>
            {/* Type chips */}
            <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap', justifyContent: 'flex-end', maxWidth: 140 }}>
              {Object.entries(nodeGroups).map(([type, count]) => (
                <span key={type} style={{
                  background: `${BLINK_COLOR}1a`,
                  color: BLINK_COLOR,
                  border: `1px solid ${BLINK_COLOR}40`,
                  borderRadius: 3, padding: '0 4px',
                  fontSize: 8.5, fontWeight: 700,
                }}>
                  {type} ×{count}
                </span>
              ))}
            </div>
            <button
              onClick={() => setPopupVisible(false)}
              style={{
                background: 'none', border: 'none', color: '#475569',
                fontSize: 14, cursor: 'pointer', lineHeight: 1,
                padding: 0, marginLeft: 2, flexShrink: 0,
              }}
            >×</button>
          </div>

          {/* Response text */}
          <div style={{
            padding: '10px 13px 12px',
            maxHeight: 240,
            overflowY: 'auto',
            color: '#94a3b8',
            fontSize: 10.5,
            lineHeight: 1.75,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}>
            {cleanSummary || '—'}
          </div>

          {/* Footer */}
          <div style={{
            borderTop: `1px solid ${BLINK_COLOR}1a`,
            padding: '6px 12px',
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            background: `${BLINK_COLOR}06`,
          }}>
            <span style={{ color: '#334155', fontSize: 9.5 }}>
              {highlightIds.length} node{highlightIds.length !== 1 ? 's' : ''} highlighted
            </span>
            <span style={{ color: `${BLINK_COLOR}bb`, fontSize: 9.5, fontWeight: 700 }}>
              ✦ blinking in graph
            </span>
          </div>
        </div>
      )}

      {/* ── Node detail panel — shifts right when popup is open ──────────── */}
      {selectedNode && (
        <div style={{
          position: 'absolute',
          top: 14,
          left: popupVisible && highlightIds.length > 0 ? 326 : 14,
          background: 'white', border: '1px solid #e2e8f0',
          borderRadius: 10, padding: '14px 16px', maxWidth: 300,
          fontFamily: 'IBM Plex Mono, monospace', fontSize: 11,
          zIndex: 20, boxShadow: '0 4px 20px rgba(0,0,0,0.10)',
          transition: 'left 0.2s ease',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <div style={{ width: 8, height: 8, borderRadius: '50%', background: getNodeColor(selectedNode, false) }} />
            <span style={{ color: getNodeColor(selectedNode, false), fontWeight: 600, fontSize: 11 }}>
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

      {/* ── Legend ────────────────────────────────────────────────────────── */}
      <div style={{
        position: 'absolute', bottom: 12, left: 12,
        background: 'rgba(255,255,255,0.95)', border: '1px solid #e2e8f0',
        borderRadius: 8, padding: '10px 14px',
        display: 'flex', flexWrap: 'wrap', gap: '6px 14px', maxWidth: 430,
        boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
      }}>
        {([
          ['Customer', '#1d4ed8'], ['SalesOrder', '#dc2626'],
          ['Delivery', '#ea580c'], ['Invoice', '#dc2626'],
          ['JournalEntry', '#8b5cf6'], ['Payment', '#8b5cf6'],
          ['Product', '#dc2626'], ['Plant', '#1d4ed8'],
          ['Highlighted', BLINK_COLOR],
        ] as [string, string][]).map(([label, color]) => (
          <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <div style={{
              width: 7, height: 7, borderRadius: '50%', background: color,
              ...(label === 'Highlighted' ? { boxShadow: `0 0 5px ${color}99` } : {}),
            }} />
            <span style={{ color: '#64748b', fontSize: 10, fontFamily: 'IBM Plex Mono, monospace' }}>
              {label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
