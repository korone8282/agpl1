import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { toast } from 'react-toastify';
import { DATA_URL, CATEGORIES_URL, PRODUCT_URL, EXPORT_URL } from '../../redux/Utils/constants';
import { setData, deleteData, emptyData } from '../../redux/Slices/localSlice';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useLocation } from 'react-router-dom';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/Table';
import Loader from '../../components/Loader';
import { Sun, Moon, CheckCheck, Trash2, CirclePlus, Copy, RotateCcw } from 'lucide-react';
import { Button } from '../../components/Buttons';
import { Input } from '../../components/Input';
import SearchSelect from '../../components/SearchSelect';

const getTodayIsoDate = (activeYear) => {
  const now = new Date();
  const year = Number(activeYear) || now.getFullYear();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const normStr = (v) => String(v || '').trim().toLowerCase();

const formatShortDate = (isoStr) => {
  if (!isoStr || !/^\d{4}-\d{2}-\d{2}$/.test(isoStr)) return '';
  const [, m, d] = isoStr.split('-');
  return `${d}/${m}`;
};

const AllDataDispatch = () => {
  const dayArray = ['Day', 'Night'];
  const section = useLocation();

  const [isDayShift, setIsDayShift] = useState(true);

  const date = useSelector((state) => state.data);
  const [effectiveDate, setEffectiveDate] = useState(() => getTodayIsoDate(date?.year));
  const [copiedPrevSnapshot, setCopiedPrevSnapshot] = useState(null);

  const [products, setproducts] = useState([]);
  const [buyer, setbuyer] = useState('');
  const [arr, setArr] = useState([]);
  const [recentFillingBatches, setRecentFillingBatches] = useState([]);
  const [loading, setLoading] = useState(1);

  const currentSection = section.pathname.split('/')[2].split('-')[2];

  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [categories, setcategories] = useState([]);

  // Batch suggestions dropdown state
  const [batchSugOpen, setBatchSugOpen] = useState(false);
  const [batchHighlightIdx, setBatchHighlightIdx] = useState(0);
  const [batchMenuPos, setBatchMenuPos] = useState({ top: 0, bottom: undefined, left: 0, width: 320, maxHeight: 240 });
  const batchInputRef = useRef(null);
  const batchMenuRef = useRef(null);

  useEffect(() => {
    async function getCategories() {
      try {
        const res = await apiConnector(`${CATEGORIES_URL}/categories`, 'GET');
        setcategories(res.data.data || []);
        setLoading(0);
      } catch (error) {
        console.log(error);
      }
    }

    async function getProducts() {
      try {
        const res = await apiConnector(`${PRODUCT_URL}/products`, 'GET');
        setproducts(res.data.data || []);
      } catch (error) {
        console.log(error);
      }
    }

    async function getData() {
      try {
        setLoading(1);
        const res = await apiConnector(`${EXPORT_URL}/list`, 'GET');
        setArr(res.data.data || []);
        setLoading(0);
      } catch (e) {
        setArr([]);
        setLoading(0);
        console.log(e);
      }
    }

    getData();
    getCategories();
    getProducts();
  }, []);

  // Fetch recent 1–5 days filled batch codes whenever selected Dispatch date changes
  useEffect(() => {
    let cancelled = false;
    async function fetchRecentBatches() {
      try {
        const res = await apiConnector(
          `${DATA_URL}/recent-filling-batches?date=${effectiveDate}&days=5`,
          'GET'
        );
        if (!cancelled && res.data?.success) {
          setRecentFillingBatches(Array.isArray(res.data.data) ? res.data.data : []);
        }
      } catch (err) {
        if (!cancelled) setRecentFillingBatches([]);
      }
    }
    fetchRecentBatches();
    return () => {
      cancelled = true;
    };
  }, [effectiveDate]);

  const val = 0;
  const initalData = useSelector((state) => state.local);

  const [formData, setformData] = useState({
    section: '',
    batch: '',
    container: '',
    buyer: '',
    buyerName: '',
    productName: '',
    batchQuantity: '',
    batchSize: '',
    yield: '',
    yieldLoss: '',
    workersQuantity: '',
    retortCycle: '',
    pouchPerCycle: '',
    empty: '',
    filled: '',
    pouchPacked: '',
    box: '',
    packSize: '',
    pouchQuantity: '',
    pouchLoss: '',
    leaked: '',
    foreignMatter: ''
  });

  const { userinfo } = useSelector((state) => state.auth);

  // Filter containers based on selected buyer + product (default: all containers)
  const filteredContainers = useMemo(() => {
    const allContainers = Array.isArray(arr) ? arr : [];
    const selBuyer = normStr(buyer);
    const selProduct = normStr(formData.productName);
    if (!selBuyer && !selProduct) return allContainers;

    const matched = allContainers.filter((cont) => {
      const list = Array.isArray(cont.list) ? cont.list : [];
      return list.some((it) => {
        const bOk = !selBuyer || normStr(it.buyerName) === selBuyer;
        const pOk = !selProduct || normStr(it.productName) === selProduct;
        return bOk && pOk;
      });
    });

    return matched.length > 0 ? matched : allContainers;
  }, [arr, buyer, formData.productName]);

  // Strictly real filled batch codes from Filling data (up to 5 days including today)
  const combinedBatchSuggestions = useMemo(() => {
    const q = normStr(formData.batch);

    const fillingItems = (recentFillingBatches || []).map((fb) => ({
      code: fb.batch,
      container: fb.container || '',
      buyerName: fb.buyerName || '',
      productName: fb.productName || '',
      packSize:
        fb.packSize !== '' && fb.packSize !== null && fb.packSize !== undefined
          ? String(fb.packSize)
          : '',
      date: fb.date || '',
      shift: fb.shift || ''
    }));

    if (!q) return fillingItems;
    return fillingItems.filter(
      (s) =>
        normStr(s.code).includes(q) ||
        normStr(s.productName).includes(q) ||
        normStr(s.buyerName).includes(q) ||
        normStr(s.container).includes(q)
    );
  }, [recentFillingBatches, formData.batch]);

  const updateBatchMenuPos = () => {
    if (!batchInputRef.current) return;
    const rect = batchInputRef.current.getBoundingClientRect();
    const menuWidth = Math.min(360, Math.max(260, window.innerWidth - 24));
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - menuWidth - 12));
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openAbove = spaceBelow < 240 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(240, (openAbove ? spaceAbove : spaceBelow) - 16));
    setBatchMenuPos({
      top: openAbove ? undefined : rect.bottom + 4,
      bottom: openAbove ? window.innerHeight - rect.top + 4 : undefined,
      left,
      width: menuWidth,
      maxHeight
    });
  };

  useEffect(() => {
    if (!batchSugOpen) return;
    updateBatchMenuPos();
    const handleOutside = (e) => {
      if (
        batchInputRef.current &&
        !batchInputRef.current.contains(e.target) &&
        batchMenuRef.current &&
        !batchMenuRef.current.contains(e.target)
      ) {
        setBatchSugOpen(false);
      }
    };
    const handleScrollOrResize = () => updateBatchMenuPos();
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [batchSugOpen]);

  const handleSelectBatchSuggestion = (sug) => {
    if (!sug) return;
    // Match buyer in categories (case-insensitive)
    const matchedCat = categories.find((c) => normStr(c.name) === normStr(sug.buyerName));
    const resolvedBuyerNameValue = matchedCat ? `${matchedCat._id}-${matchedCat.name}` : '';
    const resolvedBuyerLabel = matchedCat ? matchedCat.name : sug.buyerName || '';

    // Match product cleanly if buyer matched
    const matchedProd = products.find(
      (p) =>
        normStr(p.name) === normStr(sug.productName) &&
        (!resolvedBuyerLabel || normStr(p.buyer) === normStr(resolvedBuyerLabel))
    );
    const resolvedProductName = matchedProd ? matchedProd.name : sug.productName || '';

    setbuyer(resolvedBuyerLabel);
    setformData((prev) => ({
      ...prev,
      batch: sug.code,
      buyerName: resolvedBuyerNameValue,
      productName: resolvedProductName,
      container: sug.container || '',
      packSize: sug.packSize || ''
    }));
    setBatchSugOpen(false);
  };

  const updater = async () => {
    try {
      await apiConnector(`${PRODUCT_URL}/dispUpdater`, 'GET', null, {
        Authorization: `Bearer ${userinfo.token}`
      });
    } catch (error) {
      console.log(error);
    }
  };

  const submitHandler = async () => {
    const toastId = toast.loading('Loading...', {
      position: 'top-center'
    });

    try {
      await apiConnector(
        `${DATA_URL}/Dispatch_${effectiveDate}/${dayArray[+!isDayShift]}`,
        'POST',
        initalData[val],
        { Authorization: `Bearer ${userinfo.token}` }
      );

      dispatch(emptyData(val));

      toast.dismiss(toastId);
      toast('Successfully Submited');

      navigate('/');
    } catch (error) {
      toast.dismiss(toastId);
      toast(error?.response?.data?.message || 'Submission failed');
    }
  };

  const inputHandler = (e) => {
    const { name, value } = e.target;
    setformData((prevData) => ({
      ...prevData,
      [name]: value
    }));
  };

  const buyerOptions = useMemo(
    () =>
      (categories || [])
        .slice()
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
        .map((cat) => ({
          value: `${cat._id}-${cat.name}`,
          label: cat.name,
          raw: cat
        })),
    [categories]
  );

  const productOptions = useMemo(() => {
    const source = buyer
      ? (products || []).filter((p) => normStr(p.buyer) === normStr(buyer))
      : products || [];
    return source
      .slice()
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
      .map((prod) => ({
        value: prod.name,
        label: prod.name,
        sublabel: !buyer ? prod.buyer || '' : '',
        raw: prod
      }));
  }, [products, buyer]);

  const handleBuyerSelect = (opt) => {
    if (!opt) {
      setbuyer('');
      setformData((prev) => ({
        ...prev,
        buyerName: '',
        productName: '',
        container: ''
      }));
      return;
    }
    setbuyer(opt.label);
    setformData((prev) => ({
      ...prev,
      buyerName: opt.value,
      productName: '',
      container: ''
    }));
  };

  const handleProductSelect = (opt) => {
    if (!opt) {
      setformData((prev) => ({ ...prev, productName: '' }));
      return;
    }
    const prodName = opt.label;
    let resolvedBuyerLabel = buyer;
    let resolvedBuyerValue = formData.buyerName;

    if (!resolvedBuyerLabel && opt.raw?.buyer) {
      const matchedCat = categories.find((c) => normStr(c.name) === normStr(opt.raw.buyer));
      if (matchedCat) {
        resolvedBuyerLabel = matchedCat.name;
        resolvedBuyerValue = `${matchedCat._id}-${matchedCat.name}`;
        setbuyer(resolvedBuyerLabel);
      }
    }

    const selBuyer = normStr(resolvedBuyerLabel);
    const selProd = normStr(prodName);
    setformData((prevData) => {
      let nextContainer = prevData.container;
      if (nextContainer && (selBuyer || selProd)) {
        const matched = (arr || []).filter((cont) =>
          (cont.list || []).some(
            (it) =>
              (!selBuyer || normStr(it.buyerName) === selBuyer) &&
              (!selProd || normStr(it.productName) === selProd)
          )
        );
        if (matched.length > 0 && !matched.some((c) => c.name === nextContainer)) {
          nextContainer = '';
        }
      }
      return {
        ...prevData,
        buyerName: resolvedBuyerValue,
        productName: prodName,
        container: nextContainer
      };
    });
  };

  const handleCopyPreviousRow = () => {
    const existingRows = initalData[0] || [];
    if (existingRows.length === 0) return;
    const prevRow = existingRows[existingRows.length - 1];
    const matchedCat = categories.find((c) => normStr(c.name) === normStr(prevRow.buyerName));
    const resolvedBuyerLabel = matchedCat ? matchedCat.name : prevRow.buyerName || '';
    const resolvedBuyerValue = matchedCat
      ? `${matchedCat._id}-${matchedCat.name}`
      : prevRow.buyer && prevRow.buyerName
      ? `${prevRow.buyer}-${prevRow.buyerName}`
      : '';

    setCopiedPrevSnapshot({
      buyer,
      buyerName: formData.buyerName,
      productName: formData.productName,
      container: formData.container,
      packSize: formData.packSize
    });
    setbuyer(resolvedBuyerLabel);
    setformData((prev) => ({
      ...prev,
      buyerName: resolvedBuyerValue,
      productName: prevRow.productName || '',
      container: prevRow.container || '',
      packSize:
        prevRow.packSize !== undefined && prevRow.packSize !== null ? String(prevRow.packSize) : ''
    }));
  };

  const handleRevertCopyPrev = () => {
    if (!copiedPrevSnapshot) return;
    setbuyer(copiedPrevSnapshot.buyer || '');
    setformData((prev) => ({
      ...prev,
      buyerName: copiedPrevSnapshot.buyerName || '',
      productName: copiedPrevSnapshot.productName || '',
      container: copiedPrevSnapshot.container || '',
      packSize: copiedPrevSnapshot.packSize || ''
    }));
    setCopiedPrevSnapshot(null);
  };

  const rowDataHandler = () => {
    const parts = String(formData.buyerName || '').split('-');
    const rowPayload = {
      ...formData,
      section: currentSection,
      buyer: parts[0] || '',
      buyerName: parts.slice(1).join('-') || ''
    };

    dispatch(setData({ formData: rowPayload, val }));

    setbuyer('');
    setCopiedPrevSnapshot(null);
    setBatchSugOpen(false);
    setformData((prevData) => ({
      ...prevData,
      container: '',
      buyer: '',
      buyerName: '',
      productName: '',
      batch: '',
      batchQuantity: '',
      batchSize: '',
      yield: '',
      yieldLoss: '',
      retortCycle: '',
      pouchPerCycle: '',
      empty: '',
      filled: '',
      pouchPacked: '',
      box: '',
      packSize: '',
      pouchQuantity: '',
      pouchLoss: '',
      leaked: '',
      foreignMatter: ''
    }));
  };

  function deleteRow(index) {
    dispatch(deleteData({ val, index }));
  }

  const hasAutoFilledUnlistedContainer =
    Boolean(formData.container) &&
    !filteredContainers.some((c) => c.name === formData.container);

  return (
    <div className="w-full min-h-screen bg-black text-white py-6 px-4 sm:px-6 lg:px-8">
      <div className="w-full space-y-6 text-start">
        {/* Header Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full text-[13px] font-semibold tracking-wider uppercase bg-primary/10 text-primary border border-primary/20">
                Data Entry Sheet
              </span>
              <span className="text-zinc-500 text-xs font-mono">• Dispatch &amp; Packaging Operations</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Dispatch Shift Entry Log
            </h1>
            <p className="text-zinc-400 text-xs sm:text-sm mt-1">
              Log packaged pouches, carton boxes, leakage &amp; X-ray defect losses, and operator counts.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 bg-white/5 border border-white/10 px-3.5 py-1.5 rounded-xl">
              <span className="text-xs text-zinc-400 font-mono uppercase">Date:</span>
              <input
                type="date"
                value={effectiveDate}
                name="date"
                onChange={(e) => {
                  const v = e.target.value;
                  if (v) setEffectiveDate(v);
                }}
                className="bg-transparent border-0 text-white text-xs font-mono focus:outline-none cursor-pointer"
              />
            </div>

            <Button
              variant="ghost"
              className={`w-10 h-10 p-0 rounded-xl border border-white/10 transition-all duration-300 relative overflow-hidden ${
                isDayShift
                  ? 'bg-amber-400/10 text-amber-400 border-amber-400/30'
                  : 'bg-indigo-400/10 text-indigo-400 border-indigo-400/30'
              }`}
              onClick={() => setIsDayShift(!isDayShift)}
              title={isDayShift ? 'Day Shift Active' : 'Night Shift Active'}
            >
              <div
                className={`transform transition-all duration-500 ${
                  isDayShift ? 'rotate-0 scale-100' : 'rotate-180 scale-0'
                } absolute inset-0 flex items-center justify-center`}
              >
                <Sun className="w-5 h-5 text-amber-400" />
              </div>
              <div
                className={`transform transition-all duration-500 ${
                  !isDayShift ? 'rotate-0 scale-100' : 'rotate-180 scale-0'
                } absolute inset-0 flex items-center justify-center`}
              >
                <Moon className="w-5 h-5 text-indigo-400" />
              </div>
            </Button>

            <button
              type="button"
              className="px-5 py-2.5 rounded-xl bg-primary hover:bg-amber-400 text-black font-bold text-xs shadow-lg shadow-primary/20 transition-all cursor-pointer"
              onClick={() => {
                submitHandler();
                updater();
              }}
            >
              Submit Shift Sheet
            </button>
          </div>
        </div>

        {loading ? (
          <Loader />
        ) : (
          <div className="rounded-2xl border border-white/10 bg-[#0d0d0d]/90 overflow-hidden shadow-2xl backdrop-blur-xl">
            <div className="overflow-x-auto max-h-[44rem]">
              <Table>
                <TableHeader className="sticky top-0 z-20 bg-[#141414] border-b border-white/10 shadow-lg">
                  <TableRow className="bg-[#141414] hover:bg-[#141414] border-b border-white/10">
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">#</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Batch No.</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Buyer Name</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Product Name</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Container</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Pouch Size (kg)</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Pouch Packed</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Leakage</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">X-Ray Defect</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Box Count</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Workers</TableHead>
                    <TableHead className="bg-[#141414] text-center text-xs font-mono py-3.5">Status</TableHead>
                    <TableHead className="bg-[#141414] text-center text-xs font-mono py-3.5">Remove</TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {initalData[0]?.map((row, i) => (
                    <TableRow key={i} className="hover:bg-white/[0.03] border-b border-white/5 transition-colors">
                      <TableCell className="font-mono text-xs text-zinc-500 py-3">{i + 1}</TableCell>
                      <TableCell className="font-mono text-xs text-zinc-200 py-3">{row.batch}</TableCell>
                      <TableCell className="text-zinc-300 text-xs py-3">{row.buyerName}</TableCell>
                      <TableCell className="text-white font-semibold text-xs py-3">{row.productName}</TableCell>
                      <TableCell className="text-zinc-300 text-xs py-3">{row.container}</TableCell>
                      <TableCell className="font-mono text-xs text-zinc-300 py-3">{row.packSize}</TableCell>
                      <TableCell className="font-mono text-xs text-emerald-400 font-bold py-3">{row.pouchPacked}</TableCell>
                      <TableCell className="font-mono text-xs text-amber-400 py-3">{row.leaked}</TableCell>
                      <TableCell className="font-mono text-xs text-rose-400 py-3">{row.foreignMatter}</TableCell>
                      <TableCell className="font-mono text-xs text-cyan-400 py-3">{row.box}</TableCell>
                      <TableCell className="font-mono text-xs text-zinc-300 py-3">{row.workersQuantity}</TableCell>
                      <TableCell className="py-3 text-center">
                        <CheckCheck className="h-5 w-5 mx-auto text-emerald-400" />
                      </TableCell>
                      <TableCell className="py-3 text-center">
                        <Trash2
                          className="h-4 w-4 mx-auto text-rose-400 hover:text-rose-300 cursor-pointer transition-colors"
                          onClick={() => deleteRow(i)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}

                  {/* Add Row Form Inputs */}
                  <TableRow className="bg-white/[0.02] border-t-2 border-primary/30">
                    <TableCell className="py-3">
                      <CirclePlus className="h-5 w-5 text-primary" />
                    </TableCell>

                    <TableCell className="py-3">
                      <div ref={batchInputRef} className="relative min-w-[130px]">
                        <Input
                          type="text"
                          autoComplete="off"
                          placeholder="Batch"
                          name="batch"
                          value={formData.batch}
                          onFocus={() => {
                            setBatchSugOpen(true);
                            setBatchHighlightIdx(0);
                          }}
                          onChange={(e) => {
                            inputHandler(e);
                            setBatchSugOpen(true);
                            setBatchHighlightIdx(0);
                          }}
                          onKeyDown={(e) => {
                            if (!batchSugOpen || combinedBatchSuggestions.length === 0) return;
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setBatchHighlightIdx((prev) => (prev + 1) % combinedBatchSuggestions.length);
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setBatchHighlightIdx(
                                (prev) =>
                                  (prev - 1 + combinedBatchSuggestions.length) %
                                  combinedBatchSuggestions.length
                              );
                            } else if (e.key === 'Enter') {
                              e.preventDefault();
                              const pick =
                                combinedBatchSuggestions[batchHighlightIdx] ||
                                combinedBatchSuggestions[0];
                              if (pick) handleSelectBatchSuggestion(pick);
                            } else if (e.key === 'Escape') {
                              setBatchSugOpen(false);
                            }
                          }}
                          className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono uppercase focus:border-primary"
                        />
                      </div>
                    </TableCell>

                    <TableCell className="py-3">
                      <SearchSelect
                        value={buyer}
                        options={buyerOptions}
                        onChange={handleBuyerSelect}
                        placeholder="Search buyer..."
                        className="min-w-[140px]"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <SearchSelect
                        value={formData.productName}
                        options={productOptions}
                        onChange={handleProductSelect}
                        placeholder="Search product..."
                        className="min-w-[165px]"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <select
                        name="container"
                        className="w-full min-w-[110px] px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs focus:outline-none focus:border-primary"
                        value={formData.container}
                        onChange={inputHandler}
                      >
                        <option value="">Select</option>
                        {hasAutoFilledUnlistedContainer && (
                          <option value={formData.container}>{formData.container}</option>
                        )}
                        {filteredContainers.map((cont, index) => (
                          <option value={`${cont.name}`} key={cont._id || index}>
                            {cont.name}
                          </option>
                        ))}
                      </select>
                    </TableCell>

                    <TableCell className="py-3">
                      <Input
                        type="number"
                        placeholder="Size"
                        name="packSize"
                        value={formData.packSize}
                        onChange={inputHandler}
                        className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono focus:border-primary"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <Input
                        type="number"
                        placeholder="Packed"
                        name="pouchPacked"
                        value={formData.pouchPacked}
                        onChange={inputHandler}
                        className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono focus:border-primary"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <Input
                        type="number"
                        placeholder="Leakage"
                        name="leaked"
                        value={formData.leaked}
                        onChange={inputHandler}
                        className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono focus:border-primary"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <Input
                        type="number"
                        placeholder="X-Ray"
                        name="foreignMatter"
                        value={formData.foreignMatter}
                        onChange={inputHandler}
                        className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono focus:border-primary"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <Input
                        type="number"
                        placeholder="Box"
                        name="box"
                        value={formData.box}
                        onChange={inputHandler}
                        className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono focus:border-primary"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <Input
                        type="number"
                        placeholder="Workers"
                        name="workersQuantity"
                        value={formData.workersQuantity}
                        onChange={inputHandler}
                        className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono focus:border-primary"
                      />
                    </TableCell>

                    <TableCell className="py-3 text-center">
                      <button
                        type="button"
                        onClick={rowDataHandler}
                        className="px-3 py-1.5 bg-primary hover:bg-amber-400 text-black font-bold text-xs rounded-lg transition-all cursor-pointer shadow-sm"
                        title="Append batch row"
                      >
                        + Add
                      </button>
                    </TableCell>

                    <TableCell className="py-3 text-center">
                      {initalData[0]?.length > 0 ? (
                        copiedPrevSnapshot ? (
                          <button
                            type="button"
                            onClick={handleRevertCopyPrev}
                            title="Revert copied row values"
                            className="inline-flex items-center justify-center p-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 transition-all cursor-pointer"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleCopyPreviousRow}
                            title="Copy Buyer, Product, Container & Pack Size from previous row"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-primary/20 hover:text-primary text-zinc-300 border border-white/10 text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Copy Prev
                          </button>
                        )
                      ) : (
                        <span className="text-xs text-zinc-600 font-mono">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </div>

      {/* Portaled Batch Suggestions Dropdown (Filled Batches — Last 5 Days Incl. Today) */}
      {batchSugOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={batchMenuRef}
            style={{
              ...(batchMenuPos.top !== undefined ? { top: `${batchMenuPos.top}px` } : {}),
              ...(batchMenuPos.bottom !== undefined ? { bottom: `${batchMenuPos.bottom}px` } : {}),
              left: `${batchMenuPos.left}px`,
              width: `${batchMenuPos.width}px`,
              maxHeight: `${batchMenuPos.maxHeight}px`
            }}
            className="fixed z-[9990] overflow-y-auto bg-[#121216] border border-white/15 rounded-xl shadow-2xl divide-y divide-white/5 text-white"
          >
            {combinedBatchSuggestions.length > 0 ? (
              combinedBatchSuggestions.map((sug, idx) => (
                <button
                  key={`${sug.code}_${sug.productName}_${idx}`}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectBatchSuggestion(sug);
                  }}
                  onMouseEnter={() => setBatchHighlightIdx(idx)}
                  className={`w-full text-left px-3 py-2 transition-colors ${
                    idx === batchHighlightIdx
                      ? 'bg-primary/20 text-primary'
                      : 'text-zinc-200 hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-mono">
                    <span className="font-bold">{sug.code}</span>
                    <span className="text-[10px] text-emerald-400 shrink-0">
                      {formatShortDate(sug.date)}
                      {sug.packSize ? ` • ${sug.packSize}kg` : ''}
                    </span>
                  </div>
                  <div className="text-[10px] text-zinc-400 truncate mt-0.5">
                    {[sug.buyerName, sug.productName, sug.container].filter(Boolean).join(' • ')}
                  </div>
                </button>
              ))
            ) : (
              <div className="px-3 py-2.5 text-xs text-zinc-500">No filled batches found</div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
};

export default AllDataDispatch;
