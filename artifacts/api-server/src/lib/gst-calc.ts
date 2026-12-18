// Server-authoritative GST math for invoice line items.
//
// The client (artifacts/jewellers/src/pages/invoices/new.tsx) computes the same
// numbers live for the UI, but the server must never trust client-sent totals —
// this is a GST-compliance product; a stale frontend build or a tampered request
// must not be able to produce a filed tax report with the wrong tax on it.
//
// Fixed rates per Indian jewellery GST rules (see replit.md):
//   Sale of jewellery: making charges are part of the value of the goods, so a
//   single 3% applies on (metal + gemstone + making). There is no separate 5%
//   making rate on a sale (5% is for job work, which this app does not bill).
const GST_JEWEL_RATE = 0.03;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface RawItemInput {
  netWeight?: number;
  sellingPricePerGram?: number;
  gemstonePrice?: number;
  amount: number;
  makingChargePercent: number;
}

export interface RecomputedItem {
  amount: number;
  makingChargeAmount: number;
  gstJewel: number;
  gstMaking: number;
  itemTotal: number;
}

// Recomputes an item's taxable value and GST from server-trusted inputs.
//
// `amount` (jewel value) is only recomputed when both netWeight and
// sellingPricePerGram are present — that's the auto-calculated path. When an
// item is priced manually (e.g. an exchange piece or a flat-rate repair with
// no weight/rate), the client-entered amount is the source of truth for the
// price itself, same as it is in the UI; what's never trusted from the client
// is the *tax* derived from that price.
export function recomputeItem(item: RawItemInput): RecomputedItem {
  const netWeight = item.netWeight ?? 0;
  const sellingPricePerGram = item.sellingPricePerGram ?? 0;
  const gemstonePrice = item.gemstonePrice ?? 0;
  const makingChargePercent = item.makingChargePercent ?? 0;

  const amount =
    netWeight > 0 && sellingPricePerGram > 0
      ? round2(round2(netWeight * sellingPricePerGram) + gemstonePrice)
      : round2(item.amount);

  const makingChargeAmount = round2((amount * makingChargePercent) / 100);
  const gstJewel = round2((amount + makingChargeAmount) * GST_JEWEL_RATE);
  const gstMaking = 0;
  const itemTotal = round2(amount + makingChargeAmount);

  return { amount, makingChargeAmount, gstJewel, gstMaking, itemTotal };
}
