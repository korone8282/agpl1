import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { toast } from 'react-toastify';
import { DATA_URL, CATEGORIES_URL, PRODUCT_URL, EXPORT_URL } from '../../redux/Utils/constants';
import { setData, deleteData, emptyData } from '../../redux/Slices/localSlice';
import { useDispatch, useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { Sun, Moon, CheckCheck, Trash2, CirclePlus } from 'lucide-react';
import { Button } from '../../components/Buttons';
import { Input } from '../../components/Input';
import { setDate, setMonth } from '../../redux/Slices/dateSlice';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/Table';
import Loader from '../../components/Loader';

const BATCH_MONTH_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];
const BATCH_SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LOT_LETTERS = ['A', 'B', 'C', 'D', 'E'];

const getFormattedDateValue = (dateState) => {
  const raw = dateState?.date;
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  const now = new Date();
  const year = Number(dateState?.year) || now.getFullYear();
  const hasValidDay = Number(raw) > 0 && Number(raw) <= 31;
  const m = hasValidDay && Number(dateState?.month) >= 1 && Number(dateState?.month) <= 12
    ? Number(dateState.month)
    : now.getMonth() + 1;
  const d = hasValidDay ? Number(raw) : now.getDate();
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const buildAgBatchInfo = (isoDateStr, dayOffset = 0) => {
  let d = new Date();
  if (isoDateStr && /^\d{4}-\d{2}-\d{2}$/.test(isoDateStr)) {
    const [y, m, day] = isoDateStr.split('-').map(Number);
    d = new Date(y, m - 1, day);
  }
  d.setDate(d.getDate() + dayOffset);
  const yy = String(d.getFullYear()).slice(-2);
  const mLetter = BATCH_MONTH_LETTERS[d.getMonth()] || 'A';
  const dd = String(d.getDate()).padStart(2, '0');
  const label = `${dd} ${BATCH_SHORT_MONTHS[d.getMonth()] || ''}`.trim();
  return { prefix: `AG${yy}${mLetter}${dd}`, label };
};

const normStr = (v) => String(v || '').trim().toLowerCase();

const AllDataFilling = () => {
  const section = useLocation();

  const [products, setproducts] = useState([]);
  const [buyer, setbuyer] = useState('');
  const [arr, setArr] = useState([]);
  const [loading, setLoading] = useState(1);

  const [isDayShift, setIsDayShift] = useState(true);
  const dayArray = ['Day', 'Night'];

  const date = useSelector((state) => state.data);
  const effectiveDate = getFormattedDateValue(date);

  const currentSection = section.pathname.split('/')[2].split('-')[2];

  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [categories, setcategories] = useState([]);

  // Batch suggestions dropdown state
  const [batchSugOpen, setBatchSugOpen] = useState(false);
  const [batchHighlightIdx, setBatchHighlightIdx] = useState(0);
  const [batchMenuPos, setBatchMenuPos] = useState({ top: 0, left: 0, width: 220 });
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

  const val = 2;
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

  // Build dynamic AGPL batch code suggestions for the selected date & previous day
  const batchSuggestions = useMemo(() => {
    const todayInfo = buildAgBatchInfo(effectiveDate, 0);
    const yesterdayInfo = buildAgBatchInfo(effectiveDate, -1);
    const usedInSheet = new Set(
      (initalData[2] || [])
        .map((r) => String(r?.batch || '').trim().toUpperCase())
        .filter(Boolean)
    );

    const buildForDay = (info) => {
      const items = LOT_LETTERS.map((lt) => {
        const code = `${info.prefix}(${lt})`;
        return { code, tag: info.label, used: usedInSheet.has(code) };
      });
      // Prioritize unused letters first when browsing
      const unusedFirst = [...items].sort((a, b) => Number(a.used) - Number(b.used));
      return {
        defaultList: [...unusedFirst, { code: info.prefix, tag: info.label, used: false }],
        fullList: [...items, { code: info.prefix, tag: info.label, used: false }]
      };
    };

    const todaySet = buildForDay(todayInfo);
    const yesterdaySet = buildForDay(yesterdayInfo);

    const q = String(formData.batch || '').trim().toLowerCase();
    if (!q) {
      return [...todaySet.defaultList, ...yesterdaySet.defaultList];
    }

    return [...todaySet.fullList, ...yesterdaySet.fullList].filter((s) =>
      s.code.toLowerCase().includes(q)
    );
  }, [effectiveDate, initalData, formData.batch]);

  const updateBatchMenuPos = () => {
    if (!batchInputRef.current) return;
    const rect = batchInputRef.current.getBoundingClientRect();
    const menuWidth = Math.max(200, rect.width);
    const left = Math.min(rect.left, window.innerWidth - menuWidth - 12);
    const spaceBelow = window.innerHeight - rect.bottom;
    const top = spaceBelow < 220 ? Math.max(12, rect.top - 216) : rect.bottom + 4;
    setBatchMenuPos({ top, left: Math.max(12, left), width: menuWidth });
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
        `${DATA_URL}/Filling_${effectiveDate}/${dayArray[+!isDayShift]}`,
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

  const handleBuyerChange = (e) => {
    const valStr = e.target.value;
    const bName = valStr ? valStr.split('-').slice(1).join('-') : '';
    setbuyer(bName);
    setformData((prevData) => ({
      ...prevData,
      buyerName: valStr,
      productName: '',
      container: ''
    }));
  };

  const handleProductChange = (e) => {
    const prodName = e.target.value;
    const selBuyer = normStr(buyer);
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
        productName: prodName,
        container: nextContainer
      };
    });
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
    setBatchSugOpen(false);
    setformData((prevData) => ({
      ...prevData,
      container: '',
      buyer: '',
      buyerName: '',
      batch: '',
      productName: '',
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
              <span className="text-zinc-500 text-xs font-mono">• Filling &amp; Retort Operations</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Filling Shift Entry Log
            </h1>
            <p className="text-zinc-400 text-xs sm:text-sm mt-1">
              Record containers, pouch production counts, empty/filled pouch losses, and operator counts.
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
                  dispatch(setDate(v));
                  if (v && v.includes('-')) {
                    dispatch(setMonth(Number(v.split('-')[1])));
                  }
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
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Buyer Name</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Product Name</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Container</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Batch No.</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Pouch Size (kg)</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Pouch Produced</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Empty Loss</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Filled Loss (Kg)</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Workers</TableHead>
                    <TableHead className="bg-[#141414] text-center text-xs font-mono py-3.5">Status</TableHead>
                    <TableHead className="bg-[#141414] text-center text-xs font-mono py-3.5">Remove</TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {initalData[2]?.map((row, i) => (
                    <TableRow key={i} className="hover:bg-white/[0.03] border-b border-white/5 transition-colors">
                      <TableCell className="font-mono text-xs text-zinc-500 py-3">{i + 1}</TableCell>
                      <TableCell className="text-zinc-300 text-xs py-3">{row.buyerName}</TableCell>
                      <TableCell className="text-white font-semibold text-xs py-3">{row.productName}</TableCell>
                      <TableCell className="text-zinc-300 text-xs py-3">{row.container}</TableCell>
                      <TableCell className="font-mono text-xs text-zinc-200 py-3">{row.batch}</TableCell>
                      <TableCell className="font-mono text-xs text-zinc-300 py-3">{row.packSize}</TableCell>
                      <TableCell className="font-mono text-xs text-emerald-400 font-bold py-3">{row.pouchQuantity}</TableCell>
                      <TableCell className="font-mono text-xs text-amber-400 py-3">{row.empty}</TableCell>
                      <TableCell className="font-mono text-xs text-rose-400 py-3">{row.filled}</TableCell>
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
                      <select
                        name="buyerName"
                        className="w-full min-w-[130px] px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs focus:outline-none focus:border-primary"
                        value={formData.buyerName}
                        onChange={handleBuyerChange}
                      >
                        <option value="">Select Buyer</option>
                        {categories.map((cat, index) => (
                          <option value={`${cat._id}-${cat.name}`} key={index}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </TableCell>

                    <TableCell className="py-3">
                      <select
                        name="productName"
                        className="w-full min-w-[150px] px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs focus:outline-none focus:border-primary"
                        value={formData.productName}
                        onChange={handleProductChange}
                      >
                        <option value="">Select Product</option>
                        {products
                          ?.filter((product) => product.buyer === buyer)
                          .map((prod, index) => (
                            <option value={prod.name} key={index}>
                              {prod.name}
                            </option>
                          ))}
                      </select>
                    </TableCell>

                    <TableCell className="py-3">
                      <select
                        name="container"
                        className="w-full min-w-[110px] px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs focus:outline-none focus:border-primary"
                        value={formData.container}
                        onChange={inputHandler}
                      >
                        <option value="">Select</option>
                        {filteredContainers.map((cont, index) => (
                          <option value={`${cont.name}`} key={cont._id || index}>
                            {cont.name}
                          </option>
                        ))}
                      </select>
                    </TableCell>

                    <TableCell className="py-3">
                      <div ref={batchInputRef} className="relative min-w-[125px]">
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
                            if (!batchSugOpen || batchSuggestions.length === 0) return;
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setBatchHighlightIdx((prev) => (prev + 1) % batchSuggestions.length);
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setBatchHighlightIdx(
                                (prev) => (prev - 1 + batchSuggestions.length) % batchSuggestions.length
                              );
                            } else if (e.key === 'Enter') {
                              e.preventDefault();
                              const pick = batchSuggestions[batchHighlightIdx] || batchSuggestions[0];
                              if (pick) {
                                setformData((prev) => ({ ...prev, batch: pick.code }));
                                setBatchSugOpen(false);
                              }
                            } else if (e.key === 'Escape') {
                              setBatchSugOpen(false);
                            }
                          }}
                          className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono uppercase focus:border-primary"
                        />
                      </div>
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
                        placeholder="Qty"
                        name="pouchQuantity"
                        value={formData.pouchQuantity}
                        onChange={inputHandler}
                        className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono focus:border-primary"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <Input
                        type="number"
                        placeholder="Empty"
                        name="empty"
                        value={formData.empty}
                        onChange={inputHandler}
                        className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono focus:border-primary"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <Input
                        type="number"
                        placeholder="Filled"
                        name="filled"
                        value={formData.filled}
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

                    <TableCell className="py-3 text-center text-xs text-zinc-600 font-mono">—</TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </div>
        )}
      </div>

      {/* Portaled Batch Suggestions Dropdown */}
      {batchSugOpen &&
        batchSuggestions.length > 0 &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={batchMenuRef}
            style={{
              top: `${batchMenuPos.top}px`,
              left: `${batchMenuPos.left}px`,
              width: `${batchMenuPos.width}px`
            }}
            className="fixed z-[9990] max-h-52 overflow-y-auto bg-[#121216] border border-white/15 rounded-xl shadow-2xl divide-y divide-white/5 text-white"
          >
            {batchSuggestions.map((sug, idx) => (
              <button
                key={sug.code}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setformData((prev) => ({ ...prev, batch: sug.code }));
                  setBatchSugOpen(false);
                }}
                onMouseEnter={() => setBatchHighlightIdx(idx)}
                className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono transition-colors ${
                  idx === batchHighlightIdx
                    ? 'bg-primary/20 text-primary'
                    : 'text-zinc-200 hover:bg-white/5'
                }`}
              >
                <span className="font-bold">{sug.code}</span>
                <span className="text-[10px] text-zinc-400">{sug.tag}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
};

export default AllDataFilling;
