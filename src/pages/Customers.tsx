import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../data'
import { fmtDate, fmtEur, norm } from '../lib/format'
import { Empty, PageHeader, SearchInput } from '../components/ui'

export default function Customers() {
  const { orders } = useData()
  const [q, setQ] = useState('')
  const rows = useMemo(() => {
    const m = new Map<string, { name: string; orders: number; pieces: number; total: number; profit: number; unpaid: number; last: Date }>()
    for (const o of orders) {
      if (o.status === 'annullato') continue
      const r = m.get(o.customer) ?? { name: o.customer, orders: 0, pieces: 0, total: 0, profit: 0, unpaid: 0, last: o.date.toDate() }
      r.orders++
      r.pieces += o.items.reduce((a, i) => a + i.qty, 0)
      r.total += o.total
      r.profit += o.total - o.cost
      if (!o.paid) r.unpaid += o.total
      if (o.date.toDate() > r.last) r.last = o.date.toDate()
      m.set(o.customer, r)
    }
    return [...m.values()].filter((r) => !q || norm(r.name).includes(norm(q))).sort((a, b) => b.total - a.total)
  }, [orders, q])

  return (
    <>
      <PageHeader title="Clienti" subtitle={`${rows.length} clienti, ricavati dagli ordini`} />
      <div className="mb-4 w-full sm:w-72"><SearchInput value={q} onChange={setQ} placeholder="Cerca cliente…" /></div>
      {rows.length === 0 ? <Empty>Nessun cliente.</Empty> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="border-b border-stone-200 text-left text-xs text-stone-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">Cliente</th>
                <th className="px-4 py-2.5 text-right font-medium">Ordini</th>
                <th className="px-4 py-2.5 text-right font-medium">Pezzi</th>
                <th className="px-4 py-2.5 text-right font-medium">Speso</th>
                <th className="px-4 py-2.5 text-right font-medium">Guadagno</th>
                <th className="px-4 py-2.5 text-right font-medium">Da incassare</th>
                <th className="px-4 py-2.5 text-right font-medium">Ultimo ordine</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((r) => (
                <tr key={r.name} className="hover:bg-stone-50">
                  <td className="px-4 py-2.5 font-medium"><Link className="hover:underline" to={`/ordini?f=tutti&q=${encodeURIComponent(r.name)}`}>{r.name}</Link></td>
                  <td className="px-4 py-2.5 text-right tabular">{r.orders}</td>
                  <td className="px-4 py-2.5 text-right tabular">{r.pieces}</td>
                  <td className="px-4 py-2.5 text-right tabular">{fmtEur(r.total)}</td>
                  <td className="px-4 py-2.5 text-right tabular text-emerald-700">{fmtEur(r.profit)}</td>
                  <td className={`px-4 py-2.5 text-right tabular ${r.unpaid ? 'font-medium text-amber-700' : 'text-stone-400'}`}>{r.unpaid ? fmtEur(r.unpaid) : '—'}</td>
                  <td className="px-4 py-2.5 text-right text-stone-600">{fmtDate(r.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
