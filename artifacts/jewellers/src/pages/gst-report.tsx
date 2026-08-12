import { useState } from "react";
import Layout from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getToken } from "@/lib/auth";

type Row = {
  srNo: number;
  customerGstin: string;
  customerName: string;
  invoiceNo: string;
  invoiceDate: string;
  taxableValue: number;
  gstPercent: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  totalInvoiceValue: number;
  placeOfSupply: string;
  rcm: string;
  invoiceType: string;
  hsn: string;
  qty: number | null;
  uqc: string;
};

function getMonthRange(offset: number) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const from = new Date(d.getFullYear(), d.getMonth(), 1);
  const to = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return {
    from: from.toISOString().split("T")[0],
    to: to.toISOString().split("T")[0],
  };
}

function fmt(n: number) {
  return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function GstReport() {
  const [from, setFrom] = useState(getMonthRange(0).from);
  const [to, setTo] = useState(getMonthRange(0).to);
  const [rows, setRows] = useState<Row[]>([]);
  const [invoiceCount, setInvoiceCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [fetched, setFetched] = useState(false);

  const setPreset = (offset: number) => {
    const range = getMonthRange(offset);
    setFrom(range.from);
    setTo(range.to);
  };

  const fetchPreview = async () => {
    setLoading(true);
    setError("");
    setFetched(false);
    try {
      const token = getToken();
      const res = await fetch(`/api/gst-report/preview?from=${from}&to=${to}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error ?? "Failed to load"); return; }
      setRows(data.rows);
      setInvoiceCount(data.invoiceCount);
      setFetched(true);
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  };

  const downloadExcel = async () => {
    setDownloading(true);
    try {
      const token = getToken();
      const res = await fetch(`/api/gst-report?from=${from}&to=${to}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) { setError("Failed to download"); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `GST-Report-${from}-to-${to}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Download failed");
    } finally {
      setDownloading(false);
    }
  };

  const totals = rows.reduce(
    (acc, r) => ({ taxable: acc.taxable + r.taxableValue, cgst: acc.cgst + r.cgst, sgst: acc.sgst + r.sgst, total: acc.total + r.totalInvoiceValue }),
    { taxable: 0, cgst: 0, sgst: 0, total: 0 }
  );

  return (
    <Layout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">GST Report</h1>
          <p className="text-muted-foreground text-sm mt-1">Generate monthly GST data for your CA</p>
        </div>

        <Card className="p-5">
          <div className="space-y-4">
            <div className="flex gap-2 flex-wrap">
              <Button variant="outline" size="sm" onClick={() => setPreset(0)}>This Month</Button>
              <Button variant="outline" size="sm" onClick={() => setPreset(-1)}>Last Month</Button>
              <Button variant="outline" size="sm" onClick={() => setPreset(-2)}>2 Months Ago</Button>
            </div>
            <div className="flex gap-4 flex-wrap items-end">
              <div className="space-y-1">
                <label className="text-sm font-medium">From</label>
                <input type="date" value={from} onChange={e => setFrom(e.target.value)} className="border rounded px-3 py-1.5 text-sm" />
              </div>
              <div className="space-y-1">
                <label className="text-sm font-medium">To</label>
                <input type="date" value={to} onChange={e => setTo(e.target.value)} className="border rounded px-3 py-1.5 text-sm" />
              </div>
              <Button onClick={fetchPreview} disabled={loading}>
                {loading ? "Loading..." : "Generate Preview"}
              </Button>
            </div>
          </div>
        </Card>

        {error && <p className="text-destructive text-sm">{error}</p>}

        {fetched && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                {invoiceCount} invoice(s) · {rows.length} line item(s) · {from} to {to}
              </p>
              <Button onClick={downloadExcel} disabled={downloading || rows.length === 0}>
                {downloading ? "Downloading..." : "⬇ Download Excel"}
              </Button>
            </div>

            {rows.length === 0 ? (
              <Card className="p-8 text-center text-muted-foreground">No invoices found for this date range</Card>
            ) : (
              <div className="overflow-x-auto rounded border">
                <table className="text-xs w-full">
                  <thead className="bg-muted font-semibold">
                    <tr>
                      {["S.No.", "Customer GSTIN", "Customer Name", "Invoice No.", "Date",
                        "Taxable Value", "GST%", "IGST", "CGST", "SGST", "CESS",
                        "Total Value", "Place of Supply", "RCM", "Type", "HSN", "Qty", "UQC"].map(h => (
                        <th key={h} className="px-2 py-2 text-left whitespace-nowrap border-b">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i} className={i % 2 === 1 ? "bg-muted/30" : ""}>
                        <td className="px-2 py-1.5 border-b">{r.srNo}</td>
                        <td className="px-2 py-1.5 border-b font-mono">{r.customerGstin}</td>
                        <td className="px-2 py-1.5 border-b">{r.customerName}</td>
                        <td className="px-2 py-1.5 border-b font-mono">{r.invoiceNo}</td>
                        <td className="px-2 py-1.5 border-b">{r.invoiceDate}</td>
                        <td className="px-2 py-1.5 border-b text-right">{fmt(r.taxableValue)}</td>
                        <td className="px-2 py-1.5 border-b text-center">{(r.gstPercent * 100).toFixed(0)}%</td>
                        <td className="px-2 py-1.5 border-b text-right">{fmt(r.igst)}</td>
                        <td className="px-2 py-1.5 border-b text-right">{fmt(r.cgst)}</td>
                        <td className="px-2 py-1.5 border-b text-right">{fmt(r.sgst)}</td>
                        <td className="px-2 py-1.5 border-b text-right">{fmt(r.cess)}</td>
                        <td className="px-2 py-1.5 border-b text-right font-medium">{fmt(r.totalInvoiceValue)}</td>
                        <td className="px-2 py-1.5 border-b">{r.placeOfSupply}</td>
                        <td className="px-2 py-1.5 border-b">{r.rcm}</td>
                        <td className="px-2 py-1.5 border-b">{r.invoiceType}</td>
                        <td className="px-2 py-1.5 border-b font-mono">{r.hsn}</td>
                        <td className="px-2 py-1.5 border-b text-right">{r.qty ?? "—"}</td>
                        <td className="px-2 py-1.5 border-b">{r.uqc}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-muted font-bold">
                    <tr>
                      <td colSpan={5} className="px-2 py-2 border-t">TOTAL</td>
                      <td className="px-2 py-2 border-t text-right">{fmt(totals.taxable)}</td>
                      <td colSpan={2} className="border-t" />
                      <td className="px-2 py-2 border-t text-right">{fmt(totals.cgst)}</td>
                      <td className="px-2 py-2 border-t text-right">{fmt(totals.sgst)}</td>
                      <td className="border-t" />
                      <td className="px-2 py-2 border-t text-right">{fmt(totals.total)}</td>
                      <td colSpan={6} className="border-t" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
}
