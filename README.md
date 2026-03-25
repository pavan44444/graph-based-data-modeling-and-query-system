# 🧠 Graph-Based Data Modeling & LLM Query System

## 📌 Overview

This project transforms fragmented business data (orders, deliveries, invoices, payments) into a **connected graph system** and enables users to query it using **natural language**.

Instead of manually writing SQL queries, users can simply ask questions like:

> “Show orders that are delivered but not invoiced”

The system dynamically interprets the query, fetches data from the database, and returns meaningful results along with graph visualization.

---

## ⚙️ Tech Stack

- **Frontend**: React + TypeScript + Vite  
- **Backend/DB**: Supabase (PostgreSQL)  
- **LLM**: Google Gemini API  
- **Graph Visualization**: React Flow / Cytoscape (or your library)  
- **AI Tooling**: Cursor, Claude  

---

## 🏗️ Architecture

1. **Data Layer**
   - Dataset loaded into Supabase tables:
     - Orders
     - Deliveries
     - Invoices
     - Payments
     - Customers
     - Products

2. **Graph Modeling**
   - Nodes → Entities (Order, Invoice, Customer, etc.)
   - Edges → Relationships:
     - Order → Delivery  
     - Delivery → Invoice  
     - Invoice → Payment  

3. **LLM Layer**
   - User query → Gemini API  
   - Converts natural language → SQL query  
   - Executes query on Supabase  
   - Returns structured response  

4. **Visualization Layer**
   - Displays graph
   - Highlights related nodes dynamically
   - Shows popup with query results  

---

## 💡 Features

### ✅ Graph Construction
- Converts relational dataset into a connected graph
- Maintains entity relationships

### ✅ Natural Language Querying
- Users can ask queries like:
  - “Trace order lifecycle”
  - “Find incomplete transactions”
  - “Top products by invoices”

### ✅ Graph Visualization
- Interactive graph UI
- Node highlighting based on query
- Relationship exploration

### ✅ Data-Backed Responses
- No hallucination
- All responses are grounded in Supabase data

### ✅ Guardrails
- Rejects unrelated queries
- Restricts responses to dataset domain

---

## 🧪 Example Queries

- Which products have the highest number of invoices?
- Show orders that are delivered but not billed
- Trace full flow of an invoice
- Find missing or broken transactions
- Show payments linked to a specific invoice

---

## 🧠 LLM Prompting Strategy

The system uses structured prompting:

- Converts user input → SQL query
- Ensures:
  - Only valid tables are used
  - No irrelevant queries allowed
- Adds guardrails like:

> “Only answer questions related to the dataset. Reject others.”

---

## 📊 Database Design

- Normalized relational schema in Supabase
- Relationships mapped for graph traversal
- Optimized for query generation

---

## 🚧 Challenges & Solutions

### ❌ Challenge: Understanding dataset relationships  
✔️ Solved by mapping entities into graph structure  

### ❌ Challenge: NL → SQL accuracy  
✔️ Used prompt constraints and schema awareness  

### ❌ Challenge: Graph highlighting  
✔️ Linked query results with node IDs dynamically  

---

## 🤖 AI Coding Workflow (IMPORTANT)

This project was built using AI tools:

- Cursor (primary development)
- Claude (logic + debugging)
- LLM-assisted query generation

### Included:
- Prompt iterations
- Debugging steps
- Query refinement process

---

## 🚀 How to Run

```bash
npm install
npm run dev
