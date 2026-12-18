import { Router, type IRouter } from "express";
import { requireAuth, type AuthRequest } from "../middlewares/requireAuth";
import { eq, and, gte, lte } from "drizzle-orm";
import { db, invoicesTable, invoiceItemsTable, profilesTable } from "@workspace/db";
import ExcelJS from "exceljs";

const router: IRouter = Router();

// Build rows: two rows per item (jewel @ 3%, making @ 5% if making > 0)
// `placeOfSupply` is the shop's own state — this used to hardcode "Delhi" on
// every row, which is wrong (and a filing-accuracy problem) for any shop
// outside Delhi. See the same fix in lib/pdf.ts's jurisdiction text.
function buildRows(invoices: any[], itemsByInvoice: Map<number, any[]>, placeOfSupply: string) {
  const rows: any[] = [];
  let srNo = 1;

  for (const invoice of invoices) {
    const items = itemsByInvoice.get(invoice.id) ?? [];

    for (const item of items) {
      // Already numbers — numeric(..., { mode: "number" }) in the schema.
      const amount = item.amount;           // jewel taxable value
      const making = item.makingChargeAmount; // making taxable value
      const gstJewel = item.gstJewel;      // 3% on amount
      const gstMaking = item.gstMaking;    // 5% on making
      const netWt = item.netWeight ?? null;
      const hsn = item.hsnCode ?? "";
      const customerGstin = invoice.customerGstin ?? "Unregistered";
      const customerName = invoice.customerName;
      const invoiceNo = invoice.invoiceNumber;
      const invoiceDate = invoice.invoiceDate;

      // Older invoices carry a separate 5% making row (gstMaking > 0).
      // Newer invoices fold making into the 3% value: one row on amount + making.
      const legacySplit = gstMaking > 0;
      const jewelTaxable = legacySplit ? amount : amount + making;

      // Row 1: Jewel value @ 3%
      const cgstJewel = parseFloat((gstJewel / 2).toFixed(2));
      const sgstJewel = cgstJewel;
      rows.push({
        srNo: srNo++,
        customerGstin,
        customerName,
        invoiceNo,
        invoiceDate,
        taxableValue: parseFloat(jewelTaxable.toFixed(2)),
        gstPercent: 0.03,
        igst: 0,
        cgst: cgstJewel,
        sgst: sgstJewel,
        cess: 0,
        totalInvoiceValue: parseFloat((jewelTaxable + cgstJewel + sgstJewel).toFixed(2)),
        placeOfSupply,
        rcm: "No",
        invoiceType: "Regular",
        hsn,
        qty: netWt,
        uqc: netWt ? "Gms." : "",
      });

      // Row 2 (older invoices only): Making charges @ 5%
      if (legacySplit && making > 0) {
        const cgstMaking = parseFloat((gstMaking / 2).toFixed(2));
        const sgstMaking = cgstMaking;
        rows.push({
          srNo: srNo++,
          customerGstin,
          customerName,
          invoiceNo,
          invoiceDate,
          taxableValue: parseFloat(making.toFixed(2)),
          gstPercent: 0.05,
          igst: 0,
          cgst: cgstMaking,
          sgst: sgstMaking,
          cess: 0,
          totalInvoiceValue: parseFloat((making + cgstMaking + sgstMaking).toFixed(2)),
          placeOfSupply,
          rcm: "No",
          invoiceType: "Regular",
          hsn,
          qty: netWt,
          uqc: netWt ? "Gms." : "",
        });
      }
    }
  }

  return rows;
}

// JSON preview
router.get("/gst-report/preview", requireAuth(), async (req: AuthRequest, res): Promise<void> => {
  try {
    const userId = req.userId!;
    const { from, to } = req.query as { from?: string; to?: string };
    if (!from || !to) { res.status(400).json({ error: "from and to date are required" }); return; }

    const invoices = await db.select().from(invoicesTable).where(
      and(eq(invoicesTable.userId, userId), gte(invoicesTable.invoiceDate, from), lte(invoicesTable.invoiceDate, to))
    );

    const itemsByInvoice = new Map<number, any[]>();
    for (const invoice of invoices) {
      const items = await db.select().from(invoiceItemsTable).where(eq(invoiceItemsTable.invoiceId, invoice.id));
      itemsByInvoice.set(invoice.id, items);
    }

    const [shopProfile] = await db.select().from(profilesTable).where(eq(profilesTable.userId, userId));
    const rows = buildRows(invoices, itemsByInvoice, shopProfile?.state ?? "");
    res.json({ rows, invoiceCount: invoices.length });
  } catch (err: any) {
    console.error("GST preview error:", err?.message);
    res.status(500).json({ error: "Failed to generate preview" });
  }
});

// Excel download
router.get("/gst-report", requireAuth(), async (req: AuthRequest, res): Promise<void> => {
  try {
    const userId = req.userId!;
    const { from, to } = req.query as { from?: string; to?: string };
    if (!from || !to) { res.status(400).json({ error: "from and to date are required" }); return; }

    const invoices = await db.select().from(invoicesTable).where(
      and(eq(invoicesTable.userId, userId), gte(invoicesTable.invoiceDate, from), lte(invoicesTable.invoiceDate, to))
    );

    const itemsByInvoice = new Map<number, any[]>();
    for (const invoice of invoices) {
      const items = await db.select().from(invoiceItemsTable).where(eq(invoiceItemsTable.invoiceId, invoice.id));
      itemsByInvoice.set(invoice.id, items);
    }

    // Fetch shop profile for header and place-of-supply
    const [shopProfile] = await db.select().from(profilesTable).where(eq(profilesTable.userId, userId));

    const allRows = buildRows(invoices, itemsByInvoice, shopProfile?.state ?? "");

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Output Report");

    // Shop header
    // Shop details from profile
    sheet.addRow([null, null, "GST No.", shopProfile?.gstNumber ?? ""]);
    sheet.addRow([null, null, "Trade Name", shopProfile?.shopName ?? ""]);
    sheet.addRow([]);

    // Column headers (row 5)
    const headerRow = sheet.addRow([
      null, "S.No.", "Customer GSTIN", "Customer Name", "Invoice No.", "Invoice Date",
      "Taxable Value", "GST %", "IGST", "CGST", "SGST", "CESS",
      "Total Invoice Value", "Place of Supply", "RCM Applicable", "Invoice Type", "HSN", "Qty.", "UQC",
    ]);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD3D3D3" } };
      cell.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    });

    // Data rows start at row 6
    const dataStart = 6;
    for (const row of allRows) {
      const dataRow = sheet.addRow([
        null, row.srNo, row.customerGstin, row.customerName, row.invoiceNo, row.invoiceDate,
        row.taxableValue, row.gstPercent, row.igst, row.cgst, row.sgst, row.cess,
        row.totalInvoiceValue, row.placeOfSupply, row.rcm, row.invoiceType,
        row.hsn, row.qty ?? null, row.uqc,
      ]);
      // Format GST % column (H = col 8) as percentage
      dataRow.getCell(8).numFmt = "0%";
      dataRow.eachCell({ includeEmpty: true }, (cell) => {
        cell.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
      });
    }

    // Totals row - use actual computed values
    const totalTaxable = allRows.reduce((s, r) => s + r.taxableValue, 0);
    const totalIgst = 0;
    const totalCgst = allRows.reduce((s, r) => s + r.cgst, 0);
    const totalSgst = allRows.reduce((s, r) => s + r.sgst, 0);
    const totalCess = 0;
    const totalInvoice = allRows.reduce((s, r) => s + r.totalInvoiceValue, 0);

    const totRow = sheet.addRow([
      null, "TOTAL", null, null, null, null,
      parseFloat(totalTaxable.toFixed(2)),
      null,
      parseFloat(totalIgst.toFixed(2)),
      parseFloat(totalCgst.toFixed(2)),
      parseFloat(totalSgst.toFixed(2)),
      parseFloat(totalCess.toFixed(2)),
      parseFloat(totalInvoice.toFixed(2)),
    ]);
    totRow.font = { bold: true };
    totRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = { top: { style: "thin" }, bottom: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } };
    });

    // Column widths
    sheet.columns = [
      { width: 3 }, { width: 6 }, { width: 22 }, { width: 22 },
      { width: 14 }, { width: 14 }, { width: 16 }, { width: 8 },
      { width: 10 }, { width: 10 }, { width: 10 }, { width: 8 },
      { width: 20 }, { width: 16 }, { width: 14 }, { width: 14 },
      { width: 10 }, { width: 8 }, { width: 8 },
    ];

    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="GST-Report-${from}-to-${to}.xlsx"`);
    res.send(buffer);
  } catch (err: any) {
    console.error("GST report error:", err?.message);
    res.status(500).json({ error: "Failed to generate GST report" });
  }
});

export default router;
