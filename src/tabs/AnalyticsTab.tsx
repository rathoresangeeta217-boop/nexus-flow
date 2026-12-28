import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import { 
  BarChart3, 
  TrendingUp, 
  Users, 
  DollarSign, 
  Download, 
  Calendar, 
  FileText, 
  Filter, 
  Wallet, 
  Landmark, 
  CreditCard, 
  ArrowDownToLine,
  CheckCircle2,
  Building2,
  Table as TableIcon,
  TrendingDown,
  Layers,
  Package,
  Receipt,
  CalendarRange,
  ArrowUpRight,
  ArrowDownRight,
  Percent,
  Sparkles,
  PieChart,
  RotateCcw,
  Clock,
  ArrowRight,
  Truck
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { StatCard } from '../components/StatCard';
import { subscribeToOrders, Order } from '../lib/orders';
import {
  subscribeToPayments,
  PaymentRecord,
  PaymentPhase,
  calculatePhaseGstAdjustment,
  isPaymentMatchingOrder,
  isPhaseReceived,
  calculateOrderTotalAmount,
  mergePaymentRecords,
} from '../lib/payments';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const MONTH_NAMES_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

type MetricsGranularity = 'month' | 'year' | 'custom';

export const parseNumericAmount = (val: any): number => {
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (!val) return 0;
  let str = String(val).trim();
  // Strip currency prefixes: Rs., Rs, INR, ₹, Rupees
  str = str.replace(/^(Rs\.?|INR|₹|Rupees\.?)\s*/i, '');
  // Remove commas
  str = str.replace(/,/g, '').trim();
  // Strip any leading non-digits except dot
  str = str.replace(/^[^\d.]+/, '');
  const num = parseFloat(str);
  return isNaN(num) ? 0 : num;
};

export interface GrowthMetric {
  rate: number | null; // null when baseline is 0 and current > 0
  displayText: string;  // e.g. "+496.4%", "New Base", "0.0%", "-15.2%"
  isPositive: boolean;
  isNegative: boolean;
  isNeutral: boolean;
  isNewBase: boolean;
  prevValue: number;
  currValue: number;
  label: string;
  detailNote?: string;
}

export const computeGrowth = (
  curr: number, 
  prev: number, 
  label: string, 
  detailNote?: string
): GrowthMetric => {
  const roundCurr = Math.round(curr);
  const roundPrev = Math.round(prev);

  // Both periods zero
  if (roundPrev === 0 && roundCurr === 0) {
    return {
      rate: 0,
      displayText: '0.0%',
      isPositive: false,
      isNegative: false,
      isNeutral: true,
      isNewBase: false,
      prevValue: 0,
      currValue: 0,
      label,
      detailNote: detailNote || 'No sales in either period'
    };
  }

  // Previous was 0, but current has revenue: baseline / new entry (cannot divide by zero)
  if (roundPrev === 0 && roundCurr > 0) {
    return {
      rate: null,
      displayText: 'New Base',
      isPositive: true,
      isNegative: false,
      isNeutral: false,
      isNewBase: true,
      prevValue: 0,
      currValue: roundCurr,
      label,
      detailNote: detailNote || 'Baseline period established (no prior year records)'
    };
  }

  // Previous had revenue, but current is 0: 100% loss
  if (roundPrev > 0 && roundCurr === 0) {
    return {
      rate: -100,
      displayText: '-100.0%',
      isPositive: false,
      isNegative: true,
      isNeutral: false,
      isNewBase: false,
      prevValue: roundPrev,
      currValue: 0,
      label,
      detailNote
    };
  }

  // Normal percentage comparison
  const rawRate = ((curr - prev) / prev) * 100;
  const isPositive = rawRate > 0;
  const isNegative = rawRate < 0;
  const isNeutral = rawRate === 0;
  const sign = isPositive ? '+' : '';

  return {
    rate: rawRate,
    displayText: `${sign}${rawRate.toFixed(1)}%`,
    isPositive,
    isNegative,
    isNeutral,
    isNewBase: false,
    prevValue: roundPrev,
    currValue: roundCurr,
    label,
    detailNote
  };
};

interface ParsedMetricOrder {
  id: string;
  orderNumber: string;
  customer: string;
  employee: string;
  employeeKey: string;
  date: Date;
  year: number;
  month: number;
  quarter: number;
  revenue: number;
  receivedAmount: number;
  remainingAmount: number;
  receivedBanks: string;
  receivedByBankMap: Record<string, number>;
  paymentStatus: 'Paid' | 'Partial' | 'Pending';
  units: number;
  chairAmount: number;
  otherFurnitureAmount: number;
  chairUnits: number;
  otherFurnitureUnits: number;
  chairItems: { name: string; quantity: number; amount: number }[];
  otherFurnitureItems: { name: string; quantity: number; amount: number }[];
  orderStatus: string;
  isDispatched: boolean;
  dispatchState: 'Full Dispatched' | 'Partial Dispatched' | 'Scheduled' | 'Pending';
  dispatchDate: Date | null;
  dispatchedUnits: number;
  pendingUnits: number;
  dispatchedAmount: number;
  pendingDispatchAmount: number;
  dispatchedChairUnits: number;
  dispatchedChairAmount: number;
  dispatchedOtherUnits: number;
  dispatchedOtherAmount: number;
  dispatchedChairItems: { name: string; quantity: number; amount: number }[];
  dispatchedOtherItems: { name: string; quantity: number; amount: number }[];
  challanNumbers: string;
  vehicleNumber: string;
  driverName: string;
  dispatchAddress: string;
}

const DISPATCHED_STATUS_SET = new Set([
  'Dispatched',
  'Installation Pending',
  'Installation In Progress',
  'Installation Complete',
  'Installation Scheduled',
  'Delivered',
  'Completed',
]);

const SCHEDULED_DISPATCH_STATUS_SET = new Set([
  'Scheduled Dispatched',
  'Shipped',
  'Out for Delivery',
]);

const parseLooseDate = (raw: any): Date | null => {
  if (!raw) return null;
  if (raw instanceof Date && !isNaN(raw.getTime())) return raw;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? null : d;
  }
  const secs = typeof raw?.seconds === 'number' ? raw.seconds : typeof raw?._seconds === 'number' ? raw._seconds : null;
  if (secs !== null) {
    const d = new Date(secs * 1000);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const direct = new Date(trimmed);
    if (!isNaN(direct.getTime())) return direct;
    const parts = trimmed.split(/[-/]/);
    if (parts.length === 3 && parts[2]?.length === 4) {
      const d2 = new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
      if (!isNaN(d2.getTime())) return d2;
    }
  }
  return null;
};

const isChairLineItem = (item: any): boolean => {
  const name = String(item?.name || '').trim();
  const cat = String(item?.details?.category || item?.category || '').trim();
  const desc = String(item?.description || '').trim();

  if (/\bchairs?\b/i.test(name) || /\b(bar\s*stools?|stools?)\b/i.test(name)) {
    return true;
  }
  if (/chair|seating/i.test(cat)) {
    return true;
  }
  const isClearlyOtherFurniture = /\b(table|desk|work\s*station|workstation|almirah|almirha|cabinet|wardrobe|bed|sofa|pedestal|pedestral|rack|counter|reception|conference|door|mirror|shelf|shelves|locker|storage|planter)\b/i.test(name);
  if (!isClearlyOtherFurniture && /\b(chair|revolving|high\s*back|mid\s*back|medium\s*back|low\s*back|castors|5-star\s*base|mesh\s*back|ergonomic)\b/i.test(`${name} ${desc}`)) {
    return true;
  }
  return false;
};

const computeOrderDispatchInfo = (
  order: Order,
  effectiveRevenue: number,
  totalUnits: number,
  orderDate: Date,
  catSplit: {
    chairAmount: number;
    otherFurnitureAmount: number;
    chairUnits: number;
    otherFurnitureUnits: number;
    chairItems: { name: string; quantity: number; amount: number }[];
    otherFurnitureItems: { name: string; quantity: number; amount: number }[];
  }
) => {
  const status = String(order.status || '').trim();
  const det: any = order.details || {};
  const products: any[] = Array.isArray(det.products) ? det.products : [];
  const challans: any[] = Array.isArray(det.deliveryChallans) ? det.deliveryChallans : [];

  let itemDispatchedUnits = 0;
  let itemTotalUnits = 0;
  let rawDispatchedAmt = 0;
  let rawTotalAmt = 0;

  let partialChairUnits = 0;
  let partialOtherUnits = 0;
  let rawPartialChairAmt = 0;
  let rawPartialOtherAmt = 0;
  const rawPartialChairItems: { name: string; quantity: number; rawAmt: number }[] = [];
  const rawPartialOtherItems: { name: string; quantity: number; rawAmt: number }[] = [];

  products.forEach((p) => {
    const qty = Math.max(1, Number(p?.quantity) || 1);
    const lineAmt = parseNumericAmount(p?.amount);
    const rateAmt = parseNumericAmount(p?.rate);
    const itemAmt = lineAmt > 0 ? lineAmt : rateAmt * qty;
    const rawDq = Number(p?.dispatchedQuantity) || 0;
    const dq = p?.isDispatched ? Math.max(qty, rawDq) : Math.min(qty, Math.max(0, rawDq));
    const cappedDq = Math.min(qty, dq);
    const itemName = String(p?.name || 'Item').trim() || 'Item';

    itemTotalUnits += qty;
    itemDispatchedUnits += cappedDq;
    rawTotalAmt += itemAmt;
    if (qty > 0 && cappedDq > 0) {
      const dAmt = (cappedDq / qty) * itemAmt;
      rawDispatchedAmt += dAmt;
      if (isChairLineItem(p)) {
        partialChairUnits += cappedDq;
        rawPartialChairAmt += dAmt;
        rawPartialChairItems.push({ name: itemName, quantity: cappedDq, rawAmt: dAmt });
      } else {
        partialOtherUnits += cappedDq;
        rawPartialOtherAmt += dAmt;
        rawPartialOtherItems.push({ name: itemName, quantity: cappedDq, rawAmt: dAmt });
      }
    }
  });

  const denomUnits = itemTotalUnits > 0 ? itemTotalUnits : Math.max(1, totalUnits);
  const statusIsDispatched = DISPATCHED_STATUS_SET.has(status);
  const statusIsScheduled = SCHEDULED_DISPATCH_STATUS_SET.has(status);

  let dispatchedUnits = 0;
  let dispatchedAmount = 0;
  let dispatchState: 'Full Dispatched' | 'Partial Dispatched' | 'Scheduled' | 'Pending' = 'Pending';

  if (statusIsDispatched && itemDispatchedUnits === 0) {
    // Order marked Dispatched directly via status without per-item ticks
    dispatchedUnits = denomUnits;
    dispatchedAmount = effectiveRevenue;
    dispatchState = 'Full Dispatched';
  } else if (itemDispatchedUnits >= denomUnits && (statusIsDispatched || itemDispatchedUnits > 0)) {
    dispatchedUnits = denomUnits;
    dispatchedAmount = effectiveRevenue;
    dispatchState = 'Full Dispatched';
  } else if (itemDispatchedUnits > 0) {
    dispatchedUnits = itemDispatchedUnits;
    if (rawTotalAmt > 0 && effectiveRevenue > 0) {
      dispatchedAmount = (rawDispatchedAmt / rawTotalAmt) * effectiveRevenue;
    } else {
      dispatchedAmount = (dispatchedUnits / denomUnits) * effectiveRevenue;
    }
    dispatchState = 'Partial Dispatched';
  } else if (statusIsDispatched) {
    dispatchedUnits = denomUnits;
    dispatchedAmount = effectiveRevenue;
    dispatchState = 'Full Dispatched';
  } else if (statusIsScheduled) {
    dispatchState = 'Scheduled';
  }

  const isDispatched = dispatchState === 'Full Dispatched' || dispatchState === 'Partial Dispatched';
  const pendingUnits = Math.max(0, denomUnits - dispatchedUnits);
  const pendingDispatchAmount = Math.max(0, effectiveRevenue - dispatchedAmount);

  // Split Dispatched Units, Amount & Line Items cleanly into Chairs vs Other Furniture
  let dispatchedChairUnits = 0;
  let dispatchedChairAmount = 0;
  let dispatchedOtherUnits = 0;
  let dispatchedOtherAmount = 0;
  let dispatchedChairItems: { name: string; quantity: number; amount: number }[] = [];
  let dispatchedOtherItems: { name: string; quantity: number; amount: number }[] = [];

  if (dispatchState === 'Full Dispatched') {
    dispatchedChairUnits = catSplit.chairUnits;
    dispatchedChairAmount = catSplit.chairAmount;
    dispatchedOtherUnits = catSplit.otherFurnitureUnits;
    dispatchedOtherAmount = catSplit.otherFurnitureAmount;
    dispatchedChairItems = catSplit.chairItems;
    dispatchedOtherItems = catSplit.otherFurnitureItems;
  } else if (dispatchState === 'Partial Dispatched') {
    dispatchedChairUnits = partialChairUnits;
    dispatchedOtherUnits = partialOtherUnits;
    const rawPartialTotal = rawPartialChairAmt + rawPartialOtherAmt;
    if (rawPartialTotal > 0 && dispatchedAmount > 0) {
      const scale = dispatchedAmount / rawPartialTotal;
      dispatchedChairAmount = rawPartialChairAmt * scale;
      dispatchedOtherAmount = Math.max(0, dispatchedAmount - dispatchedChairAmount);
      dispatchedChairItems = rawPartialChairItems.map((i) => ({
        name: i.name,
        quantity: i.quantity,
        amount: i.rawAmt * scale,
      }));
      dispatchedOtherItems = rawPartialOtherItems.map((i) => ({
        name: i.name,
        quantity: i.quantity,
        amount: i.rawAmt * scale,
      }));
    } else {
      const partialQtyTotal = partialChairUnits + partialOtherUnits;
      const perUnit = partialQtyTotal > 0 ? dispatchedAmount / partialQtyTotal : 0;
      dispatchedChairAmount = partialChairUnits * perUnit;
      dispatchedOtherAmount = Math.max(0, dispatchedAmount - dispatchedChairAmount);
      dispatchedChairItems = rawPartialChairItems.map((i) => ({
        name: i.name,
        quantity: i.quantity,
        amount: i.quantity * perUnit,
      }));
      dispatchedOtherItems = rawPartialOtherItems.map((i) => ({
        name: i.name,
        quantity: i.quantity,
        amount: i.quantity * perUnit,
      }));
    }
  }

  // Resolve actual Dispatch Date
  let dispatchDate: Date | null = null;
  if (isDispatched) {
    const challanDates = challans
      .map((c) => parseLooseDate(c?.createdAt || c?.date || c?.dispatchDate))
      .filter((d): d is Date => Boolean(d))
      .sort((a, b) => b.getTime() - a.getTime());

    dispatchDate =
      challanDates[0] ||
      parseLooseDate(det.deliveryDate) ||
      parseLooseDate(det.dispatchDate) ||
      parseLooseDate(det.challanApprovedAt) ||
      parseLooseDate((order as any).updatedAt) ||
      orderDate;
  }

  const challanNumbers = challans
    .map((c) => String(c?.challanNumber || c?.id || '').trim())
    .filter(Boolean)
    .join(', ');

  const latestChallan = challans.length > 0 ? challans[challans.length - 1] : null;
  const vehicleNumber = String(
    latestChallan?.vehicleNumber || (order as any).vehicleNumber || det.vehicleNumber || ''
  ).trim();
  const driverName = String(
    latestChallan?.driverName || (order as any).driverName || det.driverName || ''
  ).trim();
  const dispatchAddress = String(
    (order as any).dispatchAddress || det.dispatchAddress || det.address || ''
  ).trim();

  return {
    orderStatus: status || 'New Order',
    isDispatched,
    dispatchState,
    dispatchDate,
    dispatchedUnits,
    pendingUnits,
    dispatchedAmount,
    pendingDispatchAmount,
    dispatchedChairUnits,
    dispatchedChairAmount,
    dispatchedOtherUnits,
    dispatchedOtherAmount,
    dispatchedChairItems,
    dispatchedOtherItems,
    challanNumbers,
    vehicleNumber,
    driverName,
    dispatchAddress,
  };
};

const computeOrderCategorySplit = (order: Order, effectiveRevenue: number, fallbackUnits: number) => {
  const products = order.details?.products;
  if (!Array.isArray(products) || products.length === 0) {
    return {
      chairAmount: 0,
      otherFurnitureAmount: effectiveRevenue,
      chairUnits: 0,
      otherFurnitureUnits: fallbackUnits,
      chairItems: [] as { name: string; quantity: number; amount: number }[],
      otherFurnitureItems: [
        {
          name: order.project || 'Order Items',
          quantity: fallbackUnits,
          amount: effectiveRevenue,
        },
      ],
    };
  }

  let rawChairAmt = 0;
  let rawOtherAmt = 0;
  let chairUnits = 0;
  let otherFurnitureUnits = 0;
  const rawChairItems: { name: string; quantity: number; rawAmt: number }[] = [];
  const rawOtherItems: { name: string; quantity: number; rawAmt: number }[] = [];

  products.forEach((p: any) => {
    const qty = Math.max(1, Number(p?.quantity) || 1);
    const lineAmt = parseNumericAmount(p?.amount);
    const rateAmt = parseNumericAmount(p?.rate);
    const itemAmt = lineAmt > 0 ? lineAmt : rateAmt * qty;
    const itemName = String(p?.name || 'Item').trim() || 'Item';

    if (isChairLineItem(p)) {
      chairUnits += qty;
      rawChairAmt += itemAmt;
      rawChairItems.push({ name: itemName, quantity: qty, rawAmt: itemAmt });
    } else {
      otherFurnitureUnits += qty;
      rawOtherAmt += itemAmt;
      rawOtherItems.push({ name: itemName, quantity: qty, rawAmt: itemAmt });
    }
  });

  const rawTotal = rawChairAmt + rawOtherAmt;
  if (rawTotal > 0 && effectiveRevenue > 0) {
    const scale = effectiveRevenue / rawTotal;
    const chairAmount = rawChairAmt * scale;
    const otherFurnitureAmount = Math.max(0, effectiveRevenue - chairAmount);
    return {
      chairAmount,
      otherFurnitureAmount,
      chairUnits,
      otherFurnitureUnits,
      chairItems: rawChairItems.map((i) => ({ name: i.name, quantity: i.quantity, amount: i.rawAmt * scale })),
      otherFurnitureItems: rawOtherItems.map((i) => ({ name: i.name, quantity: i.quantity, amount: i.rawAmt * scale })),
    };
  }

  if (rawTotal > 0) {
    return {
      chairAmount: rawChairAmt,
      otherFurnitureAmount: rawOtherAmt,
      chairUnits,
      otherFurnitureUnits,
      chairItems: rawChairItems.map((i) => ({ name: i.name, quantity: i.quantity, amount: i.rawAmt })),
      otherFurnitureItems: rawOtherItems.map((i) => ({ name: i.name, quantity: i.quantity, amount: i.rawAmt })),
    };
  }

  // Fallback when line items have quantities but no individual item rates
  const totalQty = chairUnits + otherFurnitureUnits;
  const perUnit = totalQty > 0 ? effectiveRevenue / totalQty : 0;
  if (totalQty > 0 && chairUnits > 0 && otherFurnitureUnits === 0) {
    return {
      chairAmount: effectiveRevenue,
      otherFurnitureAmount: 0,
      chairUnits,
      otherFurnitureUnits: 0,
      chairItems: rawChairItems.map((i) => ({ name: i.name, quantity: i.quantity, amount: i.quantity * perUnit })),
      otherFurnitureItems: [] as { name: string; quantity: number; amount: number }[],
    };
  }
  if (totalQty > 0 && chairUnits > 0 && otherFurnitureUnits > 0) {
    const chairAmount = (chairUnits / totalQty) * effectiveRevenue;
    return {
      chairAmount,
      otherFurnitureAmount: Math.max(0, effectiveRevenue - chairAmount),
      chairUnits,
      otherFurnitureUnits,
      chairItems: rawChairItems.map((i) => ({ name: i.name, quantity: i.quantity, amount: i.quantity * perUnit })),
      otherFurnitureItems: rawOtherItems.map((i) => ({ name: i.name, quantity: i.quantity, amount: i.quantity * perUnit })),
    };
  }

  return {
    chairAmount: 0,
    otherFurnitureAmount: effectiveRevenue,
    chairUnits,
    otherFurnitureUnits: otherFurnitureUnits || fallbackUnits,
    chairItems: [] as { name: string; quantity: number; amount: number }[],
    otherFurnitureItems: rawOtherItems.map((i) => ({
      name: i.name,
      quantity: i.quantity,
      amount: totalQty > 0 ? i.quantity * perUnit : effectiveRevenue,
    })),
  };
};

const formatPhaseBankLabel = (phase: PaymentPhase): string => {
  const bank = String(phase?.bankName ?? '').trim();
  const src = String(phase?.sourceType ?? '').trim();
  if (bank && src && src.toLowerCase() === 'cheque') {
    return `Cheque (${bank})`;
  }
  if (bank) return bank;
  if (src) return src;
  return 'Bank / Unspecified';
};

const formatBankMapSummary = (bankMap: Record<string, number>, currencyPrefix = '₹'): string => {
  const entries = Object.entries(bankMap || {}).filter(([, amt]) => Number.isFinite(amt) && amt > 0);
  if (entries.length === 0) return '-';
  if (entries.length === 1) return entries[0][0];
  return entries
    .sort((a, b) => b[1] - a[1])
    .map(([label, amt]) => `${label} (${currencyPrefix}${Math.round(amt).toLocaleString('en-IN')})`)
    .join(', ');
};

const computeOrderPaymentSummary = (order: Order, allPayments: PaymentRecord[]) => {
  const safePayments = Array.isArray(allPayments) ? allPayments.filter(Boolean) : [];
  const orderAmt = calculateOrderTotalAmount(order) || parseNumericAmount(order.amount || order.details?.totalAmount);
  const custName = String(order.customer || order.details?.customerName || (order.details as any)?.companyName || '');
  const matchingPayments = safePayments.filter((p) => isPaymentMatchingOrder(order.id, order.docId, p, custName));
  const paymentRecord = matchingPayments.length > 0 ? mergePaymentRecords(matchingPayments) : undefined;

  const parseVal = (str: unknown, baseTotal = 0) => {
    if (str === null || str === undefined || str === '') return 0;
    const strVal = String(str);
    const pctMatch = strVal.match(/(\d[\d,]*(\.\d+)?)\s*%/);
    if (pctMatch && baseTotal > 0) {
      const pct = parseFloat(pctMatch[1].replace(/,/g, ''));
      return (pct / 100) * baseTotal;
    }
    const matchAmt = strVal.match(/\d[\d,]*(\.\d+)?/);
    return matchAmt ? parseFloat(matchAmt[0].replace(/,/g, '')) || 0 : 0;
  };

  let displayTotalAmt = orderAmt;
  let totalGrossReceived = 0;
  let totalGstSubtracted = 0;
  const receivedByBankMap: Record<string, number> = {};

  let gstRate = 18;
  if (paymentRecord?.originalGst !== undefined && paymentRecord?.originalGst !== null) {
    const m = String(paymentRecord.originalGst).match(/(\d+(?:\.\d+)?)\s*%/);
    if (m) gstRate = parseFloat(m[1]);
  } else if (order.details?.gst !== undefined && order.details?.gst !== null) {
    const m = String(order.details.gst).match(/(\d+(?:\.\d+)?)\s*%/);
    if (m) gstRate = parseFloat(m[1]);
  }

  if (paymentRecord) {
    const recGrand = parseVal(paymentRecord.grandTotal);
    displayTotalAmt = recGrand > 0 ? recGrand : orderAmt;

    if (Array.isArray(paymentRecord.phases)) {
      paymentRecord.phases.forEach((phase) => {
        if (phase && isPhaseReceived(phase)) {
          const grossAmt = parseVal(phase.amount, displayTotalAmt);
          totalGrossReceived += grossAmt;
          const bankLabel = formatPhaseBankLabel(phase);
          receivedByBankMap[bankLabel] = (receivedByBankMap[bankLabel] || 0) + grossAmt;
          const adj = calculatePhaseGstAdjustment(
            phase.amount,
            phase.sourceType,
            phase.bankName,
            gstRate,
            displayTotalAmt
          );
          totalGstSubtracted += adj.gstAmount;
        }
      });
    }
  }

  const remainingAmount = Math.max(0, displayTotalAmt - totalGrossReceived - totalGstSubtracted);
  const paymentStatus: 'Paid' | 'Partial' | 'Pending' =
    displayTotalAmt > 0 && remainingAmount <= 0.01
      ? 'Paid'
      : totalGrossReceived > 0 || totalGstSubtracted > 0
        ? 'Partial'
        : 'Pending';

  return {
    totalAmount: displayTotalAmt,
    receivedAmount: totalGrossReceived,
    remainingAmount,
    receivedBanks: formatBankMapSummary(receivedByBankMap, '₹'),
    receivedByBankMap,
    paymentStatus,
  };
};

const formatEmployeeName = (raw?: unknown): { name: string; key: string } => {
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { name: 'Unassigned', key: 'unassigned' };
  }
  const key = cleaned.toLowerCase();
  const titled = cleaned
    .split(' ')
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1).toLowerCase() : ''))
    .join(' ');
  return { name: titled, key };
};

type TimePeriod = 'all' | 'today' | 'this_week' | 'this_month' | 'last_month' | 'this_quarter' | 'this_fy' | 'custom';

export function AnalyticsTab() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);

  // Executive Business Metrics Filters
  const [metricsGranularity, setMetricsGranularity] = useState<MetricsGranularity>('month');
  const [metricsYear, setMetricsYear] = useState<number>(new Date().getFullYear());
  const [metricsMonth, setMetricsMonth] = useState<number>(new Date().getMonth());

  const nowInit = new Date();
  const initStart = new Date(nowInit.getFullYear(), nowInit.getMonth(), 1).toISOString().slice(0, 10);
  const initEnd = nowInit.toISOString().slice(0, 10);
  const [metricsCustomStart, setMetricsCustomStart] = useState<string>(initStart);
  const [metricsCustomEnd, setMetricsCustomEnd] = useState<string>(initEnd);
  const [selectedEmployeeKey, setSelectedEmployeeKey] = useState<string | null>(null);

  // Monthly Dispatched Report Filters
  const [dispatchReportYear, setDispatchReportYear] = useState<number>(new Date().getFullYear());
  const [dispatchReportMonth, setDispatchReportMonth] = useState<number>(new Date().getMonth());
  const [dispatchDateBasis, setDispatchDateBasis] = useState<'dispatch_date' | 'order_date' | 'same_month'>('dispatch_date');

  // Current Date vs Prior Month Benchmark State
  const todayDateObj = useMemo(() => new Date(), []);
  const [benchmarkDay, setBenchmarkDay] = useState<number>(todayDateObj.getDate());
  const [benchmarkScope, setBenchmarkScope] = useState<'single_day' | 'mtd'>('single_day');

  // Payment Report Filters
  const [period, setPeriod] = useState<TimePeriod>('this_month');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [selectedSource, setSelectedSource] = useState<string>('ALL');

  useEffect(() => {
    const unsubOrders = subscribeToOrders((fetchedOrders) => {
      setOrders(fetchedOrders);
    });
    const unsubPayments = subscribeToPayments((fetchedPayments) => {
      setPayments(fetchedPayments);
    });
    return () => {
      unsubOrders();
      unsubPayments();
    };
  }, []);

  // Standard Overview Stats
  const stats = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    
    let totalRevenueYTD = 0;
    let totalRevenueLastYear = 0;
    let thisMonthRevenue = 0;
    let lastMonthRevenue = 0;
    let orderCountThisMonth = 0;
    let orderCountLastMonth = 0;
    
    const uniqueClientsThisMonth = new Set<string>();
    const uniqueClientsLastMonth = new Set<string>();

    orders.forEach(order => {
      let orderDate = now;
      if (order.date) {
        orderDate = new Date(order.date);
      } else if (order.createdAt?.seconds) {
        orderDate = new Date(order.createdAt.seconds * 1000);
      }

      const amount = parseNumericAmount(order.amount || order.details?.totalAmount);
      const client = (order.customer || '').trim().toLowerCase();

      if (orderDate.getFullYear() === currentYear) {
        totalRevenueYTD += amount;
      } else if (orderDate.getFullYear() === currentYear - 1) {
        totalRevenueLastYear += amount;
      }

      if (orderDate.getFullYear() === currentYear && orderDate.getMonth() === currentMonth) {
        thisMonthRevenue += amount;
        orderCountThisMonth++;
        if (client) uniqueClientsThisMonth.add(client);
      } else if (
        (currentMonth > 0 && orderDate.getFullYear() === currentYear && orderDate.getMonth() === currentMonth - 1) ||
        (currentMonth === 0 && orderDate.getFullYear() === currentYear - 1 && orderDate.getMonth() === 11)
      ) {
        lastMonthRevenue += amount;
        orderCountLastMonth++;
        if (client) uniqueClientsLastMonth.add(client);
      }
    });

    const revenueTrend = totalRevenueLastYear > 0 ? ((totalRevenueYTD - totalRevenueLastYear) / totalRevenueLastYear) * 100 : 0;
    const avgOrderValueThisMonth = orderCountThisMonth > 0 ? thisMonthRevenue / orderCountThisMonth : 0;
    const avgOrderValueLastMonth = orderCountLastMonth > 0 ? lastMonthRevenue / orderCountLastMonth : 0;
    const avgOrderTrend = avgOrderValueLastMonth > 0 ? ((avgOrderValueThisMonth - avgOrderValueLastMonth) / avgOrderValueLastMonth) * 100 : 0;
    const newClientsTrend = uniqueClientsLastMonth.size > 0 ? ((uniqueClientsThisMonth.size - uniqueClientsLastMonth.size) / uniqueClientsLastMonth.size) * 100 : 0;
    
    const formatCurrency = (val: number) => {
      if (val >= 10000000) return `₹${(val / 10000000).toFixed(2)}Cr`;
      if (val >= 100000) return `₹${(val / 100000).toFixed(2)}L`;
      return `₹${val.toLocaleString('en-IN')}`;
    };

    return {
      revenueYTD: formatCurrency(totalRevenueYTD),
      revenueTrend,
      avgOrderValue: formatCurrency(avgOrderValueThisMonth),
      avgOrderTrend,
      newClients: uniqueClientsThisMonth.size.toString(),
      newClientsTrend,
      totalOrders: orderCountThisMonth.toString(),
      ordersTrend: orderCountLastMonth > 0 ? ((orderCountThisMonth - orderCountLastMonth) / orderCountLastMonth) * 100 : 0
    };
  }, [orders]);

  // Order map by orderId
  const ordersMap = useMemo(() => {
    const map = new Map<string, Order>();
    orders.forEach(o => {
      if (o.id) map.set(o.id, o);
      if (o.docId) map.set(o.docId, o);
    });
    return map;
  }, [orders]);

  // Business Metrics Calculations & Data Parsing
  const parsedOrders = useMemo<ParsedMetricOrder[]>(() => {
    return (Array.isArray(orders) ? orders : []).filter(Boolean).map(o => {
      const d = parseLooseDate(o.date) || parseLooseDate(o.createdAt) || new Date();

      const revenue = parseNumericAmount(o.amount || o.details?.totalAmount);

      let units = 1;
      if (o.details?.products && Array.isArray(o.details.products) && o.details.products.length > 0) {
        const sum = o.details.products.reduce((acc, p) => acc + Math.max(1, Number(p.quantity) || 1), 0);
        if (sum > 0) units = sum;
      } else if (typeof o.items === 'number' && o.items > 0) {
        units = o.items;
      }

      const emp = formatEmployeeName(o.employee || o.details?.employeeName);
      const paySummary = computeOrderPaymentSummary(o, payments);
      const effectiveRevenue = paySummary.totalAmount > 0 ? paySummary.totalAmount : revenue;
      const catSplit = computeOrderCategorySplit(o, effectiveRevenue, units);
      const dispatchInfo = computeOrderDispatchInfo(o, effectiveRevenue, units, d, catSplit);

      return {
        id: o.id || o.docId || '',
        orderNumber: o.id || 'N/A',
        customer: o.customer || o.details?.customerName || 'Direct Client',
        employee: emp.name,
        employeeKey: emp.key,
        date: d,
        year: d.getFullYear(),
        month: d.getMonth(),
        quarter: Math.floor(d.getMonth() / 3),
        revenue: effectiveRevenue,
        receivedAmount: paySummary.receivedAmount,
        remainingAmount: paySummary.remainingAmount,
        receivedBanks: paySummary.receivedBanks,
        receivedByBankMap: paySummary.receivedByBankMap,
        paymentStatus: paySummary.paymentStatus,
        units,
        chairAmount: catSplit.chairAmount,
        otherFurnitureAmount: catSplit.otherFurnitureAmount,
        chairUnits: catSplit.chairUnits,
        otherFurnitureUnits: catSplit.otherFurnitureUnits,
        chairItems: catSplit.chairItems,
        otherFurnitureItems: catSplit.otherFurnitureItems,
        ...dispatchInfo
      };
    });
  }, [orders, payments]);

  // Dynamic available years
  const availableYears = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const setY = new Set<number>([currentYear, currentYear - 1]);
    parsedOrders.forEach(o => {
      setY.add(o.year);
    });
    return Array.from(setY).sort((a, b) => b - a);
  }, [parsedOrders]);

  // Aggregate helper
  const computeAggregate = (items: ParsedMetricOrder[]) => {
    const totalBills = items.length;
    const totalRevenue = items.reduce((acc, o) => acc + o.revenue, 0);
    const totalUnits = items.reduce((acc, o) => acc + o.units, 0);
    const aov = totalBills > 0 ? totalRevenue / totalBills : 0;
    const bucketSize = totalBills > 0 ? totalUnits / totalBills : 0;
    return {
      totalBills,
      totalRevenue,
      totalUnits,
      aov,
      bucketSize,
      orders: items
    };
  };

  // 12-month data array for Year-wise
  const yearlyMonthlyData = useMemo(() => {
    return MONTH_NAMES.map((mName, mIndex) => {
      const monthOrders = parsedOrders.filter(o => o.year === metricsYear && o.month === mIndex);
      const agg = computeAggregate(monthOrders);

      let prevMIndex = mIndex - 1;
      let prevMYear = metricsYear;
      if (prevMIndex < 0) {
        prevMIndex = 11;
        prevMYear = metricsYear - 1;
      }
      const prevMonthOrders = parsedOrders.filter(o => o.year === prevMYear && o.month === prevMIndex);
      const prevAgg = computeAggregate(prevMonthOrders);

      const momRevenueGrowth = computeGrowth(
        agg.totalRevenue,
        prevAgg.totalRevenue,
        `vs ${MONTH_NAMES_SHORT[prevMIndex]} ${prevMYear}`
      );

      const momBillsGrowth = computeGrowth(
        agg.totalBills,
        prevAgg.totalBills,
        `vs ${MONTH_NAMES_SHORT[prevMIndex]} ${prevMYear}`
      );

      return {
        monthIndex: mIndex,
        monthName: mName,
        monthShort: MONTH_NAMES_SHORT[mIndex],
        ...agg,
        prevMonthRevenue: prevAgg.totalRevenue,
        prevMonthBills: prevAgg.totalBills,
        momRevenueGrowth,
        momBillsGrowth
      };
    });
  }, [parsedOrders, metricsYear]);

  // 4-quarter data array for Year-wise
  const yearlyQuarterlyData = useMemo(() => {
    const quarters = [
      { label: 'Q1 (Jan - Mar)', q: 0, months: [0, 1, 2] },
      { label: 'Q2 (Apr - Jun)', q: 1, months: [3, 4, 5] },
      { label: 'Q3 (Jul - Sep)', q: 2, months: [6, 7, 8] },
      { label: 'Q4 (Oct - Dec)', q: 3, months: [9, 10, 11] },
    ];

    return quarters.map(qItem => {
      const qOrders = parsedOrders.filter(o => o.year === metricsYear && o.quarter === qItem.q);
      const agg = computeAggregate(qOrders);

      let prevQ = qItem.q - 1;
      let prevQYear = metricsYear;
      if (prevQ < 0) {
        prevQ = 3;
        prevQYear = metricsYear - 1;
      }
      const prevQOrders = parsedOrders.filter(o => o.year === prevQYear && o.quarter === prevQ);
      const prevAgg = computeAggregate(prevQOrders);

      const qoqRevenueGrowth = computeGrowth(
        agg.totalRevenue,
        prevAgg.totalRevenue,
        `vs Q${prevQ + 1} (${prevQYear})`
      );

      return {
        ...qItem,
        ...agg,
        prevQuarterRevenue: prevAgg.totalRevenue,
        qoqRevenueGrowth
      };
    });
  }, [parsedOrders, metricsYear]);

  // Primary Business Metrics Object
  const businessMetrics = useMemo(() => {
    if (metricsGranularity === 'month') {
      const currentOrders = parsedOrders.filter(o => o.year === metricsYear && o.month === metricsMonth);
      const current = computeAggregate(currentOrders);

      // Previous Month
      const prevMonth = metricsMonth === 0 ? 11 : metricsMonth - 1;
      const prevYear = metricsMonth === 0 ? metricsYear - 1 : metricsYear;
      const prevMonthOrders = parsedOrders.filter(o => o.year === prevYear && o.month === prevMonth);
      const prevMonthAgg = computeAggregate(prevMonthOrders);

      const momMetric = computeGrowth(
        current.totalRevenue,
        prevMonthAgg.totalRevenue,
        `vs ${MONTH_NAMES_SHORT[prevMonth]} ${prevYear}`,
        `Current Month: ₹${Math.round(current.totalRevenue).toLocaleString('en-IN')} vs Prior Month: ₹${Math.round(prevMonthAgg.totalRevenue).toLocaleString('en-IN')}`
      );

      // Quarter
      const currentQuarter = Math.floor(metricsMonth / 3);
      const currentQuarterOrders = parsedOrders.filter(o => o.year === metricsYear && o.quarter === currentQuarter);
      const currentQuarterAgg = computeAggregate(currentQuarterOrders);

      const prevQuarter = currentQuarter === 0 ? 3 : currentQuarter - 1;
      const prevQuarterYear = currentQuarter === 0 ? metricsYear - 1 : metricsYear;
      const prevQuarterOrders = parsedOrders.filter(o => o.year === prevQuarterYear && o.quarter === prevQuarter);
      const prevQuarterAgg = computeAggregate(prevQuarterOrders);

      const qoqMetric = computeGrowth(
        currentQuarterAgg.totalRevenue,
        prevQuarterAgg.totalRevenue,
        `Q${currentQuarter + 1} (QTD) vs Q${prevQuarter + 1} (${prevQuarterYear})`,
        `Q${currentQuarter + 1} to-date (₹${Math.round(currentQuarterAgg.totalRevenue).toLocaleString('en-IN')}) vs Q${prevQuarter + 1} Total (₹${Math.round(prevQuarterAgg.totalRevenue).toLocaleString('en-IN')})`
      );

      // YoY (Same month last year)
      const sameMonthLastYearOrders = parsedOrders.filter(o => o.year === metricsYear - 1 && o.month === metricsMonth);
      const sameMonthLastYearAgg = computeAggregate(sameMonthLastYearOrders);

      const yoyMetric = computeGrowth(
        current.totalRevenue,
        sameMonthLastYearAgg.totalRevenue,
        `vs ${MONTH_NAMES_SHORT[metricsMonth]} ${metricsYear - 1}`,
        sameMonthLastYearAgg.totalRevenue === 0
          ? `No sales recorded in ${MONTH_NAMES_SHORT[metricsMonth]} ${metricsYear - 1} (₹0 base)`
          : `Current: ₹${Math.round(current.totalRevenue).toLocaleString('en-IN')} vs Prior Year: ₹${Math.round(sameMonthLastYearAgg.totalRevenue).toLocaleString('en-IN')}`
      );

      return {
        title: `${MONTH_NAMES[metricsMonth]} ${metricsYear}`,
        subTitle: 'Month-wise Sales & Basket Analysis',
        current,
        mom: momMetric,
        qoq: qoqMetric,
        yoy: yoyMetric
      };
    }

    if (metricsGranularity === 'year') {
      const currentOrders = parsedOrders.filter(o => o.year === metricsYear);
      const current = computeAggregate(currentOrders);

      // Prior Year
      const prevYearOrders = parsedOrders.filter(o => o.year === metricsYear - 1);
      const prevYearAgg = computeAggregate(prevYearOrders);

      const yoyMetric = computeGrowth(
        current.totalRevenue,
        prevYearAgg.totalRevenue,
        `vs Year ${metricsYear - 1}`,
        prevYearAgg.totalRevenue === 0
          ? `No sales recorded in Year ${metricsYear - 1} (₹0 base)`
          : `Year ${metricsYear} (₹${Math.round(current.totalRevenue).toLocaleString('en-IN')}) vs Year ${metricsYear - 1} (₹${Math.round(prevYearAgg.totalRevenue).toLocaleString('en-IN')})`
      );

      // Active / latest month MoM
      const now = new Date();
      const effectiveM = (metricsYear === now.getFullYear()) ? now.getMonth() : 11;
      const mData = yearlyMonthlyData[effectiveM] || yearlyMonthlyData[0];

      // Active / latest quarter QoQ
      const effectiveQ = (metricsYear === now.getFullYear()) ? Math.floor(now.getMonth() / 3) : 3;
      const qData = yearlyQuarterlyData[effectiveQ] || yearlyQuarterlyData[0];

      return {
        title: `Full Year ${metricsYear}`,
        subTitle: 'Annual Executive Overview & Growth Trajectory',
        current,
        mom: mData?.momRevenueGrowth || computeGrowth(0, 0, 'MoM Growth'),
        qoq: qData?.qoqRevenueGrowth || computeGrowth(0, 0, 'QoQ Growth'),
        yoy: yoyMetric
      };
    }

    // Custom Granularity
    const sDate = new Date(metricsCustomStart + 'T00:00:00');
    const eDate = new Date(metricsCustomEnd + 'T23:59:59');
    const currentOrders = parsedOrders.filter(o => o.date >= sDate && o.date <= eDate);
    const current = computeAggregate(currentOrders);

    // Prior Equal Period
    const spanMs = Math.max(86400000, eDate.getTime() - sDate.getTime() + 1);
    const prevStart = new Date(sDate.getTime() - spanMs);
    const prevEnd = new Date(sDate.getTime() - 1);
    const prevOrders = parsedOrders.filter(o => o.date >= prevStart && o.date <= prevEnd);
    const prevAgg = computeAggregate(prevOrders);

    const spanDays = Math.round(spanMs / 86400000);
    const periodMetric = computeGrowth(
      current.totalRevenue,
      prevAgg.totalRevenue,
      `vs Prior Equal Span (${spanDays}d)`,
      `Current Span vs Prior ${spanDays} days (₹${Math.round(prevAgg.totalRevenue).toLocaleString('en-IN')})`
    );

    // Same Period Last Year (YoY)
    const yoyStart = new Date(sDate);
    yoyStart.setFullYear(sDate.getFullYear() - 1);
    const yoyEnd = new Date(eDate);
    yoyEnd.setFullYear(eDate.getFullYear() - 1);
    const yoyOrders = parsedOrders.filter(o => o.date >= yoyStart && o.date <= yoyEnd);
    const yoyAgg = computeAggregate(yoyOrders);

    const yoyMetric = computeGrowth(
      current.totalRevenue,
      yoyAgg.totalRevenue,
      'vs Same Dates Last Year',
      yoyAgg.totalRevenue === 0
        ? 'No sales recorded in this date range last year (₹0 base)'
        : `Current vs Last Year Matching Dates (₹${Math.round(yoyAgg.totalRevenue).toLocaleString('en-IN')})`
    );

    // 90-day comparison for QoQ
    const qSpanMs = 90 * 86400000;
    const qoqStart = new Date(sDate.getTime() - qSpanMs);
    const qoqEnd = new Date(sDate.getTime() - 1);
    const qoqOrders = parsedOrders.filter(o => o.date >= qoqStart && o.date <= qoqEnd);
    const qoqAgg = computeAggregate(qoqOrders);

    const qoqMetric = computeGrowth(
      current.totalRevenue,
      qoqAgg.totalRevenue,
      'vs Prior 90-Day Span',
      `Current vs Prior 90 Days (₹${Math.round(qoqAgg.totalRevenue).toLocaleString('en-IN')})`
    );

    const sLabel = sDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const eLabel = eDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

    return {
      title: `${sLabel} — ${eLabel}`,
      subTitle: `Custom Date Window (${spanDays} days)`,
      current,
      mom: periodMetric,
      qoq: qoqMetric,
      yoy: yoyMetric
    };
  }, [metricsGranularity, metricsYear, metricsMonth, metricsCustomStart, metricsCustomEnd, parsedOrders, yearlyMonthlyData, yearlyQuarterlyData]);

  // Reset employee filter when the selected time period changes
  useEffect(() => {
    setSelectedEmployeeKey(null);
  }, [metricsGranularity, metricsYear, metricsMonth, metricsCustomStart, metricsCustomEnd]);

  // Bill Count & Performance Breakdown Per Employee for the active period
  const employeeBillStats = useMemo(() => {
    const totalBills = businessMetrics.current.totalBills;
    const byEmp = new Map<string, {
      key: string;
      name: string;
      billCount: number;
      totalRevenue: number;
      totalReceived: number;
      totalRemaining: number;
      totalUnits: number;
      chairAmount: number;
      otherFurnitureAmount: number;
      chairUnits: number;
      otherFurnitureUnits: number;
      bankTotals: Record<string, number>;
      orders: ParsedMetricOrder[];
    }>();

    businessMetrics.current.orders.forEach((o) => {
      const existing = byEmp.get(o.employeeKey);
      if (existing) {
        existing.billCount += 1;
        existing.totalRevenue += o.revenue;
        existing.totalReceived += o.receivedAmount;
        existing.totalRemaining += o.remainingAmount;
        existing.totalUnits += o.units;
        existing.chairAmount += o.chairAmount;
        existing.otherFurnitureAmount += o.otherFurnitureAmount;
        existing.chairUnits += o.chairUnits;
        existing.otherFurnitureUnits += o.otherFurnitureUnits;
        Object.entries(o.receivedByBankMap).forEach(([bank, amt]) => {
          existing.bankTotals[bank] = (existing.bankTotals[bank] || 0) + amt;
        });
        existing.orders.push(o);
      } else {
        byEmp.set(o.employeeKey, {
          key: o.employeeKey,
          name: o.employee,
          billCount: 1,
          totalRevenue: o.revenue,
          totalReceived: o.receivedAmount,
          totalRemaining: o.remainingAmount,
          totalUnits: o.units,
          chairAmount: o.chairAmount,
          otherFurnitureAmount: o.otherFurnitureAmount,
          chairUnits: o.chairUnits,
          otherFurnitureUnits: o.otherFurnitureUnits,
          bankTotals: { ...o.receivedByBankMap },
          orders: [o],
        });
      }
    });

    return Array.from(byEmp.values())
      .map((entry) => ({
        ...entry,
        bankBreakdownText: Object.entries(entry.bankTotals)
          .filter(([, amt]) => amt > 0)
          .sort((a, b) => b[1] - a[1])
          .map(([bank, amt]) => `${bank}: Rs. ${Math.round(amt).toLocaleString('en-IN')}`)
          .join(' | ') || '-',
        aov: entry.billCount > 0 ? entry.totalRevenue / entry.billCount : 0,
        billSharePct: totalBills > 0 ? (entry.billCount / totalBills) * 100 : 0,
      }))
      .sort((a, b) => b.billCount - a.billCount || b.totalRevenue - a.totalRevenue);
  }, [businessMetrics]);

  const filteredPeriodOrders = useMemo(() => {
    if (!selectedEmployeeKey) return businessMetrics.current.orders;
    return businessMetrics.current.orders.filter((o) => o.employeeKey === selectedEmployeeKey);
  }, [businessMetrics, selectedEmployeeKey]);

  const selectedEmployeeName = useMemo(() => {
    if (!selectedEmployeeKey) return null;
    return employeeBillStats.find((e) => e.key === selectedEmployeeKey)?.name || null;
  }, [employeeBillStats, selectedEmployeeKey]);

  // Chairs vs Other Furniture aggregate for active period (and active employee filter if selected)
  const categoryRevenueBreakdown = useMemo(() => {
    let chairAmount = 0;
    let otherFurnitureAmount = 0;
    let chairUnits = 0;
    let otherFurnitureUnits = 0;
    let ordersWithChairs = 0;
    let ordersWithOther = 0;

    filteredPeriodOrders.forEach((o) => {
      chairAmount += o.chairAmount;
      otherFurnitureAmount += o.otherFurnitureAmount;
      chairUnits += o.chairUnits;
      otherFurnitureUnits += o.otherFurnitureUnits;
      if (o.chairUnits > 0 || o.chairAmount > 0) ordersWithChairs += 1;
      if (o.otherFurnitureUnits > 0 || o.otherFurnitureAmount > 0) ordersWithOther += 1;
    });

    const totalAmount = chairAmount + otherFurnitureAmount;
    const chairPct = totalAmount > 0 ? (chairAmount / totalAmount) * 100 : 0;
    const otherPct = totalAmount > 0 ? (otherFurnitureAmount / totalAmount) * 100 : 0;

    return {
      chairAmount,
      otherFurnitureAmount,
      chairUnits,
      otherFurnitureUnits,
      ordersWithChairs,
      ordersWithOther,
      totalAmount,
      chairPct,
      otherPct,
    };
  }, [filteredPeriodOrders]);

  // Dedicated PDF Export: Separate Chairs vs Other Furniture Itemized Report
  const exportChairsVsOtherPDF = () => {
    if (filteredPeriodOrders.length === 0) {
      alert('No orders found for the selected period.');
      return;
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fmtRs = (n: number) => `Rs. ${Math.round(n).toLocaleString('en-IN')}`;
    const periodSlug = businessMetrics.title.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    const empSuffix = selectedEmployeeName ? ` (${selectedEmployeeName})` : '';

    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(`SRK Modular — Chairs vs Other Furniture Report${empSuffix}`, 14, 15);
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Period: ${businessMetrics.title}   |   Orders: ${filteredPeriodOrders.length}   |   Generated: ${new Date().toLocaleDateString('en-IN')}`,
      14,
      21
    );

    // 1. Category Summary Table
    autoTable(doc, {
      startY: 26,
      head: [['Category', 'Orders', 'Quantity Sold', 'Total Amount (INR)', 'Share %']],
      body: [
        [
          'Chairs / Seating',
          String(categoryRevenueBreakdown.ordersWithChairs),
          String(categoryRevenueBreakdown.chairUnits),
          fmtRs(categoryRevenueBreakdown.chairAmount),
          `${categoryRevenueBreakdown.chairPct.toFixed(1)}%`,
        ],
        [
          'Other Furniture (Tables, Workstations, Storage & More)',
          String(categoryRevenueBreakdown.ordersWithOther),
          String(categoryRevenueBreakdown.otherFurnitureUnits),
          fmtRs(categoryRevenueBreakdown.otherFurnitureAmount),
          `${categoryRevenueBreakdown.otherPct.toFixed(1)}%`,
        ],
        [
          'GRAND TOTAL',
          String(filteredPeriodOrders.length),
          String(categoryRevenueBreakdown.chairUnits + categoryRevenueBreakdown.otherFurnitureUnits),
          fmtRs(categoryRevenueBreakdown.totalAmount),
          '100.0%',
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [91, 33, 182], textColor: 255, fontSize: 8.5, fontStyle: 'bold' },
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      columnStyles: {
        1: { halign: 'center' },
        2: { halign: 'center' },
        3: { halign: 'right' },
        4: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === 2) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [241, 245, 249];
        }
      },
    });

    let cursorY = ((doc as any).lastAutoTable?.finalY || 55) + 7;

    // 2. Per-Employee Split (when viewing all employees)
    const empScope = selectedEmployeeKey
      ? employeeBillStats.filter((e) => e.key === selectedEmployeeKey)
      : employeeBillStats;

    if (empScope.length > 0) {
      doc.setFontSize(10.5);
      doc.setTextColor(15, 23, 42);
      doc.text('Employee-wise Chairs vs Other Furniture Summary', 14, cursorY);
      cursorY += 3;

      autoTable(doc, {
        startY: cursorY,
        head: [['Employee', 'Bills', 'Chairs Qty', 'Chairs Amount', 'Other Furn. Qty', 'Other Furn. Amount', 'Total Amount']],
        body: empScope.map((emp) => [
          emp.name,
          String(emp.billCount),
          String(emp.chairUnits),
          fmtRs(emp.chairAmount),
          String(emp.otherFurnitureUnits),
          fmtRs(emp.otherFurnitureAmount),
          fmtRs(emp.totalRevenue),
        ]),
        theme: 'grid',
        headStyles: { fillColor: [30, 64, 175], textColor: 255, fontSize: 8, fontStyle: 'bold' },
        styles: { fontSize: 8, cellPadding: 2.2 },
        columnStyles: {
          1: { halign: 'center' },
          2: { halign: 'center' },
          3: { halign: 'right' },
          4: { halign: 'center' },
          5: { halign: 'right' },
          6: { halign: 'right' },
        },
      });
      cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 8;
    }

    const sortedOrders = [...filteredPeriodOrders].sort((a, b) => b.date.getTime() - a.date.getTime());

    // 3. Separate Itemized Table: CHAIRS / SEATING
    const chairRows: any[][] = [];
    let chairSeq = 1;
    sortedOrders.forEach((o) => {
      o.chairItems.forEach((it) => {
        chairRows.push([
          String(chairSeq++),
          o.orderNumber,
          o.date.toLocaleDateString('en-IN'),
          o.customer,
          o.employee,
          it.name,
          String(it.quantity),
          fmtRs(it.amount),
        ]);
      });
    });

    if (cursorY > 165) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFontSize(11);
    doc.setTextColor(91, 33, 182);
    doc.text(
      `1. Chairs / Seating Items (${categoryRevenueBreakdown.chairUnits} qty | ${fmtRs(categoryRevenueBreakdown.chairAmount)})`,
      14,
      cursorY
    );
    cursorY += 3;

    if (chairRows.length === 0) {
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No chair items recorded in this period.', 14, cursorY + 4);
      cursorY += 10;
    } else {
      chairRows.push([
        '',
        'TOTAL CHAIRS',
        '',
        '',
        '',
        `${chairRows.length} Line Items`,
        String(categoryRevenueBreakdown.chairUnits),
        fmtRs(categoryRevenueBreakdown.chairAmount),
      ]);
      autoTable(doc, {
        startY: cursorY,
        head: [['#', 'Order ID', 'Date', 'Customer', 'Employee', 'Chair Item Name', 'Qty', 'Amount (INR)']],
        body: chairRows,
        theme: 'striped',
        headStyles: { fillColor: [91, 33, 182], textColor: 255, fontSize: 7.8, fontStyle: 'bold' },
        styles: { fontSize: 7.8, cellPadding: 2 },
        columnStyles: {
          0: { halign: 'center', cellWidth: 10 },
          6: { halign: 'center', cellWidth: 14 },
          7: { halign: 'right' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.row.index === chairRows.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [237, 233, 254];
          }
        },
      });
      cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 9;
    }

    // 4. Separate Itemized Table: OTHER FURNITURE
    const otherRows: any[][] = [];
    let otherSeq = 1;
    sortedOrders.forEach((o) => {
      o.otherFurnitureItems.forEach((it) => {
        otherRows.push([
          String(otherSeq++),
          o.orderNumber,
          o.date.toLocaleDateString('en-IN'),
          o.customer,
          o.employee,
          it.name,
          String(it.quantity),
          fmtRs(it.amount),
        ]);
      });
    });

    if (cursorY > 165) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text(
      `2. Other Furniture Items (${categoryRevenueBreakdown.otherFurnitureUnits} qty | ${fmtRs(categoryRevenueBreakdown.otherFurnitureAmount)})`,
      14,
      cursorY
    );
    cursorY += 3;

    if (otherRows.length === 0) {
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No other furniture items recorded in this period.', 14, cursorY + 4);
    } else {
      otherRows.push([
        '',
        'TOTAL OTHER',
        '',
        '',
        '',
        `${otherRows.length} Line Items`,
        String(categoryRevenueBreakdown.otherFurnitureUnits),
        fmtRs(categoryRevenueBreakdown.otherFurnitureAmount),
      ]);
      autoTable(doc, {
        startY: cursorY,
        head: [['#', 'Order ID', 'Date', 'Customer', 'Employee', 'Furniture Item Name', 'Qty', 'Amount (INR)']],
        body: otherRows,
        theme: 'striped',
        headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 7.8, fontStyle: 'bold' },
        styles: { fontSize: 7.8, cellPadding: 2 },
        columnStyles: {
          0: { halign: 'center', cellWidth: 10 },
          6: { halign: 'center', cellWidth: 14 },
          7: { halign: 'right' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.row.index === otherRows.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [204, 251, 241];
          }
        },
      });
    }

    const empSlug = selectedEmployeeName
      ? `_${selectedEmployeeName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')}`
      : '';
    doc.save(`SRK_Chairs_vs_Other_Furniture${empSlug}_${periodSlug}.pdf`);
  };

  // Dedicated Excel Export: Last 3 Months (Month Summary, Employee Summary, All Orders, Chairs Items, Other Furniture Items)
  const exportLastThreeMonthsExcel = () => {
    const anchorYear = metricsGranularity === 'month' ? metricsYear : new Date().getFullYear();
    const anchorMonth = metricsGranularity === 'month' ? metricsMonth : new Date().getMonth();

    const targetMonths: { year: number; month: number; label: string; shortLabel: string }[] = [];
    for (let offset = 2; offset >= 0; offset--) {
      const dt = new Date(anchorYear, anchorMonth - offset, 1);
      targetMonths.push({
        year: dt.getFullYear(),
        month: dt.getMonth(),
        label: `${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`,
        shortLabel: `${MONTH_NAMES_SHORT[dt.getMonth()]}_${dt.getFullYear()}`,
      });
    }

    const monthKeySet = new Set(targetMonths.map((m) => `${m.year}-${m.month}`));
    const threeMonthOrders = parsedOrders
      .filter((o) => {
        if (!monthKeySet.has(`${o.year}-${o.month}`)) return false;
        if (selectedEmployeeKey && o.employeeKey !== selectedEmployeeKey) return false;
        return true;
      })
      .sort((a, b) => b.date.getTime() - a.date.getTime());

    if (threeMonthOrders.length === 0) {
      alert('No orders found in the last 3 months.');
      return;
    }

    const workbook = XLSX.utils.book_new();
    const fmtPct = (part: number, total: number) =>
      total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%';

    const total3mChairAmt = threeMonthOrders.reduce((s, o) => s + o.chairAmount, 0);
    const total3mOtherAmt = threeMonthOrders.reduce((s, o) => s + o.otherFurnitureAmount, 0);
    const total3mRevAmt = threeMonthOrders.reduce((s, o) => s + o.revenue, 0);

    // 1. 3-Month Summary sheet
    const monthSummaryRows: Record<string, any>[] = targetMonths.map((m) => {
      const mOrders = threeMonthOrders.filter((o) => o.year === m.year && o.month === m.month);
      const mChairAmt = mOrders.reduce((s, o) => s + o.chairAmount, 0);
      const mOtherAmt = mOrders.reduce((s, o) => s + o.otherFurnitureAmount, 0);
      const mRevAmt = mOrders.reduce((s, o) => s + o.revenue, 0);
      return {
        'Month': m.label,
        'Total Bills': mOrders.length,
        'Total Quantity': mOrders.reduce((s, o) => s + o.units, 0),
        'Chairs Qty': mOrders.reduce((s, o) => s + o.chairUnits, 0),
        'Chairs Amount (INR)': Math.round(mChairAmt),
        'Chairs %': fmtPct(mChairAmt, mRevAmt),
        'Other Furniture Qty': mOrders.reduce((s, o) => s + o.otherFurnitureUnits, 0),
        'Other Furniture Amount (INR)': Math.round(mOtherAmt),
        'Other Furniture %': fmtPct(mOtherAmt, mRevAmt),
        'Total Amount (INR)': Math.round(mRevAmt),
        'Received Amount (INR)': Math.round(mOrders.reduce((s, o) => s + o.receivedAmount, 0)),
        'Remaining Amount (INR)': Math.round(mOrders.reduce((s, o) => s + o.remainingAmount, 0)),
      };
    });
    monthSummaryRows.push({
      'Month': '3-MONTH TOTAL',
      'Total Bills': threeMonthOrders.length,
      'Total Quantity': threeMonthOrders.reduce((s, o) => s + o.units, 0),
      'Chairs Qty': threeMonthOrders.reduce((s, o) => s + o.chairUnits, 0),
      'Chairs Amount (INR)': Math.round(total3mChairAmt),
      'Chairs %': fmtPct(total3mChairAmt, total3mRevAmt),
      'Other Furniture Qty': threeMonthOrders.reduce((s, o) => s + o.otherFurnitureUnits, 0),
      'Other Furniture Amount (INR)': Math.round(total3mOtherAmt),
      'Other Furniture %': fmtPct(total3mOtherAmt, total3mRevAmt),
      'Total Amount (INR)': Math.round(total3mRevAmt),
      'Received Amount (INR)': Math.round(threeMonthOrders.reduce((s, o) => s + o.receivedAmount, 0)),
      'Remaining Amount (INR)': Math.round(threeMonthOrders.reduce((s, o) => s + o.remainingAmount, 0)),
    });
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(monthSummaryRows), '3-Month Summary');

    // 2. Employee Summary (Month-wise + Combined)
    const empMonthRows: Record<string, any>[] = [];
    targetMonths.forEach((m) => {
      const mOrders = threeMonthOrders.filter((o) => o.year === m.year && o.month === m.month);
      const empMap = new Map<string, ParsedMetricOrder[]>();
      mOrders.forEach((o) => {
        const list = empMap.get(o.employeeKey) || [];
        list.push(o);
        empMap.set(o.employeeKey, list);
      });
      Array.from(empMap.values())
        .sort((a, b) => b.length - a.length)
        .forEach((list) => {
          const bankTotals: Record<string, number> = {};
          list.forEach((o) => {
            Object.entries(o.receivedByBankMap).forEach(([b, amt]) => {
              bankTotals[b] = (bankTotals[b] || 0) + amt;
            });
          });
          const bankSummary =
            Object.entries(bankTotals)
              .filter(([, amt]) => amt > 0)
              .sort((a, b) => b[1] - a[1])
              .map(([b, amt]) => `${b}: Rs. ${Math.round(amt).toLocaleString('en-IN')}`)
              .join(' | ') || '-';
          const eChairAmt = list.reduce((s, o) => s + o.chairAmount, 0);
          const eOtherAmt = list.reduce((s, o) => s + o.otherFurnitureAmount, 0);
          const eRevAmt = list.reduce((s, o) => s + o.revenue, 0);
          empMonthRows.push({
            'Month': m.label,
            'Employee': list[0].employee,
            'Bill Count': list.length,
            'Total Quantity': list.reduce((s, o) => s + o.units, 0),
            'Chairs Qty': list.reduce((s, o) => s + o.chairUnits, 0),
            'Chairs Amount (INR)': Math.round(eChairAmt),
            'Chairs %': fmtPct(eChairAmt, eRevAmt),
            'Other Furniture Qty': list.reduce((s, o) => s + o.otherFurnitureUnits, 0),
            'Other Furniture Amount (INR)': Math.round(eOtherAmt),
            'Other Furniture %': fmtPct(eOtherAmt, eRevAmt),
            'Total Amount (INR)': Math.round(eRevAmt),
            'Received Amount (INR)': Math.round(list.reduce((s, o) => s + o.receivedAmount, 0)),
            'Received By Bank': bankSummary,
            'Remaining Amount (INR)': Math.round(list.reduce((s, o) => s + o.remainingAmount, 0)),
          });
        });
    });
    empMonthRows.push({
      'Month': '3-MONTH TOTAL',
      'Employee': 'ALL EMPLOYEES',
      'Bill Count': threeMonthOrders.length,
      'Total Quantity': threeMonthOrders.reduce((s, o) => s + o.units, 0),
      'Chairs Qty': threeMonthOrders.reduce((s, o) => s + o.chairUnits, 0),
      'Chairs Amount (INR)': Math.round(total3mChairAmt),
      'Chairs %': fmtPct(total3mChairAmt, total3mRevAmt),
      'Other Furniture Qty': threeMonthOrders.reduce((s, o) => s + o.otherFurnitureUnits, 0),
      'Other Furniture Amount (INR)': Math.round(total3mOtherAmt),
      'Other Furniture %': fmtPct(total3mOtherAmt, total3mRevAmt),
      'Total Amount (INR)': Math.round(total3mRevAmt),
      'Received Amount (INR)': Math.round(threeMonthOrders.reduce((s, o) => s + o.receivedAmount, 0)),
      'Received By Bank': '',
      'Remaining Amount (INR)': Math.round(threeMonthOrders.reduce((s, o) => s + o.remainingAmount, 0)),
    });
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(empMonthRows), 'Employee Summary');

    // 3. All Orders (Last 3 Months) — includes Per-Order Chair % & Other Furniture %
    const allOrderRows: Record<string, any>[] = threeMonthOrders.map((o, idx) => ({
      'S.No': idx + 1,
      'Month': `${MONTH_NAMES[o.month]} ${o.year}`,
      'Order ID': o.orderNumber,
      'Order Date': o.date.toLocaleDateString('en-IN'),
      'Customer Name': o.customer,
      'Employee': o.employee,
      'Quantity': o.units,
      'Chairs Qty': o.chairUnits,
      'Chairs Amount (INR)': Math.round(o.chairAmount),
      'Order Chair %': fmtPct(o.chairAmount, o.revenue),
      'Other Furniture Qty': o.otherFurnitureUnits,
      'Other Furniture Amount (INR)': Math.round(o.otherFurnitureAmount),
      'Order Other %': fmtPct(o.otherFurnitureAmount, o.revenue),
      'Amount (INR)': Math.round(o.revenue),
      'Received Amount (INR)': Math.round(o.receivedAmount),
      'Received In (Bank)': formatBankMapSummary(o.receivedByBankMap, 'Rs. '),
      'Remaining Amount (INR)': Math.round(o.remainingAmount),
      'Payment Status': o.paymentStatus,
    }));
    allOrderRows.push({
      'S.No': '',
      'Month': 'TOTAL',
      'Order ID': `${threeMonthOrders.length} Orders`,
      'Order Date': '',
      'Customer Name': '',
      'Employee': '',
      'Quantity': threeMonthOrders.reduce((s, o) => s + o.units, 0),
      'Chairs Qty': threeMonthOrders.reduce((s, o) => s + o.chairUnits, 0),
      'Chairs Amount (INR)': Math.round(total3mChairAmt),
      'Order Chair %': fmtPct(total3mChairAmt, total3mRevAmt),
      'Other Furniture Qty': threeMonthOrders.reduce((s, o) => s + o.otherFurnitureUnits, 0),
      'Other Furniture Amount (INR)': Math.round(total3mOtherAmt),
      'Order Other %': fmtPct(total3mOtherAmt, total3mRevAmt),
      'Amount (INR)': Math.round(total3mRevAmt),
      'Received Amount (INR)': Math.round(threeMonthOrders.reduce((s, o) => s + o.receivedAmount, 0)),
      'Received In (Bank)': '',
      'Remaining Amount (INR)': Math.round(threeMonthOrders.reduce((s, o) => s + o.remainingAmount, 0)),
      'Payment Status': '',
    });
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(allOrderRows), 'All Orders (3 Months)');

    // 4. Separate Chairs Items sheet (includes % of Order & % of Total Chair Sales)
    const chairItemRows: Record<string, any>[] = [];
    let cIdx = 1;
    threeMonthOrders.forEach((o) => {
      o.chairItems.forEach((it) => {
        chairItemRows.push({
          'S.No': cIdx++,
          'Month': `${MONTH_NAMES[o.month]} ${o.year}`,
          'Order ID': o.orderNumber,
          'Order Date': o.date.toLocaleDateString('en-IN'),
          'Customer Name': o.customer,
          'Employee': o.employee,
          'Chair Item Name': it.name,
          'Quantity': it.quantity,
          'Amount (INR)': Math.round(it.amount),
          '% of Order': fmtPct(it.amount, o.revenue),
          'Order Total Chair %': fmtPct(o.chairAmount, o.revenue),
        });
      });
    });
    chairItemRows.push({
      'S.No': '',
      'Month': 'TOTAL CHAIRS',
      'Order ID': '',
      'Order Date': '',
      'Customer Name': '',
      'Employee': '',
      'Chair Item Name': `${chairItemRows.length} Line Items`,
      'Quantity': threeMonthOrders.reduce((s, o) => s + o.chairUnits, 0),
      'Amount (INR)': Math.round(total3mChairAmt),
      '% of Order': fmtPct(total3mChairAmt, total3mRevAmt),
      'Order Total Chair %': fmtPct(total3mChairAmt, total3mRevAmt),
    });
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(chairItemRows), 'Chairs Items');

    // 5. Separate Other Furniture Items sheet
    const otherItemRows: Record<string, any>[] = [];
    let oIdx = 1;
    threeMonthOrders.forEach((o) => {
      o.otherFurnitureItems.forEach((it) => {
        otherItemRows.push({
          'S.No': oIdx++,
          'Month': `${MONTH_NAMES[o.month]} ${o.year}`,
          'Order ID': o.orderNumber,
          'Order Date': o.date.toLocaleDateString('en-IN'),
          'Customer Name': o.customer,
          'Employee': o.employee,
          'Furniture Item Name': it.name,
          'Quantity': it.quantity,
          'Amount (INR)': Math.round(it.amount),
          '% of Order': fmtPct(it.amount, o.revenue),
        });
      });
    });
    otherItemRows.push({
      'S.No': '',
      'Month': 'TOTAL OTHER',
      'Order ID': '',
      'Order Date': '',
      'Customer Name': '',
      'Employee': '',
      'Furniture Item Name': `${otherItemRows.length} Line Items`,
      'Quantity': threeMonthOrders.reduce((s, o) => s + o.otherFurnitureUnits, 0),
      'Amount (INR)': Math.round(total3mOtherAmt),
      '% of Order': fmtPct(total3mOtherAmt, total3mRevAmt),
    });
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(otherItemRows), 'Other Furniture Items');

    const spanTag = `${targetMonths[0].shortLabel}_to_${targetMonths[2].shortLabel}`;
    const empTag = selectedEmployeeName
      ? `_${selectedEmployeeName.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')}`
      : '';
    XLSX.writeFile(workbook, `SRK_Last_3_Months_Report${empTag}_${spanTag}.xlsx`);
  };

  // Monthly Dispatched Report Data
  const monthlyDispatchReport = useMemo(() => {
    const matchesMonth = (dt: Date | null) =>
      Boolean(dt && dt.getFullYear() === dispatchReportYear && dt.getMonth() === dispatchReportMonth);

    const dispatchedOrders = parsedOrders
      .filter((o) => {
        if (!o.isDispatched) return false;
        if (dispatchDateBasis === 'same_month') {
          return matchesMonth(o.date) && matchesMonth(o.dispatchDate);
        }
        const refDate = dispatchDateBasis === 'dispatch_date' ? o.dispatchDate : o.date;
        return matchesMonth(refDate);
      })
      .sort((a, b) => {
        const da = (a.dispatchDate || a.date).getTime();
        const db = (b.dispatchDate || b.date).getTime();
        return db - da;
      });

    const monthOrderedAll = parsedOrders.filter((o) => matchesMonth(o.date));
    const monthPendingOrders = monthOrderedAll.filter((o) => !o.isDispatched);

    const fullCount = dispatchedOrders.filter((o) => o.dispatchState === 'Full Dispatched').length;
    const partialCount = dispatchedOrders.filter((o) => o.dispatchState === 'Partial Dispatched').length;
    const totalDispatchedAmount = dispatchedOrders.reduce((s, o) => s + o.dispatchedAmount, 0);
    const totalOrderValueOfDispatched = dispatchedOrders.reduce((s, o) => s + o.revenue, 0);
    const totalPartialPendingAmount = dispatchedOrders.reduce((s, o) => s + o.pendingDispatchAmount, 0);
    const totalDispatchedUnits = dispatchedOrders.reduce((s, o) => s + o.dispatchedUnits, 0);
    const totalOrderedUnitsOnDispatched = dispatchedOrders.reduce((s, o) => s + o.units, 0);
    const totalDispatchedChairAmount = dispatchedOrders.reduce((s, o) => s + o.dispatchedChairAmount, 0);
    const totalDispatchedChairUnits = dispatchedOrders.reduce((s, o) => s + o.dispatchedChairUnits, 0);
    const dispatchedOrdersWithChairs = dispatchedOrders.filter((o) => o.dispatchedChairUnits > 0 || o.dispatchedChairAmount > 0).length;
    const totalDispatchedOtherAmount = dispatchedOrders.reduce((s, o) => s + o.dispatchedOtherAmount, 0);
    const totalDispatchedOtherUnits = dispatchedOrders.reduce((s, o) => s + o.dispatchedOtherUnits, 0);
    const dispatchedOrdersWithOther = dispatchedOrders.filter((o) => o.dispatchedOtherUnits > 0 || o.dispatchedOtherAmount > 0).length;
    const dispatchedChairPct = totalDispatchedAmount > 0 ? (totalDispatchedChairAmount / totalDispatchedAmount) * 100 : 0;
    const dispatchedOtherPct = totalDispatchedAmount > 0 ? (totalDispatchedOtherAmount / totalDispatchedAmount) * 100 : 0;
    const monthPendingAmount = monthPendingOrders.reduce((s, o) => s + o.revenue, 0);
    const monthPendingUnits = monthPendingOrders.reduce((s, o) => s + o.units, 0);

    const empMap = new Map<string, {
      key: string;
      name: string;
      dispatchedOrders: number;
      fullCount: number;
      partialCount: number;
      dispatchedUnits: number;
      dispatchedAmount: number;
      dispatchedChairUnits: number;
      dispatchedChairAmount: number;
      dispatchedOtherUnits: number;
      dispatchedOtherAmount: number;
      pendingAmount: number;
    }>();

    dispatchedOrders.forEach((o) => {
      const existing = empMap.get(o.employeeKey);
      if (existing) {
        existing.dispatchedOrders += 1;
        if (o.dispatchState === 'Full Dispatched') existing.fullCount += 1;
        else existing.partialCount += 1;
        existing.dispatchedUnits += o.dispatchedUnits;
        existing.dispatchedAmount += o.dispatchedAmount;
        existing.dispatchedChairUnits += o.dispatchedChairUnits;
        existing.dispatchedChairAmount += o.dispatchedChairAmount;
        existing.dispatchedOtherUnits += o.dispatchedOtherUnits;
        existing.dispatchedOtherAmount += o.dispatchedOtherAmount;
        existing.pendingAmount += o.pendingDispatchAmount;
      } else {
        empMap.set(o.employeeKey, {
          key: o.employeeKey,
          name: o.employee,
          dispatchedOrders: 1,
          fullCount: o.dispatchState === 'Full Dispatched' ? 1 : 0,
          partialCount: o.dispatchState === 'Partial Dispatched' ? 1 : 0,
          dispatchedUnits: o.dispatchedUnits,
          dispatchedAmount: o.dispatchedAmount,
          dispatchedChairUnits: o.dispatchedChairUnits,
          dispatchedChairAmount: o.dispatchedChairAmount,
          dispatchedOtherUnits: o.dispatchedOtherUnits,
          dispatchedOtherAmount: o.dispatchedOtherAmount,
          pendingAmount: o.pendingDispatchAmount,
        });
      }
    });

    const byEmployee = Array.from(empMap.values()).sort(
      (a, b) => b.dispatchedAmount - a.dispatchedAmount || b.dispatchedOrders - a.dispatchedOrders
    );

    const monthLabel = `${MONTH_NAMES[dispatchReportMonth]} ${dispatchReportYear}`;

    return {
      monthLabel,
      dispatchedOrders,
      fullCount,
      partialCount,
      totalDispatchedOrders: dispatchedOrders.length,
      totalDispatchedAmount,
      totalOrderValueOfDispatched,
      totalPartialPendingAmount,
      totalDispatchedUnits,
      totalOrderedUnitsOnDispatched,
      totalDispatchedChairAmount,
      totalDispatchedChairUnits,
      dispatchedOrdersWithChairs,
      dispatchedChairPct,
      totalDispatchedOtherAmount,
      totalDispatchedOtherUnits,
      dispatchedOrdersWithOther,
      dispatchedOtherPct,
      monthOrderedCount: monthOrderedAll.length,
      monthPendingOrders,
      monthPendingAmount,
      monthPendingUnits,
      byEmployee,
    };
  }, [parsedOrders, dispatchReportYear, dispatchReportMonth, dispatchDateBasis]);

  const exportMonthlyDispatchedExcel = () => {
    const r = monthlyDispatchReport;
    if (r.dispatchedOrders.length === 0) {
      alert(`No dispatched orders found for ${r.monthLabel}.`);
      return;
    }

    const fmtPct = (part: number, total: number) =>
      total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%';

    const workbook = XLSX.utils.book_new();

    // 1. Dispatch Summary (includes separate Chairs vs Other Furniture totals)
    const summaryRows: Record<string, any>[] = [
      { Metric: 'Report Month', Value: r.monthLabel },
      { Metric: 'Date Basis', Value: dispatchDateBasis === 'same_month' ? 'Booked & Dispatched in Same Month' : dispatchDateBasis === 'dispatch_date' ? 'Dispatch / Delivery Date' : 'Order Date' },
      { Metric: 'Total Dispatched Orders', Value: r.totalDispatchedOrders },
      { Metric: 'Full Dispatched Orders', Value: r.fullCount },
      { Metric: 'Partial Dispatched Orders', Value: r.partialCount },
      { Metric: 'Total Dispatched Quantity (Units)', Value: r.totalDispatchedUnits },
      { Metric: 'Total Dispatched Amount (INR)', Value: Math.round(r.totalDispatchedAmount) },
      { Metric: 'Dispatched Chairs Qty', Value: r.totalDispatchedChairUnits },
      { Metric: 'Dispatched Chairs Amount (INR)', Value: Math.round(r.totalDispatchedChairAmount) },
      { Metric: 'Dispatched Chairs %', Value: `${r.dispatchedChairPct.toFixed(1)}%` },
      { Metric: 'Dispatched Other Furniture Qty', Value: r.totalDispatchedOtherUnits },
      { Metric: 'Dispatched Other Furniture Amount (INR)', Value: Math.round(r.totalDispatchedOtherAmount) },
      { Metric: 'Dispatched Other Furniture %', Value: `${r.dispatchedOtherPct.toFixed(1)}%` },
      { Metric: 'Remaining on Partial Dispatches (INR)', Value: Math.round(r.totalPartialPendingAmount) },
      { Metric: `Undispatched Orders Placed in ${r.monthLabel}`, Value: r.monthPendingOrders.length },
      { Metric: `Undispatched Value Placed in ${r.monthLabel} (INR)`, Value: Math.round(r.monthPendingAmount) },
    ];
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(summaryRows), 'Dispatch Summary');

    // 2. Employee-wise Dispatched Summary
    const empRows: Record<string, any>[] = r.byEmployee.map((e, idx) => ({
      'S.No': idx + 1,
      'Employee': e.name,
      'Dispatched Orders': e.dispatchedOrders,
      'Full Dispatched': e.fullCount,
      'Partial Dispatched': e.partialCount,
      'Dispatched Qty': e.dispatchedUnits,
      'Chairs Disp. Qty': e.dispatchedChairUnits,
      'Chairs Disp. Amt (INR)': Math.round(e.dispatchedChairAmount),
      'Chairs %': fmtPct(e.dispatchedChairAmount, e.dispatchedAmount),
      'Other Furn. Disp. Qty': e.dispatchedOtherUnits,
      'Other Furn. Disp. Amt (INR)': Math.round(e.dispatchedOtherAmount),
      'Other Furn. %': fmtPct(e.dispatchedOtherAmount, e.dispatchedAmount),
      'Dispatched Amount (INR)': Math.round(e.dispatchedAmount),
      'Pending Dispatch Amt (INR)': Math.round(e.pendingAmount),
    }));
    empRows.push({
      'S.No': '',
      'Employee': 'TOTAL',
      'Dispatched Orders': r.totalDispatchedOrders,
      'Full Dispatched': r.fullCount,
      'Partial Dispatched': r.partialCount,
      'Dispatched Qty': r.totalDispatchedUnits,
      'Chairs Disp. Qty': r.totalDispatchedChairUnits,
      'Chairs Disp. Amt (INR)': Math.round(r.totalDispatchedChairAmount),
      'Chairs %': fmtPct(r.totalDispatchedChairAmount, r.totalDispatchedAmount),
      'Other Furn. Disp. Qty': r.totalDispatchedOtherUnits,
      'Other Furn. Disp. Amt (INR)': Math.round(r.totalDispatchedOtherAmount),
      'Other Furn. %': fmtPct(r.totalDispatchedOtherAmount, r.totalDispatchedAmount),
      'Dispatched Amount (INR)': Math.round(r.totalDispatchedAmount),
      'Pending Dispatch Amt (INR)': Math.round(r.totalPartialPendingAmount),
    });
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(empRows), 'By Employee');

    // 3. Dispatched Orders Detail
    const orderRows: Record<string, any>[] = r.dispatchedOrders.map((o, idx) => ({
      'S.No': idx + 1,
      'Order ID': o.orderNumber,
      'Order Date': o.date.toLocaleDateString('en-IN'),
      'Dispatch Date': (o.dispatchDate || o.date).toLocaleDateString('en-IN'),
      'Customer Name': o.customer,
      'Employee': o.employee,
      'Dispatch Status': o.dispatchState,
      'Workflow Status': o.orderStatus,
      'Total Qty': o.units,
      'Dispatched Qty': o.dispatchedUnits,
      'Pending Qty': o.pendingUnits,
      'Chairs Disp. Qty': o.dispatchedChairUnits,
      'Chairs Disp. Amt (INR)': Math.round(o.dispatchedChairAmount),
      'Order Chair %': fmtPct(o.dispatchedChairAmount, o.dispatchedAmount),
      'Other Furn. Disp. Qty': o.dispatchedOtherUnits,
      'Other Furn. Disp. Amt (INR)': Math.round(o.dispatchedOtherAmount),
      'Order Other %': fmtPct(o.dispatchedOtherAmount, o.dispatchedAmount),
      'Order Amount (INR)': Math.round(o.revenue),
      'Dispatched Amount (INR)': Math.round(o.dispatchedAmount),
      'Pending Dispatch Amt (INR)': Math.round(o.pendingDispatchAmount),
      'Challan No': o.challanNumbers || '-',
      'Vehicle No': o.vehicleNumber || '-',
      'Driver': o.driverName || '-',
      'Dispatch Address': o.dispatchAddress || '-',
    }));
    orderRows.push({
      'S.No': '',
      'Order ID': 'TOTAL',
      'Order Date': '',
      'Dispatch Date': '',
      'Customer Name': `${r.totalDispatchedOrders} Dispatched Orders`,
      'Employee': '',
      'Dispatch Status': '',
      'Workflow Status': '',
      'Total Qty': r.totalOrderedUnitsOnDispatched,
      'Dispatched Qty': r.totalDispatchedUnits,
      'Pending Qty': Math.max(0, r.totalOrderedUnitsOnDispatched - r.totalDispatchedUnits),
      'Chairs Disp. Qty': r.totalDispatchedChairUnits,
      'Chairs Disp. Amt (INR)': Math.round(r.totalDispatchedChairAmount),
      'Order Chair %': fmtPct(r.totalDispatchedChairAmount, r.totalDispatchedAmount),
      'Other Furn. Disp. Qty': r.totalDispatchedOtherUnits,
      'Other Furn. Disp. Amt (INR)': Math.round(r.totalDispatchedOtherAmount),
      'Order Other %': fmtPct(r.totalDispatchedOtherAmount, r.totalDispatchedAmount),
      'Order Amount (INR)': Math.round(r.totalOrderValueOfDispatched),
      'Dispatched Amount (INR)': Math.round(r.totalDispatchedAmount),
      'Pending Dispatch Amt (INR)': Math.round(r.totalPartialPendingAmount),
      'Challan No': '',
      'Vehicle No': '',
      'Driver': '',
      'Dispatch Address': '',
    });
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(orderRows), 'Dispatched Orders');

    // 4. Separate Sheet: Dispatched Chairs Items
    const dispChairRows: Record<string, any>[] = [];
    let dcIdx = 1;
    r.dispatchedOrders.forEach((o) => {
      o.dispatchedChairItems.forEach((it) => {
        dispChairRows.push({
          'S.No': dcIdx++,
          'Order ID': o.orderNumber,
          'Dispatch Date': (o.dispatchDate || o.date).toLocaleDateString('en-IN'),
          'Customer Name': o.customer,
          'Employee': o.employee,
          'Chair Item Name': it.name,
          'Dispatched Qty': it.quantity,
          'Dispatched Amount (INR)': Math.round(it.amount),
          '% of Order Dispatch': fmtPct(it.amount, o.dispatchedAmount),
        });
      });
    });
    dispChairRows.push({
      'S.No': '',
      'Order ID': 'TOTAL CHAIRS',
      'Dispatch Date': '',
      'Customer Name': '',
      'Employee': '',
      'Chair Item Name': `${dispChairRows.length} Line Items`,
      'Dispatched Qty': r.totalDispatchedChairUnits,
      'Dispatched Amount (INR)': Math.round(r.totalDispatchedChairAmount),
      '% of Order Dispatch': fmtPct(r.totalDispatchedChairAmount, r.totalDispatchedAmount),
    });
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(dispChairRows), 'Dispatched Chairs');

    // 5. Separate Sheet: Dispatched Other Furniture Items
    const dispOtherRows: Record<string, any>[] = [];
    let doIdx = 1;
    r.dispatchedOrders.forEach((o) => {
      o.dispatchedOtherItems.forEach((it) => {
        dispOtherRows.push({
          'S.No': doIdx++,
          'Order ID': o.orderNumber,
          'Dispatch Date': (o.dispatchDate || o.date).toLocaleDateString('en-IN'),
          'Customer Name': o.customer,
          'Employee': o.employee,
          'Furniture Item Name': it.name,
          'Dispatched Qty': it.quantity,
          'Dispatched Amount (INR)': Math.round(it.amount),
          '% of Order Dispatch': fmtPct(it.amount, o.dispatchedAmount),
        });
      });
    });
    dispOtherRows.push({
      'S.No': '',
      'Order ID': 'TOTAL FURNITURE',
      'Dispatch Date': '',
      'Customer Name': '',
      'Employee': '',
      'Furniture Item Name': `${dispOtherRows.length} Line Items`,
      'Dispatched Qty': r.totalDispatchedOtherUnits,
      'Dispatched Amount (INR)': Math.round(r.totalDispatchedOtherAmount),
      '% of Order Dispatch': fmtPct(r.totalDispatchedOtherAmount, r.totalDispatchedAmount),
    });
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(dispOtherRows), 'Dispatched Furniture');

    const slug = `${MONTH_NAMES_SHORT[dispatchReportMonth]}_${dispatchReportYear}`;
    XLSX.writeFile(workbook, `SRK_Dispatched_Report_${slug}.xlsx`);
  };

  const exportMonthlyDispatchedPDF = () => {
    const r = monthlyDispatchReport;
    if (r.dispatchedOrders.length === 0) {
      alert(`No dispatched orders found for ${r.monthLabel}.`);
      return;
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fmtRs = (n: number) => `Rs. ${Math.round(n).toLocaleString('en-IN')}`;
    const basisLabel =
      dispatchDateBasis === 'same_month'
        ? 'Booked & Dispatched Same Month'
        : dispatchDateBasis === 'dispatch_date'
          ? 'By Dispatch Date'
          : 'By Order Date';

    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(`SRK Modular — Monthly Dispatched Report (${r.monthLabel})`, 14, 15);
    doc.setFontSize(9.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${basisLabel}   |   Orders: ${r.totalDispatchedOrders} (${r.fullCount} Full, ${r.partialCount} Partial)   |   Total Qty: ${r.totalDispatchedUnits} (Chairs: ${r.totalDispatchedChairUnits}, Furn: ${r.totalDispatchedOtherUnits})   |   Total Dispatched: ${fmtRs(r.totalDispatchedAmount)}`,
      14,
      21
    );

    // 1. Dispatched Chairs vs Other Furniture Summary
    autoTable(doc, {
      startY: 26,
      head: [['Dispatched Category', 'Orders', 'Dispatched Qty', 'Dispatched Amount (INR)', 'Share %']],
      body: [
        [
          'Chairs / Seating',
          String(r.dispatchedOrdersWithChairs),
          String(r.totalDispatchedChairUnits),
          fmtRs(r.totalDispatchedChairAmount),
          `${r.dispatchedChairPct.toFixed(1)}%`,
        ],
        [
          'Other Furniture (Tables, Workstations, Storage & More)',
          String(r.dispatchedOrdersWithOther),
          String(r.totalDispatchedOtherUnits),
          fmtRs(r.totalDispatchedOtherAmount),
          `${r.dispatchedOtherPct.toFixed(1)}%`,
        ],
        [
          'TOTAL DISPATCHED',
          String(r.totalDispatchedOrders),
          String(r.totalDispatchedUnits),
          fmtRs(r.totalDispatchedAmount),
          '100.0%',
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [91, 33, 182], textColor: 255, fontSize: 8.2, fontStyle: 'bold' },
      styles: { fontSize: 8.2, cellPadding: 2.2 },
      columnStyles: {
        1: { halign: 'center' },
        2: { halign: 'center' },
        3: { halign: 'right' },
        4: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === 2) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [241, 245, 249];
        }
      },
    });

    let cursorY = ((doc as any).lastAutoTable?.finalY || 52) + 7;

    // 2. Employee Summary
    autoTable(doc, {
      startY: cursorY,
      head: [['Employee', 'Orders', 'Full/Part', 'Total Qty', 'Chair Qty', 'Chairs Disp.', 'Furn. Qty', 'Other Furn. Disp.', 'Total Dispatched', 'Pending Amt']],
      body: [
        ...r.byEmployee.map((e) => [
          e.name,
          String(e.dispatchedOrders),
          `${e.fullCount}/${e.partialCount}`,
          String(e.dispatchedUnits),
          String(e.dispatchedChairUnits),
          fmtRs(e.dispatchedChairAmount),
          String(e.dispatchedOtherUnits),
          fmtRs(e.dispatchedOtherAmount),
          fmtRs(e.dispatchedAmount),
          fmtRs(e.pendingAmount),
        ]),
        [
          'TOTAL',
          String(r.totalDispatchedOrders),
          `${r.fullCount}/${r.partialCount}`,
          String(r.totalDispatchedUnits),
          String(r.totalDispatchedChairUnits),
          fmtRs(r.totalDispatchedChairAmount),
          String(r.totalDispatchedOtherUnits),
          fmtRs(r.totalDispatchedOtherAmount),
          fmtRs(r.totalDispatchedAmount),
          fmtRs(r.totalPartialPendingAmount),
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [14, 116, 144], textColor: 255, fontSize: 7.5, fontStyle: 'bold' },
      styles: { fontSize: 7.5, cellPadding: 2 },
      columnStyles: {
        1: { halign: 'center' },
        2: { halign: 'center' },
        3: { halign: 'center' },
        4: { halign: 'center' },
        5: { halign: 'right' },
        6: { halign: 'center' },
        7: { halign: 'right' },
        8: { halign: 'right' },
        9: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === r.byEmployee.length) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [241, 245, 249];
        }
      },
    });

    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 8;

    // 3. Dispatched Orders Table (with dedicated Chair Qty & Furniture Qty columns)
    autoTable(doc, {
      startY: cursorY,
      head: [['#', 'Order ID', 'Disp. Date', 'Customer', 'Employee', 'Status', 'Total Qty', 'Chair Qty', 'Chairs Amt', 'Furn. Qty', 'Other Furn.', 'Dispatched Amt', 'Pending Amt']],
      body: [
        ...r.dispatchedOrders.map((o, idx) => [
          String(idx + 1),
          o.orderNumber,
          (o.dispatchDate || o.date).toLocaleDateString('en-IN'),
          o.customer,
          o.employee,
          o.dispatchState === 'Full Dispatched' ? 'Full' : 'Partial',
          `${o.dispatchedUnits}/${o.units}`,
          String(o.dispatchedChairUnits),
          o.dispatchedChairAmount > 0 ? fmtRs(o.dispatchedChairAmount) : '-',
          String(o.dispatchedOtherUnits),
          o.dispatchedOtherAmount > 0 ? fmtRs(o.dispatchedOtherAmount) : '-',
          fmtRs(o.dispatchedAmount),
          fmtRs(o.pendingDispatchAmount),
        ]),
        [
          '',
          'TOTAL',
          '',
          `${r.totalDispatchedOrders} Orders`,
          '',
          '',
          `${r.totalDispatchedUnits}/${r.totalOrderedUnitsOnDispatched}`,
          String(r.totalDispatchedChairUnits),
          fmtRs(r.totalDispatchedChairAmount),
          String(r.totalDispatchedOtherUnits),
          fmtRs(r.totalDispatchedOtherAmount),
          fmtRs(r.totalDispatchedAmount),
          fmtRs(r.totalPartialPendingAmount),
        ],
      ],
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 6.8, fontStyle: 'bold' },
      styles: { fontSize: 6.8, cellPadding: 1.6 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 7 },
        5: { halign: 'center', cellWidth: 12 },
        6: { halign: 'center', cellWidth: 13 },
        7: { halign: 'center', cellWidth: 12 },
        8: { halign: 'right' },
        9: { halign: 'center', cellWidth: 12 },
        10: { halign: 'right' },
        11: { halign: 'right' },
        12: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === r.dispatchedOrders.length) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [226, 232, 240];
        }
      },
    });

    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 9;

    // 4. Separate Itemized Table: DISPATCHED CHAIRS
    const dispChairRows: any[][] = [];
    let cSeq = 1;
    r.dispatchedOrders.forEach((o) => {
      o.dispatchedChairItems.forEach((it) => {
        dispChairRows.push([
          String(cSeq++),
          o.orderNumber,
          (o.dispatchDate || o.date).toLocaleDateString('en-IN'),
          o.customer,
          o.employee,
          it.name,
          String(it.quantity),
          fmtRs(it.amount),
        ]);
      });
    });

    if (cursorY > 165) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFontSize(11);
    doc.setTextColor(91, 33, 182);
    doc.text(
      `1. Dispatched Chairs / Seating Items (${r.totalDispatchedChairUnits} qty | ${fmtRs(r.totalDispatchedChairAmount)} | ${r.dispatchedChairPct.toFixed(1)}%)`,
      14,
      cursorY
    );
    cursorY += 3;

    if (dispChairRows.length === 0) {
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No chairs dispatched in this month.', 14, cursorY + 4);
      cursorY += 10;
    } else {
      dispChairRows.push([
        '',
        'TOTAL CHAIRS',
        '',
        '',
        '',
        `${dispChairRows.length} Line Items`,
        String(r.totalDispatchedChairUnits),
        fmtRs(r.totalDispatchedChairAmount),
      ]);
      autoTable(doc, {
        startY: cursorY,
        head: [['#', 'Order ID', 'Dispatch Date', 'Customer', 'Employee', 'Chair Item Name', 'Disp. Qty', 'Dispatched Amt']],
        body: dispChairRows,
        theme: 'striped',
        headStyles: { fillColor: [91, 33, 182], textColor: 255, fontSize: 7.5, fontStyle: 'bold' },
        styles: { fontSize: 7.5, cellPadding: 1.9 },
        columnStyles: {
          0: { halign: 'center', cellWidth: 9 },
          6: { halign: 'center', cellWidth: 16 },
          7: { halign: 'right' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.row.index === dispChairRows.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [237, 233, 254];
          }
        },
      });
      cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 9;
    }

    // 5. Separate Itemized Table: DISPATCHED OTHER FURNITURE
    const dispOtherRows: any[][] = [];
    let oSeq = 1;
    r.dispatchedOrders.forEach((o) => {
      o.dispatchedOtherItems.forEach((it) => {
        dispOtherRows.push([
          String(oSeq++),
          o.orderNumber,
          (o.dispatchDate || o.date).toLocaleDateString('en-IN'),
          o.customer,
          o.employee,
          it.name,
          String(it.quantity),
          fmtRs(it.amount),
        ]);
      });
    });

    if (cursorY > 165) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text(
      `2. Dispatched Other Furniture Items (${r.totalDispatchedOtherUnits} qty | ${fmtRs(r.totalDispatchedOtherAmount)} | ${r.dispatchedOtherPct.toFixed(1)}%)`,
      14,
      cursorY
    );
    cursorY += 3;

    if (dispOtherRows.length === 0) {
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No other furniture items dispatched in this month.', 14, cursorY + 4);
    } else {
      dispOtherRows.push([
        '',
        'TOTAL FURNITURE',
        '',
        '',
        '',
        `${dispOtherRows.length} Line Items`,
        String(r.totalDispatchedOtherUnits),
        fmtRs(r.totalDispatchedOtherAmount),
      ]);
      autoTable(doc, {
        startY: cursorY,
        head: [['#', 'Order ID', 'Dispatch Date', 'Customer', 'Employee', 'Furniture Item Name', 'Disp. Qty', 'Dispatched Amt']],
        body: dispOtherRows,
        theme: 'striped',
        headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 7.5, fontStyle: 'bold' },
        styles: { fontSize: 7.5, cellPadding: 1.9 },
        columnStyles: {
          0: { halign: 'center', cellWidth: 9 },
          6: { halign: 'center', cellWidth: 16 },
          7: { halign: 'right' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.row.index === dispOtherRows.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [204, 251, 241];
          }
        },
      });
    }

    const slug = `${MONTH_NAMES_SHORT[dispatchReportMonth]}_${dispatchReportYear}`;
    doc.save(`SRK_Dispatched_Report_${slug}.pdf`);
  };

  // Dedicated 3-Month Dispatched Report PDF (Chairs & Other Furniture separated)
  const exportThreeMonthDispatchedPDF = () => {
    const targetMonths: { year: number; month: number; label: string; shortLabel: string }[] = [];
    for (let offset = 2; offset >= 0; offset--) {
      const dt = new Date(dispatchReportYear, dispatchReportMonth - offset, 1);
      targetMonths.push({
        year: dt.getFullYear(),
        month: dt.getMonth(),
        label: `${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`,
        shortLabel: `${MONTH_NAMES_SHORT[dt.getMonth()]}_${dt.getFullYear()}`,
      });
    }

    const monthKeySet = new Set(targetMonths.map((m) => `${m.year}-${m.month}`));
    const getRefDate = (o: ParsedMetricOrder) =>
      dispatchDateBasis === 'dispatch_date' ? o.dispatchDate : o.date;

    const orders3m = parsedOrders
      .filter((o) => {
        if (!o.isDispatched) return false;
        const dt = getRefDate(o);
        return Boolean(dt && monthKeySet.has(`${dt.getFullYear()}-${dt.getMonth()}`));
      })
      .sort((a, b) => ((b.dispatchDate || b.date).getTime() - (a.dispatchDate || a.date).getTime()));

    if (orders3m.length === 0) {
      alert(`No dispatched orders found across ${targetMonths[0].label} – ${targetMonths[2].label}.`);
      return;
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fmtRs = (n: number) => `Rs. ${Math.round(n).toLocaleString('en-IN')}`;
    const fmtPct = (part: number, total: number) =>
      total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%';
    const basisLabel =
      dispatchDateBasis === 'same_month'
        ? 'Booked & Dispatched Same Month'
        : dispatchDateBasis === 'dispatch_date'
          ? 'By Dispatch Date'
          : 'By Order Date';
    const spanTitle = `${targetMonths[0].label} — ${targetMonths[2].label}`;

    const totOrders = orders3m.length;
    const totFull = orders3m.filter((o) => o.dispatchState === 'Full Dispatched').length;
    const totPartial = orders3m.filter((o) => o.dispatchState === 'Partial Dispatched').length;
    const totDispQty = orders3m.reduce((s, o) => s + o.dispatchedUnits, 0);
    const totOrdQty = orders3m.reduce((s, o) => s + o.units, 0);
    const totDispAmt = orders3m.reduce((s, o) => s + o.dispatchedAmount, 0);
    const totPendingAmt = orders3m.reduce((s, o) => s + o.pendingDispatchAmount, 0);
    const totChairQty = orders3m.reduce((s, o) => s + o.dispatchedChairUnits, 0);
    const totChairAmt = orders3m.reduce((s, o) => s + o.dispatchedChairAmount, 0);
    const totOtherQty = orders3m.reduce((s, o) => s + o.dispatchedOtherUnits, 0);
    const totOtherAmt = orders3m.reduce((s, o) => s + o.dispatchedOtherAmount, 0);

    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(`SRK Modular — 3-Month Dispatched Report (${spanTitle})`, 14, 15);
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${basisLabel}  |  Orders: ${totOrders} (${totFull}F/${totPartial}P)  |  Dispatched: ${fmtRs(totDispAmt)}  |  Chairs: ${totChairQty} qty / ${fmtRs(totChairAmt)} (${fmtPct(totChairAmt, totDispAmt)})  |  Furniture: ${totOtherQty} qty / ${fmtRs(totOtherAmt)} (${fmtPct(totOtherAmt, totDispAmt)})`,
      14,
      21
    );

    // 1. Month-by-Month 3-Month Summary Table (with dedicated Chair Qty & Furniture Qty columns)
    const monthRows = targetMonths.map((m) => {
      const list = orders3m.filter((o) => {
        const dt = getRefDate(o);
        return Boolean(dt && dt.getFullYear() === m.year && dt.getMonth() === m.month);
      });
      const mFull = list.filter((o) => o.dispatchState === 'Full Dispatched').length;
      const mPartial = list.filter((o) => o.dispatchState === 'Partial Dispatched').length;
      const mDispAmt = list.reduce((s, o) => s + o.dispatchedAmount, 0);
      const mChairAmt = list.reduce((s, o) => s + o.dispatchedChairAmount, 0);
      const mChairQty = list.reduce((s, o) => s + o.dispatchedChairUnits, 0);
      const mOtherAmt = list.reduce((s, o) => s + o.dispatchedOtherAmount, 0);
      const mOtherQty = list.reduce((s, o) => s + o.dispatchedOtherUnits, 0);
      const mPending = list.reduce((s, o) => s + o.pendingDispatchAmount, 0);
      return [
        m.label,
        `${list.length} (${mFull}/${mPartial})`,
        String(list.reduce((s, o) => s + o.dispatchedUnits, 0)),
        String(mChairQty),
        fmtRs(mChairAmt),
        fmtPct(mChairAmt, mDispAmt),
        String(mOtherQty),
        fmtRs(mOtherAmt),
        fmtPct(mOtherAmt, mDispAmt),
        fmtRs(mDispAmt),
        fmtRs(mPending),
      ];
    });
    monthRows.push([
      '3-MONTH TOTAL',
      `${totOrders} (${totFull}/${totPartial})`,
      String(totDispQty),
      String(totChairQty),
      fmtRs(totChairAmt),
      fmtPct(totChairAmt, totDispAmt),
      String(totOtherQty),
      fmtRs(totOtherAmt),
      fmtPct(totOtherAmt, totDispAmt),
      fmtRs(totDispAmt),
      fmtRs(totPendingAmt),
    ]);

    autoTable(doc, {
      startY: 26,
      head: [['Month', 'Orders (F/P)', 'Total Qty', 'Chair Qty', 'Chairs Dispatched', 'Chair %', 'Furn. Qty', 'Other Furniture Disp.', 'Furn. %', 'Total Dispatched', 'Pending Amt']],
      body: monthRows,
      theme: 'grid',
      headStyles: { fillColor: [91, 33, 182], textColor: 255, fontSize: 7.4, fontStyle: 'bold' },
      styles: { fontSize: 7.4, cellPadding: 2 },
      columnStyles: {
        1: { halign: 'center' },
        2: { halign: 'center' },
        3: { halign: 'center' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'center' },
        7: { halign: 'right' },
        8: { halign: 'right' },
        9: { halign: 'right' },
        10: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === monthRows.length - 1) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [241, 245, 249];
        }
      },
    });

    let cursorY = ((doc as any).lastAutoTable?.finalY || 60) + 7;

    // 2. Employee-wise 3-Month Summary (with dedicated Chair Qty & Furniture Qty columns)
    const empMap = new Map<string, ParsedMetricOrder[]>();
    orders3m.forEach((o) => {
      const list = empMap.get(o.employeeKey) || [];
      list.push(o);
      empMap.set(o.employeeKey, list);
    });
    const empGroups = Array.from(empMap.values()).sort(
      (a, b) =>
        b.reduce((s, o) => s + o.dispatchedAmount, 0) - a.reduce((s, o) => s + o.dispatchedAmount, 0)
    );

    const empRows = empGroups.map((list) => {
      const eDispAmt = list.reduce((s, o) => s + o.dispatchedAmount, 0);
      const eChairAmt = list.reduce((s, o) => s + o.dispatchedChairAmount, 0);
      const eChairQty = list.reduce((s, o) => s + o.dispatchedChairUnits, 0);
      const eOtherAmt = list.reduce((s, o) => s + o.dispatchedOtherAmount, 0);
      const eOtherQty = list.reduce((s, o) => s + o.dispatchedOtherUnits, 0);
      const eFull = list.filter((o) => o.dispatchState === 'Full Dispatched').length;
      const ePart = list.filter((o) => o.dispatchState === 'Partial Dispatched').length;
      return [
        list[0].employee,
        `${list.length} (${eFull}/${ePart})`,
        String(list.reduce((s, o) => s + o.dispatchedUnits, 0)),
        String(eChairQty),
        fmtRs(eChairAmt),
        fmtPct(eChairAmt, eDispAmt),
        String(eOtherQty),
        fmtRs(eOtherAmt),
        fmtRs(eDispAmt),
        fmtRs(list.reduce((s, o) => s + o.pendingDispatchAmount, 0)),
      ];
    });
    empRows.push([
      'TOTAL',
      `${totOrders} (${totFull}/${totPartial})`,
      String(totDispQty),
      String(totChairQty),
      fmtRs(totChairAmt),
      fmtPct(totChairAmt, totDispAmt),
      String(totOtherQty),
      fmtRs(totOtherAmt),
      fmtRs(totDispAmt),
      fmtRs(totPendingAmt),
    ]);

    autoTable(doc, {
      startY: cursorY,
      head: [['Employee (3 Months)', 'Orders (F/P)', 'Total Qty', 'Chair Qty', 'Chairs Dispatched', 'Chair %', 'Furn. Qty', 'Other Furniture Disp.', 'Total Dispatched', 'Pending Amt']],
      body: empRows,
      theme: 'grid',
      headStyles: { fillColor: [14, 116, 144], textColor: 255, fontSize: 7.4, fontStyle: 'bold' },
      styles: { fontSize: 7.4, cellPadding: 2 },
      columnStyles: {
        1: { halign: 'center' },
        2: { halign: 'center' },
        3: { halign: 'center' },
        4: { halign: 'right' },
        5: { halign: 'right' },
        6: { halign: 'center' },
        7: { halign: 'right' },
        8: { halign: 'right' },
        9: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === empRows.length - 1) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [241, 245, 249];
        }
      },
    });

    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 8;

    // 3. All Dispatched Orders (Last 3 Months — with dedicated Chair Qty & Furniture Qty columns)
    autoTable(doc, {
      startY: cursorY,
      head: [['#', 'Month', 'Order ID', 'Disp. Date', 'Customer', 'Employee', 'Total Qty', 'Chair Qty', 'Chairs Amt', 'Furn. Qty', 'Other Furn.', 'Dispatched Amt', 'Pending Amt']],
      body: [
        ...orders3m.map((o, idx) => {
          const dt = getRefDate(o) || o.date;
          return [
            String(idx + 1),
            `${MONTH_NAMES_SHORT[dt.getMonth()]} ${dt.getFullYear()}`,
            o.orderNumber,
            (o.dispatchDate || o.date).toLocaleDateString('en-IN'),
            o.customer,
            o.employee,
            `${o.dispatchedUnits}/${o.units}`,
            String(o.dispatchedChairUnits),
            o.dispatchedChairAmount > 0 ? fmtRs(o.dispatchedChairAmount) : '-',
            String(o.dispatchedOtherUnits),
            o.dispatchedOtherAmount > 0 ? fmtRs(o.dispatchedOtherAmount) : '-',
            fmtRs(o.dispatchedAmount),
            fmtRs(o.pendingDispatchAmount),
          ];
        }),
        [
          '',
          'TOTAL',
          `${totOrders} Orders`,
          '',
          '',
          '',
          `${totDispQty}/${totOrdQty}`,
          String(totChairQty),
          fmtRs(totChairAmt),
          String(totOtherQty),
          fmtRs(totOtherAmt),
          fmtRs(totDispAmt),
          fmtRs(totPendingAmt),
        ],
      ],
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 6.8, fontStyle: 'bold' },
      styles: { fontSize: 6.8, cellPadding: 1.6 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 7 },
        6: { halign: 'center', cellWidth: 13 },
        7: { halign: 'center', cellWidth: 12 },
        8: { halign: 'right' },
        9: { halign: 'center', cellWidth: 12 },
        10: { halign: 'right' },
        11: { halign: 'right' },
        12: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === orders3m.length) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [226, 232, 240];
        }
      },
    });

    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 9;

    // 4. Separate Itemized Table: 3-MONTH DISPATCHED CHAIRS
    const chairRows3m: any[][] = [];
    let cSeq = 1;
    orders3m.forEach((o) => {
      const dt = getRefDate(o) || o.date;
      o.dispatchedChairItems.forEach((it) => {
        chairRows3m.push([
          String(cSeq++),
          `${MONTH_NAMES_SHORT[dt.getMonth()]} ${dt.getFullYear()}`,
          o.orderNumber,
          (o.dispatchDate || o.date).toLocaleDateString('en-IN'),
          o.customer,
          o.employee,
          it.name,
          String(it.quantity),
          fmtRs(it.amount),
        ]);
      });
    });

    if (cursorY > 165) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFontSize(11);
    doc.setTextColor(91, 33, 182);
    doc.text(
      `1. Dispatched Chairs / Seating Items — 3 Months (${totChairQty} qty | ${fmtRs(totChairAmt)} | ${fmtPct(totChairAmt, totDispAmt)})`,
      14,
      cursorY
    );
    cursorY += 3;

    if (chairRows3m.length === 0) {
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No chairs dispatched across these 3 months.', 14, cursorY + 4);
      cursorY += 10;
    } else {
      chairRows3m.push([
        '',
        'TOTAL CHAIRS',
        '',
        '',
        '',
        '',
        `${chairRows3m.length} Line Items`,
        String(totChairQty),
        fmtRs(totChairAmt),
      ]);
      autoTable(doc, {
        startY: cursorY,
        head: [['#', 'Month', 'Order ID', 'Dispatch Date', 'Customer', 'Employee', 'Chair Item Name', 'Disp. Qty', 'Dispatched Amt']],
        body: chairRows3m,
        theme: 'striped',
        headStyles: { fillColor: [91, 33, 182], textColor: 255, fontSize: 7.4, fontStyle: 'bold' },
        styles: { fontSize: 7.4, cellPadding: 1.8 },
        columnStyles: {
          0: { halign: 'center', cellWidth: 8 },
          7: { halign: 'center', cellWidth: 15 },
          8: { halign: 'right' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.row.index === chairRows3m.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [237, 233, 254];
          }
        },
      });
      cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 9;
    }

    // 5. Separate Itemized Table: 3-MONTH DISPATCHED OTHER FURNITURE
    const otherRows3m: any[][] = [];
    let oSeq = 1;
    orders3m.forEach((o) => {
      const dt = getRefDate(o) || o.date;
      o.dispatchedOtherItems.forEach((it) => {
        otherRows3m.push([
          String(oSeq++),
          `${MONTH_NAMES_SHORT[dt.getMonth()]} ${dt.getFullYear()}`,
          o.orderNumber,
          (o.dispatchDate || o.date).toLocaleDateString('en-IN'),
          o.customer,
          o.employee,
          it.name,
          String(it.quantity),
          fmtRs(it.amount),
        ]);
      });
    });

    if (cursorY > 165) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text(
      `2. Dispatched Other Furniture Items — 3 Months (${totOtherQty} qty | ${fmtRs(totOtherAmt)} | ${fmtPct(totOtherAmt, totDispAmt)})`,
      14,
      cursorY
    );
    cursorY += 3;

    if (otherRows3m.length === 0) {
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('No other furniture items dispatched across these 3 months.', 14, cursorY + 4);
    } else {
      otherRows3m.push([
        '',
        'TOTAL FURNITURE',
        '',
        '',
        '',
        '',
        `${otherRows3m.length} Line Items`,
        String(totOtherQty),
        fmtRs(totOtherAmt),
      ]);
      autoTable(doc, {
        startY: cursorY,
        head: [['#', 'Month', 'Order ID', 'Dispatch Date', 'Customer', 'Employee', 'Furniture Item Name', 'Disp. Qty', 'Dispatched Amt']],
        body: otherRows3m,
        theme: 'striped',
        headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 7.4, fontStyle: 'bold' },
        styles: { fontSize: 7.4, cellPadding: 1.8 },
        columnStyles: {
          0: { halign: 'center', cellWidth: 8 },
          7: { halign: 'center', cellWidth: 15 },
          8: { halign: 'right' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.row.index === otherRows3m.length - 1) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [204, 251, 241];
          }
        },
      });
    }

    const spanTag = `${targetMonths[0].shortLabel}_to_${targetMonths[2].shortLabel}`;
    doc.save(`SRK_3_Month_Dispatched_Report_${spanTag}.pdf`);
  };

  // Dedicated Side-by-Side Monthly Order Booking vs Dispatched PDF
  const exportBookingVsDispatchedPDF = () => {
    const monthLabel = `${MONTH_NAMES[dispatchReportMonth]} ${dispatchReportYear}`;
    const matchesMonth = (dt: Date | null) =>
      Boolean(dt && dt.getFullYear() === dispatchReportYear && dt.getMonth() === dispatchReportMonth);

    const bookedOrders = parsedOrders
      .filter((o) => matchesMonth(o.date))
      .sort((a, b) => b.date.getTime() - a.date.getTime());

    const dispatchedOrders = parsedOrders
      .filter((o) => {
        if (!o.isDispatched) return false;
        if (dispatchDateBasis === 'same_month') {
          return matchesMonth(o.date) && matchesMonth(o.dispatchDate);
        }
        return matchesMonth(dispatchDateBasis === 'dispatch_date' ? o.dispatchDate : o.date);
      })
      .sort((a, b) => (b.dispatchDate || b.date).getTime() - (a.dispatchDate || a.date).getTime());

    if (bookedOrders.length === 0 && dispatchedOrders.length === 0) {
      alert(`No orders booked or dispatched in ${monthLabel}.`);
      return;
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fmtRs = (n: number) => `Rs. ${Math.round(n).toLocaleString('en-IN')}`;
    const fmtPct = (part: number, total: number) =>
      total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%';

    const bTotalAmt = bookedOrders.reduce((s, o) => s + o.revenue, 0);
    const bUnits = bookedOrders.reduce((s, o) => s + o.units, 0);
    const bChairQty = bookedOrders.reduce((s, o) => s + o.chairUnits, 0);
    const bChairAmt = bookedOrders.reduce((s, o) => s + o.chairAmount, 0);
    const bOtherQty = bookedOrders.reduce((s, o) => s + o.otherFurnitureUnits, 0);
    const bOtherAmt = bookedOrders.reduce((s, o) => s + o.otherFurnitureAmount, 0);
    const bReceived = bookedOrders.reduce((s, o) => s + o.receivedAmount, 0);
    const bRemaining = bookedOrders.reduce((s, o) => s + o.remainingAmount, 0);

    const dTotalAmt = dispatchedOrders.reduce((s, o) => s + o.dispatchedAmount, 0);
    const dUnits = dispatchedOrders.reduce((s, o) => s + o.dispatchedUnits, 0);
    const dChairQty = dispatchedOrders.reduce((s, o) => s + o.dispatchedChairUnits, 0);
    const dChairAmt = dispatchedOrders.reduce((s, o) => s + o.dispatchedChairAmount, 0);
    const dOtherQty = dispatchedOrders.reduce((s, o) => s + o.dispatchedOtherUnits, 0);
    const dOtherAmt = dispatchedOrders.reduce((s, o) => s + o.dispatchedOtherAmount, 0);
    const dFull = dispatchedOrders.filter((o) => o.dispatchState === 'Full Dispatched').length;
    const dPartial = dispatchedOrders.filter((o) => o.dispatchState === 'Partial Dispatched').length;
    const dPending = dispatchedOrders.reduce((s, o) => s + o.pendingDispatchAmount, 0);

    const basisLabel =
      dispatchDateBasis === 'same_month'
        ? 'Booked & Dispatched in Same Month'
        : dispatchDateBasis === 'dispatch_date'
          ? 'Dispatched by Dispatch Date'
          : 'Dispatched by Order Date';

    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(`SRK Modular — Order Booking vs Dispatched Report (${monthLabel})`, 14, 15);
    doc.setFontSize(9.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Booked: ${bookedOrders.length} Orders / ${fmtRs(bTotalAmt)}   |   Dispatched (${basisLabel}): ${dispatchedOrders.length} Orders (${dFull}F/${dPartial}P) / ${fmtRs(dTotalAmt)}   |   Generated: ${new Date().toLocaleDateString('en-IN')}`,
      14,
      21
    );

    // 1. Side-by-Side Comparison Summary Table
    autoTable(doc, {
      startY: 26,
      head: [['Metric', `Order Booking (${monthLabel})`, `Dispatched (${monthLabel})`]],
      body: [
        ['Total Orders / Bills', `${bookedOrders.length} Orders`, `${dispatchedOrders.length} Orders (${dFull} Full, ${dPartial} Partial)`],
        ['Total Amount (INR)', fmtRs(bTotalAmt), fmtRs(dTotalAmt)],
        ['Total Quantity (Units)', `${bUnits} Units`, `${dUnits} Units`],
        ['Chairs Quantity & Amount', `${bChairQty} Chairs  |  ${fmtRs(bChairAmt)} (${fmtPct(bChairAmt, bTotalAmt)})`, `${dChairQty} Chairs  |  ${fmtRs(dChairAmt)} (${fmtPct(dChairAmt, dTotalAmt)})`],
        ['Other Furniture Quantity & Amount', `${bOtherQty} Units  |  ${fmtRs(bOtherAmt)} (${fmtPct(bOtherAmt, bTotalAmt)})`, `${dOtherQty} Units  |  ${fmtRs(dOtherAmt)} (${fmtPct(dOtherAmt, dTotalAmt)})`],
        ['Payment Received / Remaining (Booked)', `Received: ${fmtRs(bReceived)}  |  Remaining: ${fmtRs(bRemaining)}`, `Partial Pending Dispatch: ${fmtRs(dPending)}`],
      ],
      theme: 'grid',
      headStyles: { fillColor: [30, 64, 175], textColor: 255, fontSize: 8.2, fontStyle: 'bold' },
      styles: { fontSize: 8.2, cellPadding: 2.3 },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 68 },
      },
    });

    let cursorY = ((doc as any).lastAutoTable?.finalY || 72) + 7;

    // 2. Employee-wise Booking vs Dispatched Comparison
    const allEmpKeys = new Map<string, string>();
    bookedOrders.forEach((o) => allEmpKeys.set(o.employeeKey, o.employee));
    dispatchedOrders.forEach((o) => allEmpKeys.set(o.employeeKey, o.employee));

    const empCompRows = Array.from(allEmpKeys.entries()).map(([key, name]) => {
      const eb = bookedOrders.filter((o) => o.employeeKey === key);
      const ed = dispatchedOrders.filter((o) => o.employeeKey === key);
      return [
        name,
        String(eb.length),
        String(eb.reduce((s, o) => s + o.units, 0)),
        fmtRs(eb.reduce((s, o) => s + o.revenue, 0)),
        String(ed.length),
        String(ed.reduce((s, o) => s + o.dispatchedChairUnits, 0)),
        String(ed.reduce((s, o) => s + o.dispatchedUnits, 0)),
        fmtRs(ed.reduce((s, o) => s + o.dispatchedAmount, 0)),
      ];
    });
    empCompRows.push([
      'TOTAL',
      String(bookedOrders.length),
      String(bUnits),
      fmtRs(bTotalAmt),
      String(dispatchedOrders.length),
      String(dChairQty),
      String(dUnits),
      fmtRs(dTotalAmt),
    ]);

    autoTable(doc, {
      startY: cursorY,
      head: [['Employee', 'Booked Bills', 'Booked Qty', 'Booked Amount', 'Disp. Orders', 'Disp. Chair Qty', 'Disp. Total Qty', 'Dispatched Amount']],
      body: empCompRows,
      theme: 'grid',
      headStyles: { fillColor: [14, 116, 144], textColor: 255, fontSize: 7.8, fontStyle: 'bold' },
      styles: { fontSize: 7.8, cellPadding: 2.1 },
      columnStyles: {
        1: { halign: 'center' },
        2: { halign: 'center' },
        3: { halign: 'right' },
        4: { halign: 'center' },
        5: { halign: 'center' },
        6: { halign: 'center' },
        7: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === empCompRows.length - 1) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [241, 245, 249];
        }
      },
    });

    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 9;

    // 3. Detailed Table A: Order Booking in Month
    if (cursorY > 155) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFontSize(11);
    doc.setTextColor(30, 64, 175);
    doc.text(`A. Order Booking — ${monthLabel} (${bookedOrders.length} Orders | ${fmtRs(bTotalAmt)})`, 14, cursorY);
    cursorY += 3;

    autoTable(doc, {
      startY: cursorY,
      head: [['#', 'Order ID', 'Date', 'Customer', 'Employee', 'Qty', 'Chair Qty', 'Chairs Amt', 'Furn. Amt', 'Order Amt', 'Remaining', 'Dispatch']],
      body: [
        ...bookedOrders.map((o, idx) => [
          String(idx + 1),
          o.orderNumber,
          o.date.toLocaleDateString('en-IN'),
          o.customer,
          o.employee,
          String(o.units),
          String(o.chairUnits),
          o.chairAmount > 0 ? fmtRs(o.chairAmount) : '-',
          o.otherFurnitureAmount > 0 ? fmtRs(o.otherFurnitureAmount) : '-',
          fmtRs(o.revenue),
          fmtRs(o.remainingAmount),
          o.dispatchState,
        ]),
        [
          '',
          'TOTAL',
          '',
          `${bookedOrders.length} Orders`,
          '',
          String(bUnits),
          String(bChairQty),
          fmtRs(bChairAmt),
          fmtRs(bOtherAmt),
          fmtRs(bTotalAmt),
          fmtRs(bRemaining),
          '',
        ],
      ],
      theme: 'striped',
      headStyles: { fillColor: [30, 64, 175], textColor: 255, fontSize: 6.9, fontStyle: 'bold' },
      styles: { fontSize: 6.9, cellPadding: 1.6 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 7 },
        5: { halign: 'center', cellWidth: 11 },
        6: { halign: 'center', cellWidth: 13 },
        7: { halign: 'right' },
        8: { halign: 'right' },
        9: { halign: 'right' },
        10: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === bookedOrders.length) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [219, 234, 254];
        }
      },
    });

    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 9;

    // 4. Detailed Table B: Dispatched in Month
    if (cursorY > 155) {
      doc.addPage();
      cursorY = 16;
    }
    doc.setFontSize(11);
    doc.setTextColor(14, 116, 144);
    doc.text(`B. Dispatched — ${monthLabel} (${dispatchedOrders.length} Orders | ${dUnits} Units | ${fmtRs(dTotalAmt)})`, 14, cursorY);
    cursorY += 3;

    autoTable(doc, {
      startY: cursorY,
      head: [['#', 'Order ID', 'Disp. Date', 'Customer', 'Employee', 'Status', 'Total Qty', 'Chair Qty', 'Chairs Amt', 'Furn. Qty', 'Furn. Amt', 'Dispatched Amt', 'Pending Amt']],
      body: [
        ...dispatchedOrders.map((o, idx) => [
          String(idx + 1),
          o.orderNumber,
          (o.dispatchDate || o.date).toLocaleDateString('en-IN'),
          o.customer,
          o.employee,
          o.dispatchState === 'Full Dispatched' ? 'Full' : 'Partial',
          `${o.dispatchedUnits}/${o.units}`,
          String(o.dispatchedChairUnits),
          o.dispatchedChairAmount > 0 ? fmtRs(o.dispatchedChairAmount) : '-',
          String(o.dispatchedOtherUnits),
          o.dispatchedOtherAmount > 0 ? fmtRs(o.dispatchedOtherAmount) : '-',
          fmtRs(o.dispatchedAmount),
          fmtRs(o.pendingDispatchAmount),
        ]),
        [
          '',
          'TOTAL',
          '',
          `${dispatchedOrders.length} Orders`,
          '',
          '',
          String(dUnits),
          String(dChairQty),
          fmtRs(dChairAmt),
          String(dOtherQty),
          fmtRs(dOtherAmt),
          fmtRs(dTotalAmt),
          fmtRs(dPending),
        ],
      ],
      theme: 'striped',
      headStyles: { fillColor: [14, 116, 144], textColor: 255, fontSize: 6.8, fontStyle: 'bold' },
      styles: { fontSize: 6.8, cellPadding: 1.6 },
      columnStyles: {
        0: { halign: 'center', cellWidth: 7 },
        5: { halign: 'center', cellWidth: 12 },
        6: { halign: 'center', cellWidth: 13 },
        7: { halign: 'center', cellWidth: 12 },
        8: { halign: 'right' },
        9: { halign: 'center', cellWidth: 12 },
        10: { halign: 'right' },
        11: { halign: 'right' },
        12: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === dispatchedOrders.length) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [207, 250, 254];
        }
      },
    });

    const slug = `${MONTH_NAMES_SHORT[dispatchReportMonth]}_${dispatchReportYear}`;
    doc.save(`SRK_Booking_vs_Dispatched_${slug}.pdf`);
  };

  // Download Per-Employee (or All Employees) Monthly Orders as Excel (.xlsx)
  const exportEmployeeOrdersExcel = (targetEmployeeKey?: string | null) => {
    const selectedList = targetEmployeeKey
      ? employeeBillStats.filter((e) => e.key === targetEmployeeKey)
      : employeeBillStats;

    if (selectedList.length === 0) {
      alert('No employee orders found for the selected period.');
      return;
    }

    const fmtPct = (part: number, total: number) =>
      total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%';

    const periodSlug = businessMetrics.title.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    const workbook = XLSX.utils.book_new();

    const buildOrderRows = (ordersList: ParsedMetricOrder[]) => {
      const sorted = [...ordersList].sort((a, b) => b.date.getTime() - a.date.getTime());
      const rows: Record<string, any>[] = sorted.map((o, idx) => ({
        'S.No': idx + 1,
        'Order ID': o.orderNumber,
        'Order Date': o.date.toLocaleDateString('en-IN'),
        'Customer Name': o.customer,
        'Employee': o.employee,
        'Quantity': o.units,
        'Chairs Qty': o.chairUnits,
        'Chairs Amount (INR)': Math.round(o.chairAmount),
        'Chairs %': fmtPct(o.chairAmount, o.revenue),
        'Other Furniture Qty': o.otherFurnitureUnits,
        'Other Furniture Amount (INR)': Math.round(o.otherFurnitureAmount),
        'Other Furniture %': fmtPct(o.otherFurnitureAmount, o.revenue),
        'Amount (INR)': Math.round(o.revenue),
        'Received Amount (INR)': Math.round(o.receivedAmount),
        'Received In (Bank)': formatBankMapSummary(o.receivedByBankMap, 'Rs. '),
        'Remaining Amount (INR)': Math.round(o.remainingAmount),
        'Payment Status': o.paymentStatus,
      }));
      const totalChairAmt = sorted.reduce((acc, o) => acc + o.chairAmount, 0);
      const totalOtherAmt = sorted.reduce((acc, o) => acc + o.otherFurnitureAmount, 0);
      const totalRevAmt = sorted.reduce((acc, o) => acc + o.revenue, 0);
      rows.push({
        'S.No': '',
        'Order ID': 'TOTAL',
        'Order Date': '',
        'Customer Name': `${sorted.length} Orders`,
        'Employee': '',
        'Quantity': sorted.reduce((acc, o) => acc + o.units, 0),
        'Chairs Qty': sorted.reduce((acc, o) => acc + o.chairUnits, 0),
        'Chairs Amount (INR)': Math.round(totalChairAmt),
        'Chairs %': fmtPct(totalChairAmt, totalRevAmt),
        'Other Furniture Qty': sorted.reduce((acc, o) => acc + o.otherFurnitureUnits, 0),
        'Other Furniture Amount (INR)': Math.round(totalOtherAmt),
        'Other Furniture %': fmtPct(totalOtherAmt, totalRevAmt),
        'Amount (INR)': Math.round(totalRevAmt),
        'Received Amount (INR)': Math.round(sorted.reduce((acc, o) => acc + o.receivedAmount, 0)),
        'Received In (Bank)': '',
        'Remaining Amount (INR)': Math.round(sorted.reduce((acc, o) => acc + o.remainingAmount, 0)),
        'Payment Status': '',
      });
      return rows;
    };

    const sanitizeSheetName = (name: string, used: Set<string>) => {
      let clean = name.replace(/[\\/*?:[\]]/g, '').trim().slice(0, 28) || 'Employee';
      let candidate = clean;
      let suffix = 2;
      while (used.has(candidate.toLowerCase())) {
        candidate = `${clean.slice(0, 25)}_${suffix++}`;
      }
      used.add(candidate.toLowerCase());
      return candidate;
    };

    const usedSheetNames = new Set<string>();

    if (!targetEmployeeKey) {
      // 1. Employee Summary sheet
      const summaryRows: Record<string, any>[] = selectedList.map((emp, idx) => ({
        'S.No': idx + 1,
        'Employee': emp.name,
        'Bill Count': emp.billCount,
        'Total Quantity': emp.totalUnits,
        'Chairs Qty': emp.chairUnits,
        'Chairs Amount (INR)': Math.round(emp.chairAmount),
        'Chairs %': fmtPct(emp.chairAmount, emp.totalRevenue),
        'Other Furniture Qty': emp.otherFurnitureUnits,
        'Other Furniture Amount (INR)': Math.round(emp.otherFurnitureAmount),
        'Other Furniture %': fmtPct(emp.otherFurnitureAmount, emp.totalRevenue),
        'Total Amount (INR)': Math.round(emp.totalRevenue),
        'Received Amount (INR)': Math.round(emp.totalReceived),
        'Received By Bank': emp.bankBreakdownText,
        'Remaining Amount (INR)': Math.round(emp.totalRemaining),
      }));
      const grandChairAmt = selectedList.reduce((acc, e) => acc + e.chairAmount, 0);
      const grandOtherAmt = selectedList.reduce((acc, e) => acc + e.otherFurnitureAmount, 0);
      const grandRevAmt = selectedList.reduce((acc, e) => acc + e.totalRevenue, 0);
      summaryRows.push({
        'S.No': '',
        'Employee': 'GRAND TOTAL',
        'Bill Count': selectedList.reduce((acc, e) => acc + e.billCount, 0),
        'Total Quantity': selectedList.reduce((acc, e) => acc + e.totalUnits, 0),
        'Chairs Qty': selectedList.reduce((acc, e) => acc + e.chairUnits, 0),
        'Chairs Amount (INR)': Math.round(grandChairAmt),
        'Chairs %': fmtPct(grandChairAmt, grandRevAmt),
        'Other Furniture Qty': selectedList.reduce((acc, e) => acc + e.otherFurnitureUnits, 0),
        'Other Furniture Amount (INR)': Math.round(grandOtherAmt),
        'Other Furniture %': fmtPct(grandOtherAmt, grandRevAmt),
        'Total Amount (INR)': Math.round(grandRevAmt),
        'Received Amount (INR)': Math.round(selectedList.reduce((acc, e) => acc + e.totalReceived, 0)),
        'Received By Bank': '',
        'Remaining Amount (INR)': Math.round(selectedList.reduce((acc, e) => acc + e.totalRemaining, 0)),
      });
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(summaryRows),
        sanitizeSheetName('Employee Summary', usedSheetNames)
      );

      // 2. Combined All Orders sheet grouped by employee
      const allGrouped = selectedList.flatMap((emp) =>
        [...emp.orders].sort((a, b) => b.date.getTime() - a.date.getTime())
      );
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(buildOrderRows(allGrouped)),
        sanitizeSheetName('All Orders', usedSheetNames)
      );

      // 3. Dedicated sheet for each employee
      selectedList.forEach((emp) => {
        XLSX.utils.book_append_sheet(
          workbook,
          XLSX.utils.json_to_sheet(buildOrderRows(emp.orders)),
          sanitizeSheetName(emp.name, usedSheetNames)
        );
      });

      XLSX.writeFile(workbook, `SRK_Employee_Orders_${periodSlug}.xlsx`);
    } else {
      const emp = selectedList[0];
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(buildOrderRows(emp.orders)),
        sanitizeSheetName(emp.name, usedSheetNames)
      );
      const empSlug = emp.name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      XLSX.writeFile(workbook, `SRK_Orders_${empSlug}_${periodSlug}.xlsx`);
    }
  };

  // Download Per-Employee (or All Employees) Monthly Orders as PDF (.pdf)
  const exportEmployeeOrdersPDF = (targetEmployeeKey?: string | null) => {
    const selectedList = targetEmployeeKey
      ? employeeBillStats.filter((e) => e.key === targetEmployeeKey)
      : employeeBillStats;

    if (selectedList.length === 0) {
      alert('No employee orders found for the selected period.');
      return;
    }

    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const fmtRs = (n: number) => `Rs. ${Math.round(n).toLocaleString('en-IN')}`;
    const periodSlug = businessMetrics.title.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
    const titleSuffix = targetEmployeeKey ? selectedList[0].name : 'All Employees';

    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(`SRK Modular — Employee Orders Report (${titleSuffix})`, 14, 15);
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Period: ${businessMetrics.title}   |   Generated: ${new Date().toLocaleDateString('en-IN')}`,
      14,
      21
    );

    let cursorY = 27;

    // Summary Table (shown when exporting all employees or 1 employee)
    autoTable(doc, {
      startY: cursorY,
      head: [['Employee', 'Bills', 'Qty', 'Chairs Amt', 'Other Furn. Amt', 'Total Amount', 'Received', 'Received In (Bank)', 'Remaining']],
      body: [
        ...selectedList.map((emp) => [
          emp.name,
          String(emp.billCount),
          String(emp.totalUnits),
          `${fmtRs(emp.chairAmount)} (${emp.chairUnits})`,
          `${fmtRs(emp.otherFurnitureAmount)} (${emp.otherFurnitureUnits})`,
          fmtRs(emp.totalRevenue),
          fmtRs(emp.totalReceived),
          emp.bankBreakdownText,
          fmtRs(emp.totalRemaining),
        ]),
        ...(selectedList.length > 1
          ? [[
              'GRAND TOTAL',
              String(selectedList.reduce((acc, e) => acc + e.billCount, 0)),
              String(selectedList.reduce((acc, e) => acc + e.totalUnits, 0)),
              `${fmtRs(selectedList.reduce((acc, e) => acc + e.chairAmount, 0))} (${selectedList.reduce((acc, e) => acc + e.chairUnits, 0)})`,
              `${fmtRs(selectedList.reduce((acc, e) => acc + e.otherFurnitureAmount, 0))} (${selectedList.reduce((acc, e) => acc + e.otherFurnitureUnits, 0)})`,
              fmtRs(selectedList.reduce((acc, e) => acc + e.totalRevenue, 0)),
              fmtRs(selectedList.reduce((acc, e) => acc + e.totalReceived, 0)),
              '',
              fmtRs(selectedList.reduce((acc, e) => acc + e.totalRemaining, 0)),
            ]]
          : []),
      ],
      theme: 'grid',
      headStyles: { fillColor: [30, 64, 175], textColor: 255, fontSize: 8.5, fontStyle: 'bold' },
      styles: { fontSize: 8.5, cellPadding: 2.5 },
      didParseCell: (data) => {
        if (selectedList.length > 1 && data.section === 'body' && data.row.index === selectedList.length) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [241, 245, 249];
        }
      },
    });

    cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 8;

    // Detailed Orders Table per employee
    selectedList.forEach((emp) => {
      if (cursorY > 170) {
        doc.addPage();
        cursorY = 16;
      }
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(
        `${emp.name} — ${emp.billCount} ${emp.billCount === 1 ? 'Bill' : 'Bills'} | Qty: ${emp.totalUnits} | Amount: ${fmtRs(emp.totalRevenue)} | Remaining: ${fmtRs(emp.totalRemaining)}`,
        14,
        cursorY
      );
      cursorY += 3.5;

      const sortedOrders = [...emp.orders].sort((a, b) => b.date.getTime() - a.date.getTime());
      autoTable(doc, {
        startY: cursorY,
        head: [['#', 'Order ID', 'Date', 'Customer', 'Qty', 'Chairs Amt', 'Other Furn.', 'Total Amt', 'Received', 'Bank', 'Remaining', 'Status']],
        body: [
          ...sortedOrders.map((o, idx) => [
            String(idx + 1),
            o.orderNumber,
            o.date.toLocaleDateString('en-IN'),
            o.customer,
            String(o.units),
            o.chairAmount > 0 ? `${fmtRs(o.chairAmount)} (${o.chairUnits})` : '-',
            o.otherFurnitureAmount > 0 ? `${fmtRs(o.otherFurnitureAmount)} (${o.otherFurnitureUnits})` : '-',
            fmtRs(o.revenue),
            fmtRs(o.receivedAmount),
            formatBankMapSummary(o.receivedByBankMap, 'Rs. '),
            fmtRs(o.remainingAmount),
            o.paymentStatus,
          ]),
          [
            '',
            'TOTAL',
            '',
            `${sortedOrders.length} Orders`,
            String(emp.totalUnits),
            `${fmtRs(emp.chairAmount)} (${emp.chairUnits})`,
            `${fmtRs(emp.otherFurnitureAmount)} (${emp.otherFurnitureUnits})`,
            fmtRs(emp.totalRevenue),
            fmtRs(emp.totalReceived),
            '',
            fmtRs(emp.totalRemaining),
            '',
          ],
        ],
        theme: 'striped',
        headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 7.2, fontStyle: 'bold' },
        styles: { fontSize: 7.2, cellPadding: 1.8 },
        columnStyles: {
          0: { halign: 'center', cellWidth: 8 },
          4: { halign: 'center', cellWidth: 11 },
          5: { halign: 'right' },
          6: { halign: 'right' },
          7: { halign: 'right' },
          8: { halign: 'right' },
          10: { halign: 'right' },
          11: { halign: 'center', cellWidth: 15 },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.row.index === sortedOrders.length) {
            data.cell.styles.fontStyle = 'bold';
            data.cell.styles.fillColor = [226, 232, 240];
          }
        },
      });

      cursorY = ((doc as any).lastAutoTable?.finalY || cursorY) + 9;
    });

    const empSlug = targetEmployeeKey
      ? selectedList[0].name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')
      : 'All_Employees';
    doc.save(`SRK_Orders_${empSlug}_${periodSlug}.pdf`);
  };

  // Current Date vs Previous Month Same Date Revenue Benchmark
  const benchmarkCurrentDateMetrics = useMemo(() => {
    const targetYear = metricsGranularity === 'month' ? metricsYear : todayDateObj.getFullYear();
    const targetMonth = metricsGranularity === 'month' ? metricsMonth : todayDateObj.getMonth();

    const prevMonth = targetMonth === 0 ? 11 : targetMonth - 1;
    const prevYear = targetMonth === 0 ? targetYear - 1 : targetYear;

    const daysInTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(prevYear, prevMonth + 1, 0).getDate();

    const effectiveDay = Math.min(benchmarkDay, daysInTargetMonth);
    const effectivePrevDay = Math.min(benchmarkDay, daysInPrevMonth);

    const curOrders = parsedOrders.filter(o => {
      if (o.year !== targetYear || o.month !== targetMonth) return false;
      const orderDay = o.date.getDate();
      return benchmarkScope === 'single_day' ? orderDay === effectiveDay : orderDay <= effectiveDay;
    });

    const prevOrders = parsedOrders.filter(o => {
      if (o.year !== prevYear || o.month !== prevMonth) return false;
      const orderDay = o.date.getDate();
      return benchmarkScope === 'single_day' ? orderDay === effectivePrevDay : orderDay <= effectivePrevDay;
    });

    const curRevenue = curOrders.reduce((sum, o) => sum + o.revenue, 0);
    const curBills = curOrders.length;
    const curUnits = curOrders.reduce((sum, o) => sum + o.units, 0);

    const prevRevenue = prevOrders.reduce((sum, o) => sum + o.revenue, 0);
    const prevBills = prevOrders.length;
    const prevUnits = prevOrders.reduce((sum, o) => sum + o.units, 0);

    const diffRevenue = curRevenue - prevRevenue;
    const diffBills = curBills - prevBills;

    const curLabel = benchmarkScope === 'single_day'
      ? `${effectiveDay} ${MONTH_NAMES_SHORT[targetMonth]} ${targetYear}`
      : `1–${effectiveDay} ${MONTH_NAMES_SHORT[targetMonth]} ${targetYear} (MTD)`;

    const prevLabel = benchmarkScope === 'single_day'
      ? `${effectivePrevDay} ${MONTH_NAMES_SHORT[prevMonth]} ${prevYear}`
      : `1–${effectivePrevDay} ${MONTH_NAMES_SHORT[prevMonth]} ${prevYear} (MTD)`;

    const growth = computeGrowth(
      curRevenue,
      prevRevenue,
      `${curLabel} vs ${prevLabel}`,
      `Current: ₹${Math.round(curRevenue).toLocaleString('en-IN')} (${curBills} bills) | Previous: ₹${Math.round(prevRevenue).toLocaleString('en-IN')} (${prevBills} bills)`
    );

    return {
      targetYear,
      targetMonth,
      prevYear,
      prevMonth,
      effectiveDay,
      effectivePrevDay,
      curLabel,
      prevLabel,
      curRevenue,
      curBills,
      curUnits,
      prevRevenue,
      prevBills,
      prevUnits,
      diffRevenue,
      diffBills,
      growth,
      isToday: effectiveDay === todayDateObj.getDate() && targetMonth === todayDateObj.getMonth() && targetYear === todayDateObj.getFullYear()
    };
  }, [parsedOrders, metricsGranularity, metricsYear, metricsMonth, benchmarkDay, benchmarkScope, todayDateObj]);

  // Export Business Metrics
  const exportBusinessMetricsExcel = () => {
    const rows: any[] = [];
    if (metricsGranularity === 'year') {
      yearlyMonthlyData.forEach(m => {
        rows.push({
          "Period": m.monthName,
          "Total Bills": m.totalBills,
          "Total Units": m.totalUnits,
          "Bucket Size (Units/Bill)": Number(m.bucketSize.toFixed(2)),
          "Total Revenue (INR)": m.totalRevenue,
          "AOV (INR)": Number(m.aov.toFixed(2)),
          "MoM Revenue Growth %": m.momRevenueGrowth.displayText
        });
      });
    } else {
      businessMetrics.current.orders.forEach(o => {
        rows.push({
          "Order ID": o.orderNumber,
          "Customer": o.customer,
          "Employee": o.employee,
          "Date": o.date.toLocaleDateString('en-IN'),
          "Quantity": o.units,
          "Chairs Qty": o.chairUnits,
          "Chairs Amount (INR)": Math.round(o.chairAmount),
          "Order Chair %": o.revenue > 0 ? `${((o.chairAmount / o.revenue) * 100).toFixed(1)}%` : '0.0%',
          "Other Furniture Qty": o.otherFurnitureUnits,
          "Other Furniture Amount (INR)": Math.round(o.otherFurnitureAmount),
          "Order Other %": o.revenue > 0 ? `${((o.otherFurnitureAmount / o.revenue) * 100).toFixed(1)}%` : '0.0%',
          "Order Amount (INR)": Math.round(o.revenue),
          "Received Amount (INR)": Math.round(o.receivedAmount),
          "Received In (Bank)": formatBankMapSummary(o.receivedByBankMap, 'Rs. '),
          "Remaining Amount (INR)": Math.round(o.remainingAmount),
          "Payment Status": o.paymentStatus,
          "Contribution %": businessMetrics.current.totalRevenue > 0
            ? `${((o.revenue / businessMetrics.current.totalRevenue) * 100).toFixed(1)}%`
            : '0%'
        });
      });
    }

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Metrics Report");
    XLSX.writeFile(workbook, `SRK_Business_Metrics_${metricsGranularity}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // Date range calculation label
  const dateRangeLabel = useMemo(() => {
    const now = new Date();
    const formatDate = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

    if (period === 'today') {
      return formatDate(now);
    }
    if (period === 'this_week') {
      const start = new Date(now);
      start.setDate(now.getDate() - now.getDay());
      return `${formatDate(start)} - ${formatDate(now)}`;
    }
    if (period === 'this_month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return `${formatDate(start)} - ${formatDate(now)}`;
    }
    if (period === 'last_month') {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      return `${formatDate(start)} - ${formatDate(end)}`;
    }
    if (period === 'this_quarter') {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      const start = new Date(now.getFullYear(), qMonth, 1);
      return `${formatDate(start)} - ${formatDate(now)}`;
    }
    if (period === 'this_fy') {
      const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      const start = new Date(year, 3, 1);
      return `${formatDate(start)} - ${formatDate(now)}`;
    }
    if (period === 'custom' && (customStartDate || customEndDate)) {
      const startStr = customStartDate ? formatDate(new Date(customStartDate)) : 'Start';
      const endStr = customEndDate ? formatDate(new Date(customEndDate)) : 'Today';
      return `${startStr} to ${endStr}`;
    }
    return 'All Available Time Periods';
  }, [period, customStartDate, customEndDate]);

  // Extract & Filter Received Payment Phases
  const paymentReportData = useMemo(() => {
    const now = new Date();

    let startDate: Date | null = null;
    let endDate: Date | null = null;

    if (period === 'today') {
      startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    } else if (period === 'this_week') {
      startDate = new Date(now);
      startDate.setDate(now.getDate() - now.getDay());
      startDate.setHours(0, 0, 0, 0);
      endDate = new Date(now);
      endDate.setHours(23, 59, 59, 999);
    } else if (period === 'this_month') {
      startDate = new Date(now.getFullYear(), now.getMonth(), 1);
      endDate = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    } else if (period === 'last_month') {
      startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      endDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
    } else if (period === 'this_quarter') {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      startDate = new Date(now.getFullYear(), qMonth, 1);
      endDate = new Date(now);
      endDate.setHours(23, 59, 59, 999);
    } else if (period === 'this_fy') {
      const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      startDate = new Date(fyStartYear, 3, 1);
      endDate = new Date(now);
      endDate.setHours(23, 59, 59, 999);
    } else if (period === 'custom') {
      if (customStartDate) {
        startDate = new Date(customStartDate);
        startDate.setHours(0, 0, 0, 0);
      }
      if (customEndDate) {
        endDate = new Date(customEndDate);
        endDate.setHours(23, 59, 59, 999);
      }
    }

    const items: Array<{
      orderId: string;
      customer: string;
      phaseTitle: string;
      sourceType: string;
      bankName: string;
      utrNumber: string;
      date: Date | null;
      dateFormatted: string;
      grossAmount: number;
      gstSubtracted: number;
      netCreditedAmount: number;
      isPRorCash: boolean;
      deliveryDate: string;
    }> = [];

    let totalGross = 0;
    let totalGstSub = 0;
    let totalNetCredited = 0;

    let cashTotal = 0;
    let prBankTotal = 0;
    let sbiBankTotal = 0;
    let unionBankTotal = 0;
    let otherBankTotal = 0;
    let chequeTotal = 0;

    const coveredOrderIds = new Set<string>();

    const getAccountCategory = (srcType: string, bnkName: string) => {
      const bnkUpper = (bnkName || '').toUpperCase();
      const srcUpper = (srcType || '').toUpperCase();

      if (srcUpper.includes('ICICI') || srcUpper.includes('CASH') || bnkUpper.includes('ICICI') || bnkUpper.includes('CASH')) {
        return 'ICICI';
      }
      if (bnkUpper.includes('PNB') || bnkUpper.includes('PR') || srcUpper.includes('PNB') || srcUpper.includes('PR')) {
        return 'PNB';
      }
      if (bnkUpper.includes('SBI') || srcUpper.includes('SBI')) {
        return 'SBI';
      }
      if (bnkUpper.includes('UNION') || srcUpper.includes('UNION')) {
        return 'Union';
      }
      if (srcUpper.includes('CHEQUE') || bnkUpper.includes('CHEQUE')) {
        return 'Cheque';
      }
      return 'Other';
    };

    payments.forEach(record => {
      coveredOrderIds.add(record.orderId);
      const order = ordersMap.get(record.orderId);
      const customerName = order?.customer || order?.details?.customerName || 'N/A';
      const orderDeliveryDate = record.deliveryDate || order?.details?.deliveryDate || 'N/A';

      const parseVal = (str: any) => {
        if (!str) return 0;
        const m = str.toString().match(/\d[\d,]*(\.\d+)?/);
        return m ? parseFloat(m[0].replace(/,/g, "")) : 0;
      };
      const baseGrandTotal = parseVal(record.grandTotal || order?.amount);

      (record.phases || []).forEach((phase) => {
        const phaseStatus = String(phase.status || '').trim().toLowerCase();
        if (phaseStatus !== 'received' && phaseStatus !== 'paid' && phaseStatus !== 'completed') return;

        // Parse phase date with flexible format support
        let pDate: Date | null = null;
        if (phase.date) {
          const trimmed = String(phase.date).trim();
          const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
          const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
          if (isoMatch) {
            pDate = new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10));
          } else if (dmyMatch) {
            pDate = new Date(parseInt(dmyMatch[3], 10), parseInt(dmyMatch[2], 10) - 1, parseInt(dmyMatch[1], 10));
          } else {
            const parsed = new Date(trimmed);
            if (!isNaN(parsed.getTime())) pDate = parsed;
          }
        }
        if (!pDate && record.updatedAt?.seconds) {
          pDate = new Date(record.updatedAt.seconds * 1000);
        } else if (!pDate && order?.createdAt?.seconds) {
          pDate = new Date(order.createdAt.seconds * 1000);
        } else if (!pDate && order?.date) {
          const parsedOrderDate = new Date(order.date);
          if (!isNaN(parsedOrderDate.getTime())) pDate = parsedOrderDate;
        }

        // Apply date filter
        if (startDate && pDate && pDate < startDate) return;
        if (endDate && pDate && pDate > endDate) return;

        const srcType = phase.sourceType || 'Bank';
        const bnkName = phase.bankName || '';
        const category = getAccountCategory(srcType, bnkName);

        const adj = calculatePhaseGstAdjustment(phase.amount, srcType, bnkName, 18, baseGrandTotal);
        const gross = adj.grossAmount;
        const gstSub = adj.gstAmount;
        const netCredited = adj.netCreditedAmount;

        // Account breakdown totals
        if (category === 'ICICI') cashTotal += netCredited;
        else if (category === 'PNB') prBankTotal += netCredited;
        else if (category === 'SBI') sbiBankTotal += netCredited;
        else if (category === 'Union') unionBankTotal += netCredited;
        else if (category === 'Cheque') chequeTotal += netCredited;
        else otherBankTotal += netCredited;

        // Check active source filter
        let matchesFilter = true;
        if (selectedSource === 'PNB' || selectedSource === 'PR') matchesFilter = (category === 'PNB');
        else if (selectedSource === 'ICICI' || selectedSource === 'Cash') matchesFilter = (category === 'ICICI');
        else if (selectedSource === 'SBI') matchesFilter = (category === 'SBI');
        else if (selectedSource === 'Union') matchesFilter = (category === 'Union');
        else if (selectedSource === 'Cheque') matchesFilter = (category === 'Cheque');

        if (!matchesFilter) return;

        totalGross += gross;
        totalGstSub += gstSub;
        totalNetCredited += netCredited;

        items.push({
          orderId: record.orderId,
          customer: customerName,
          phaseTitle: phase.title || 'Payment Phase',
          sourceType: srcType,
          bankName: bnkName || category,
          utrNumber: phase.utrNumber || 'N/A',
          date: pDate,
          dateFormatted: pDate ? pDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A',
          grossAmount: gross,
          gstSubtracted: gstSub,
          netCreditedAmount: netCredited,
          isPRorCash: adj.isPRorCash,
          deliveryDate: orderDeliveryDate
        });
      });
    });

    // Fallback for orders that don't have an explicit payment record document in payments collection
    orders.forEach(order => {
      const oId = order.id || order.docId;
      if (!oId || coveredOrderIds.has(oId)) return;

      const parseVal = (str: any) => {
        if (!str) return 0;
        const m = str.toString().match(/\d[\d,]*(\.\d+)?/);
        return m ? parseFloat(m[0].replace(/,/g, "")) : 0;
      };

      const advanceAmt = parseVal(order.details?.advancePayment);
      const totalAmt = parseVal(order.amount || order.details?.totalAmount);

      if (advanceAmt > 0 || (order.status && ['completed', 'dispatched', 'received'].includes(order.status.toLowerCase()))) {
        const phaseAmt = advanceAmt > 0 ? advanceAmt : totalAmt;
        if (phaseAmt <= 0) return;

        let pDate: Date | null = null;
        if (order.date) {
          const parsed = new Date(order.date);
          if (!isNaN(parsed.getTime())) pDate = parsed;
        }
        if (!pDate && order.createdAt?.seconds) {
          pDate = new Date(order.createdAt.seconds * 1000);
        }

        if (startDate && pDate && pDate < startDate) return;
        if (endDate && pDate && pDate > endDate) return;

        // Detect bank and source type dynamically from order details
        const bankDetailsStr = String(order.details?.bankDetails || (order as any).bankName || (order as any).sourceType || '');
        let srcType = (order as any).sourceType || 'Bank';
        let bnkName = (order as any).bankName || '';

        const upperDetails = bankDetailsStr.toUpperCase();
        if (upperDetails.includes('ICICI') || upperDetails.includes('CASH')) {
          srcType = 'ICICI BANK';
          bnkName = 'ICICI';
        } else if (upperDetails.includes('SBI')) {
          srcType = 'Bank';
          bnkName = 'SBI';
        } else if (upperDetails.includes('UNION')) {
          srcType = 'Bank';
          bnkName = 'Union';
        } else if (upperDetails.includes('CHEQUE')) {
          srcType = 'Cheque';
          bnkName = 'Cheque';
        } else if (upperDetails.includes('PNB') || upperDetails.includes('PR')) {
          srcType = 'Bank';
          bnkName = 'PNB';
        }

        const category = getAccountCategory(srcType, bnkName);
        const adj = calculatePhaseGstAdjustment(phaseAmt, srcType, bnkName, 18, totalAmt);

        // Account breakdown totals
        if (category === 'ICICI') cashTotal += adj.netCreditedAmount;
        else if (category === 'PNB') prBankTotal += adj.netCreditedAmount;
        else if (category === 'SBI') sbiBankTotal += adj.netCreditedAmount;
        else if (category === 'Union') unionBankTotal += adj.netCreditedAmount;
        else if (category === 'Cheque') chequeTotal += adj.netCreditedAmount;
        else otherBankTotal += adj.netCreditedAmount;

        // Check active source filter
        let matchesFilter = true;
        if (selectedSource === 'PNB' || selectedSource === 'PR') matchesFilter = (category === 'PNB');
        else if (selectedSource === 'ICICI' || selectedSource === 'Cash') matchesFilter = (category === 'ICICI');
        else if (selectedSource === 'SBI') matchesFilter = (category === 'SBI');
        else if (selectedSource === 'Union') matchesFilter = (category === 'Union');
        else if (selectedSource === 'Cheque') matchesFilter = (category === 'Cheque');

        if (!matchesFilter) return;

        totalGross += adj.grossAmount;
        totalGstSub += adj.gstAmount;
        totalNetCredited += adj.netCreditedAmount;

        items.push({
          orderId: oId,
          customer: order.customer || order.details?.customerName || 'N/A',
          phaseTitle: advanceAmt > 0 ? 'Advance Payment' : 'Initial Payment',
          sourceType: srcType,
          bankName: bnkName || category,
          utrNumber: 'N/A',
          date: pDate,
          dateFormatted: pDate ? pDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A',
          grossAmount: adj.grossAmount,
          gstSubtracted: adj.gstAmount,
          netCreditedAmount: adj.netCreditedAmount,
          isPRorCash: adj.isPRorCash,
          deliveryDate: order.details?.deliveryDate || 'N/A'
        });
      }
    });

    // Sort items by date descending
    items.sort((a, b) => {
      if (!a.date) return 1;
      if (!b.date) return -1;
      return b.date.getTime() - a.date.getTime();
    });

    return {
      items,
      totals: {
        totalGross,
        totalGstSub,
        totalNetCredited,
        cashTotal,
        prBankTotal,
        sbiBankTotal,
        unionBankTotal,
        otherBankTotal,
        chequeTotal,
        transactionCount: items.length
      }
    };
  }, [payments, ordersMap, period, customStartDate, customEndDate, selectedSource]);

  // Helper currency format for UI
  const fmtUI = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  // Helper currency format for PDF (prevents Unicode '₹' symbol rendering bugs in jsPDF)
  const pdfFmt = (n: number) => `Rs. ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  // PDF Report Generator
  const generatePDFReport = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    
    // Header Banner Box (28mm height)
    doc.setFillColor(30, 41, 59); // slate-800
    doc.rect(0, 0, 297, 28, 'F');

    // Main Title
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('SRK MODULAR — COMPREHENSIVE PAYMENT REPORT', 12, 10.5);

    // Company Address
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text('Khasra No. 503/651, Balti Factory Compound, Near Prem Nagar Puliya, Agra Road Highway, Jaipur, Rajasthan, PIN 302031', 12, 16.2);

    // Subtitle & Filter Info on Line 3 inside header box
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(226, 232, 240);
    const filterLabel = selectedSource === 'ALL' ? 'All Accounts' : `${selectedSource} Bank/Mode`;
    doc.text(`Period: ${dateRangeLabel}    |    Account Filter: ${filterLabel}`, 12, 22.8);

    // Generation Timestamp on Top Right
    doc.setFontSize(8.5);
    doc.text(`Generated: ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`, 285, 22.8, { align: 'right' });

    // Summary Section Header
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.text('PAYMENT RECEIVED BREAKDOWN SUMMARY', 12, 33);

    const summaryHead = [
      'Total Net Credited',
      'PNB Bank Account',
      'ICICI Bank Account',
      'SBI Bank Account',
      'Union Bank Account',
      'Cheque / Other',
      'Subtracted GST'
    ];

    const summaryBody = [
      [
        pdfFmt(paymentReportData.totals.totalNetCredited),
        pdfFmt(paymentReportData.totals.prBankTotal),
        pdfFmt(paymentReportData.totals.cashTotal),
        pdfFmt(paymentReportData.totals.sbiBankTotal),
        pdfFmt(paymentReportData.totals.unionBankTotal),
        pdfFmt(paymentReportData.totals.chequeTotal + paymentReportData.totals.otherBankTotal),
        pdfFmt(paymentReportData.totals.totalGstSub)
      ]
    ];

    autoTable(doc, {
      startY: 36,
      margin: { left: 12, right: 12 },
      head: [summaryHead],
      body: summaryBody,
      theme: 'grid',
      headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8, halign: 'center' },
      bodyStyles: { textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8.5, halign: 'center' },
      styles: { cellPadding: 2.5, overflow: 'linebreak' }
    });

    const ledgerStartY = (doc as any).lastAutoTable.finalY + 9;

    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`ITEMIZED TRANSACTIONS LEDGER (${paymentReportData.totals.transactionCount} Received Payments)`, 12, ledgerStartY);

    // Ledger Table
    const tableRows = paymentReportData.items.map((item, index) => [
      index + 1,
      item.dateFormatted,
      item.orderId,
      item.customer,
      item.phaseTitle,
      item.sourceType === 'Bank' ? `Bank (${item.bankName || 'General'})` : item.sourceType,
      item.utrNumber,
      pdfFmt(item.grossAmount),
      item.gstSubtracted > 0 ? `-${pdfFmt(item.gstSubtracted)}` : 'Rs. 0',
      pdfFmt(item.netCreditedAmount)
    ]);

    autoTable(doc, {
      startY: ledgerStartY + 3,
      margin: { left: 12, right: 12 },
      head: [['#', 'Date', 'Order ID', 'Customer Name', 'Phase Title', 'Mode / Bank', 'UTR / Ref No', 'Gross Recd', 'GST Subtracted', 'Net Credited']],
      body: tableRows,
      theme: 'striped',
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8, halign: 'left' },
      bodyStyles: { fontSize: 7.5, textColor: [30, 41, 59], cellPadding: 2 },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 22 },
        2: { cellWidth: 36, fontStyle: 'bold' },
        3: { cellWidth: 50 },
        4: { cellWidth: 26 },
        5: { cellWidth: 26 },
        6: { cellWidth: 26 },
        7: { cellWidth: 25, halign: 'right' },
        8: { cellWidth: 25, halign: 'right' },
        9: { cellWidth: 29, halign: 'right', fontStyle: 'bold' }
      },
      foot: [[
        { content: 'TOTAL RECEIVED', colSpan: 7, styles: { halign: 'right', fontStyle: 'bold' } },
        pdfFmt(paymentReportData.totals.totalGross),
        `-${pdfFmt(paymentReportData.totals.totalGstSub)}`,
        pdfFmt(paymentReportData.totals.totalNetCredited)
      ]],
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold', fontSize: 8, halign: 'right' }
    });

    const filePeriodName = period.toUpperCase();
    doc.save(`SRK_Payment_Report_${filePeriodName}_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  // CSV / XLSX Export Generator
  const generateXLSXReport = () => {
    const excelRows = paymentReportData.items.map((item, index) => ({
      "S.No": index + 1,
      "Received Date": item.dateFormatted,
      "Order ID": item.orderId,
      "Customer Name": item.customer,
      "Phase Title": item.phaseTitle,
      "Payment Source": item.sourceType,
      "Bank Name": item.bankName || 'N/A',
      "UTR / Cheque Ref": item.utrNumber,
      "Gross Received Amount (INR)": item.grossAmount,
      "GST Subtracted (INR)": item.gstSubtracted,
      "Net Credited Amount (INR)": item.netCreditedAmount,
      "PNB / ICICI GST Exemption": item.isPRorCash ? "Yes" : "No",
      "Order Delivery Date": item.deliveryDate
    }));

    // Add Totals row
    excelRows.push({
      "S.No": "" as any,
      "Received Date": "TOTAL RECEIVED",
      "Order ID": "",
      "Customer Name": "",
      "Phase Title": "",
      "Payment Source": "",
      "Bank Name": "",
      "UTR / Cheque Ref": "",
      "Gross Received Amount (INR)": paymentReportData.totals.totalGross,
      "GST Subtracted (INR)": paymentReportData.totals.totalGstSub,
      "Net Credited Amount (INR)": paymentReportData.totals.totalNetCredited,
      "PNB / ICICI GST Exemption": "",
      "Order Delivery Date": ""
    });

    const worksheet = XLSX.utils.json_to_sheet(excelRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Payment Report");

    const filePeriodName = period.toUpperCase();
    XLSX.writeFile(workbook, `SRK_Payment_Report_${filePeriodName}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-indigo-600" />
            Analytics & Financial Reporting
          </h2>
          <p className="text-sm text-slate-500 font-semibold mt-1">
            Real-time metric dashboard and bank/cash payment receipts report generator.
          </p>
        </div>
      </div>

      {/* EXECUTIVE BUSINESS METRICS & GROWTH SUITE (AOV, TOTAL BILL, BUCKET SIZE, MoM, QoQ, YoY) */}
      <section className="bg-white border border-slate-200/90 rounded-2xl shadow-sm p-6 space-y-6">
        {/* Section Header & Interactive Filter Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                <TrendingUp className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-lg font-black text-slate-900 tracking-tight">Sales & Growth Performance Analytics</h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  AOV, Total Bills, Bucket Depth & Growth Trajectory ({businessMetrics.subTitle})
                </p>
              </div>
            </div>
          </div>

          {/* Granularity & Time Controls */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Segmented Filter Mode Buttons */}
            <div className="inline-flex p-1 bg-slate-100/90 rounded-xl border border-slate-200/80">
              <button
                type="button"
                onClick={() => setMetricsGranularity('month')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  metricsGranularity === 'month'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                Month-wise
              </button>
              <button
                type="button"
                onClick={() => setMetricsGranularity('year')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  metricsGranularity === 'year'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                <CalendarRange className="w-3.5 h-3.5" />
                Year-wise
              </button>
              <button
                type="button"
                onClick={() => setMetricsGranularity('custom')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                  metricsGranularity === 'custom'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                Custom
              </button>
            </div>

            {/* Dynamic Selectors Based on Granularity */}
            {metricsGranularity === 'month' && (
              <div className="flex items-center gap-2">
                <select
                  value={metricsMonth}
                  onChange={(e) => setMetricsMonth(Number(e.target.value))}
                  className="bg-slate-50 border border-slate-200 text-slate-800 text-xs font-bold rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                >
                  {MONTH_NAMES.map((name, idx) => (
                    <option key={idx} value={idx}>{name}</option>
                  ))}
                </select>
                <select
                  value={metricsYear}
                  onChange={(e) => setMetricsYear(Number(e.target.value))}
                  className="bg-slate-50 border border-slate-200 text-slate-800 text-xs font-bold rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                >
                  {availableYears.map(yr => (
                    <option key={yr} value={yr}>{yr}</option>
                  ))}
                </select>
              </div>
            )}

            {metricsGranularity === 'year' && (
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-500">Select Year:</label>
                <select
                  value={metricsYear}
                  onChange={(e) => setMetricsYear(Number(e.target.value))}
                  className="bg-slate-50 border border-slate-200 text-slate-800 text-xs font-bold rounded-xl px-3 py-2 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                >
                  {availableYears.map(yr => (
                    <option key={yr} value={yr}>Year {yr}</option>
                  ))}
                </select>
              </div>
            )}

            {metricsGranularity === 'custom' && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={metricsCustomStart}
                  onChange={(e) => setMetricsCustomStart(e.target.value)}
                  className="bg-slate-50 border border-slate-200 text-slate-800 text-xs font-bold rounded-xl px-2.5 py-1.5 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
                <span className="text-xs font-bold text-slate-400">to</span>
                <input
                  type="date"
                  value={metricsCustomEnd}
                  onChange={(e) => setMetricsCustomEnd(e.target.value)}
                  className="bg-slate-50 border border-slate-200 text-slate-800 text-xs font-bold rounded-xl px-2.5 py-1.5 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>
            )}

            {/* Export Metrics to Excel */}
            <button
              type="button"
              onClick={exportBusinessMetricsExcel}
              disabled={businessMetrics.current.totalBills === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              title="Download metrics as Excel spreadsheet"
            >
              <Download className="w-3.5 h-3.5" />
              Export .xlsx
            </button>
          </div>
        </div>

        {/* Period Active Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-50 rounded-xl border border-slate-200/80">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-pulse" />
            <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">Active Period:</span>
            <span className="text-sm font-black text-slate-900">{businessMetrics.title}</span>
            <span className="text-xs font-semibold text-slate-500">({businessMetrics.current.totalBills} Bills Processed)</span>
          </div>
          <div className="flex items-center gap-4 text-xs font-semibold text-slate-600">
            <div>
              Total Invoiced: <span className="font-extrabold text-slate-900">₹{Math.round(businessMetrics.current.totalRevenue).toLocaleString('en-IN')}</span>
            </div>
            <div>
              Total Products: <span className="font-extrabold text-slate-900">{businessMetrics.current.totalUnits} Units</span>
            </div>
          </div>
        </div>

        {/* CURRENT DATE VS PREVIOUS MONTH SAME DATE REVENUE & GROWTH/DECREASE BENCHMARK */}
        <div className="bg-gradient-to-br from-indigo-50/70 via-white to-slate-50 border-2 border-indigo-200/90 rounded-2xl p-5 shadow-xs space-y-4">
          {/* Card Header with Controls */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-indigo-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-indigo-600 text-white rounded-xl shadow-xs">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-base font-black text-slate-900 tracking-tight">
                    Current Date Revenue Benchmark
                  </h4>
                  <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200">
                    Day-on-Day / MTD
                  </span>
                </div>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Comparing {benchmarkCurrentDateMetrics.curLabel} vs previous month ({benchmarkCurrentDateMetrics.prevLabel})
                </p>
              </div>
            </div>

            {/* Controls: Scope & Day Picker */}
            <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
              {/* Scope Selector: Single Day vs MTD */}
              <div className="inline-flex p-1 bg-white rounded-xl border border-slate-200 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setBenchmarkScope('single_day')}
                  className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                    benchmarkScope === 'single_day'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Single Date ({benchmarkCurrentDateMetrics.effectiveDay}th)
                </button>
                <button
                  type="button"
                  onClick={() => setBenchmarkScope('mtd')}
                  className={`px-2.5 py-1 text-xs font-bold rounded-lg transition-all cursor-pointer ${
                    benchmarkScope === 'mtd'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  MTD (1st–{benchmarkCurrentDateMetrics.effectiveDay}th)
                </button>
              </div>

              {/* Day Picker */}
              <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-2 py-1 shadow-2xs">
                <label className="text-[11px] font-bold text-slate-500">Day:</label>
                <select
                  value={benchmarkDay}
                  onChange={(e) => setBenchmarkDay(Number(e.target.value))}
                  className="text-xs font-bold text-slate-800 bg-transparent focus:outline-none cursor-pointer"
                >
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d}{d === todayDateObj.getDate() ? ' (Today)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Reset to Today Button */}
              <button
                type="button"
                onClick={() => setBenchmarkDay(todayDateObj.getDate())}
                disabled={benchmarkDay === todayDateObj.getDate()}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                  benchmarkDay === todayDateObj.getDate()
                    ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                    : 'bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50 shadow-2xs'
                }`}
                title="Reset day to Today's date"
              >
                <RotateCcw className="w-3 h-3" />
                Today
              </button>
            </div>
          </div>

          {/* Metric Visuals: 3 Main Blocks */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Block 1: Current Month Date Revenue */}
            <div className="bg-white/95 p-4 rounded-xl border border-indigo-100 shadow-2xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold text-indigo-950/70 uppercase tracking-wider">
                    Current Month Date Revenue
                  </span>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100">
                    {benchmarkCurrentDateMetrics.curLabel}
                  </span>
                </div>
                <div className="text-2xl lg:text-3xl font-black text-slate-900 tracking-tight">
                  ₹{Math.round(benchmarkCurrentDateMetrics.curRevenue).toLocaleString('en-IN')}
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500 font-semibold">Total Invoices</span>
                <span className="font-extrabold text-slate-800">
                  {benchmarkCurrentDateMetrics.curBills} Bills ({benchmarkCurrentDateMetrics.curUnits} Units)
                </span>
              </div>
            </div>

            {/* Block 2: Previous Month Same Date Revenue */}
            <div className="bg-white/95 p-4 rounded-xl border border-indigo-100 shadow-2xs flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    Previous Month Same Date
                  </span>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                    {benchmarkCurrentDateMetrics.prevLabel}
                  </span>
                </div>
                <div className="text-2xl lg:text-3xl font-black text-slate-800 tracking-tight">
                  ₹{Math.round(benchmarkCurrentDateMetrics.prevRevenue).toLocaleString('en-IN')}
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500 font-semibold">Prior Invoices</span>
                <span className="font-extrabold text-slate-700">
                  {benchmarkCurrentDateMetrics.prevBills} Bills ({benchmarkCurrentDateMetrics.prevUnits} Units)
                </span>
              </div>
            </div>

            {/* Block 3: Growth or Decrease Result */}
            <div className={`p-4 rounded-xl border shadow-2xs flex flex-col justify-between ${
              benchmarkCurrentDateMetrics.growth.isNewBase
                ? 'bg-indigo-50/80 border-indigo-200'
                : benchmarkCurrentDateMetrics.growth.isPositive
                  ? 'bg-emerald-50/80 border-emerald-200'
                  : benchmarkCurrentDateMetrics.growth.isNegative
                    ? 'bg-rose-50/80 border-rose-200'
                    : 'bg-slate-50 border-slate-200'
            }`}>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Growth / Decrease Pace
                  </span>
                  {/* Badge */}
                  {benchmarkCurrentDateMetrics.growth.isNewBase ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase px-2 py-0.5 rounded-md bg-indigo-600 text-white shadow-2xs">
                      <Sparkles className="w-3 h-3" />
                      New Base
                    </span>
                  ) : benchmarkCurrentDateMetrics.growth.isPositive ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase px-2 py-0.5 rounded-md bg-emerald-600 text-white shadow-2xs">
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      Growth
                    </span>
                  ) : benchmarkCurrentDateMetrics.growth.isNegative ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase px-2 py-0.5 rounded-md bg-rose-600 text-white shadow-2xs">
                      <ArrowDownRight className="w-3.5 h-3.5" />
                      Decrease
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase px-2 py-0.5 rounded-md bg-slate-600 text-white shadow-2xs">
                      Equal (0%)
                    </span>
                  )}
                </div>

                {/* Growth or Decrease Percentage */}
                <div className="flex items-baseline gap-2">
                  <div className={`text-2xl lg:text-3xl font-black tracking-tight ${
                    benchmarkCurrentDateMetrics.growth.isNewBase
                      ? 'text-indigo-700'
                      : benchmarkCurrentDateMetrics.growth.isPositive
                        ? 'text-emerald-700'
                        : benchmarkCurrentDateMetrics.growth.isNegative
                          ? 'text-rose-700'
                          : 'text-slate-700'
                  }`}>
                    {benchmarkCurrentDateMetrics.growth.displayText}
                  </div>
                  <span className="text-xs font-bold text-slate-500">
                    {benchmarkCurrentDateMetrics.growth.isPositive ? 'Growth' : benchmarkCurrentDateMetrics.growth.isNegative ? 'Decrease' : ''}
                  </span>
                </div>
              </div>

              {/* Variance Footnote */}
              <div className="mt-3 pt-2.5 border-t border-slate-200/80 flex items-center justify-between text-xs">
                <span className="text-slate-600 font-semibold">Net Difference</span>
                <span className={`font-extrabold ${
                  benchmarkCurrentDateMetrics.diffRevenue > 0
                    ? 'text-emerald-700'
                    : benchmarkCurrentDateMetrics.diffRevenue < 0
                      ? 'text-rose-700'
                      : 'text-slate-700'
                }`}>
                  {benchmarkCurrentDateMetrics.diffRevenue > 0 ? '+' : ''}
                  ₹{Math.round(benchmarkCurrentDateMetrics.diffRevenue).toLocaleString('en-IN')}
                  <span className="text-[10px] font-semibold text-slate-500 ml-1">
                    ({benchmarkCurrentDateMetrics.diffBills > 0 ? '+' : ''}{benchmarkCurrentDateMetrics.diffBills} bills)
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 6 PRIMARY EXECUTIVE KPI CARDS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {/* 1. AOV */}
          <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs hover:shadow-xs transition-shadow flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start gap-1.5 mb-1.5">
                <p className="text-slate-500 text-[11px] font-bold uppercase tracking-wider">Avg Order Value (AOV)</p>
                <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 shrink-0">
                  <DollarSign className="w-4 h-4" />
                </div>
              </div>
              <p className="text-xl md:text-2xl font-black text-slate-900">
                ₹{Math.round(businessMetrics.current.aov).toLocaleString('en-IN')}
              </p>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-slate-500">Sales ÷ Total Bills</span>
              <span className="text-[10px] font-bold text-emerald-700 truncate">
                ₹{Math.round(businessMetrics.current.totalRevenue).toLocaleString('en-IN')} / {businessMetrics.current.totalBills} bills
              </span>
            </div>
          </div>

          {/* 2. TOTAL BILL */}
          <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs hover:shadow-xs transition-shadow flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start gap-1.5 mb-1.5">
                <p className="text-slate-500 text-[11px] font-bold uppercase tracking-wider">Total Bill Count</p>
                <div className="p-1.5 rounded-lg bg-blue-50 text-blue-600 shrink-0">
                  <Receipt className="w-4 h-4" />
                </div>
              </div>
              <p className="text-xl md:text-2xl font-black text-slate-900">
                {businessMetrics.current.totalBills} <span className="text-xs font-bold text-slate-500">Bills</span>
              </p>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-slate-500">Total Volume</span>
              <span className="text-[10px] font-bold text-blue-700 truncate">
                {businessMetrics.current.totalUnits} items across bills
              </span>
            </div>
          </div>

          {/* 3. BUCKET SIZE */}
          <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs hover:shadow-xs transition-shadow flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start gap-1.5 mb-1.5">
                <p className="text-slate-500 text-[11px] font-bold uppercase tracking-wider">Bucket Size (Depth)</p>
                <div className="p-1.5 rounded-lg bg-purple-50 text-purple-600 shrink-0">
                  <Package className="w-4 h-4" />
                </div>
              </div>
              <p className="text-xl md:text-2xl font-black text-slate-900">
                {businessMetrics.current.bucketSize.toFixed(1)} <span className="text-xs font-bold text-slate-500">Units/Bill</span>
              </p>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-slate-500">Total Units ÷ Total Bills</span>
              <span className="text-[10px] font-bold text-purple-700 truncate">
                Avg {businessMetrics.current.bucketSize.toFixed(1)} items / order
              </span>
            </div>
          </div>

          {/* 4. MoM GROWTH */}
          <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs hover:shadow-xs transition-shadow flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start gap-1.5 mb-1.5">
                <p className="text-slate-500 text-[11px] font-bold uppercase tracking-wider">MoM Growth</p>
                <div className={`p-1.5 rounded-lg shrink-0 ${
                  businessMetrics.mom.isNewBase
                    ? 'bg-indigo-50 text-indigo-600'
                    : businessMetrics.mom.isPositive 
                      ? 'bg-emerald-50 text-emerald-600' 
                      : businessMetrics.mom.isNegative
                        ? 'bg-rose-50 text-rose-600'
                        : 'bg-slate-100 text-slate-500'
                }`}>
                  {businessMetrics.mom.isNewBase ? (
                    <Sparkles className="w-4 h-4" />
                  ) : businessMetrics.mom.isPositive ? (
                    <ArrowUpRight className="w-4 h-4" />
                  ) : businessMetrics.mom.isNegative ? (
                    <ArrowDownRight className="w-4 h-4" />
                  ) : (
                    <TrendingUp className="w-4 h-4" />
                  )}
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <p className={`text-xl md:text-2xl font-black ${
                  businessMetrics.mom.isNewBase
                    ? 'text-indigo-600'
                    : businessMetrics.mom.isPositive 
                      ? 'text-emerald-600' 
                      : businessMetrics.mom.isNegative
                        ? 'text-rose-600'
                        : 'text-slate-700'
                }`}>
                  {businessMetrics.mom.displayText}
                </p>
                {businessMetrics.mom.isNewBase && (
                  <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                    Baseline
                  </span>
                )}
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-slate-500 truncate">{businessMetrics.mom.label}</span>
              <span className="text-[10px] font-bold text-slate-700 truncate" title={businessMetrics.mom.detailNote}>
                Prior: ₹{Math.round(businessMetrics.mom.prevValue).toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {/* 5. QoQ GROWTH */}
          <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs hover:shadow-xs transition-shadow flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start gap-1.5 mb-1.5">
                <p className="text-slate-500 text-[11px] font-bold uppercase tracking-wider">QoQ Growth</p>
                <div className={`p-1.5 rounded-lg shrink-0 ${
                  businessMetrics.qoq.isNewBase
                    ? 'bg-indigo-50 text-indigo-600'
                    : businessMetrics.qoq.isPositive 
                      ? 'bg-emerald-50 text-emerald-600' 
                      : businessMetrics.qoq.isNegative
                        ? 'bg-rose-50 text-rose-600'
                        : 'bg-slate-100 text-slate-500'
                }`}>
                  {businessMetrics.qoq.isNewBase ? (
                    <Sparkles className="w-4 h-4" />
                  ) : businessMetrics.qoq.isPositive ? (
                    <ArrowUpRight className="w-4 h-4" />
                  ) : businessMetrics.qoq.isNegative ? (
                    <ArrowDownRight className="w-4 h-4" />
                  ) : (
                    <TrendingUp className="w-4 h-4" />
                  )}
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <p className={`text-xl md:text-2xl font-black ${
                  businessMetrics.qoq.isNewBase
                    ? 'text-indigo-600'
                    : businessMetrics.qoq.isPositive 
                      ? 'text-emerald-600' 
                      : businessMetrics.qoq.isNegative
                        ? 'text-rose-600'
                        : 'text-slate-700'
                }`}>
                  {businessMetrics.qoq.displayText}
                </p>
                {businessMetrics.qoq.isNewBase && (
                  <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                    Baseline
                  </span>
                )}
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-slate-500 truncate">{businessMetrics.qoq.label}</span>
              <span className="text-[10px] font-bold text-slate-700 truncate" title={businessMetrics.qoq.detailNote}>
                Prior: ₹{Math.round(businessMetrics.qoq.prevValue).toLocaleString('en-IN')}
              </span>
            </div>
          </div>

          {/* 6. YoY GROWTH */}
          <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs hover:shadow-xs transition-shadow flex flex-col justify-between">
            <div>
              <div className="flex justify-between items-start gap-1.5 mb-1.5">
                <p className="text-slate-500 text-[11px] font-bold uppercase tracking-wider">YoY Growth</p>
                <div className={`p-1.5 rounded-lg shrink-0 ${
                  businessMetrics.yoy.isNewBase
                    ? 'bg-indigo-50 text-indigo-600'
                    : businessMetrics.yoy.isPositive 
                      ? 'bg-emerald-50 text-emerald-600' 
                      : businessMetrics.yoy.isNegative
                        ? 'bg-rose-50 text-rose-600'
                        : 'bg-slate-100 text-slate-500'
                }`}>
                  {businessMetrics.yoy.isNewBase ? (
                    <Sparkles className="w-4 h-4" />
                  ) : businessMetrics.yoy.isPositive ? (
                    <ArrowUpRight className="w-4 h-4" />
                  ) : businessMetrics.yoy.isNegative ? (
                    <ArrowDownRight className="w-4 h-4" />
                  ) : (
                    <TrendingUp className="w-4 h-4" />
                  )}
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <p className={`text-xl md:text-2xl font-black ${
                  businessMetrics.yoy.isNewBase
                    ? 'text-indigo-600'
                    : businessMetrics.yoy.isPositive 
                      ? 'text-emerald-600' 
                      : businessMetrics.yoy.isNegative
                        ? 'text-rose-600'
                        : 'text-slate-700'
                }`}>
                  {businessMetrics.yoy.displayText}
                </p>
                {businessMetrics.yoy.isNewBase && (
                  <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                    Baseline
                  </span>
                )}
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-col gap-0.5">
              <span className="text-[10px] font-semibold text-slate-500 truncate">{businessMetrics.yoy.label}</span>
              <span className="text-[10px] font-bold text-slate-700 truncate" title={businessMetrics.yoy.detailNote}>
                Prior: ₹{Math.round(businessMetrics.yoy.prevValue).toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>

        {/* BILL COUNT PER EMPLOYEE */}
        <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
              <Users className="w-4 h-4 text-blue-600" />
              Bill Count per Employee ({businessMetrics.title})
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              {selectedEmployeeName && (
                <button
                  type="button"
                  onClick={() => setSelectedEmployeeKey(null)}
                  className="text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-0.5 rounded-full transition-colors cursor-pointer"
                >
                  Filtered: {selectedEmployeeName} ×
                </button>
              )}
              <span className="text-[11px] font-semibold text-slate-500">
                {employeeBillStats.length} {employeeBillStats.length === 1 ? 'Employee' : 'Employees'} • {businessMetrics.current.totalBills} Total Bills
              </span>
              {employeeBillStats.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => exportEmployeeOrdersExcel(selectedEmployeeKey)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-2xs transition-colors cursor-pointer"
                    title={selectedEmployeeName ? `Download ${selectedEmployeeName}'s orders (Excel)` : 'Download all employees orders (Excel)'}
                  >
                    <Download className="w-3 h-3" />
                    {selectedEmployeeName ? 'Excel' : 'All Excel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => exportEmployeeOrdersPDF(selectedEmployeeKey)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shadow-2xs transition-colors cursor-pointer"
                    title={selectedEmployeeName ? `Download ${selectedEmployeeName}'s orders (PDF)` : 'Download all employees orders (PDF)'}
                  >
                    <FileText className="w-3 h-3" />
                    {selectedEmployeeName ? 'PDF' : 'All PDF'}
                  </button>
                </div>
              )}
            </div>
          </div>

          {employeeBillStats.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              No bills recorded for this period yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {employeeBillStats.map((emp) => {
                const isSelected = selectedEmployeeKey === emp.key;
                const initials = emp.name
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <div
                    key={emp.key}
                    role="button"
                    tabIndex={0}
                    onClick={() =>
                      setSelectedEmployeeKey((prev) => (prev === emp.key ? null : emp.key))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedEmployeeKey((prev) => (prev === emp.key ? null : emp.key));
                      }
                    }}
                    className={`text-left bg-white p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-blue-500 ring-2 ring-blue-100 shadow-xs'
                        : 'border-slate-200/90 hover:border-blue-300 hover:shadow-xs'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 font-black text-[11px] flex items-center justify-center shrink-0">
                          {initials}
                        </div>
                        <p className="text-xs font-bold text-slate-900 truncate" title={emp.name}>
                          {emp.name}
                        </p>
                      </div>
                      <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded shrink-0">
                        {emp.billSharePct.toFixed(0)}%
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-xl font-black text-slate-900">{emp.billCount}</span>
                        <span className="text-[11px] font-bold text-slate-500">
                          {emp.billCount === 1 ? 'Bill' : 'Bills'}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-slate-500">
                        {emp.totalUnits} qty
                      </span>
                    </div>

                    <div className="mt-2 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full transition-all"
                        style={{ width: `${Math.max(4, Math.round(emp.billSharePct))}%` }}
                      />
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] font-semibold text-slate-500 gap-2">
                      <span className="font-bold text-emerald-700 truncate" title="Total Order Amount">
                        Amt: ₹{Math.round(emp.totalRevenue).toLocaleString('en-IN')}
                      </span>
                      <span
                        className={`font-bold truncate ${emp.totalRemaining > 0 ? 'text-amber-700' : 'text-emerald-600'}`}
                        title="Total Remaining Amount"
                      >
                        Rem: ₹{Math.round(emp.totalRemaining).toLocaleString('en-IN')}
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between text-[10px] font-semibold gap-2">
                      <span className="text-violet-700 truncate" title={`Chairs (${emp.chairUnits} qty)`}>
                        Chairs: ₹{Math.round(emp.chairAmount).toLocaleString('en-IN')} ({emp.chairUnits})
                      </span>
                      <span className="text-teal-700 truncate" title={`Other Furniture (${emp.otherFurnitureUnits} qty)`}>
                        Other: ₹{Math.round(emp.otherFurnitureAmount).toLocaleString('en-IN')} ({emp.otherFurnitureUnits})
                      </span>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-1.5">
                      <span className="text-[10px] font-semibold text-slate-400 truncate">
                        Avg ₹{Math.round(emp.aov).toLocaleString('en-IN')}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            exportEmployeeOrdersExcel(emp.key);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-bold transition-colors cursor-pointer"
                          title={`Download ${emp.name}'s orders as Excel`}
                        >
                          <Download className="w-2.5 h-2.5" />
                          Excel
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            exportEmployeeOrdersPDF(emp.key);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[10px] font-bold transition-colors cursor-pointer"
                          title={`Download ${emp.name}'s orders as PDF`}
                        >
                          <FileText className="w-2.5 h-2.5" />
                          PDF
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* CHAIRS VS OTHER FURNITURE SALES SPLIT */}
        <div className="bg-white border border-slate-200/90 rounded-xl p-4 space-y-3 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
              <Layers className="w-4 h-4 text-violet-600" />
              Chairs vs Other Furniture Breakdown ({businessMetrics.title}{selectedEmployeeName ? ` • ${selectedEmployeeName}` : ''})
            </h4>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold text-slate-500">
                Total: ₹{Math.round(categoryRevenueBreakdown.totalAmount).toLocaleString('en-IN')}
              </span>
              <button
                type="button"
                onClick={exportLastThreeMonthsExcel}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-2xs transition-colors cursor-pointer"
                title="Download Last 3 Months Excel (3-Month Summary, Employee Summary, All Orders, Chairs Items & Other Furniture Items)"
              >
                <Download className="w-3.5 h-3.5" />
                Last 3 Months Excel
              </button>
              {filteredPeriodOrders.length > 0 && (
                <button
                  type="button"
                  onClick={exportChairsVsOtherPDF}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-[11px] font-bold shadow-2xs transition-colors cursor-pointer"
                  title="Download Chairs vs Other Furniture itemized PDF report"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Download PDF
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Chairs Card */}
            <div className="bg-violet-50/60 border border-violet-200/80 rounded-xl p-4 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">
                    Chairs / Seating
                  </p>
                  <p className="text-2xl font-black text-slate-900 mt-1">
                    ₹{Math.round(categoryRevenueBreakdown.chairAmount).toLocaleString('en-IN')}
                  </p>
                </div>
                <span className="text-xs font-black text-violet-700 bg-white border border-violet-200 px-2.5 py-1 rounded-lg">
                  {categoryRevenueBreakdown.chairPct.toFixed(1)}%
                </span>
              </div>
              <div className="mt-3 pt-2.5 border-t border-violet-200/70 flex items-center justify-between text-[11px] font-bold text-violet-900/80">
                <span>{categoryRevenueBreakdown.chairUnits} Chairs Sold</span>
                <span>Across {categoryRevenueBreakdown.ordersWithChairs} {categoryRevenueBreakdown.ordersWithChairs === 1 ? 'Order' : 'Orders'}</span>
              </div>
            </div>

            {/* Other Furniture Card */}
            <div className="bg-teal-50/60 border border-teal-200/80 rounded-xl p-4 flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-teal-700">
                    Other Furniture (Tables, Workstations, Storage &amp; More)
                  </p>
                  <p className="text-2xl font-black text-slate-900 mt-1">
                    ₹{Math.round(categoryRevenueBreakdown.otherFurnitureAmount).toLocaleString('en-IN')}
                  </p>
                </div>
                <span className="text-xs font-black text-teal-700 bg-white border border-teal-200 px-2.5 py-1 rounded-lg">
                  {categoryRevenueBreakdown.otherPct.toFixed(1)}%
                </span>
              </div>
              <div className="mt-3 pt-2.5 border-t border-teal-200/70 flex items-center justify-between text-[11px] font-bold text-teal-900/80">
                <span>{categoryRevenueBreakdown.otherFurnitureUnits} Units Sold</span>
                <span>Across {categoryRevenueBreakdown.ordersWithOther} {categoryRevenueBreakdown.ordersWithOther === 1 ? 'Order' : 'Orders'}</span>
              </div>
            </div>
          </div>

          {categoryRevenueBreakdown.totalAmount > 0 && (
            <div className="space-y-1">
              <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden flex">
                <div
                  className="h-full bg-violet-600 transition-all"
                  style={{ width: `${categoryRevenueBreakdown.chairPct}%` }}
                  title={`Chairs: ${categoryRevenueBreakdown.chairPct.toFixed(1)}%`}
                />
                <div
                  className="h-full bg-teal-500 transition-all"
                  style={{ width: `${categoryRevenueBreakdown.otherPct}%` }}
                  title={`Other Furniture: ${categoryRevenueBreakdown.otherPct.toFixed(1)}%`}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
                <span className="text-violet-700">● Chairs ({categoryRevenueBreakdown.chairPct.toFixed(1)}%)</span>
                <span className="text-teal-700">● Other Furniture ({categoryRevenueBreakdown.otherPct.toFixed(1)}%)</span>
              </div>
            </div>
          )}
        </div>

        {/* DETAILED DRILLDOWN & TABLES BASED ON MODE */}

        {/* 1. YEAR-WISE DRILLDOWN: 12 Months Matrix & 4 Quarters Breakdown */}
        {metricsGranularity === 'year' && (
          <div className="space-y-6 pt-2">
            {/* 4 Quarters Performance Cards */}
            <div>
              <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider mb-3 flex items-center gap-2">
                <PieChart className="w-4 h-4 text-indigo-600" />
                Quarterly Pace & Expansion (Year {metricsYear})
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {yearlyQuarterlyData.map((q, idx) => (
                  <div key={idx} className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-black text-slate-900">{q.label}</span>
                      <span className={`text-[11px] font-black px-2 py-0.5 rounded-md ${
                        q.qoqRevenueGrowth.isNewBase
                          ? 'bg-indigo-100 text-indigo-700'
                          : q.qoqRevenueGrowth.isPositive 
                            ? 'bg-emerald-100 text-emerald-700' 
                            : q.qoqRevenueGrowth.isNegative
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-slate-100 text-slate-600'
                      }`}>
                        {q.qoqRevenueGrowth.isNewBase ? 'New Base' : `${q.qoqRevenueGrowth.displayText} QoQ`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200/60 text-xs">
                      <div>
                        <span className="text-slate-400 font-medium block text-[10px]">Revenue</span>
                        <span className="font-extrabold text-slate-800">₹{Math.round(q.totalRevenue).toLocaleString('en-IN')}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-medium block text-[10px]">AOV</span>
                        <span className="font-extrabold text-slate-800">₹{Math.round(q.aov).toLocaleString('en-IN')}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-medium block text-[10px]">Total Bills</span>
                        <span className="font-extrabold text-slate-800">{q.totalBills} bills</span>
                      </div>
                      <div>
                        <span className="text-slate-400 font-medium block text-[10px]">Bucket Size</span>
                        <span className="font-extrabold text-slate-800">{q.bucketSize.toFixed(1)} u/bill</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 12-Month Performance Table */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                  <TableIcon className="w-4 h-4 text-indigo-600" />
                  12-Month Progression & MoM Trajectory (Year {metricsYear})
                </h4>
                <span className="text-xs font-semibold text-slate-500">Jan — Dec Matrix</span>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4">Month</th>
                      <th className="py-3 px-4 text-center">Total Bills</th>
                      <th className="py-3 px-4 text-center">Total Units Sold</th>
                      <th className="py-3 px-4 text-center">Bucket Size (Units/Bill)</th>
                      <th className="py-3 px-4 text-right">Total Revenue</th>
                      <th className="py-3 px-4 text-right">AOV (Average Order)</th>
                      <th className="py-3 px-4 text-center">MoM Revenue Growth</th>
                      <th className="py-3 px-4 text-center">MoM Bills Growth</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {yearlyMonthlyData.map((m, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-bold text-slate-900">{m.monthName}</td>
                        <td className="py-3 px-4 text-center">
                          <span className="font-extrabold text-slate-800">{m.totalBills}</span>
                        </td>
                        <td className="py-3 px-4 text-center font-bold text-slate-700">{m.totalUnits}</td>
                        <td className="py-3 px-4 text-center">
                          <span className="font-extrabold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-md">
                            {m.bucketSize.toFixed(1)} u/bill
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                          ₹{Math.round(m.totalRevenue).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold text-emerald-700">
                          ₹{Math.round(m.aov).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`inline-flex items-center gap-1 font-bold ${
                            m.momRevenueGrowth.isNewBase
                              ? 'text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md'
                              : m.momRevenueGrowth.isPositive 
                                ? 'text-emerald-600' 
                                : m.momRevenueGrowth.isNegative 
                                  ? 'text-rose-600' 
                                  : 'text-slate-400'
                          }`}>
                            {m.momRevenueGrowth.displayText}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`inline-flex items-center gap-1 font-bold ${
                            m.momBillsGrowth.isNewBase
                              ? 'text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md'
                              : m.momBillsGrowth.isPositive 
                                ? 'text-blue-600' 
                                : m.momBillsGrowth.isNegative 
                                  ? 'text-amber-600' 
                                  : 'text-slate-400'
                          }`}>
                            {m.momBillsGrowth.displayText}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 2. MONTH-WISE DRILLDOWN: Bills Breakdown Table */}
        {metricsGranularity === 'month' && (
          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <Receipt className="w-4 h-4 text-indigo-600" />
                Customer Bills & Product Basket Breakdown ({MONTH_NAMES[metricsMonth]} {metricsYear})
              </h4>
              <span className="text-xs font-semibold text-slate-500">
                {filteredPeriodOrders.length} {selectedEmployeeName ? `of ${businessMetrics.current.orders.length} ` : ''}Invoices Processed
              </span>
            </div>

            {filteredPeriodOrders.length === 0 ? (
              <div className="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                <p className="text-xs font-bold text-slate-500">No customer bills recorded in {MONTH_NAMES[metricsMonth]} {metricsYear}.</p>
                <p className="text-[11px] text-slate-400 mt-1">Select another month or check newly created orders.</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4">Order ID</th>
                      <th className="py-3 px-4">Customer Name</th>
                      <th className="py-3 px-4">Employee</th>
                      <th className="py-3 px-4">Bill Date</th>
                      <th className="py-3 px-4 text-center">Quantity</th>
                      <th className="py-3 px-4 text-right">Chairs Amt</th>
                      <th className="py-3 px-4 text-right">Other Furn.</th>
                      <th className="py-3 px-4 text-right">Bill Amount (INR)</th>
                      <th className="py-3 px-4">Received In (Bank)</th>
                      <th className="py-3 px-4 text-right">Remaining Amount</th>
                      <th className="py-3 px-4 text-right">Revenue Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {filteredPeriodOrders.map((o, idx) => {
                      const share = businessMetrics.current.totalRevenue > 0 
                        ? (o.revenue / businessMetrics.current.totalRevenue) * 100 
                        : 0;
                      return (
                        <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 font-extrabold text-indigo-600">{o.orderNumber}</td>
                          <td className="py-3 px-4 font-bold text-slate-900">{o.customer}</td>
                          <td className="py-3 px-4 font-semibold text-slate-600">{o.employee}</td>
                          <td className="py-3 px-4 text-slate-500 font-semibold">{o.date.toLocaleDateString('en-IN')}</td>
                          <td className="py-3 px-4 text-center">
                            <span className="font-extrabold text-slate-800 bg-slate-100 px-2.5 py-0.5 rounded-md">
                              {o.units} units
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-violet-700">
                            {o.chairAmount > 0 ? `₹${Math.round(o.chairAmount).toLocaleString('en-IN')}` : '-'}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-teal-700">
                            {o.otherFurnitureAmount > 0 ? `₹${Math.round(o.otherFurnitureAmount).toLocaleString('en-IN')}` : '-'}
                          </td>
                          <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                            ₹{Math.round(o.revenue).toLocaleString('en-IN')}
                          </td>
                          <td className="py-3 px-4">
                            {o.receivedBanks === '-' ? (
                              <span className="text-slate-400 font-semibold">-</span>
                            ) : (
                              <span className="inline-block text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md">
                                {o.receivedBanks}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-extrabold">
                            <span className={o.remainingAmount > 0 ? 'text-amber-700' : 'text-emerald-600'}>
                              ₹{Math.round(o.remainingAmount).toLocaleString('en-IN')}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-emerald-700">
                            {share.toFixed(1)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 3. CUSTOM RANGE DRILLDOWN */}
        {metricsGranularity === 'custom' && (
          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <Receipt className="w-4 h-4 text-indigo-600" />
                Custom Window Bill Registry ({businessMetrics.title})
              </h4>
              <span className="text-xs font-semibold text-slate-500">
                {filteredPeriodOrders.length} {selectedEmployeeName ? `of ${businessMetrics.current.orders.length} ` : ''}Bills in Selected Span
              </span>
            </div>

            {filteredPeriodOrders.length === 0 ? (
              <div className="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                <p className="text-xs font-bold text-slate-500">No bills found in the selected date window.</p>
                <p className="text-[11px] text-slate-400 mt-1">Adjust start date or end date to broaden your search.</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4">Order ID</th>
                      <th className="py-3 px-4">Customer Name</th>
                      <th className="py-3 px-4">Employee</th>
                      <th className="py-3 px-4">Bill Date</th>
                      <th className="py-3 px-4 text-center">Quantity</th>
                      <th className="py-3 px-4 text-right">Chairs Amt</th>
                      <th className="py-3 px-4 text-right">Other Furn.</th>
                      <th className="py-3 px-4 text-right">Bill Amount (INR)</th>
                      <th className="py-3 px-4">Received In (Bank)</th>
                      <th className="py-3 px-4 text-right">Remaining Amount</th>
                      <th className="py-3 px-4 text-right">Contribution %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {filteredPeriodOrders.map((o, idx) => {
                      const share = businessMetrics.current.totalRevenue > 0 
                        ? (o.revenue / businessMetrics.current.totalRevenue) * 100 
                        : 0;
                      return (
                        <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 font-extrabold text-indigo-600">{o.orderNumber}</td>
                          <td className="py-3 px-4 font-bold text-slate-900">{o.customer}</td>
                          <td className="py-3 px-4 font-semibold text-slate-600">{o.employee}</td>
                          <td className="py-3 px-4 text-slate-500 font-semibold">{o.date.toLocaleDateString('en-IN')}</td>
                          <td className="py-3 px-4 text-center font-bold text-slate-800">{o.units}</td>
                          <td className="py-3 px-4 text-right font-bold text-violet-700">
                            {o.chairAmount > 0 ? `₹${Math.round(o.chairAmount).toLocaleString('en-IN')}` : '-'}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-teal-700">
                            {o.otherFurnitureAmount > 0 ? `₹${Math.round(o.otherFurnitureAmount).toLocaleString('en-IN')}` : '-'}
                          </td>
                          <td className="py-3 px-4 text-right font-extrabold text-slate-900">
                            ₹{Math.round(o.revenue).toLocaleString('en-IN')}
                          </td>
                          <td className="py-3 px-4">
                            {o.receivedBanks === '-' ? (
                              <span className="text-slate-400 font-semibold">-</span>
                            ) : (
                              <span className="inline-block text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-100 px-2 py-0.5 rounded-md">
                                {o.receivedBanks}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-extrabold">
                            <span className={o.remainingAmount > 0 ? 'text-amber-700' : 'text-emerald-600'}>
                              ₹{Math.round(o.remainingAmount).toLocaleString('en-IN')}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-emerald-700">
                            {share.toFixed(1)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* MONTHLY DISPATCHED REPORT SECTION */}
      <section className="bg-white border border-slate-200/90 rounded-2xl shadow-sm p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-2 bg-cyan-50 text-cyan-700 rounded-xl">
                <Truck className="w-5 h-5" />
              </span>
              <h3 className="text-lg font-black text-slate-900">
                Monthly Dispatched Report ({monthlyDispatchReport.monthLabel})
              </h3>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-1">
              Track how many orders, units, and total ₹ value were dispatched in any month, plus pending dispatch balance.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Date Basis Toggle */}
            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setDispatchDateBasis('dispatch_date')}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                  dispatchDateBasis === 'dispatch_date'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                By Dispatch Date
              </button>
              <button
                type="button"
                onClick={() => setDispatchDateBasis('order_date')}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                  dispatchDateBasis === 'order_date'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                By Order Date
              </button>
              <button
                type="button"
                onClick={() => setDispatchDateBasis('same_month')}
                className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                  dispatchDateBasis === 'same_month'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
                title="Only orders BOTH booked AND dispatched in this selected month"
              >
                Booked &amp; Dispatched
              </button>
            </div>

            {/* Month & Year Picker */}
            <select
              value={dispatchReportMonth}
              onChange={(e) => setDispatchReportMonth(Number(e.target.value))}
              className="text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 cursor-pointer"
            >
              {MONTH_NAMES.map((mName, idx) => (
                <option key={mName} value={idx}>{mName}</option>
              ))}
            </select>
            <select
              value={dispatchReportYear}
              onChange={(e) => setDispatchReportYear(Number(e.target.value))}
              className="text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 cursor-pointer"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>{yr}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={exportMonthlyDispatchedExcel}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Excel
            </button>
            <button
              type="button"
              onClick={exportMonthlyDispatchedPDF}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              PDF
            </button>
            <button
              type="button"
              onClick={exportThreeMonthDispatchedPDF}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-800 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
              title="Download 3-Month Dispatched Report PDF (Month Summary, By Employee, Dispatched Orders, Chairs Items & Other Furniture Items)"
            >
              <FileText className="w-3.5 h-3.5" />
              3-Month PDF
            </button>
            <button
              type="button"
              onClick={exportBookingVsDispatchedPDF}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
              title="Download Side-by-Side Order Booking vs Dispatched PDF for the selected month"
            >
              <FileText className="w-3.5 h-3.5" />
              Booking vs Dispatched PDF
            </button>
          </div>
        </div>

        {/* Dispatched KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-cyan-50/60 border border-cyan-200/80 rounded-xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-800">Dispatched Value</p>
            <p className="text-2xl font-black text-slate-900 mt-1">
              ₹{Math.round(monthlyDispatchReport.totalDispatchedAmount).toLocaleString('en-IN')}
            </p>
            <p className="text-[11px] font-semibold text-cyan-900/80 mt-2">
              {monthlyDispatchReport.totalPartialPendingAmount > 0
                ? `₹${Math.round(monthlyDispatchReport.totalPartialPendingAmount).toLocaleString('en-IN')} left on partial orders`
                : '100% value cleared on dispatched orders'}
            </p>
          </div>

          <div className="bg-emerald-50/60 border border-emerald-200/80 rounded-xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">Dispatched Orders</p>
            <p className="text-2xl font-black text-slate-900 mt-1">
              {monthlyDispatchReport.totalDispatchedOrders}{' '}
              <span className="text-xs font-bold text-slate-500">Orders</span>
            </p>
            <p className="text-[11px] font-semibold text-emerald-900/80 mt-2">
              {monthlyDispatchReport.fullCount} Full • {monthlyDispatchReport.partialCount} Partial
            </p>
          </div>

          <div className="bg-indigo-50/60 border border-indigo-200/80 rounded-xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">Dispatched Quantity</p>
            <p className="text-2xl font-black text-slate-900 mt-1">
              {monthlyDispatchReport.totalDispatchedUnits}{' '}
              <span className="text-xs font-bold text-slate-500">Units</span>
            </p>
            <p className="text-[11px] font-semibold text-indigo-900/80 mt-2">
              Out of {monthlyDispatchReport.totalOrderedUnitsOnDispatched} ordered units
            </p>
          </div>

          <div className="bg-amber-50/60 border border-amber-200/80 rounded-xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
              Pending Dispatch ({MONTH_NAMES_SHORT[dispatchReportMonth]} Orders)
            </p>
            <p className="text-2xl font-black text-slate-900 mt-1">
              ₹{Math.round(monthlyDispatchReport.monthPendingAmount).toLocaleString('en-IN')}
            </p>
            <p className="text-[11px] font-semibold text-amber-900/80 mt-2">
              {monthlyDispatchReport.monthPendingOrders.length} Orders • {monthlyDispatchReport.monthPendingUnits} Units pending
            </p>
          </div>
        </div>

        {/* Dispatched Chairs vs Other Furniture Split */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="bg-violet-50/60 border border-violet-200/80 rounded-xl p-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">
                Dispatched Chairs / Seating
              </p>
              <p className="text-xl font-black text-slate-900 mt-0.5">
                ₹{Math.round(monthlyDispatchReport.totalDispatchedChairAmount).toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] font-semibold text-violet-900/80 mt-1">
                {monthlyDispatchReport.totalDispatchedChairUnits} Chairs • {monthlyDispatchReport.dispatchedOrdersWithChairs} Orders
              </p>
            </div>
            <span className="text-xs font-black text-violet-700 bg-white border border-violet-200 px-2.5 py-1 rounded-lg">
              {monthlyDispatchReport.dispatchedChairPct.toFixed(1)}%
            </span>
          </div>

          <div className="bg-teal-50/60 border border-teal-200/80 rounded-xl p-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-teal-700">
                Dispatched Other Furniture
              </p>
              <p className="text-xl font-black text-slate-900 mt-0.5">
                ₹{Math.round(monthlyDispatchReport.totalDispatchedOtherAmount).toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] font-semibold text-teal-900/80 mt-1">
                {monthlyDispatchReport.totalDispatchedOtherUnits} Units • {monthlyDispatchReport.dispatchedOrdersWithOther} Orders
              </p>
            </div>
            <span className="text-xs font-black text-teal-700 bg-white border border-teal-200 px-2.5 py-1 rounded-lg">
              {monthlyDispatchReport.dispatchedOtherPct.toFixed(1)}%
            </span>
          </div>
        </div>

        {/* Employee-wise Dispatched Pills */}
        {monthlyDispatchReport.byEmployee.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200/80 rounded-xl p-3">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-600 mr-1">
              Dispatched By Employee:
            </span>
            {monthlyDispatchReport.byEmployee.map((e) => (
              <span
                key={e.key}
                className="inline-flex items-center gap-1.5 text-xs font-bold bg-white border border-slate-200 text-slate-800 px-3 py-1 rounded-lg shadow-2xs"
              >
                <span>{e.name}</span>
                <span className="text-cyan-700">{e.dispatchedOrders} ord</span>
                <span className="text-slate-400">•</span>
                <span className="text-emerald-700">₹{Math.round(e.dispatchedAmount).toLocaleString('en-IN')}</span>
                <span className="text-slate-400">•</span>
                <span className="text-indigo-700">{e.dispatchedUnits} qty</span>
              </span>
            ))}
          </div>
        )}

        {/* Dispatched Orders Table */}
        {monthlyDispatchReport.dispatchedOrders.length === 0 ? (
          <div className="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <p className="text-xs font-bold text-slate-500">
              No dispatched orders found for {monthlyDispatchReport.monthLabel}.
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              Try switching Month/Year or toggling between &ldquo;By Dispatch Date&rdquo; and &ldquo;By Order Date&rdquo;.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-700 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Order ID</th>
                  <th className="py-3 px-4">Dispatch Date</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Employee</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-center">Dispatched Qty</th>
                  <th className="py-3 px-4 text-right">Chairs Disp.</th>
                  <th className="py-3 px-4 text-right">Other Furn.</th>
                  <th className="py-3 px-4 text-right">Dispatched Amt</th>
                  <th className="py-3 px-4 text-right">Pending Amt</th>
                  <th className="py-3 px-4">Challan / Vehicle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {monthlyDispatchReport.dispatchedOrders.map((o, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-extrabold text-indigo-600">{o.orderNumber}</td>
                    <td className="py-3 px-4 font-semibold text-slate-600">
                      {(o.dispatchDate || o.date).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900">{o.customer}</td>
                    <td className="py-3 px-4 font-semibold text-slate-600">{o.employee}</td>
                    <td className="py-3 px-4 text-center">
                      <span
                        className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          o.dispatchState === 'Full Dispatched'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {o.dispatchState === 'Full Dispatched' ? 'Full' : 'Partial'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-center font-bold text-slate-800">
                      {o.dispatchedUnits} / {o.units}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-violet-700">
                      {o.dispatchedChairAmount > 0
                        ? `₹${Math.round(o.dispatchedChairAmount).toLocaleString('en-IN')} (${o.dispatchedChairUnits})`
                        : '-'}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-teal-700">
                      {o.dispatchedOtherAmount > 0
                        ? `₹${Math.round(o.dispatchedOtherAmount).toLocaleString('en-IN')} (${o.dispatchedOtherUnits})`
                        : '-'}
                    </td>
                    <td className="py-3 px-4 text-right font-extrabold text-emerald-700">
                      ₹{Math.round(o.dispatchedAmount).toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4 text-right font-bold">
                      <span className={o.pendingDispatchAmount > 0 ? 'text-amber-700' : 'text-slate-400'}>
                        ₹{Math.round(o.pendingDispatchAmount).toLocaleString('en-IN')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500 text-[11px] font-semibold">
                      {[o.challanNumbers, o.vehicleNumber].filter(Boolean).join(' • ') || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* PAYMENT REPORT SECTION */}
      <section className="bg-white border border-slate-200/90 rounded-2xl shadow-sm p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                <FileText className="w-5 h-5" />
              </span>
              <h3 className="text-lg font-black text-slate-900">Payment Receipts & Accounts Report</h3>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-1">
              Download complete payments received across PNB Bank, ICICI Bank, SBI, Union, and Cheque with time period filters.
            </p>
          </div>

          {/* Action Export Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={generatePDFReport}
              disabled={paymentReportData.items.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <ArrowDownToLine className="w-4 h-4" />
              Download PDF Report
            </button>
            <button
              onClick={generateXLSXReport}
              disabled={paymentReportData.items.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <TableIcon className="w-4 h-4" />
              Download Excel (XLSX)
            </button>
          </div>
        </div>

        {/* Filters Bar */}
        <div className="bg-slate-50 border border-slate-200/80 p-4 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Time Period Selector */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Calendar className="w-4 h-4 text-indigo-600" />
              Time Period:
            </div>
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as TimePeriod)}
              className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="this_month">This Month</option>
              <option value="today">Today</option>
              <option value="this_week">This Week</option>
              <option value="last_month">Last Month</option>
              <option value="this_quarter">This Quarter</option>
              <option value="this_fy">This Financial Year (Apr - Mar)</option>
              <option value="all">All Time</option>
              <option value="custom">Custom Date Range</option>
            </select>

            {period === 'custom' && (
              <div className="flex items-center gap-2 animate-fadeIn">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <span className="text-xs font-bold text-slate-400">to</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            )}
          </div>

          {/* Account / Source Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Filter className="w-3.5 h-3.5 text-indigo-600" />
              Source:
            </div>
            {['ALL', 'PNB', 'ICICI', 'SBI', 'Union', 'Cheque'].map((src) => (
              <button
                key={src}
                onClick={() => setSelectedSource(src)}
                className={`px-3 py-1 rounded-lg text-xs font-extrabold transition-all cursor-pointer ${
                  selectedSource === src
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {src === 'ALL' ? 'All Accounts' : src === 'PNB' ? 'PNB Bank' : src === 'ICICI' ? 'ICICI Bank' : src}
              </button>
            ))}
          </div>
        </div>

        {/* Selected Period Display Badge */}
        <div className="text-xs font-bold text-indigo-900 bg-indigo-50/80 border border-indigo-200/80 px-3 py-1.5 rounded-lg inline-flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600" />
          Showing Received Payments for: <span className="underline">{dateRangeLabel}</span> ({paymentReportData.totals.transactionCount} transactions)
        </div>

        {/* Account Breakdown Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 bg-gradient-to-br from-indigo-50 via-white to-slate-50 border border-indigo-200/80 rounded-xl shadow-2xs">
            <div className="flex items-center justify-between text-indigo-600 mb-1">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-900">Total Net Credited</span>
              <Wallet className="w-4 h-4" />
            </div>
            <div className="text-2xl font-black text-indigo-950">
              {fmtUI(paymentReportData.totals.totalNetCredited)}
            </div>
            <p className="text-[11px] text-slate-500 font-medium mt-1">Actual credited to bank/cash</p>
          </div>

          <div className="p-4 bg-amber-50/60 border border-amber-200/80 rounded-xl shadow-2xs">
            <div className="flex items-center justify-between text-amber-700 mb-1">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-900">PNB Bank Account</span>
              <Landmark className="w-4 h-4" />
            </div>
            <div className="text-xl font-black text-amber-950">
              {fmtUI(paymentReportData.totals.prBankTotal)}
            </div>
            <p className="text-[11px] text-amber-800/80 font-medium mt-1">Credited to PNB Bank</p>
          </div>

          <div className="p-4 bg-emerald-50/60 border border-emerald-200/80 rounded-xl shadow-2xs">
            <div className="flex items-center justify-between text-emerald-700 mb-1">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-900">ICICI Bank Account</span>
              <DollarSign className="w-4 h-4" />
            </div>
            <div className="text-xl font-black text-emerald-950">
              {fmtUI(paymentReportData.totals.cashTotal)}
            </div>
            <p className="text-[11px] text-emerald-800/80 font-medium mt-1">Credited to ICICI Bank</p>
          </div>

          <div className="p-4 bg-blue-50/60 border border-blue-200/80 rounded-xl shadow-2xs">
            <div className="flex items-center justify-between text-blue-700 mb-1">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-900">Other Banks / Cheque</span>
              <Building2 className="w-4 h-4" />
            </div>
            <div className="text-xl font-black text-blue-950">
              {fmtUI(paymentReportData.totals.sbiBankTotal + paymentReportData.totals.unionBankTotal + paymentReportData.totals.otherBankTotal + paymentReportData.totals.chequeTotal)}
            </div>
            <p className="text-[11px] text-blue-800/80 font-medium mt-1">SBI, Union & Cheques</p>
          </div>
        </div>

        {/* GST Subtraction Exemption Summary Note if applicable */}
        {paymentReportData.totals.totalGstSub > 0 && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs font-semibold text-amber-900 flex items-center justify-between">
            <span>
              <strong>Note on GST Exemption Adjustments:</strong> GST worth <strong>{fmtUI(paymentReportData.totals.totalGstSub)}</strong> was subtracted for PNB Bank and ICICI Bank payments in this period.
            </span>
            <span className="font-extrabold text-amber-950">Total Gross: {fmtUI(paymentReportData.totals.totalGross)}</span>
          </div>
        )}

        {/* Transactions Table */}
        <div className="overflow-x-auto border border-slate-200 rounded-xl shadow-2xs">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white text-xs uppercase tracking-wider font-bold">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Order ID</th>
                <th className="py-3 px-4">Customer Name</th>
                <th className="py-3 px-4">Phase Title</th>
                <th className="py-3 px-4">Source / Mode</th>
                <th className="py-3 px-4">UTR / Ref No</th>
                <th className="py-3 px-4 text-right">Gross Recd</th>
                <th className="py-3 px-4 text-right">GST Subtracted</th>
                <th className="py-3 px-4 text-right">Net Credited</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs text-slate-700 font-medium">
              {paymentReportData.items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400 font-medium">
                    No received payment records found for the selected time period or source filter.
                  </td>
                </tr>
              ) : (
                paymentReportData.items.map((item, idx) => {
                  const isIcici = item.sourceType === 'Cash' || item.sourceType === 'ICICI' || item.sourceType === 'ICICI BANK' || item.bankName === 'ICICI';
                  const isPnb = item.bankName === 'PNB' || item.bankName === 'PR' || item.bankName?.toUpperCase() === 'PNB' || item.bankName?.toUpperCase() === 'PR';
                  const modeLabel = isIcici 
                    ? 'ICICI Bank' 
                    : item.sourceType === 'Bank' 
                    ? `Bank (${item.bankName === 'PR' ? 'PNB' : (item.bankName || 'General')})` 
                    : item.sourceType;

                  return (
                    <tr key={idx} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap font-bold text-slate-800">{item.dateFormatted}</td>
                      <td className="py-3 px-4 whitespace-nowrap font-bold text-indigo-600">{item.orderId}</td>
                      <td className="py-3 px-4 font-semibold text-slate-800">{item.customer}</td>
                      <td className="py-3 px-4 font-medium">{item.phaseTitle}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-extrabold ${
                          isIcici 
                            ? 'bg-emerald-100 text-emerald-800'
                            : isPnb
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-blue-100 text-blue-900'
                        }`}>
                          {modeLabel}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600">{item.utrNumber}</td>
                      <td className="py-3 px-4 text-right font-semibold text-slate-700">{fmtUI(item.grossAmount)}</td>
                      <td className="py-3 px-4 text-right font-bold text-rose-700">
                        {item.gstSubtracted > 0 ? `-${fmtUI(item.gstSubtracted)}` : '₹0'}
                      </td>
                      <td className="py-3 px-4 text-right font-black text-slate-900">{fmtUI(item.netCreditedAmount)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {paymentReportData.items.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 font-black text-xs text-slate-900 border-t-2 border-slate-300">
                  <td colSpan={6} className="py-3 px-4 uppercase tracking-wider">Total Received</td>
                  <td className="py-3 px-4 text-right">{fmtUI(paymentReportData.totals.totalGross)}</td>
                  <td className="py-3 px-4 text-right text-rose-700">-{fmtUI(paymentReportData.totals.totalGstSub)}</td>
                  <td className="py-3 px-4 text-right text-indigo-900 text-sm">{fmtUI(paymentReportData.totals.totalNetCredited)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
    </div>
  );
}
