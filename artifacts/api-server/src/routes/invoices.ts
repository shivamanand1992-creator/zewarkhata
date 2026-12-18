import { Router, type IRouter } from "express";
import { requireAuth, type AuthRequest } from '../middlewares/requireAuth';
import { eq, and, desc } from "drizzle-orm";
import { db, invoicesTable, invoiceItemsTable, profilesTable } from "@workspace/db";
import {
  CreateInvoiceBody,
  GetInvoiceParams,
  DeleteInvoiceParams,
  DownloadInvoicePdfParams,
  GetInvoiceResponse,
  ListInvoicesResponse,
} from "@workspace/api-zod";
import { generateInvoicePdf } from "../lib/pdf";
import { recomputeItem } from "../lib/gst-calc";

const router: IRouter = Router();

router.get("/invoices", requireAuth(), async (req: AuthRequest, res): Promise<void> => {
  const userId = req.userId!;
  const invoices = await db
    .select()
    .from(invoicesTable)
    .where(eq(invoicesTable.userId, userId))
    .orderBy(desc(invoicesTable.createdAt));

  res.json(ListInvoicesResponse.parse(invoices));
});

router.post("/invoices", requireAuth(), async (req: AuthRequest, res): Promise<void> => {
  const userId = req.userId!;
  const parsed = CreateInvoiceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { customerName, customerAddress, customerGstin, invoiceDate, items } = parsed.data;

  // Recompute taxable amounts and GST server-side — never trust these from the
  // client. See lib/gst-calc.ts for why.
  const recomputedItems = items.map((item) => ({
    ...item,
    ...recomputeItem(item),
  }));

  // GST Rule 46: recipient address is mandatory on invoices of Rs 50,000 or more
  const taxableTotal = recomputedItems.reduce((s, i) => s + i.amount + i.makingChargeAmount, 0);
  if (taxableTotal >= 50000 && !customerAddress?.trim()) {
    res.status(400).json({ error: "Customer address is required for invoices of Rs 50,000 or more" });
    return;
  }

  // Next number = highest existing number + 1 (not the row count), so a deleted
  // invoice's number is never handed out again.
  const existing = await db
    .select({ invoiceNumber: invoicesTable.invoiceNumber })
    .from(invoicesTable)
    .where(eq(invoicesTable.userId, userId));
  let maxNum = 0;
  for (const row of existing) {
    const m = row.invoiceNumber.match(/(\d+)\s*$/);
    if (m) maxNum = Math.max(maxNum, parseInt(m[1], 10));
  }

  let subtotalAmount = 0;   // metal costs only
  let gemstoneTotal = 0;    // all gemstone costs
  let makingChargesTotal = 0;
  let gstJewelTotal = 0;
  let gstMakingTotal = 0;

  for (const item of recomputedItems) {
    subtotalAmount += item.amount; // amount = metal cost + gemstone
    makingChargesTotal += item.makingChargeAmount;
    gstJewelTotal += item.gstJewel;
    gstMakingTotal += item.gstMaking;
  }

  // Grand total = (amount + making) + GST
  const totalAmount = subtotalAmount + makingChargesTotal + gstJewelTotal + gstMakingTotal;

  // The unique index on (user_id, invoice_number) guards against two requests
  // picking the same number at once: on a clash, take the next number and retry.
  let invoice: typeof invoicesTable.$inferSelect | undefined;
  for (let attempt = 0; attempt < 5 && !invoice; attempt++) {
    const invoiceNumber = `INV-${(maxNum + 1 + attempt).toString().padStart(3, "0")}`;
    try {
      [invoice] = await db
        .insert(invoicesTable)
        .values({
          userId,
          invoiceNumber,
          customerName,
          customerAddress: customerAddress ?? null,
          customerGstin: customerGstin ?? null,
          invoiceDate,
          subtotalAmount,
          makingChargesTotal,
          gstJewelTotal,
          gstMakingTotal,
          totalAmount,
        })
        .returning();
    } catch (err: any) {
      const code = err?.code ?? err?.cause?.code;
      if (code !== "23505") throw err;
    }
  }
  if (!invoice) {
    res.status(409).json({ error: "Could not allocate an invoice number, please try again" });
    return;
  }

  const insertedItems = await db
    .insert(invoiceItemsTable)
    .values(
      recomputedItems.map((item) => ({
        invoiceId: invoice.id,
        itemType: item.itemType ?? null,
        description: item.description,
        grossWeight: item.grossWeight ?? null,
        netWeight: item.netWeight ?? null,
        sellingPricePerGram: item.sellingPricePerGram ?? null,
        gemstonePrice: item.gemstonePrice ?? null,
        amount: item.amount,
        makingChargePercent: item.makingChargePercent,
        makingChargeAmount: item.makingChargeAmount,
        gstJewel: item.gstJewel,
        gstMaking: item.gstMaking,
        itemTotal: item.itemTotal,
        hsnCode: item.hsnCode ?? null,
      })),
    )
    .returning();

  res.status(201).json(
    GetInvoiceResponse.parse({ ...invoice, items: insertedItems }),
  );
});

router.get("/invoices/:id", requireAuth(), async (req: AuthRequest, res): Promise<void> => {
  const userId = req.userId!;
  const params = GetInvoiceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [invoice] = await db
    .select()
    .from(invoicesTable)
    .where(and(eq(invoicesTable.id, params.data.id), eq(invoicesTable.userId, userId)));

  if (!invoice) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  const items = await db
    .select()
    .from(invoiceItemsTable)
    .where(eq(invoiceItemsTable.invoiceId, invoice.id));

  res.json(GetInvoiceResponse.parse({ ...invoice, items }));
});

router.delete("/invoices/:id", requireAuth(), async (req: AuthRequest, res): Promise<void> => {
  const userId = req.userId!;
  const params = DeleteInvoiceParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [deleted] = await db
    .delete(invoicesTable)
    .where(and(eq(invoicesTable.id, params.data.id), eq(invoicesTable.userId, userId)))
    .returning();

  if (!deleted) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  res.sendStatus(204);
});

router.get("/invoices/:id/pdf", requireAuth(), async (req: AuthRequest, res): Promise<void> => {
  const userId = req.userId!;
  const params = DownloadInvoicePdfParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [invoice] = await db
    .select()
    .from(invoicesTable)
    .where(and(eq(invoicesTable.id, params.data.id), eq(invoicesTable.userId, userId)));

  if (!invoice) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  const items = await db
    .select()
    .from(invoiceItemsTable)
    .where(eq(invoiceItemsTable.invoiceId, invoice.id));

  const [profile] = await db
    .select()
    .from(profilesTable)
    .where(eq(profilesTable.userId, userId));

  // Shop-neutral placeholder for accounts that haven't completed their
  // profile yet — must never default to a real shop's details (this used to
  // hardcode S.S. Jewellers, which is wrong for every other tenant).
  const shopDetails = profile ?? {
    shopName: "Your Shop (complete your profile)",
    shopAddress: "",
    gstNumber: "",
    upiId: "",
    state: "",
    phone: null,
    email: null,
    logoUrl: null,
  };

  const pdfBuffer = await generateInvoicePdf({
    ...invoice,
    items,
    shop: shopDetails,
  });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="invoice-${invoice.invoiceNumber}.pdf"`,
  );
  res.send(pdfBuffer);
});

export default router;
