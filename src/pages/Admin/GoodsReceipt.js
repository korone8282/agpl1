import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Truck,
  Plus,
  Trash2,
  CheckCircle2,
  FileText,
  ArrowLeft,
  Search,
  Edit2,
  AlertTriangle,
  X,
  ChevronDown,
  Copy
} from 'lucide-react';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { INVENTORY_MRP_URL } from '../../redux/Utils/constants';
import Loader from '../../components/Loader';
import { toast } from 'react-toastify';

const format3Decimals = (val) => {
  if (val === null || val === undefined || val === '') return '0';
  const num = Number(val);
  if (isNaN(num)) return '0';
  return num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
};

const isNonStandardUnit = (unit) => {
  if (!unit) return false;
  const u = String(unit).trim().toLowerCase();
  if (!u) return false;
  return !['kg', 'kgs', 'g', 'gm', 'gms', 'l', 'ltr', 'ml'].includes(u);
};

const getMaterialVariants = (mat) => {
  if (!mat) return [];
  const arr = Array.isArray(mat.unitWeightVariants)
    ? mat.unitWeightVariants.map(Number).filter((n) => !isNaN(n) && n > 0)
    : [];
  if (arr.length === 0 && mat.unitWeightKg && Number(mat.unitWeightKg) > 0) {
    arr.push(Number(mat.unitWeightKg));
  }
  return arr;
};

const STANDARD_PURCHASE_UNITS = ['kg', 'g', 'L', 'ml', 'tin', 'can', 'bag', 'box', 'drum', 'pkt', 'pcs'];

const getUnitOptionsForMaterial = (mat) => {
  const base = String(mat?.baseUnit || '').trim();
  const seen = new Set();
  const list = [];
  if (base) {
    seen.add(base.toLowerCase());
    list.push(base);
  }
  STANDARD_PURCHASE_UNITS.forEach((u) => {
    if (!seen.has(u.toLowerCase())) {
      seen.add(u.toLowerCase());
      list.push(u);
    }
  });
  return list;
};

const getUnitConversionFactor = (fromUnit, toUnit, unitWeightKg) => {
  const f = String(fromUnit || '').trim().toLowerCase();
  const t = String(toUnit || '').trim().toLowerCase();
  if (!f || !t || f === t) return 1;

  const getStdKgScale = (u) => {
    if (['kg', 'kgs', 'l', 'ltr', 'litre', 'liter'].includes(u)) return 1;
    if (['g', 'gm', 'gms', 'ml'].includes(u)) return 0.001;
    return null;
  };

  const fStd = getStdKgScale(f);
  const tStd = getStdKgScale(t);

  if (fStd !== null && tStd !== null) return fStd / tStd;
  const wt = Number(unitWeightKg) || 0;
  if (wt <= 0) return null;
  if (fStd === null && tStd !== null) return wt / tStd;
  if (fStd !== null && tStd === null) return fStd / wt;
  return 1;
};

const createEmptyGrnRow = (copyFrom = null) => ({
  rawMaterialId: '',
  materialSearch: '',
  quantityReceived: '',
  quantityUnit: 'kg',
  purchaseRate: '',
  rateUnit: 'Total',
  unitWeightKg: '',
  lotNumber: copyFrom ? copyFrom.lotNumber || '' : '',
  expiryDate: copyFrom ? copyFrom.expiryDate || '' : ''
});

const getLocalDateStr = (d = new Date()) => {
  const dateObj = d instanceof Date ? d : new Date(d);
  if (isNaN(dateObj.getTime())) return '';
  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const GoodsReceipt = () => {
  const navigate = useNavigate();
  const [materials, setMaterials] = useState([]);
  const [ledgerEntries, setLedgerEntries] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Edit / Delete GRN Audit Trail States
  const [editingEntry, setEditingEntry] = useState(null);
  const [editForm, setEditForm] = useState({
    rawMaterialId: '',
    quantity: '',
    rate: '',
    unitWeightKg: '',
    lotNumber: '',
    expiryDate: '',
    receivedDate: '',
    vendor: '',
    reason: '',
    grnNumber: ''
  });
  const [editSubmitting, setEditSubmitting] = useState(false);

  const [deletingEntry, setDeletingEntry] = useState(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [showAddRowMenu, setShowAddRowMenu] = useState(false);
  const [openMatRowIdx, setOpenMatRowIdx] = useState(null);
  const [matHighlightIdx, setMatHighlightIdx] = useState(0);
  const itemsListRef = useRef(null);

  // GRN Form State
  const [grnForm, setGrnForm] = useState({
    grnNumber: '',
    vendorInvoiceNumber: '',
    vendorName: '',
    receivedDate: getLocalDateStr(),
    items: [createEmptyGrnRow()]
  });

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    const handleOutside = (e) => {
      if (itemsListRef.current && !itemsListRef.current.contains(e.target)) {
        setOpenMatRowIdx(null);
      }
    };
    if (openMatRowIdx !== null) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('touchstart', handleOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [openMatRowIdx]);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [matRes, ledgerRes] = await Promise.all([
        apiConnector(`${INVENTORY_MRP_URL}/raw-materials`, 'GET'),
        apiConnector(`${INVENTORY_MRP_URL}/ledger?transactionType=GRN&limit=1000`, 'GET')
      ]);

      if (matRes.data?.success) setMaterials(matRes.data.data);
      if (ledgerRes.data?.success) setLedgerEntries(ledgerRes.data.data);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load GRN data');
    } finally {
      setLoading(false);
    }
  };

  const addItemRow = (mode = 'NEW') => {
    const prevRow = grnForm.items.length > 0 ? grnForm.items[grnForm.items.length - 1] : null;
    const isCopy = mode === 'COPY' && prevRow;
    setGrnForm({
      ...grnForm,
      items: [...grnForm.items, createEmptyGrnRow(isCopy ? prevRow : null)]
    });
    setShowAddRowMenu(false);
  };

  const removeItemRow = (idx) => {
    const updated = grnForm.items.filter((_, i) => i !== idx);
    setGrnForm({ ...grnForm, items: updated });
    if (openMatRowIdx === idx) setOpenMatRowIdx(null);
  };

  const updateItemRow = (idx, field, value) => {
    const updated = [...grnForm.items];
    updated[idx] = { ...updated[idx], [field]: value };
    if (field === 'rawMaterialId') {
      const mat = materials.find((m) => m._id === value);
      const vars = getMaterialVariants(mat);
      const defUnit = mat?.baseUnit || 'kg';
      updated[idx].materialSearch = mat ? mat.name : '';
      updated[idx].quantityUnit = defUnit;
      updated[idx].rateUnit = 'Total';
      updated[idx].unitWeightKg = isNonStandardUnit(mat?.baseUnit) && vars.length > 0 ? String(vars[0]) : '';
    }
    setGrnForm({ ...grnForm, items: updated });
  };

  const handleMaterialSearchChange = (idx, text) => {
    const updated = [...grnForm.items];
    updated[idx] = {
      ...updated[idx],
      materialSearch: text,
      rawMaterialId: text.trim() === '' ? '' : updated[idx].rawMaterialId
    };
    const selectedMat = materials.find((m) => m._id === updated[idx].rawMaterialId);
    if (selectedMat && selectedMat.name.toLowerCase() !== text.trim().toLowerCase()) {
      updated[idx].rawMaterialId = '';
    }
    setGrnForm({ ...grnForm, items: updated });
    setOpenMatRowIdx(idx);
    setMatHighlightIdx(0);
  };

  const handleSelectMaterial = (idx, mat) => {
    updateItemRow(idx, 'rawMaterialId', mat._id);
    setOpenMatRowIdx(null);
    setMatHighlightIdx(0);
  };

  const getFilteredMaterialsForRow = (searchVal) => {
    const q = String(searchVal || '').trim().toLowerCase();
    const sorted = [...materials].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    if (!q) return sorted.slice(0, 40);
    return sorted
      .filter(
        (m) =>
          (m.name && m.name.toLowerCase().includes(q)) ||
          (m.code && m.code.toLowerCase().includes(q)) ||
          (m.baseUnit && m.baseUnit.toLowerCase().includes(q))
      )
      .slice(0, 40);
  };

  const handleSubmitGRN = async (e) => {
    e.preventDefault();
    if (!grnForm.grnNumber.trim()) {
      toast.error('GRN Number is required');
      return;
    }
    if (!grnForm.vendorName) {
      toast.error('Vendor name is required');
      return;
    }

    const invalid = grnForm.items.some((it) => !it.rawMaterialId || !it.quantityReceived || !it.purchaseRate);
    if (invalid) {
      toast.error('All item rows must have material, quantity, and rate');
      return;
    }

    for (const row of grnForm.items) {
      const mat = materials.find((m) => m._id === row.rawMaterialId);
      if (!mat) continue;
      const vars = getMaterialVariants(mat);
      const wtKg = Number(row.unitWeightKg) || vars[0] || 0;
      const qFactor = getUnitConversionFactor(row.quantityUnit || mat.baseUnit, mat.baseUnit, wtKg);
      const isTotal = String(row.rateUnit || 'Total').toLowerCase() === 'total';
      const rFactor = isTotal ? 1 : getUnitConversionFactor(row.rateUnit || mat.baseUnit, mat.baseUnit, wtKg);
      if (qFactor === null || rFactor === null) {
        const containerUnit = isNonStandardUnit(row.quantityUnit)
          ? row.quantityUnit
          : !isTotal && isNonStandardUnit(row.rateUnit)
          ? row.rateUnit
          : mat.baseUnit;
        toast.error(`Please enter weight in kg per ${containerUnit} for ${mat.name}`);
        return;
      }
    }

    try {
      setSubmitting(true);
      const res = await apiConnector(`${INVENTORY_MRP_URL}/grn`, 'POST', grnForm);
      if (res.data?.success) {
        toast.success(res.data.message || 'GRN logged and warehouse stock updated!');
        setGrnForm({
          grnNumber: '',
          vendorInvoiceNumber: '',
          vendorName: '',
          receivedDate: getLocalDateStr(),
          items: [createEmptyGrnRow()]
        });
        fetchData();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to record GRN');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenEditModal = (entry) => {
    const matId = entry.rawMaterial?._id || entry.rawMaterial || '';
    const mat = materials.find((m) => m._id === matId) || entry.rawMaterial;
    const vars = getMaterialVariants(mat);
    setEditingEntry(entry);
    setEditForm({
      rawMaterialId: matId,
      quantity: entry.quantity !== undefined ? entry.quantity : '',
      rate: entry.rate !== undefined ? entry.rate : '',
      unitWeightKg:
        entry.unitWeightKg !== undefined && entry.unitWeightKg !== null
          ? String(entry.unitWeightKg)
          : vars.length > 0
          ? String(vars[0])
          : '',
      lotNumber: entry.lotNumber || '',
      expiryDate: entry.expiryDate ? getLocalDateStr(entry.expiryDate) : '',
      receivedDate: entry.createdAt ? getLocalDateStr(entry.createdAt) : '',
      vendor: entry.vendor || '',
      reason: entry.reason || '',
      grnNumber: entry.grnNumber || ''
    });
  };

  const handleCloseEditModal = () => {
    setEditingEntry(null);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingEntry) return;

    const qty = Number(editForm.quantity);
    const rate = Number(editForm.rate);
    if (!String(editForm.grnNumber || '').trim()) {
      toast.error('GRN Number is required');
      return;
    }
    if (isNaN(qty) || qty <= 0) {
      toast.error('Please enter a valid positive quantity');
      return;
    }
    if (isNaN(rate) || rate < 0) {
      toast.error('Please enter a valid purchase rate');
      return;
    }

    try {
      setEditSubmitting(true);
      const res = await apiConnector(
        `${INVENTORY_MRP_URL}/grn/${editingEntry._id}`,
        'PUT',
        {
          ...editForm,
          quantity: qty,
          rate: rate
        }
      );
      if (res.data?.success) {
        toast.success(res.data.message || 'GRN audit trail entry updated successfully');
        setEditingEntry(null);
        fetchData();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update GRN entry');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleOpenDeleteModal = (entry) => {
    setDeletingEntry(entry);
  };

  const handleCloseDeleteModal = () => {
    setDeletingEntry(null);
  };

  const handleConfirmDelete = async () => {
    if (!deletingEntry) return;
    try {
      setDeleteSubmitting(true);
      const res = await apiConnector(
        `${INVENTORY_MRP_URL}/grn/${deletingEntry._id}`,
        'DELETE'
      );
      if (res.data?.success) {
        toast.success(res.data.message || 'GRN entry deleted and warehouse stock reverted');
        setDeletingEntry(null);
        fetchData();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete GRN entry');
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const hasActiveHistoryFilter = Boolean(searchTerm.trim() || filterStartDate || filterEndDate);

  const isWithinLast5Days = (dateVal) => {
    if (!dateVal) return false;
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return false;
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - 4); // Today + previous 4 days = last 5 days
    return d >= cutoff;
  };

  const filteredEntries = !hasActiveHistoryFilter
    ? (() => {
        const recent = ledgerEntries.filter((entry) => isWithinLast5Days(entry.createdAt));
        return recent.length >= 7 ? recent : ledgerEntries.slice(0, 7);
      })()
    : ledgerEntries.filter((entry) => {
        const entryDateStr = entry.createdAt ? getLocalDateStr(entry.createdAt) : '';
        if (filterStartDate && (!entryDateStr || entryDateStr < filterStartDate)) return false;
        if (filterEndDate && (!entryDateStr || entryDateStr > filterEndDate)) return false;

        if (!searchTerm.trim()) return true;
        const q = searchTerm.toLowerCase();
        return (
          (entry.grnNumber && entry.grnNumber.toLowerCase().includes(q)) ||
          (entry.materialName && entry.materialName.toLowerCase().includes(q)) ||
          (entry.lotNumber && entry.lotNumber.toLowerCase().includes(q)) ||
          (entry.vendor && entry.vendor.toLowerCase().includes(q)) ||
          (entry.reason && entry.reason.toLowerCase().includes(q)) ||
          (entry.unit && entry.unit.toLowerCase().includes(q))
        );
      });

  return (
    <div className="w-full min-h-screen bg-black text-white py-6 px-4 sm:px-6 lg:px-8">
      {/* Back to Dashboard */}
      <button
        onClick={() => navigate('/')}
        className="inline-flex items-center gap-2 text-xs font-medium text-gray-400 hover:text-white transition-colors mb-6 group"
      >
        <ArrowLeft className="w-4 h-4 text-primary group-hover:-translate-x-1 transition-transform" />
        Back to Dashboard
      </button>

      {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-3">
              <Truck className="w-8 h-8 text-primary" />
              <h1 className="text-3xl font-bold tracking-tight">Goods Receipt Note (GRN) Inward Entry</h1>
            </div>
            <p className="text-gray-400 text-sm mt-1">
              Log incoming raw material shipments with vendor rates, lot tracking, and expiry dates
            </p>
          </div>
        </div>

        {/* GRN Creation Form Card */}
        <div className="relative z-30 bg-secondary/15 border border-white/10 rounded-2xl p-6 lg:p-8 mb-10 backdrop-blur-sm">
          <div className="flex items-center gap-2 mb-6 border-b border-white/10 pb-4">
            <FileText className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-bold text-white">Record New Material Inward (GRN)</h2>
          </div>

          <form onSubmit={handleSubmitGRN} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">GRN Number *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. GRN-101"
                  value={grnForm.grnNumber}
                  onChange={(e) => setGrnForm({ ...grnForm, grnNumber: e.target.value })}
                  className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Vendor Invoice Number</label>
                <input
                  type="text"
                  placeholder="e.g. INV-8921"
                  value={grnForm.vendorInvoiceNumber}
                  onChange={(e) => setGrnForm({ ...grnForm, vendorInvoiceNumber: e.target.value })}
                  className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Vendor / Supplier Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Local Mandi / Amul / Tata"
                  value={grnForm.vendorName}
                  onChange={(e) => setGrnForm({ ...grnForm, vendorName: e.target.value })}
                  className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Received Date *</label>
                <input
                  type="date"
                  required
                  value={grnForm.receivedDate}
                  onChange={(e) => setGrnForm({ ...grnForm, receivedDate: e.target.value })}
                  className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white focus:outline-none focus:border-primary"
                />
              </div>
            </div>

            {/* Inward Items Table */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                  Inward Materials & Purchase Prices
                </span>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowAddRowMenu((prev) => !prev)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/15 border border-primary/30 text-xs font-semibold text-primary hover:bg-primary/25 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Material Row</span>
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>

                  {showAddRowMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-10"
                        onClick={() => setShowAddRowMenu(false)}
                      />
                      <div className="absolute right-0 mt-1.5 w-64 rounded-xl bg-zinc-950 border border-white/15 shadow-2xl z-20 overflow-hidden divide-y divide-white/10">
                        <button
                          type="button"
                          onClick={() => addItemRow('NEW')}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-white/10 transition-colors flex items-start gap-2.5"
                        >
                          <Plus className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                          <div>
                            <div className="text-xs font-semibold text-white">Create New Row</div>
                            <div className="text-[10px] text-gray-400">Add a completely blank material row</div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => addItemRow('COPY')}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-white/10 transition-colors flex items-start gap-2.5"
                        >
                          <Copy className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          <div>
                            <div className="text-xs font-semibold text-emerald-300">Copy Row (Lot No & Expiry)</div>
                            <div className="text-[10px] text-gray-400">
                              Copies Lot No & Expiry Date from previous row (editable)
                            </div>
                          </div>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div ref={itemsListRef} className="space-y-3">
                {grnForm.items.map((row, idx) => {
                  const selectedMat = materials.find((m) => m._id === row.rawMaterialId);
                  const matVariants = getMaterialVariants(selectedMat);
                  const baseUnit = selectedMat?.baseUnit || 'kg';
                  const qtyUnit = row.quantityUnit || baseUnit;
                  const rateUnit = row.rateUnit || 'Total';
                  const isTotalRate = rateUnit.toLowerCase() === 'total';
                  const unitOptions = getUnitOptionsForMaterial(selectedMat);

                  const isBaseNonStd = isNonStandardUnit(baseUnit);
                  const isQtyNonStd = isNonStandardUnit(qtyUnit);
                  const isRateNonStd = !isTotalRate && isNonStandardUnit(rateUnit);
                  const nonStdLabel = isQtyNonStd ? qtyUnit : isRateNonStd ? rateUnit : baseUnit;
                  const activeVariantKg = Number(row.unitWeightKg) || matVariants[0] || 0;

                  const qtyFactor = getUnitConversionFactor(qtyUnit, baseUnit, activeVariantKg);
                  const rateFactor = isTotalRate ? 1 : getUnitConversionFactor(rateUnit, baseUnit, activeVariantKg);
                  const needsVariantBar =
                    Boolean(selectedMat) && (isBaseNonStd || isQtyNonStd || isRateNonStd);

                  const enteredQty = Number(row.quantityReceived) || 0;
                  const enteredRate = Number(row.purchaseRate) || 0;
                  const convertedQty = qtyFactor !== null ? enteredQty * qtyFactor : null;
                  const convertedRate = isTotalRate
                    ? convertedQty && convertedQty > 0
                      ? enteredRate / convertedQty
                      : null
                    : rateFactor !== null
                    ? enteredRate / rateFactor
                    : null;
                  const lineTotal = isTotalRate
                    ? enteredQty > 0 && enteredRate >= 0
                      ? enteredRate
                      : null
                    : convertedQty !== null && convertedRate !== null && enteredQty > 0 && enteredRate >= 0
                    ? convertedQty * convertedRate
                    : null;

                  const matSuggestions =
                    openMatRowIdx === idx ? getFilteredMaterialsForRow(row.materialSearch) : [];

                  return (
                    <div
                      key={idx}
                      className={`relative bg-black/40 p-3 rounded-xl border border-white/10 space-y-2 ${
                        openMatRowIdx === idx ? 'z-40' : 'z-10'
                      }`}
                    >
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                        {/* Material Searchbar Combobox */}
                        <div className="md:col-span-3 relative">
                          <div className="relative flex items-center">
                            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 pointer-events-none" />
                            <input
                              type="text"
                              autoComplete="off"
                              placeholder="Search raw material..."
                              value={row.materialSearch ?? (selectedMat?.name || '')}
                              onFocus={() => {
                                setOpenMatRowIdx(idx);
                                setMatHighlightIdx(0);
                              }}
                              onChange={(e) => handleMaterialSearchChange(idx, e.target.value)}
                              onKeyDown={(e) => {
                                if (openMatRowIdx !== idx) return;
                                if (e.key === 'ArrowDown') {
                                  e.preventDefault();
                                  if (matSuggestions.length > 0) {
                                    setMatHighlightIdx((prev) => (prev + 1) % matSuggestions.length);
                                  }
                                } else if (e.key === 'ArrowUp') {
                                  e.preventDefault();
                                  if (matSuggestions.length > 0) {
                                    setMatHighlightIdx((prev) =>
                                      prev <= 0 ? matSuggestions.length - 1 : prev - 1
                                    );
                                  }
                                } else if (e.key === 'Enter') {
                                  if (matSuggestions[matHighlightIdx]) {
                                    e.preventDefault();
                                    handleSelectMaterial(idx, matSuggestions[matHighlightIdx]);
                                  }
                                } else if (e.key === 'Escape') {
                                  setOpenMatRowIdx(null);
                                }
                              }}
                              className={`w-full bg-black border rounded-lg pl-8 pr-7 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-primary ${
                                row.rawMaterialId ? 'border-emerald-500/35' : 'border-white/10'
                              }`}
                            />
                            {(row.materialSearch || row.rawMaterialId) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = [...grnForm.items];
                                  updated[idx] = {
                                    ...updated[idx],
                                    rawMaterialId: '',
                                    materialSearch: '',
                                    unitWeightKg: ''
                                  };
                                  setGrnForm({ ...grnForm, items: updated });
                                  setOpenMatRowIdx(idx);
                                }}
                                className="absolute right-2 text-zinc-500 hover:text-white"
                                title="Clear"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {openMatRowIdx === idx && (
                            <div className="absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto z-50 bg-[#121216] border border-white/15 rounded-xl shadow-2xl divide-y divide-white/5">
                              {matSuggestions.length === 0 ? (
                                <div className="px-3 py-2.5 text-xs text-zinc-500 font-mono">
                                  No matching raw material
                                </div>
                              ) : (
                                matSuggestions.map((m, mIdx) => {
                                  const vars = getMaterialVariants(m);
                                  const varSuffix =
                                    isNonStandardUnit(m.baseUnit) && vars.length > 0
                                      ? ` • ${vars.map((v) => `${v}kg`).join('/')}`
                                      : '';
                                  return (
                                    <button
                                      key={m._id}
                                      type="button"
                                      onMouseDown={(e) => {
                                        e.preventDefault();
                                        handleSelectMaterial(idx, m);
                                      }}
                                      onMouseEnter={() => setMatHighlightIdx(mIdx)}
                                      className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors ${
                                        mIdx === matHighlightIdx
                                          ? 'bg-primary/15 text-white'
                                          : 'hover:bg-white/5 text-zinc-200'
                                      }`}
                                    >
                                      <span className="font-medium truncate">{m.name}</span>
                                      <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                                        {m.baseUnit}{varSuffix}
                                      </span>
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          )}
                        </div>

                        {/* Quantity + Unit Dropdown */}
                        <div className="md:col-span-2">
                          <div className="flex items-stretch">
                            <input
                              type="number"
                              step="0.001"
                              required
                              placeholder="Qty"
                              value={row.quantityReceived}
                              onChange={(e) => updateItemRow(idx, 'quantityReceived', e.target.value)}
                              className="w-full min-w-0 bg-black border border-white/10 rounded-l-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                            />
                            <select
                              value={qtyUnit}
                              onChange={(e) => updateItemRow(idx, 'quantityUnit', e.target.value)}
                              title="Quantity Unit"
                              className="bg-[#141418] border border-l-0 border-white/10 rounded-r-lg px-2 py-2 text-[11px] font-mono text-primary focus:outline-none focus:border-primary cursor-pointer shrink-0"
                            >
                              {unitOptions.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Rate + Unit Dropdown */}
                        <div className="md:col-span-3">
                          <div className="flex items-stretch">
                            <input
                              type="number"
                              step="0.001"
                              required
                              placeholder={isTotalRate ? 'Amount (₹)' : 'Rate (₹)'}
                              value={row.purchaseRate}
                              onChange={(e) => updateItemRow(idx, 'purchaseRate', e.target.value)}
                              className="w-full min-w-0 bg-black border border-white/10 rounded-l-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                            />
                            <select
                              value={rateUnit}
                              onChange={(e) => updateItemRow(idx, 'rateUnit', e.target.value)}
                              title="Price Basis"
                              className="bg-[#141418] border border-l-0 border-white/10 rounded-r-lg px-2 py-2 text-[11px] font-mono text-emerald-300 focus:outline-none focus:border-primary cursor-pointer shrink-0"
                            >
                              <option value="Total">Total</option>
                              {unitOptions.map((u) => (
                                <option key={u} value={u}>
                                  /{u}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Lot / Batch No */}
                        <div className="md:col-span-2">
                          <input
                            type="text"
                            placeholder="Lot / Batch No"
                            value={row.lotNumber}
                            onChange={(e) => updateItemRow(idx, 'lotNumber', e.target.value)}
                            className="w-full bg-black border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                          />
                        </div>

                        {/* Expiry Date + Delete */}
                        <div className="md:col-span-2 flex items-center gap-1.5">
                          <input
                            type="date"
                            title="Expiry Date"
                            value={row.expiryDate}
                            onChange={(e) => updateItemRow(idx, 'expiryDate', e.target.value)}
                            className="flex-1 min-w-0 bg-black border border-white/10 rounded-lg px-2 py-2 text-xs text-white focus:outline-none focus:border-primary"
                          />
                          {grnForm.items.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeItemRow(idx)}
                              title="Remove Row"
                              className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/10 shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Variant Weight / Live Conversion Bar */}
                      {(needsVariantBar ||
                        (selectedMat &&
                          (qtyUnit.toLowerCase() !== baseUnit.toLowerCase() ||
                            (isTotalRate && enteredQty > 0 && enteredRate > 0) ||
                            (!isTotalRate && rateUnit.toLowerCase() !== baseUnit.toLowerCase())))) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/5 text-xs">
                          {needsVariantBar ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[11px] font-semibold text-primary">
                                1 {nonStdLabel} =
                              </span>
                              {isBaseNonStd && matVariants.length > 0 && nonStdLabel.toLowerCase() === baseUnit.toLowerCase() ? (
                                <select
                                  value={row.unitWeightKg || matVariants[0]}
                                  onChange={(e) => updateItemRow(idx, 'unitWeightKg', e.target.value)}
                                  className="bg-black border border-primary/40 rounded-lg px-2.5 py-1 text-xs text-emerald-300 font-mono focus:outline-none focus:border-primary cursor-pointer"
                                >
                                  {matVariants.map((v, vIdx) => (
                                    <option key={vIdx} value={v}>
                                      {format3Decimals(v)} kg
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    step="0.001"
                                    min="0"
                                    placeholder="kg"
                                    value={row.unitWeightKg}
                                    onChange={(e) => updateItemRow(idx, 'unitWeightKg', e.target.value)}
                                    className="w-24 bg-black border border-primary/40 rounded-lg px-2 py-1 text-xs text-emerald-300 font-mono focus:outline-none focus:border-primary"
                                  />
                                  <span className="text-[11px] text-gray-400 font-mono">kg</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div />
                          )}

                          {convertedQty !== null && enteredQty > 0 && (
                            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-emerald-400">
                              <span>
                                Stock: +{format3Decimals(convertedQty)} {baseUnit}
                              </span>
                              {convertedRate !== null && enteredRate > 0 && (
                                <span>
                                  Rate: ₹{format3Decimals(convertedRate)}/{baseUnit}
                                </span>
                              )}
                              {lineTotal !== null && (
                                <span className="text-amber-300 font-bold">
                                  Total: ₹{lineTotal.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-white/10">
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 rounded-xl bg-primary text-black font-semibold hover:bg-primary/90 disabled:opacity-50 text-sm shadow-lg shadow-primary/20"
              >
                {submitting ? 'Recording GRN...' : 'Submit GRN & Update Live Stock'}
              </button>
            </div>
          </form>
        </div>

        {/* Recent GRN History Table */}
        <div className="relative z-10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                Recent Inward Shipments (GRN Audit Trail)
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[220px] sm:min-w-[260px]">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search GRN, material, lot, vendor..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full bg-black/60 border border-white/15 rounded-xl pl-9 pr-3.5 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-emerald-400 transition-colors"
                />
              </div>
              <input
                type="date"
                value={filterStartDate}
                onChange={(e) => setFilterStartDate(e.target.value)}
                title="From Date"
                className="bg-black/60 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-emerald-400"
              />
              <input
                type="date"
                value={filterEndDate}
                onChange={(e) => setFilterEndDate(e.target.value)}
                title="To Date"
                className="bg-black/60 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-emerald-400"
              />
              {hasActiveHistoryFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setFilterStartDate('');
                    setFilterEndDate('');
                  }}
                  className="text-xs text-gray-400 hover:text-white underline font-medium"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader />
            </div>
          ) : ledgerEntries.length === 0 ? (
            <div className="bg-secondary/10 border border-white/10 rounded-2xl p-8 text-center text-gray-400 text-sm">
              No recent GRN receipts logged yet.
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="bg-secondary/10 border border-white/10 rounded-2xl p-8 text-center text-gray-400 text-sm">
              {hasActiveHistoryFilter
                ? 'No inward shipments found matching active search / date filters.'
                : 'No GRN inward shipments in the last 5 days. Use the search bar or date filters to view older records.'}
              {hasActiveHistoryFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setFilterStartDate('');
                    setFilterEndDate('');
                  }}
                  className="block mx-auto mt-2 text-xs text-emerald-400 hover:underline font-semibold"
                >
                  Clear Search Filter
                </button>
              )}
            </div>
          ) : (
            <div className="bg-secondary/10 border border-white/10 rounded-2xl overflow-hidden backdrop-blur-md">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-white/5 border-b border-white/10 text-gray-400 font-semibold uppercase tracking-wider">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">GRN No</th>
                      <th className="py-3 px-4">Material</th>
                      <th className="py-3 px-4 text-right">Inward Qty</th>
                      <th className="py-3 px-4 text-right">Purchase Rate</th>
                      <th className="py-3 px-4 text-right">Total Amount</th>
                      <th className="py-3 px-4">Lot No</th>
                      <th className="py-3 px-4">Expiry Date</th>
                      <th className="py-3 px-4">Supplier / Reason</th>
                      <th className="py-3 px-4 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {filteredEntries.map((entry) => (
                      <tr key={entry._id} className="hover:bg-white/5 transition-colors">
                        <td className="py-3 px-4 text-gray-300">{new Date(entry.createdAt).toLocaleDateString()}</td>
                        <td className="py-3 px-4 font-mono font-bold text-primary">{entry.grnNumber || '—'}</td>
                        <td className="py-3 px-4 font-medium text-white">{entry.materialName}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-400">
                          <div>+{format3Decimals(entry.quantity)} {entry.unit}</div>
                          {isNonStandardUnit(entry.unit) && (entry.unitWeightKg || entry.rawMaterial?.unitWeightKg) > 0 && (
                            <div className="text-[10px] font-normal text-cyan-300">
                              1 {entry.unit} = {format3Decimals(entry.unitWeightKg || entry.rawMaterial?.unitWeightKg)} kg ({format3Decimals(entry.quantity * (entry.unitWeightKg || entry.rawMaterial?.unitWeightKg))} kg)
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-white">₹{format3Decimals(entry.rate)}</td>
                        <td className="py-3 px-4 text-right font-mono text-gray-300">
                          ₹{format3Decimals(entry.totalAmount)}
                        </td>
                        <td className="py-3 px-4 font-mono text-gray-400">{entry.lotNumber || '—'}</td>
                        <td className="py-3 px-4 text-gray-400">
                          {entry.expiryDate ? new Date(entry.expiryDate).toLocaleDateString() : '—'}
                        </td>
                        <td className="py-3 px-4 text-gray-400">{entry.reason || '—'}</td>
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEditModal(entry)}
                              title="Edit GRN Entry"
                              className="p-1.5 rounded-lg bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 hover:text-blue-300 transition-colors"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenDeleteModal(entry)}
                              title="Delete GRN Entry"
                              className="p-1.5 rounded-lg bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 hover:text-rose-300 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

      {/* Edit GRN Modal */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
          <div className="bg-[#111111] border border-white/15 rounded-2xl p-6 w-full max-w-xl shadow-2xl relative my-8">
            <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-5">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
                  <Edit2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Update GRN Audit Trail Entry</h3>
                  <p className="text-xs text-gray-400 font-mono">GRN: {editingEntry.grnNumber || '—'}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseEditModal}
                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Raw Material *</label>
                <select
                  value={editForm.rawMaterialId}
                  onChange={(e) => {
                    const newId = e.target.value;
                    const mat = materials.find((m) => m._id === newId);
                    const vars = getMaterialVariants(mat);
                    setEditForm({
                      ...editForm,
                      rawMaterialId: newId,
                      unitWeightKg: isNonStandardUnit(mat?.baseUnit) && vars.length > 0 ? String(vars[0]) : ''
                    });
                  }}
                  className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                >
                  {materials.map((m) => (
                    <option key={m._id} value={m._id}>
                      {m.name} ({m.storageType} - {m.baseUnit})
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const mat = materials.find((m) => m._id === editForm.rawMaterialId);
                const vars = getMaterialVariants(mat);
                if (!mat || !isNonStandardUnit(mat.baseUnit) || vars.length === 0) return null;
                return (
                  <div>
                    <label className="block text-xs font-medium text-primary mb-1">
                      Select {mat.baseUnit} Variant (Weight in Kg)
                    </label>
                    <select
                      value={editForm.unitWeightKg || vars[0]}
                      onChange={(e) => setEditForm({ ...editForm, unitWeightKg: e.target.value })}
                      className="w-full bg-black border border-primary/40 rounded-xl px-3.5 py-2 text-xs text-emerald-300 font-mono focus:outline-none focus:border-primary"
                    >
                      {vars.map((v, idx) => (
                        <option key={idx} value={v}>
                          1 {mat.baseUnit} = {format3Decimals(v)} kg
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">GRN Number *</label>
                  <input
                    type="text"
                    required
                    value={editForm.grnNumber}
                    onChange={(e) => setEditForm({ ...editForm, grnNumber: e.target.value })}
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">Lot / Batch No</label>
                  <input
                    type="text"
                    value={editForm.lotNumber}
                    onChange={(e) => setEditForm({ ...editForm, lotNumber: e.target.value })}
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">
                    Inward Quantity ({editingEntry.unit || 'units'}) *
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    required
                    value={editForm.quantity}
                    onChange={(e) => setEditForm({ ...editForm, quantity: e.target.value })}
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">Purchase Rate (₹/unit) *</label>
                  <input
                    type="number"
                    step="0.001"
                    required
                    value={editForm.rate}
                    onChange={(e) => setEditForm({ ...editForm, rate: e.target.value })}
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">Date Received</label>
                  <input
                    type="date"
                    value={editForm.receivedDate}
                    onChange={(e) => setEditForm({ ...editForm, receivedDate: e.target.value })}
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">Expiry Date</label>
                  <input
                    type="date"
                    value={editForm.expiryDate}
                    onChange={(e) => setEditForm({ ...editForm, expiryDate: e.target.value })}
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-300 mb-1">Supplier / Vendor</label>
                  <input
                    type="text"
                    value={editForm.vendor}
                    onChange={(e) => setEditForm({ ...editForm, vendor: e.target.value })}
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Reason / Note</label>
                <input
                  type="text"
                  value={editForm.reason}
                  onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                  className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-primary"
                />
              </div>

              <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-3.5 text-xs text-gray-300 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span>Calculated Total Amount:</span>
                  <span className="font-mono font-bold text-white">
                    ₹{format3Decimals((Number(editForm.quantity) || 0) * (Number(editForm.rate) || 0))}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-white/5">
                  <span>Original Qty: {format3Decimals(editingEntry.quantity)} {editingEntry.unit}</span>
                  <span>
                    Net Stock Change:{' '}
                    <strong
                      className={
                        (Number(editForm.quantity) || 0) - Number(editingEntry.quantity) >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }
                    >
                      {(Number(editForm.quantity) || 0) - Number(editingEntry.quantity) >= 0 ? '+' : ''}
                      {format3Decimals((Number(editForm.quantity) || 0) - Number(editingEntry.quantity))} {editingEntry.unit}
                    </strong>
                  </span>
                </div>
                <p className="text-[10px] text-gray-400 italic">
                  * Live inventory current stock will be automatically synchronized with this change.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={handleCloseEditModal}
                  disabled={editSubmitting}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-white/10 hover:bg-white/15 text-white transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="px-5 py-2 text-xs font-semibold rounded-xl bg-primary text-black hover:bg-primary/90 transition-colors shadow-lg shadow-primary/20"
                >
                  {editSubmitting ? 'Saving Changes...' : 'Save & Synchronize Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#121212] border border-white/15 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20">
                <AlertTriangle className="w-6 h-6 text-rose-400" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Delete GRN Entry?</h3>
                <p className="text-xs text-gray-400 font-mono">
                  GRN No: <span className="text-primary font-semibold">{deletingEntry.grnNumber || '—'}</span>
                </p>
              </div>
            </div>

            <div className="bg-black/50 border border-white/10 rounded-xl p-4 text-xs space-y-2">
              <div className="flex justify-between text-gray-300">
                <span>Material:</span>
                <span className="font-semibold text-white">{deletingEntry.materialName}</span>
              </div>
              <div className="flex justify-between text-gray-300">
                <span>Inward Qty:</span>
                <span className="font-mono font-bold text-rose-400">
                  -{format3Decimals(deletingEntry.quantity)} {deletingEntry.unit}
                </span>
              </div>
              <div className="flex justify-between text-gray-300">
                <span>Purchase Rate:</span>
                <span className="font-mono text-white">₹{format3Decimals(deletingEntry.rate)}</span>
              </div>
              <div className="flex justify-between text-gray-300">
                <span>Supplier / Reason:</span>
                <span className="text-gray-300">{deletingEntry.reason || deletingEntry.vendor || '—'}</span>
              </div>
            </div>

            <div className="text-xs text-rose-300/90 leading-relaxed bg-rose-500/10 border border-rose-500/20 rounded-xl p-3">
              ⚠️ <strong>Stock Reversal Warning:</strong> Deleting this entry will undo the inward stock addition (-{format3Decimals(deletingEntry.quantity)} {deletingEntry.unit}) from warehouse inventory and permanently delete this audit record.
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={handleCloseDeleteModal}
                disabled={deleteSubmitting}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-white/10 hover:bg-white/15 text-white transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleteSubmitting}
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-rose-600 hover:bg-rose-500 text-white transition-colors flex items-center gap-1.5 shadow-lg shadow-rose-600/20"
              >
                {deleteSubmitting ? 'Deleting...' : 'Confirm Delete & Undo Stock'}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
  );
};

export default GoodsReceipt;
