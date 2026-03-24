import { useState, useRef, useEffect } from 'react'
import { queryLLM, type LLMResponse } from '../lib/queryLLM'
import { Send, Code, ChevronDown, ChevronUp, Database } from 'lucide-react'
import type { KeyboardEvent } from 'react'
interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  sql?: string | null
  explanation?: string | null
  rowCount?: number
  error?: boolean
}

interface Props {
  onHighlight?: (ids: string[]) => void
}

const EXAMPLE_QUERIES = [
  'Which products are associated with the most billing documents?',
  'Trace the full flow of billing document 91150187',
  'Show sales orders that were delivered but not billed',
  'Which customers have the highest total order value?',
  'Find billing documents with cancelled invoices',
]

export default function ChatPanel({ onHighlight }: Props) {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '0',
      role: 'assistant',
      content: 'Hi! I can help you analyze the **Order-to-Cash** dataset. Ask me about sales orders, deliveries, billing documents, payments, or any relationships in the data.',
    }
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [expandedSql, setExpandedSql] = useState<Set<string>>(new Set())
  const bottomRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const conversationHistory = messages
    .filter(m => m.id !== '0')
    .map(m => ({ role: m.role, content: m.content }))

  async function sendMessage(text: string) {
    if (!text.trim() || loading) return
    setInput('')

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: text.trim(),
    }
    setMessages(prev => [...prev, userMsg])
    setLoading(true)

    try {
      const result: LLMResponse = await queryLLM(text.trim(), conversationHistory)
      const assistantMsg: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: result.finalAnswer,
        sql: result.sql,
        explanation: result.explanation,
        rowCount: result.queryResult ? (result.queryResult as unknown[]).length : undefined,
      }
      setMessages(prev => [...prev, assistantMsg])
      if (result.highlightIds && result.highlightIds.length > 0) {
        onHighlight?.(result.highlightIds)
      }
    } catch (err) {
      setMessages(prev => [...prev, {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: `Something went wrong: ${err instanceof Error ? err.message : String(err)}`,
        error: true,
      }])
    } finally {
      setLoading(false)
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage(input)
    }
  }

  function toggleSql(id: string) {
    setExpandedSql(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  function renderContent(content: string) {
    return content
      .split('\n')
      .map((line, i) => {
        const boldLine = line.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        const codeLine = boldLine.replace(/`([^`]+)`/g, '<code style="background:#1a1d27;padding:1px 5px;border-radius:3px;font-family:IBM Plex Mono,monospace;font-size:11px">$1</code>')
        return (
          <span key={i} style={{ display: 'block', marginBottom: line === '' ? 6 : 0 }}
            dangerouslySetInnerHTML={{ __html: codeLine }} />
        )
      })
  }

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
      background: 'var(--bg-panel)',
      borderLeft: '1px solid var(--border)',
    }}>
      {/* Header */}
      <div style={{
        padding: '16px 20px',
        borderBottom: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        flexShrink: 0,
      }}>
        <div style={{
          width: 8, height: 8, borderRadius: '50%',
          background: '#3ddc97',
          boxShadow: '0 0 8px #3ddc97',
          animation: 'pulse 2s infinite',
        }} />
        <span style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: 13 }}>
          Graph Agent
        </span>
        <span style={{
          marginLeft: 'auto',
          fontSize: 10,
          color: 'var(--text-muted)',
          fontFamily: 'IBM Plex Mono, monospace',
          background: 'var(--bg-elevated)',
          padding: '2px 8px',
          borderRadius: 4,
          border: '1px solid var(--border)',
        }}>
          Order to Cash
        </span>
      </div>

      {/* Messages */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 16px 8px' }}>
        {messages.map(msg => (
          <div key={msg.id} style={{
            marginBottom: 16,
            display: 'flex',
            flexDirection: 'column',
            alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start',
          }}>
            <div style={{
              maxWidth: '88%',
              padding: '10px 14px',
              borderRadius: msg.role === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
              background: msg.role === 'user'
                ? 'var(--accent-dim)'
                : msg.error ? 'rgba(255,107,107,0.08)' : 'var(--bg-elevated)',
              border: `1px solid ${msg.role === 'user' ? 'var(--border-bright)' : 'var(--border)'}`,
              color: msg.error ? 'var(--red)' : 'var(--text-primary)',
              fontSize: 13,
              lineHeight: 1.6,
            }}>
              {renderContent(msg.content)}
            </div>

            {/* SQL expand */}
            {msg.sql && (
              <div style={{ maxWidth: '88%', marginTop: 6 }}>
                <button
                  onClick={() => toggleSql(msg.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    background: 'none',
                    border: '1px solid var(--border)',
                    borderRadius: 4,
                    color: 'var(--text-secondary)',
                    fontSize: 11,
                    padding: '3px 8px',
                    fontFamily: 'IBM Plex Mono, monospace',
                    transition: 'color 0.15s',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent)')}
                  onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
                >
                  <Code size={10} />
                  {expandedSql.has(msg.id) ? 'hide sql' : 'view sql'}
                  {expandedSql.has(msg.id) ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                  {msg.rowCount !== undefined && (
                    <span style={{ marginLeft: 4, display: 'flex', alignItems: 'center', gap: 3 }}>
                      <Database size={9} />
                      {msg.rowCount} rows
                    </span>
                  )}
                </button>
                {expandedSql.has(msg.id) && (
                  <div style={{
                    marginTop: 6,
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    padding: '10px 12px',
                    fontFamily: 'IBM Plex Mono, monospace',
                    fontSize: 11,
                    color: '#a3e635',
                    whiteSpace: 'pre-wrap',
                    overflowX: 'auto',
                  }}>
                    {msg.sql}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {/* Loading dots */}
        {loading && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
            <div style={{
              display: 'flex', gap: 4,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: '10px 14px',
            }}>
              {[0, 1, 2].map(i => (
                <div key={i} style={{
                  width: 6, height: 6, borderRadius: '50%',
                  background: 'var(--accent)',
                  animation: `bounce 1.2s ${i * 0.2}s ease-in-out infinite`,
                }} />
              ))}
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Example queries - only shown at start */}
      {messages.length <= 1 && (
        <div style={{
          padding: '0 16px 10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 5,
          flexShrink: 0,
        }}>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', fontFamily: 'IBM Plex Mono, monospace', marginBottom: 3 }}>
            TRY AN EXAMPLE
          </div>
          {EXAMPLE_QUERIES.map(q => (
            <button
              key={q}
              onClick={() => sendMessage(q)}
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                borderRadius: 6,
                color: 'var(--text-secondary)',
                fontSize: 11,
                padding: '6px 10px',
                textAlign: 'left',
                transition: 'all 0.15s',
                fontFamily: 'var(--font-sans)',
                cursor: 'pointer',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.borderColor = 'var(--accent)'
                e.currentTarget.style.color = 'var(--text-primary)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.borderColor = 'var(--border)'
                e.currentTarget.style.color = 'var(--text-secondary)'
              }}
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Input */}
      <div style={{
        padding: '12px 16px 16px',
        borderTop: '1px solid var(--border)',
        flexShrink: 0,
      }}>
        <div style={{
          display: 'flex',
          gap: 8,
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-bright)',
          borderRadius: 10,
          padding: '8px 8px 8px 14px',
          transition: 'border-color 0.2s',
        }}
          onFocusCapture={e => e.currentTarget.style.borderColor = 'var(--accent)'}
          onBlurCapture={e => e.currentTarget.style.borderColor = 'var(--border-bright)'}
        >
          <textarea
            ref={textareaRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask anything about the dataset…"
            rows={1}
            style={{
              flex: 1,
              background: 'none',
              border: 'none',
              outline: 'none',
              color: 'var(--text-primary)',
              fontSize: 13,
              fontFamily: 'var(--font-sans)',
              resize: 'none',
              lineHeight: 1.5,
              maxHeight: 80,
              overflowY: 'auto',
            }}
          />
          <button
            onClick={() => sendMessage(input)}
            disabled={!input.trim() || loading}
            style={{
              width: 32, height: 32,
              borderRadius: 6,
              border: 'none',
              background: input.trim() && !loading ? 'var(--accent)' : 'var(--bg-primary)',
              color: input.trim() && !loading ? '#fff' : 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              alignSelf: 'flex-end',
              transition: 'background 0.2s',
            }}
          >
            <Send size={14} />
          </button>
        </div>
        <div style={{
          marginTop: 6, fontSize: 10,
          color: 'var(--text-muted)',
          textAlign: 'center',
          fontFamily: 'IBM Plex Mono, monospace',
        }}>
          Enter to send · Shift+Enter for new line
        </div>
      </div>

      <style>{`
        @keyframes pulse { 0%, 100% { opacity: 1 } 50% { opacity: 0.4 } }
        @keyframes bounce { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-4px) } }
      `}</style>
    </div>
  )
}
