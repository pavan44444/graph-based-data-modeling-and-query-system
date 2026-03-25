import { useState, useEffect } from 'react'
import GraphView from './components/GraphView'
import ChatPanel from './components/ChatPanel'
import { buildGraph, type GraphData, type GraphNode } from './lib/buildGraph'
import { supabase } from './lib/supabase'

export default function App() {
  const [graphData, setGraphData] = useState<GraphData>({ nodes: [], links: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [highlightIds, setHighlightIds] = useState<string[]>([])
  const [highlightSummary, setHighlightSummary] = useState<string>('')
  const [loadingStep, setLoadingStep] = useState('Connecting to database…')

  useEffect(() => {
    async function load() {
      try {
        const { data: testData, error: testError } = await supabase
          .from('business_partners')
          .select('business_partner')
          .limit(5)
        console.log('Supabase test:', testData, testError)

        setLoadingStep('Fetching business partners…')
        await new Promise(r => setTimeout(r, 300))
        setLoadingStep('Loading sales orders & deliveries…')
        await new Promise(r => setTimeout(r, 300))
        setLoadingStep('Building billing & payment graph…')
        const data = await buildGraph()
        setLoadingStep('Rendering graph…')
        await new Promise(r => setTimeout(r, 100))
        setGraphData(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [])

  // Called by ChatPanel whenever a new response arrives
  const handleHighlight = (ids: string[], summary?: string) => {
    setHighlightIds(ids)
    if (summary !== undefined) setHighlightSummary(summary)
  }

  const nodeTypeCounts = graphData.nodes.reduce((acc, n) => {
    acc[n.label] = (acc[n.label] ?? 0) + 1
    return acc
  }, {} as Record<string, number>)

  if (loading) {
    return (
      <div style={{
        width: '100%', height: '100%',
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        background: 'var(--bg-primary)',
        gap: 20,
      }}>
        <div style={{ position: 'relative', width: 48, height: 48 }}>
          <div style={{
            width: 48, height: 48, borderRadius: '50%',
            border: '2px solid var(--border)',
            borderTopColor: 'var(--accent)',
            animation: 'spin 0.8s linear infinite',
          }} />
        </div>
        <div style={{
          fontFamily: 'IBM Plex Mono, monospace',
          fontSize: 12,
          color: 'var(--text-secondary)',
          textAlign: 'center',
        }}>
          {loadingStep}
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg) } }`}</style>
      </div>
    )
  }

  if (error) {
    return (
      <div style={{
        width: '100%', height: '100%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'var(--bg-primary)',
        flexDirection: 'column', gap: 12,
      }}>
        <div style={{ color: 'var(--red)', fontFamily: 'IBM Plex Mono, monospace', fontSize: 12 }}>
          ⚠ Failed to load graph
        </div>
        <div style={{ color: 'var(--text-secondary)', fontSize: 12, maxWidth: 400, textAlign: 'center' }}>
          {error}
        </div>
        <div style={{
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border)',
          borderRadius: 6,
          padding: '10px 16px',
          fontSize: 11,
          color: 'var(--text-secondary)',
          fontFamily: 'IBM Plex Mono, monospace',
          maxWidth: 420,
        }}>
          Make sure your .env has VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY set correctly.
        </div>
      </div>
    )
  }

  return (
    <div style={{
      width: '100%', height: '100%',
      display: 'flex', flexDirection: 'column',
      background: 'var(--bg-primary)',
    }}>
      {/* Top bar */}
      <div style={{
        height: 44,
        background: 'var(--bg-secondary)',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        padding: '0 20px',
        gap: 20,
        flexShrink: 0,
        zIndex: 20,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{
            width: 24, height: 24,
            background: 'var(--accent)',
            borderRadius: 6,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 12, fontWeight: 700, color: '#fff',
          }}>O</div>
          <span style={{
            fontWeight: 600, fontSize: 13,
            color: 'var(--text-primary)',
            fontFamily: 'DM Sans, sans-serif',
            letterSpacing: '-0.2px',
          }}>
            O2C Graph Explorer
          </span>
        </div>

        <div style={{ width: 1, height: 20, background: 'var(--border)' }} />

        {[
          { label: 'nodes', value: graphData.nodes.length },
          { label: 'edges', value: graphData.links.length },
          { label: 'customers', value: nodeTypeCounts['Customer'] ?? 0 },
          { label: 'orders', value: nodeTypeCounts['SalesOrder'] ?? 0 },
          { label: 'invoices', value: nodeTypeCounts['Invoice'] ?? 0 },
        ].map(s => (
          <div key={s.label} style={{
            display: 'flex', alignItems: 'center', gap: 5,
            fontFamily: 'IBM Plex Mono, monospace',
            fontSize: 11,
          }}>
            <span style={{ color: 'var(--text-muted)' }}>{s.label}</span>
            <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
              {s.value.toLocaleString()}
            </span>
          </div>
        ))}

        {highlightIds.length > 0 && (
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{
              background: 'var(--accent-dim)',
              border: '1px solid var(--accent)',
              borderRadius: 4,
              padding: '2px 8px',
              fontSize: 11,
              color: 'var(--accent)',
              fontFamily: 'IBM Plex Mono, monospace',
            }}>
              {highlightIds.length} nodes highlighted
            </div>
            <button
              onClick={() => { setHighlightIds([]); setHighlightSummary('') }}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 13, cursor: 'pointer' }}
            >×</button>
          </div>
        )}
      </div>

      {/* Main layout */}
      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
          <GraphView
            data={graphData}
            highlightIds={highlightIds}
            highlightSummary={highlightSummary}
            onNodeClick={(node: GraphNode) => console.log('Node clicked:', node)}
          />
        </div>
        <div style={{ width: 380, flexShrink: 0 }}>
          {/* ChatPanel must call onHighlight(ids, summaryText) */}
          <ChatPanel onHighlight={handleHighlight} />
        </div>
      </div>
    </div>
  )
}
