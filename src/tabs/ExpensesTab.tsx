import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  FileSpreadsheet,
  FileText,
  Search,
  X,
  Edit2,
  Trash2,
  Calendar,
  Copy,
  Check,
  Share2,
  PieChart,
  Landmark,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { useAuth } from '../contexts/AuthContext';
import {
  ExpenseEntry,
  ExpenseType,
  BUSINESS_EXPENSE_CATEGORIES,
  PAYMENT_SOURCES,
  subscribeToExpenses,
  addExpenseEntry,
  updateExpenseEntry,
  deleteExpenseEntry,
} from '../lib/expenses';

type PeriodFilter = 'today' | 'week' | 'month' | 'last_month' | 'all' | 'custom';

const getTodayIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatRs = (n: number) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
const formatRsPdf = (n: number) => `Rs. ${Math.round(n || 0).toLocaleString('en-IN')}`;

const formatDisplayDate = (iso: string) => {
  if (!iso) return '-';
  const parts = iso.split('-');
  if (parts.length === 3) {
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    }
  }
  return iso;
};

const getPeriodDateBounds = (
  period: PeriodFilter,
  customStart: string,
  customEnd: string
): { start: string | null; end: string | null; label: string } => {
  const now = new Date();
  const toIso = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  if (period === 'today') {
    const t = toIso(now);
    return { start: t, end: t, label: `Today (${formatDisplayDate(t)})` };
  }
  if (period === 'week') {
    const startD = new Date(now);
    startD.setDate(now.getDate() - 6);
    const s = toIso(startD);
    const e = toIso(now);
    return { start: s, end: e, label: `Last 7 Days (${formatDisplayDate(s)} – ${formatDisplayDate(e)})` };
  }
  if (period === 'month') {
    const startD = new Date(now.getFullYear(), now.getMonth(), 1);
    const endD = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return {
      start: toIso(startD),
      end: toIso(endD),
      label: now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    };
  }
  if (period === 'last_month') {
    const startD = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const endD = new Date(now.getFullYear(), now.getMonth(), 0);
    return {
      start: toIso(startD),
      end: toIso(endD),
      label: startD.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    };
  }
  if (period === 'custom') {
    return {
      start: customStart || null,
      end: customEnd || null,
      label: `${customStart ? formatDisplayDate(customStart) : 'Start'} – ${customEnd ? formatDisplayDate(customEnd) : 'Today'}`,
    };
  }
  return { start: null, end: null, label: 'All Time' };
};

export function ExpensesTab({ searchQuery = '' }: { searchQuery?: string }) {
  const { profile, user } = useAuth();
  const canDelete = !profile || profile.role === 'super_admin' || profile.role === 'admin';

  const [entries, setEntries] = useState<ExpenseEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [period, setPeriod] = useState<PeriodFilter>('month');
  const [customStart, setCustomStart] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [customEnd, setCustomEnd] = useState<string>(getTodayIso);
  const [typeFilter, setTypeFilter] = useState<'all' | ExpenseType>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [localSearch, setLocalSearch] = useState('');

  // Quick Entry / Edit Form State (Office only)
  const [editingEntry, setEditingEntry] = useState<ExpenseEntry | null>(null);
  const [formType, setFormType] = useState<ExpenseType>('out');
  const [formAmount, setFormAmount] = useState('');
  const [formDate, setFormDate] = useState<string>(getTodayIso);
  const [formCategory, setFormCategory] = useState<string>(BUSINESS_EXPENSE_CATEGORIES[0]);
  const [formCustomCategory, setFormCustomCategory] = useState('');
  const [formSource, setFormSource] = useState<string>('Cash');
  const [formParty, setFormParty] = useState('');
  const [formRemarks, setFormRemarks] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Delete confirmation & UI feedback
  const [entryToDelete, setEntryToDelete] = useState<ExpenseEntry | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const showToast = (msg: string, isError = false) => {
    const toast = document.createElement('div');
    toast.textContent = msg;
    toast.className = isError
      ? 'fixed bottom-5 right-5 z-[200] bg-rose-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xl border border-rose-500'
      : 'fixed bottom-5 right-5 z-[200] bg-slate-900 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-xl border border-slate-700';
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3500);
  };

  useEffect(() => {
    const unsubscribe = subscribeToExpenses(
      (list) => {
        setEntries(list);
        setIsLoading(false);
        setLoadError(null);
      },
      (err) => {
        setIsLoading(false);
        setLoadError(err?.message || 'Could not load expense records.');
      }
    );
    return () => unsubscribe();
  }, []);

  const resetForm = () => {
    setEditingEntry(null);
    setFormType('out');
    setFormAmount('');
    setFormDate(getTodayIso());
    setFormCategory(BUSINESS_EXPENSE_CATEGORIES[0]);
    setFormCustomCategory('');
    setFormSource('Cash');
    setFormParty('');
    setFormRemarks('');
  };

  const startEditEntry = (entry: ExpenseEntry) => {
    setEditingEntry(entry);
    setFormType(entry.type);
    setFormAmount(String(entry.amount));
    setFormDate(entry.date);
    if (BUSINESS_EXPENSE_CATEGORIES.includes(entry.category)) {
      setFormCategory(entry.category);
      setFormCustomCategory('');
    } else {
      setFormCategory('Other');
      setFormCustomCategory(entry.category);
    }
    setFormSource(entry.source || 'Cash');
    setFormParty(entry.party || '');
    setFormRemarks(entry.remarks || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmt = parseFloat(formAmount);
    if (!numericAmt || numericAmt <= 0) {
      showToast('Please enter a valid amount greater than 0.', true);
      return;
    }

    const finalCategory =
      formCategory === 'Other' && formCustomCategory.trim()
        ? formCustomCategory.trim()
        : formCategory;

    setIsSubmitting(true);
    try {
      if (editingEntry) {
        await updateExpenseEntry(editingEntry.id, {
          book: 'business',
          type: formType,
          amount: numericAmt,
          date: formDate || getTodayIso(),
          category: finalCategory,
          source: formSource,
          party: formParty,
          remarks: formRemarks,
        });
        showToast('Entry updated successfully!');
        resetForm();
      } else {
        await addExpenseEntry({
          book: 'business',
          type: formType,
          amount: numericAmt,
          date: formDate || getTodayIso(),
          category: finalCategory,
          source: formSource,
          party: formParty,
          remarks: formRemarks,
          createdBy: profile?.displayName || user?.email || 'Admin',
        });
        showToast(
          `${formType === 'in' ? 'Income' : 'Expense'} of ${formatRs(numericAmt)} recorded!`
        );
        setFormAmount('');
        setFormParty('');
        setFormRemarks('');
      }
    } catch (err: any) {
      console.error('Failed to save expense entry:', err);
      showToast(`Could not save entry: ${err?.message || 'Permission or network error'}`, true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!entryToDelete) return;
    setIsDeleting(true);
    try {
      await deleteExpenseEntry(entryToDelete.id);
      if (editingEntry?.id === entryToDelete.id) resetForm();
      setEntryToDelete(null);
      showToast('Entry deleted.');
    } catch (err: any) {
      console.error('Delete failed:', err);
      showToast(`Delete failed: ${err?.message || 'Permission error'}`, true);
    } finally {
      setIsDeleting(false);
    }
  };

  const periodInfo = useMemo(
    () => getPeriodDateBounds(period, customStart, customEnd),
    [period, customStart, customEnd]
  );

  // Office entries filtered by period
  const periodEntries = useMemo(() => {
    return entries.filter((e) => {
      if (e.book === 'house') return false;
      if (periodInfo.start && e.date < periodInfo.start) return false;
      if (periodInfo.end && e.date > periodInfo.end) return false;
      return true;
    });
  }, [entries, periodInfo]);

  const availableFilterCategories = useMemo(() => {
    const set = new Set<string>();
    periodEntries.forEach((e) => set.add(e.category));
    return Array.from(set).sort();
  }, [periodEntries]);

  const filteredEntries = useMemo(() => {
    const q = (localSearch || searchQuery).trim().toLowerCase();
    return periodEntries.filter((e) => {
      if (typeFilter !== 'all' && e.type !== typeFilter) return false;
      if (sourceFilter !== 'all' && e.source !== sourceFilter) return false;
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (q) {
        const hay = `${e.category} ${e.source} ${e.party || ''} ${e.remarks || ''} ${e.amount} ${e.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [periodEntries, typeFilter, sourceFilter, categoryFilter, localSearch, searchQuery]);

  const summary = useMemo(() => {
    const todayIso = getTodayIso();
    let totalIn = 0;
    let totalOut = 0;
    let todayIn = 0;
    let todayOut = 0;

    for (const e of filteredEntries) {
      if (e.type === 'in') {
        totalIn += e.amount;
        if (e.date === todayIso) todayIn += e.amount;
      } else {
        totalOut += e.amount;
        if (e.date === todayIso) todayOut += e.amount;
      }
    }

    const catMap = new Map<string, { category: string; amount: number; count: number }>();
    for (const e of filteredEntries) {
      if (e.type !== 'out') continue;
      const cur = catMap.get(e.category) || { category: e.category, amount: 0, count: 0 };
      cur.amount += e.amount;
      cur.count += 1;
      catMap.set(e.category, cur);
    }
    const expenseCategories = Array.from(catMap.values()).sort((a, b) => b.amount - a.amount);

    const srcMap = new Map<string, { source: string; totalIn: number; totalOut: number; net: number; count: number }>();
    for (const e of filteredEntries) {
      const cur = srcMap.get(e.source) || { source: e.source, totalIn: 0, totalOut: 0, net: 0, count: 0 };
      if (e.type === 'in') cur.totalIn += e.amount;
      else cur.totalOut += e.amount;
      cur.net = cur.totalIn - cur.totalOut;
      cur.count += 1;
      srcMap.set(e.source, cur);
    }
    const sourcesBreakdown = Array.from(srcMap.values()).sort(
      (a, b) => b.totalOut + b.totalIn - (a.totalOut + a.totalIn)
    );

    return {
      totalIn,
      totalOut,
      net: totalIn - totalOut,
      todayIn,
      todayOut,
      count: filteredEntries.length,
      expenseCategories,
      sourcesBreakdown,
    };
  }, [filteredEntries]);

  // ===== EXPORT PDF REPORT =====
  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(15);
    doc.setTextColor(30, 41, 59);
    doc.text('SRK Modular — Office Expenses & Daily Cashbook Report', 14, 14);

    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Period: ${periodInfo.label}   |   Entries: ${summary.count}   |   Generated: ${formatDisplayDate(getTodayIso())}`,
      14,
      20
    );
    doc.text(
      `Money In (Coming): ${formatRsPdf(summary.totalIn)}   |   Total Expense (Out): ${formatRsPdf(
        summary.totalOut
      )}   |   Net Balance: ${formatRsPdf(summary.net)}`,
      14,
      26
    );

    const rows = filteredEntries.map((e, idx) => [
      String(idx + 1),
      formatDisplayDate(e.date),
      e.type === 'in' ? 'Money In' : 'Money Out',
      e.category,
      e.source,
      e.party || '-',
      e.remarks || '-',
      e.type === 'in' ? formatRsPdf(e.amount) : '-',
      e.type === 'out' ? formatRsPdf(e.amount) : '-',
    ]);

    autoTable(doc, {
      startY: 31,
      head: [['#', 'Date', 'Type', 'Category', 'Source', 'Paid To / From', 'Remarks', 'Money In', 'Money Out']],
      body: [
        ...rows,
        [
          '',
          '',
          '',
          '',
          '',
          'TOTAL',
          `Net Balance: ${formatRsPdf(summary.net)}`,
          formatRsPdf(summary.totalIn),
          formatRsPdf(summary.totalOut),
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [79, 70, 229], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 7.5 },
      columnStyles: {
        0: { cellWidth: 8 },
        6: { cellWidth: 58 },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.row.index === rows.length) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [241, 245, 249];
        }
      },
    });

    if (summary.expenseCategories.length > 0) {
      const nextY = ((doc as any).lastAutoTable?.finalY || 80) + 10;
      doc.setFontSize(11);
      doc.setTextColor(30, 41, 59);
      doc.text('Expense Breakdown by Category', 14, nextY);

      autoTable(doc, {
        startY: nextY + 3,
        head: [['Category', 'Entries', 'Total Expense', '% of Total Expense']],
        body: summary.expenseCategories.map((c) => [
          c.category,
          String(c.count),
          formatRsPdf(c.amount),
          summary.totalOut > 0 ? `${((c.amount / summary.totalOut) * 100).toFixed(1)}%` : '0%',
        ]),
        theme: 'grid',
        headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 8 },
        bodyStyles: { fontSize: 8 },
        tableWidth: 135,
      });
    }

    doc.save(`SRK_Office_Expenses_${getTodayIso()}.pdf`);
    showToast('PDF expense report downloaded!');
  };

  // ===== EXPORT EXCEL WORKBOOK =====
  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();

    const summaryRows = [
      { Metric: 'Report', Value: 'Office Expenses & Daily Cashbook' },
      { Metric: 'Period', Value: periodInfo.label },
      { Metric: 'Total Entries', Value: summary.count },
      { Metric: 'Total Money In (Rs)', Value: Math.round(summary.totalIn) },
      { Metric: 'Total Money Out / Expense (Rs)', Value: Math.round(summary.totalOut) },
      { Metric: 'Net Balance (Rs)', Value: Math.round(summary.net) },
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Summary');

    const entryRows = filteredEntries.map((e, idx) => ({
      'S.No': idx + 1,
      Date: formatDisplayDate(e.date),
      Type: e.type === 'in' ? 'Money In' : 'Money Out',
      Category: e.category,
      'Source / Mode': e.source,
      'Paid To / Received From': e.party || '',
      Remarks: e.remarks || '',
      'Money In (Rs)': e.type === 'in' ? Math.round(e.amount) : 0,
      'Money Out (Rs)': e.type === 'out' ? Math.round(e.amount) : 0,
      'Recorded By': e.createdBy || '',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(entryRows), 'Office Ledger');

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        summary.expenseCategories.map((c) => ({
          Category: c.category,
          Entries: c.count,
          'Total Expense (Rs)': Math.round(c.amount),
          'Share (%)': summary.totalOut > 0 ? Number(((c.amount / summary.totalOut) * 100).toFixed(1)) : 0,
        }))
      ),
      'Category Summary'
    );

    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        summary.sourcesBreakdown.map((s) => ({
          Source: s.source,
          Entries: s.count,
          'Money In (Rs)': Math.round(s.totalIn),
          'Money Out (Rs)': Math.round(s.totalOut),
          'Net (Rs)': Math.round(s.net),
        }))
      ),
      'Source Summary'
    );

    XLSX.writeFile(wb, `SRK_Office_Expenses_${getTodayIso()}.xlsx`);
    showToast('Excel report downloaded!');
  };

  // ===== COPY / WHATSAPP SUMMARY =====
  const buildTextSummary = () => {
    const lines = [
      `*Office Expenses & Daily Cashbook (${periodInfo.label})*`,
      `Money In: ${formatRs(summary.totalIn)}`,
      `Total Expense (Out): ${formatRs(summary.totalOut)}`,
      `Net Balance: ${formatRs(summary.net)}`,
      `Total Entries: ${summary.count}`,
    ];
    if (filteredEntries.length > 0) {
      lines.push('', '*Entries:*');
      filteredEntries.slice(0, 25).forEach((e, idx) => {
        const sign = e.type === 'in' ? '+' : '-';
        const extra = [e.party, e.remarks].filter(Boolean).join(' • ');
        lines.push(
          `${idx + 1}. ${formatDisplayDate(e.date)} | ${sign}${formatRs(e.amount)} | ${e.category} (${e.source})${
            extra ? ` — ${extra}` : ''
          }`
        );
      });
      if (filteredEntries.length > 25) {
        lines.push(`... and ${filteredEntries.length - 25} more entries (see PDF/Excel export)`);
      }
    }
    return lines.join('\n');
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(buildTextSummary());
      setCopiedSummary(true);
      showToast('Expense summary copied to clipboard!');
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      showToast('Could not copy summary.', true);
    }
  };

  const handleWhatsAppShare = () => {
    window.open(`https://web.whatsapp.com/send?text=${encodeURIComponent(buildTextSummary())}`, '_blank');
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Header & Export Action Bar */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Wallet className="w-5 h-5" />
            </span>
            Office Expenses &amp; Daily Cashbook
          </h2>
          <p className="text-sm text-slate-500 font-medium mt-1">
            Record daily money coming in &amp; going out, track payment sources and remarks, and export reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportPDF}
            disabled={filteredEntries.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-xl shadow-xs transition-colors cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredEntries.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={handleCopySummary}
            disabled={filteredEntries.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
          >
            {copiedSummary ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSummary ? 'Copied' : 'Copy Summary'}
          </button>
          <button
            type="button"
            onClick={handleWhatsAppShare}
            disabled={filteredEntries.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-emerald-800 bg-white hover:bg-emerald-50 border border-emerald-200 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            WhatsApp
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-xl border border-emerald-200/80 p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">Money In (Coming)</span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <ArrowDownLeft className="w-4 h-4" />
            </span>
          </div>
          <p className="text-xl sm:text-2xl font-black text-emerald-700 mt-2">{formatRs(summary.totalIn)}</p>
          <p className="text-[11px] text-slate-500 font-medium mt-1">
            Today In: <strong className="text-emerald-700">{formatRs(summary.todayIn)}</strong>
          </p>
        </div>

        <div className="bg-white rounded-xl border border-rose-200/80 p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-rose-700">Total Expense (Out)</span>
            <span className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
              <ArrowUpRight className="w-4 h-4" />
            </span>
          </div>
          <p className="text-xl sm:text-2xl font-black text-rose-600 mt-2">{formatRs(summary.totalOut)}</p>
          <p className="text-[11px] text-slate-500 font-medium mt-1">
            Today Out: <strong className="text-rose-600">{formatRs(summary.todayOut)}</strong>
          </p>
        </div>

        <div className="bg-white rounded-xl border border-indigo-200/80 p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-700">Net Balance</span>
            <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <p
            className={`text-xl sm:text-2xl font-black mt-2 ${
              summary.net >= 0 ? 'text-emerald-700' : 'text-rose-600'
            }`}
          >
            {summary.net >= 0 ? '+' : '-'}
            {formatRs(Math.abs(summary.net))}
          </p>
          <p className="text-[11px] text-slate-500 font-medium mt-1">Money In − Money Out</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Recorded Entries</span>
            <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center">
              <Calendar className="w-4 h-4" />
            </span>
          </div>
          <p className="text-xl sm:text-2xl font-black text-slate-900 mt-2">{summary.count}</p>
          <p className="text-[11px] text-slate-500 font-medium mt-1 truncate">{periodInfo.label}</p>
        </div>
      </div>

      {/* Quick Daily Entry Form (Add / Edit) */}
      <form
        onSubmit={handleSubmitEntry}
        className={`bg-white rounded-2xl border-2 p-5 shadow-sm space-y-4 ${
          editingEntry ? 'border-amber-400 ring-2 ring-amber-100' : 'border-slate-200'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                formType === 'in' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
              }`}
            >
              {formType === 'in' ? <ArrowDownLeft className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                {editingEntry ? 'Edit Office Entry' : 'Record New Daily Entry'}
              </h3>
              <p className="text-xs text-slate-500">
                Enter amount paid or received, payment source, category, and remarks.
              </p>
            </div>
          </div>

          {/* Money Out vs Money In Toggle */}
          <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-bold self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setFormType('out')}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer flex items-center gap-1 ${
                formType === 'out'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-rose-700'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              Money Out (Paid)
            </button>
            <button
              type="button"
              onClick={() => setFormType('in')}
              className={`px-3 py-1.5 rounded-md transition-colors cursor-pointer flex items-center gap-1 ${
                formType === 'in'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-emerald-700'
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              Money In (Received)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {/* Amount */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Amount (₹) *
            </label>
            <input
              type="number"
              step="any"
              min="0.01"
              required
              value={formAmount}
              onChange={(e) => setFormAmount(e.target.value)}
              placeholder="e.g. 2500"
              className="w-full px-3 py-2 text-sm font-bold bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none"
            />
          </div>

          {/* Date */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Date *
            </label>
            <input
              type="date"
              required
              value={formDate}
              onChange={(e) => setFormDate(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          {/* Category */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Category
            </label>
            <select
              value={formCategory}
              onChange={(e) => setFormCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
            >
              {BUSINESS_EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            {formCategory === 'Other' && (
              <input
                type="text"
                value={formCustomCategory}
                onChange={(e) => setFormCustomCategory(e.target.value)}
                placeholder="Type custom category..."
                className="w-full mt-1.5 px-2.5 py-1.5 text-xs bg-white border border-indigo-300 rounded-md focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            )}
          </div>

          {/* Payment Source */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Source / Mode
            </label>
            <select
              value={formSource}
              onChange={(e) => setFormSource(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
            >
              {PAYMENT_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          </div>

          {/* Paid To / Received From */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              {formType === 'in' ? 'Received From' : 'Paid To'}
            </label>
            <input
              type="text"
              value={formParty}
              onChange={(e) => setFormParty(e.target.value)}
              placeholder={formType === 'in' ? 'e.g. Client / Office Cash' : 'e.g. Vendor / Petrol Pump'}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

          {/* Remarks */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Remarks / Details
            </label>
            <input
              type="text"
              value={formRemarks}
              onChange={(e) => setFormRemarks(e.target.value)}
              placeholder="Bill no, purpose, notes..."
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          {editingEntry && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Cancel Edit
            </button>
          )}
          <button
            type="submit"
            disabled={isSubmitting}
            className={`inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white rounded-xl shadow-sm transition-colors cursor-pointer disabled:opacity-60 ${
              formType === 'in'
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            <Plus className="w-4 h-4" />
            {isSubmitting
              ? 'Saving...'
              : editingEntry
              ? 'Update Entry'
              : `Submit ${formType === 'in' ? 'Income' : 'Expense'}`}
          </button>
        </div>
      </form>

      {/* Breakdown Strip: Expense by Category + Money Flow by Source */}
      {filteredEntries.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <PieChart className="w-4 h-4 text-rose-500" />
                Expense Breakdown by Category
              </h4>
              <span className="text-xs font-bold text-rose-600">{formatRs(summary.totalOut)}</span>
            </div>
            {summary.expenseCategories.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No outgoing expenses in this filter.</p>
            ) : (
              <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                {summary.expenseCategories.map((c) => {
                  const pct = summary.totalOut > 0 ? (c.amount / summary.totalOut) * 100 : 0;
                  return (
                    <div key={c.category} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700 truncate">
                          {c.category} <span className="text-slate-400 font-normal">({c.count})</span>
                        </span>
                        <span className="font-bold text-slate-900 shrink-0 ml-2">
                          {formatRs(c.amount)}{' '}
                          <span className="text-[10px] font-semibold text-slate-400">({pct.toFixed(1)}%)</span>
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full bg-rose-500"
                          style={{ width: `${Math.min(100, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Landmark className="w-4 h-4 text-indigo-600" />
                Cash &amp; Bank Source Summary
              </h4>
              <span className="text-[11px] font-semibold text-slate-500">{periodInfo.label}</span>
            </div>
            <div className="overflow-x-auto max-h-52 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[10px] font-bold uppercase text-slate-400 border-b border-slate-100">
                  <tr>
                    <th className="py-1.5">Source</th>
                    <th className="py-1.5 text-right">Money In</th>
                    <th className="py-1.5 text-right">Money Out</th>
                    <th className="py-1.5 text-right">Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.sourcesBreakdown.map((s) => (
                    <tr key={s.source}>
                      <td className="py-2 font-semibold text-slate-700">
                        {s.source} <span className="text-slate-400 font-normal">({s.count})</span>
                      </td>
                      <td className="py-2 text-right font-semibold text-emerald-700">
                        {s.totalIn > 0 ? formatRs(s.totalIn) : '-'}
                      </td>
                      <td className="py-2 text-right font-semibold text-rose-600">
                        {s.totalOut > 0 ? formatRs(s.totalOut) : '-'}
                      </td>
                      <td
                        className={`py-2 text-right font-bold ${
                          s.net >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {s.net >= 0 ? '+' : '-'}
                        {formatRs(Math.abs(s.net))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Filter Bar + Entries Ledger Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: 'week', label: '7 Days' },
                  { id: 'month', label: 'This Month' },
                  { id: 'last_month', label: 'Last Month' },
                  { id: 'all', label: 'All Time' },
                  { id: 'custom', label: 'Custom' },
                ] as { id: PeriodFilter; label: string }[]
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriod(p.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                    period === p.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="Search source, party, remarks..."
                className="w-full pl-9 pr-8 py-1.5 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
              />
              {localSearch && (
                <button
                  type="button"
                  onClick={() => setLocalSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {period === 'custom' && (
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-medium"
                />
                <span className="text-slate-400 font-bold">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-medium"
                />
              </div>
            )}

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as any)}
              className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Types (In &amp; Out)</option>
              <option value="out">Money Out (Expenses)</option>
              <option value="in">Money In (Income)</option>
            </select>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Sources</option>
              {PAYMENT_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Categories</option>
              {availableFilterCategories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            {(typeFilter !== 'all' || sourceFilter !== 'all' || categoryFilter !== 'all' || localSearch) && (
              <button
                type="button"
                onClick={() => {
                  setTypeFilter('all');
                  setSourceFilter('all');
                  setCategoryFilter('all');
                  setLocalSearch('');
                }}
                className="text-xs font-bold text-rose-600 hover:text-rose-800 px-2 py-1 cursor-pointer"
              >
                Clear Filters
              </button>
            )}
          </div>
        </div>

        {loadError && (
          <div className="m-4 p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2.5 text-xs text-rose-800 font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{loadError}</span>
          </div>
        )}

        {/* MOBILE LIST (< md) */}
        <div className="md:hidden divide-y divide-slate-100">
          {isLoading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading expense entries...</div>
          ) : filteredEntries.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No entries found for this filter. Add your first entry above!
            </div>
          ) : (
            filteredEntries.map((entry) => (
              <div key={entry.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-slate-900">{entry.category}</span>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {formatDisplayDate(entry.date)} • {entry.source}
                      {entry.party ? ` • ${entry.party}` : ''}
                    </p>
                  </div>
                  <span
                    className={`text-sm font-black shrink-0 ${
                      entry.type === 'in' ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {entry.type === 'in' ? '+' : '-'}
                    {formatRs(entry.amount)}
                  </span>
                </div>
                {entry.remarks && <p className="text-xs text-slate-600 bg-slate-50 p-2 rounded-lg">{entry.remarks}</p>}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => startEditEntry(entry)}
                    className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-md cursor-pointer"
                  >
                    Edit
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setEntryToDelete(entry)}
                      className="text-xs font-semibold text-rose-600 bg-rose-50 px-2.5 py-1 rounded-md cursor-pointer"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* DESKTOP TABLE (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 text-[11px] font-bold text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3 border-b border-slate-200">Date</th>
                <th className="px-4 py-3 border-b border-slate-200">Category</th>
                <th className="px-4 py-3 border-b border-slate-200">Source</th>
                <th className="px-4 py-3 border-b border-slate-200">Paid To / From</th>
                <th className="px-4 py-3 border-b border-slate-200">Remarks</th>
                <th className="px-4 py-3 border-b border-slate-200 text-right">Money In</th>
                <th className="px-4 py-3 border-b border-slate-200 text-right">Money Out</th>
                <th className="px-4 py-3 border-b border-slate-200 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-slate-500">
                    Loading expense records...
                  </td>
                </tr>
              ) : filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-slate-500">
                    No entries found for this period. Use the form above to record your first entry.
                  </td>
                </tr>
              ) : (
                filteredEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 whitespace-nowrap text-xs font-semibold text-slate-600">
                      {formatDisplayDate(entry.date)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs font-bold text-slate-800">
                      {entry.category}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                        {entry.source}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 font-medium max-w-[160px] truncate">
                      {entry.party || <span className="text-slate-300">-</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-[260px] truncate" title={entry.remarks || ''}>
                      {entry.remarks || <span className="text-slate-300">-</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right text-sm font-bold text-emerald-700">
                      {entry.type === 'in' ? `+${formatRs(entry.amount)}` : <span className="text-slate-300">-</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right text-sm font-bold text-rose-600">
                      {entry.type === 'out' ? `-${formatRs(entry.amount)}` : <span className="text-slate-300">-</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEditEntry(entry)}
                          className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                          title="Edit Entry"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setEntryToDelete(entry)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Delete Entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {filteredEntries.length > 0 && (
              <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-bold text-sm">
                <tr>
                  <td colSpan={5} className="px-4 py-3 text-right text-xs uppercase tracking-wider text-slate-600">
                    Filtered Total ({summary.count} entries) • Net Balance:{' '}
                    <span className={summary.net >= 0 ? 'text-emerald-700 font-black' : 'text-rose-600 font-black'}>
                      {summary.net >= 0 ? '+' : '-'}
                      {formatRs(Math.abs(summary.net))}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-emerald-700 font-black">
                    +{formatRs(summary.totalIn)}
                  </td>
                  <td className="px-4 py-3 text-right text-rose-600 font-black">
                    -{formatRs(summary.totalOut)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {entryToDelete && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Delete this entry?</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Remove <strong>{entryToDelete.category}</strong> ({formatRs(entryToDelete.amount)} on{' '}
                    {formatDisplayDate(entryToDelete.date)}) permanently from your office ledger?
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setEntryToDelete(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={confirmDelete}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {isDeleting ? 'Deleting...' : 'Yes, Delete'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
