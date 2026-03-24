import { supabase } from './supabase'

const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY as string

// ─── Schema for the system prompt ────────────────────────────────────────────

const SCHEMA_DESCRIPTION = `
You have access to a Supabase PostgreSQL database for an SAP Order-to-Cash (O2C) system.

Tables and key columns:

1. business_partners(business_partner PK, customer, business_partner_full_name, business_partner_category, business_partner_is_blocked)
2. business_partner_addresses(business_partner FK, address_id, city_name, region, country, postal_code, street_name, validity_start_date, validity_end_date)
3. customer_company_assignments(customer FK, company_code, reconciliation_account, payment_terms, deletion_indicator)
4. customer_sales_area_assignments(customer FK, sales_organization, distribution_channel, division, currency, customer_payment_terms)
5. products(product PK, product_type, product_group, base_unit, net_weight, gross_weight, division, industry_sector)
6. product_descriptions(product FK, language, product_description)
7. plants(plant PK, plant_name, sales_organization, distribution_channel, division)
8. product_plants(product FK, plant FK, availability_check_type, mrp_type, profit_center)
9. product_storage_locations(product FK, plant FK, storage_location, physical_inventory_block_ind)
10. sales_order_headers(sales_order PK, sold_to_party FK, sales_order_type, sales_organization, distribution_channel, transaction_currency, total_net_amount, creation_date)
11. sales_order_items(sales_order FK, sales_order_item, material FK, production_plant FK, sales_order_item_category, requested_quantity, requested_quantity_unit, net_amount, transaction_currency)
12. sales_order_schedule_lines(sales_order FK, sales_order_item, schedule_line, confirmed_delivery_date, confd_order_qty_by_matl_avail_check, order_quantity_unit)
13. outbound_delivery_headers(delivery_document PK, shipping_point, creation_date, overall_goods_movement_status, overall_picking_status)
14. outbound_delivery_items(delivery_document FK, delivery_document_item, plant FK, storage_location, reference_sd_document, reference_sd_document_item, actual_delivery_quantity, delivery_quantity_unit)
15. billing_document_headers(billing_document PK, sold_to_party FK, company_code, fiscal_year, billing_document_date, billing_document_type, transaction_currency, total_net_amount, accounting_document, billing_document_is_cancelled, cancelled_billing_document)
16. billing_document_items(billing_document FK, billing_document_item, material FK, billing_quantity, net_amount, transaction_currency, reference_sd_document, reference_sd_document_item)
17. journal_entry_items_accounts_receivable(company_code, fiscal_year, accounting_document, accounting_document_item, customer FK, gl_account, financial_account_type, transaction_currency, amount_in_transaction_currency, posting_date, reference_document, clearing_date, clearing_accounting_document)
18. payments_accounts_receivable(company_code, fiscal_year, accounting_document, accounting_document_item, customer FK, transaction_currency, amount_in_transaction_currency, posting_date, clearing_date, clearing_accounting_document, gl_account)

Key join patterns:
- Sales Order to Customer: sales_order_headers.sold_to_party = business_partners.business_partner
- Sales Order to Delivery: outbound_delivery_items.reference_sd_document = sales_order_headers.sales_order
- Delivery to Billing: billing_document_items.reference_sd_document = outbound_delivery_headers.delivery_document
- Billing to Journal: journal_entry_items_accounts_receivable.reference_document = billing_document_headers.billing_document
- Journal to Payment: payments_accounts_receivable.clearing_accounting_document = journal_entry_items_accounts_receivable.accounting_document
`

const SYSTEM_PROMPT = `You are a data analyst assistant for an SAP Order-to-Cash (O2C) business system.

${SCHEMA_DESCRIPTION}

YOUR RULES:
1. ONLY answer questions about this O2C dataset. If the user asks anything unrelated (general knowledge, coding, creative writing, etc.), respond with exactly this single JSON object: {"sql":null,"explanation":null,"answer_template":"This system is designed to answer questions related to the provided Order-to-Cash dataset only."}
2. For every data question, generate ONE valid PostgreSQL SQL query. Never generate multiple queries.
3. Return EXACTLY ONE JSON object with no markdown, no backticks, no extra text before or after:
{"sql":"SELECT ...","explanation":"brief explanation","answer_template":"human readable answer using {result} as placeholder for the data"}
4. For greetings like "hi", "hello", "what is your name" respond with: {"sql":null,"explanation":null,"answer_template":"Hi! I am an O2C Graph Agent. I can answer questions about sales orders, deliveries, billing documents, payments, and customers in this dataset."}
5. CRITICAL SQL RULES:
   - Never use WHERE column = 'X' as a placeholder - always write real working SQL
   - To list all customers: SELECT business_partner, business_partner_full_name FROM business_partners LIMIT 50
   - To count customers: SELECT COUNT(*) as count FROM business_partners
   - Never use WITH RECURSIVE - use simple JOINs instead
   - For flow tracing use multiple JOINs in a single SELECT
   - Always use LIMIT 50 unless aggregating
6. For billing document flow trace use this pattern:
   SELECT 
     soh.sales_order, soh.creation_date as order_date, soh.total_net_amount,
     odh.delivery_document, odh.creation_date as delivery_date,
     bdh.billing_document, bdh.billing_document_date, bdh.total_net_amount as billed_amount,
     je.accounting_document as journal_entry
   FROM billing_document_headers bdh
   LEFT JOIN billing_document_items bdi ON bdh.billing_document = bdi.billing_document
   LEFT JOIN outbound_delivery_headers odh ON bdi.reference_sd_document = odh.delivery_document
   LEFT JOIN outbound_delivery_items odi ON odh.delivery_document = odi.delivery_document
   LEFT JOIN sales_order_headers soh ON odi.reference_sd_document = soh.sales_order
   LEFT JOIN journal_entry_items_accounts_receivable je ON je.reference_document = bdh.billing_document
   WHERE bdh.billing_document = '[ID]'
   LIMIT 50
7. Never make up data. Only use what the schema provides.
8. IMPORTANT: Your entire response must be a single valid JSON object and nothing else.`

// ─── Types ────────────────────────────────────────────────────────────────────

export interface LLMResponse {
  sql: string | null
  explanation: string | null
  answer_template: string
  queryResult?: unknown[]
  finalAnswer: string
  highlightIds?: string[]
}

// ─── SQL executor ─────────────────────────────────────────────────────────────

async function executeSQL(sql: string): Promise<{ data: unknown[] | null; error: string | null }> {
  try {
    const { data, error } = await supabase.rpc('execute_sql', { query: sql })
    if (error) return { data: null, error: error.message }
    return { data: data as unknown[], error: null }
  } catch (e) {
    return { data: null, error: String(e) }
  }
}

// ─── Node ID extractor ────────────────────────────────────────────────────────

function extractHighlightIds(results: Record<string, unknown>[]): string[] {
  const ids: string[] = []
  for (const row of results.slice(0, 20)) {
    if (row.billing_document) ids.push(`Invoice:${row.billing_document}`)
    if (row.sales_order) ids.push(`SalesOrder:${row.sales_order}`)
    if (row.delivery_document) ids.push(`Delivery:${row.delivery_document}`)
    if (row.business_partner) ids.push(`Customer:${row.business_partner}`)
    if (row.sold_to_party) ids.push(`Customer:${row.sold_to_party}`)
    if (row.product) ids.push(`Product:${row.product}`)
    if (row.plant) ids.push(`Plant:${row.plant}`)
  }
  return [...new Set(ids)]
}

// ─── Format results ───────────────────────────────────────────────────────────

function formatResults(results: unknown[]): string {
  if (!results || results.length === 0) return 'No results found.'
  if (results.length === 1) {
    const row = results[0] as Record<string, unknown>
    return Object.entries(row).map(([k, v]) => `**${k}**: ${v}`).join('\n')
  }
  const rows = results as Record<string, unknown>[]
  const cols = Object.keys(rows[0])
  const lines = rows.slice(0, 20).map(r => cols.map(c => String(r[c] ?? '')).join(' | '))
  return `${cols.join(' | ')}\n${lines.join('\n')}${results.length > 20 ? `\n... and ${results.length - 20} more rows` : ''}`
}

// ─── Main query function ──────────────────────────────────────────────────────

export async function queryLLM(
  userMessage: string,
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>
): Promise<LLMResponse> {
  if (!GROQ_API_KEY) {
    return {
      sql: null,
      explanation: null,
      answer_template: '',
      finalAnswer: 'Groq API key not configured. Add VITE_GROQ_API_KEY to your .env file.',
    }
  }

  try {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${GROQ_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        temperature: 0.1,
        max_tokens: 1024,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          ...conversationHistory.map(m => ({ role: m.role, content: m.content })),
          { role: 'user', content: userMessage },
        ],
      }),
    })

    if (!response.ok) {
      const err = await response.text()
      throw new Error(`Groq API error: ${err}`)
    }

    const groqData = await response.json()
    const rawText: string = groqData.choices?.[0]?.message?.content ?? ''

    // Parse JSON response - extract first valid JSON object
    let parsed: { sql: string | null; explanation: string | null; answer_template: string }
    try {
      // Strip markdown fences
      let cleaned = rawText.replace(/```json|```/g, '').trim()
      // Extract first JSON object if there's extra text
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/)
      if (jsonMatch) cleaned = jsonMatch[0]
      parsed = JSON.parse(cleaned)
    } catch {
      // If JSON parse fails entirely, return raw text
      return {
        sql: null,
        explanation: null,
        answer_template: rawText,
        finalAnswer: rawText,
      }
    }

    if (!parsed.sql) {
      return {
        sql: null,
        explanation: null,
        answer_template: parsed.answer_template,
        finalAnswer: parsed.answer_template,
      }
    }

    // Execute SQL
    const { data: queryResult, error: sqlError } = await executeSQL(parsed.sql)

    if (sqlError || !queryResult) {
      return {
        sql: parsed.sql,
        explanation: parsed.explanation,
        answer_template: parsed.answer_template,
        finalAnswer: `**Query generated:**\n\`\`\`sql\n${parsed.sql}\n\`\`\`\n\n⚠️ Could not execute automatically: ${sqlError}\n\nRun this in your Supabase SQL editor.`,
      }
    }

    const formattedResults = formatResults(queryResult)
    const finalAnswer = parsed.answer_template.replace('{result}', formattedResults)
      + (queryResult.length > 0 ? `\n\n*${queryResult.length} row(s) returned.*` : '')

    return {
      sql: parsed.sql,
      explanation: parsed.explanation,
      answer_template: parsed.answer_template,
      queryResult,
      finalAnswer,
      highlightIds: extractHighlightIds(queryResult as Record<string, unknown>[]),
    }
  } catch (err) {
    return {
      sql: null,
      explanation: null,
      answer_template: '',
      finalAnswer: `Error: ${err instanceof Error ? err.message : String(err)}`,
    }
  }
}
