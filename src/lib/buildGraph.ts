import { supabase } from './supabase'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface GraphNode {
  id: string
  label: string       // node type e.g. "SalesOrder"
  name: string        // short display name
  color: string
  properties: Record<string, unknown>
  val: number         // size weight for force graph
}

export interface GraphEdge {
  source: string
  target: string
  type: string        // semantic label e.g. "HAS_ITEM"
  color: string
}

export interface GraphData {
  nodes: GraphNode[]
  links: GraphEdge[]
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Strip leading zeros: "000010" → "10", "0" → "0" */
function norm(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return ''
  const s = String(val).trim()
  return s.replace(/^0+/, '') || '0'
}

const NODE_COLORS: Record<string, string> = {
  Customer:         '#4f7cff',
  SalesOrder:       '#3ddc97',
  SalesOrderItem:   '#2ab87a',
  ScheduleLine:     '#1a9e65',
  Delivery:         '#ff9f43',
  DeliveryItem:     '#e08835',
  Invoice:          '#ff6b6b',
  InvoiceItem:      '#e05555',
  InvoiceCancellation: '#ff3333',
  JournalEntryItem: '#c084fc',
  PaymentItem:      '#fb7185',
  Product:          '#ffd93d',
  Plant:            '#67e8f9',
  CustomerAddress:  '#6b7280',
  CustomerCompany:  '#5a6278',
  CustomerSalesArea:'#4a5268',
  ProductPlant:     '#4ecdc4',
  ProductStorage:   '#3db8b0',
  ProductDescription: '#a3e635',
}

const NODE_SIZES: Record<string, number> = {
  Customer: 6,
  SalesOrder: 5,
  Invoice: 5,
  Delivery: 5,
  Product: 4,
  Plant: 4,
  SalesOrderItem: 2,
  DeliveryItem: 2,
  InvoiceItem: 2,
  JournalEntryItem: 2,
  PaymentItem: 2,
  ScheduleLine: 1,
}

const EDGE_COLORS: Record<string, string> = {
  PLACED_ORDER:             '#3ddc97',
  HAS_ITEM:                 '#2d3252',
  FOR_PRODUCT:              '#ffd93d',
  FULFILLED_FROM_PLANT:     '#67e8f9',
  HAS_SCHEDULE:             '#1a9e65',
  REFERENCES_ORDER_ITEM:    '#ff9f43',
  DELIVERED_FROM_PLANT:     '#67e8f9',
  BILLED_TO:                '#ff6b6b',
  BILLS_PRODUCT:            '#ffd93d',
  REFERENCES_DELIVERY_ITEM: '#ff9f43',
  POSTED_TO:                '#c084fc',
  FOR_CUSTOMER:             '#4f7cff',
  PAID_BY:                  '#fb7185',
  CLEARS:                   '#c084fc',
  CANCELS:                  '#ff3333',
  HAS_ADDRESS:              '#3d4259',
  HAS_COMPANY_ASSIGNMENT:   '#3d4259',
  HAS_SALES_AREA:           '#3d4259',
  HAS_DESCRIPTION:          '#3d4259',
  AVAILABLE_IN_PLANT:       '#4ecdc4',
  AVAILABLE_IN_STORAGE:     '#3db8b0',
}

function makeNode(
  id: string,
  label: string,
  name: string,
  properties: Record<string, unknown>
): GraphNode {
  return {
    id,
    label,
    name,
    color: NODE_COLORS[label] ?? '#888',
    properties,
    val: NODE_SIZES[label] ?? 2,
  }
}

function makeEdge(source: string, target: string, type: string): GraphEdge {
  return { source, target, type, color: EDGE_COLORS[type] ?? '#2d3252' }
}

// ─── Paginated fetch ──────────────────────────────────────────────────────────

async function fetchAll<T>(table: string, columns = '*', limit = 1000): Promise<T[]> {
  const results: T[] = []
  let from = 0
  while (true) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .range(from, from + limit - 1)
    if (error) {
      console.error(`Error fetching ${table}:`, error.message)
      break
    }
    if (!data || data.length === 0) break
    results.push(...(data as T[]))
    if (data.length < limit) break
    from += limit
  }
  return results
}

// ─── Main ETL ─────────────────────────────────────────────────────────────────

export async function buildGraph(): Promise<GraphData> {
  const nodeMap = new Map<string, GraphNode>()
  const edgeSet = new Set<string>()
  const links: GraphEdge[] = []

  function addNode(node: GraphNode) {
    if (!nodeMap.has(node.id)) nodeMap.set(node.id, node)
  }

  function addEdge(source: string, target: string, type: string) {
    if (!source || !target || source === target) return
    const key = `${type}:${source}->${target}`
    if (!edgeSet.has(key)) {
      edgeSet.add(key)
      links.push(makeEdge(source, target, type))
    }
  }

  // ── 1. Business Partners (Customers) ────────────────────────────────────────
  const bps = await fetchAll<Record<string, string>>('business_partners',
    'business_partner,customer,business_partner_full_name,business_partner_category,business_partner_is_blocked,is_marked_for_archiving')

  for (const bp of bps) {
    const id = `Customer:${bp.business_partner}`
    addNode(makeNode(id, 'Customer', bp.business_partner_full_name || bp.business_partner, bp))
  }

  // ── 2. Business Partner Addresses ───────────────────────────────────────────
  const bpAddrs = await fetchAll<Record<string, string>>('business_partner_addresses',
    'business_partner,address_id,validity_start_date,city_name,region,country,postal_code,street_name')

  for (const a of bpAddrs) {
    const id = `CustomerAddress:${a.business_partner}|${a.address_id}|${a.validity_start_date}`
    const custId = `Customer:${a.business_partner}`
    addNode(makeNode(id, 'CustomerAddress', `${a.city_name || ''}, ${a.country || ''}`, a))
    addEdge(custId, id, 'HAS_ADDRESS')
  }

  // ── 3. Products ──────────────────────────────────────────────────────────────
  const products = await fetchAll<Record<string, string>>('products',
    'product,product_type,product_group,base_unit,net_weight,gross_weight,division,industry_sector')

  for (const p of products) {
    const id = `Product:${p.product}`
    addNode(makeNode(id, 'Product', p.product, p))
  }

  // ── 4. Product Descriptions ──────────────────────────────────────────────────
  const prodDescs = await fetchAll<Record<string, string>>('product_descriptions',
    'product,language,product_description')

  for (const pd of prodDescs) {
    if (pd.language !== 'EN') continue // only English descriptions
    const prodId = `Product:${pd.product}`
    // Enrich product node name with description
    const existing = nodeMap.get(prodId)
    if (existing && pd.product_description) {
      existing.name = pd.product_description
    }
  }

  // ── 5. Plants ────────────────────────────────────────────────────────────────
  const plants = await fetchAll<Record<string, string>>('plants',
    'plant,plant_name,sales_organization,distribution_channel,division')

  for (const pl of plants) {
    const id = `Plant:${pl.plant}`
    addNode(makeNode(id, 'Plant', pl.plant_name || pl.plant, pl))
  }

  // ── 6. Product Plants ────────────────────────────────────────────────────────
  const productPlants = await fetchAll<Record<string, string>>('product_plants',
    'product,plant,availability_check_type,mrp_type,profit_center')

  for (const pp of productPlants) {
    const id = `ProductPlant:${pp.product}|${pp.plant}`
    const prodId = `Product:${pp.product}`
    const plantId = `Plant:${pp.plant}`
    addNode(makeNode(id, 'ProductPlant', `${pp.product}@${pp.plant}`, pp))
    addEdge(prodId, id, 'AVAILABLE_IN_PLANT')
    addEdge(id, plantId, 'AT_PLANT')
  }

  // ── 7. Sales Order Headers ───────────────────────────────────────────────────
  const soHeaders = await fetchAll<Record<string, string>>('sales_order_headers',
    'sales_order,sold_to_party,sales_order_type,sales_organization,distribution_channel,transaction_currency,total_net_amount,creation_date')

  for (const so of soHeaders) {
    const id = `SalesOrder:${so.sales_order}`
    const custId = `Customer:${so.sold_to_party}`
    addNode(makeNode(id, 'SalesOrder', `SO-${so.sales_order}`, so))
    addEdge(custId, id, 'PLACED_ORDER')
  }

  // ── 8. Sales Order Items ─────────────────────────────────────────────────────
  const soItems = await fetchAll<Record<string, string>>('sales_order_items',
    'sales_order,sales_order_item,material,production_plant,sales_order_item_category,requested_quantity,requested_quantity_unit,net_amount,transaction_currency')

  for (const item of soItems) {
    const normItem = norm(item.sales_order_item)
    const id = `SalesOrderItem:${item.sales_order}|${normItem}`
    const soId = `SalesOrder:${item.sales_order}`
    const prodId = `Product:${item.material}`
    const plantId = `Plant:${item.production_plant}`
    addNode(makeNode(id, 'SalesOrderItem', `${item.sales_order}/${normItem}`, item))
    addEdge(soId, id, 'HAS_ITEM')
    if (item.material) addEdge(id, prodId, 'FOR_PRODUCT')
    if (item.production_plant) addEdge(id, plantId, 'FULFILLED_FROM_PLANT')
  }

  // ── 9. Outbound Delivery Headers ─────────────────────────────────────────────
  const delHeaders = await fetchAll<Record<string, string>>('outbound_delivery_headers',
    'delivery_document,shipping_point,creation_date,overall_goods_movement_status,overall_picking_status')

  for (const del of delHeaders) {
    const id = `Delivery:${del.delivery_document}`
    addNode(makeNode(id, 'Delivery', `DEL-${del.delivery_document}`, del))
  }

  // ── 10. Outbound Delivery Items ──────────────────────────────────────────────
  const delItems = await fetchAll<Record<string, string>>('outbound_delivery_items',
    'delivery_document,delivery_document_item,plant,storage_location,reference_sd_document,reference_sd_document_item,actual_delivery_quantity,delivery_quantity_unit,batch')

  for (const item of delItems) {
    const normItem = norm(item.delivery_document_item)
    const id = `DeliveryItem:${item.delivery_document}|${normItem}`
    const delId = `Delivery:${item.delivery_document}`
    const plantId = `Plant:${item.plant}`
    const soItemId = `SalesOrderItem:${item.reference_sd_document}|${norm(item.reference_sd_document_item)}`

    addNode(makeNode(id, 'DeliveryItem', `${item.delivery_document}/${normItem}`, item))
    addEdge(delId, id, 'HAS_ITEM')
    if (item.plant) addEdge(id, plantId, 'DELIVERED_FROM_PLANT')
    if (item.reference_sd_document && item.reference_sd_document_item) {
      addEdge(id, soItemId, 'REFERENCES_ORDER_ITEM')
    }
  }

  // ── 11. Billing Document Headers ─────────────────────────────────────────────
  const billHeaders = await fetchAll<Record<string, string>>('billing_document_headers',
    'billing_document,sold_to_party,company_code,fiscal_year,billing_document_date,billing_document_type,transaction_currency,total_net_amount,accounting_document,billing_document_is_cancelled,cancelled_billing_document')

  for (const bill of billHeaders) {
    const label = bill.billing_document_is_cancelled === 'true' || bill.billing_document_is_cancelled === true as unknown
      ? 'InvoiceCancellation' : 'Invoice'
    const id = `Invoice:${bill.billing_document}`
    const custId = `Customer:${bill.sold_to_party}`
    addNode(makeNode(id, label, `INV-${bill.billing_document}`, bill))
    if (bill.sold_to_party) addEdge(id, custId, 'BILLED_TO')
    // Cancellation link
    if (label === 'InvoiceCancellation' && bill.cancelled_billing_document) {
      addEdge(id, `Invoice:${bill.cancelled_billing_document}`, 'CANCELS')
    }
  }

  // ── 12. Billing Document Items ───────────────────────────────────────────────
  const billItems = await fetchAll<Record<string, string>>('billing_document_items',
    'billing_document,billing_document_item,material,billing_quantity,billing_quantity_unit,net_amount,transaction_currency,reference_sd_document,reference_sd_document_item')

  for (const item of billItems) {
    const normItem = norm(item.billing_document_item)
    const id = `InvoiceItem:${item.billing_document}|${normItem}`
    const invId = `Invoice:${item.billing_document}`
    const prodId = `Product:${item.material}`
    const delItemId = `DeliveryItem:${item.reference_sd_document}|${norm(item.reference_sd_document_item)}`

    addNode(makeNode(id, 'InvoiceItem', `${item.billing_document}/${normItem}`, item))
    addEdge(invId, id, 'HAS_ITEM')
    if (item.material) addEdge(id, prodId, 'BILLS_PRODUCT')
    if (item.reference_sd_document && item.reference_sd_document_item) {
      addEdge(id, delItemId, 'REFERENCES_DELIVERY_ITEM')
    }
  }

  // ── 13. Journal Entry Items ───────────────────────────────────────────────────
  const journals = await fetchAll<Record<string, string>>('journal_entry_items_accounts_receivable',
    'company_code,fiscal_year,accounting_document,accounting_document_item,customer,gl_account,financial_account_type,transaction_currency,amount_in_transaction_currency,posting_date,reference_document,clearing_date,clearing_accounting_document')

  for (const j of journals) {
    const id = `JournalEntryItem:${j.company_code}|${j.fiscal_year}|${j.accounting_document}|${norm(j.accounting_document_item)}`
    const custId = `Customer:${j.customer}`
    const invId = `Invoice:${j.reference_document}`

    addNode(makeNode(id, 'JournalEntryItem',
      `JE-${j.accounting_document}/${norm(j.accounting_document_item)}`, j))
    if (j.customer) addEdge(id, custId, 'FOR_CUSTOMER')
    if (j.reference_document) addEdge(invId, id, 'POSTED_TO')
  }

  // ── 14. Payments ─────────────────────────────────────────────────────────────
  const payments = await fetchAll<Record<string, string>>('payments_accounts_receivable',
    'company_code,fiscal_year,accounting_document,accounting_document_item,customer,transaction_currency,amount_in_transaction_currency,posting_date,clearing_date,clearing_accounting_document,gl_account')

  for (const pay of payments) {
    const id = `PaymentItem:${pay.company_code}|${pay.fiscal_year}|${pay.accounting_document}|${norm(pay.accounting_document_item)}`
    const custId = `Customer:${pay.customer}`
    const jeId = pay.clearing_accounting_document
      ? `JournalEntryItem:${pay.company_code}|${pay.fiscal_year}|${pay.clearing_accounting_document}|1`
      : null

    addNode(makeNode(id, 'PaymentItem',
      `PAY-${pay.accounting_document}/${norm(pay.accounting_document_item)}`, pay))
    if (pay.customer) addEdge(id, custId, 'PAID_BY')
    if (jeId) addEdge(id, jeId, 'CLEARS')
  }

  return {
    nodes: Array.from(nodeMap.values()),
    links,
  }
}
