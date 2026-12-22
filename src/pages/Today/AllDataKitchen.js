import React, { useState, useEffect, useMemo } from 'react';
import { apiConnector } from '../../redux/Utils/apiConnector';
import { toast } from 'react-toastify';
import { DATA_URL, CATEGORIES_URL, PRODUCT_URL } from '../../redux/Utils/constants';
import { setData, deleteData, emptyData } from '../../redux/Slices/localSlice';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useLocation } from 'react-router-dom';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/Table';
import Loader from '../../components/Loader';
import { Sun, Moon, CheckCheck, Trash2, CirclePlus, Copy, RotateCcw } from 'lucide-react';
import { Button } from '../../components/Buttons';
import { Input } from '../../components/Input';
import SearchSelect from '../../components/SearchSelect';

const normStr = (v) => String(v || '').trim().toLowerCase();

const getTodayIsoDate = (activeYear) => {
  const now = new Date();
  const year = Number(activeYear) || now.getFullYear();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

const AllDataKitchen = () => {

  const [products, setproducts] = useState([]);
  const [buyer, setbuyer] = useState("");
  const [loading, setLoading] = useState(1);

  const dayArray = ["Day","Night"];

  const section = useLocation();

  const [isDayShift, setIsDayShift] = useState(true);

  const date = useSelector(state=>state.data);
  const [effectiveDate, setEffectiveDate] = useState(() => getTodayIsoDate(date?.year));
  const [copiedPrevSnapshot, setCopiedPrevSnapshot] = useState(null);

  const currentSection = section.pathname.split("/")[2].split("-")[2];

  const val = 1;

  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [categories, setcategories] = useState([]); 

  useEffect(() => {

    async function getCategories(){
      try {
       const res = await apiConnector(`${CATEGORIES_URL}/categories`,"GET");
       setcategories(res.data.data);
       setLoading(0);
      } catch (error) {
        console.log(error);
      }
    }

    async function getProducts(){
      try {

    const res = await apiConnector(`${PRODUCT_URL}/products`,"GET");
    setproducts(res.data.data);

      } catch (error) {
        console.log(error);
      }
      }

    getCategories();
    getProducts();

  }, []);

  const initalData = useSelector(state=>state.local);

  const [formData, setformData] = useState({
    section:"",
    batch:"",
    buyer:"",
    buyerName:"",
    productName:"",
    batchQuantity:"",
    batchSize:"",
    yield:"",
    yieldLoss:"",
    workersQuantity:"",
    retortCycle:"",
    pouchPerCycle:"",
    empty:"",
    filled:"",
    pouchPacked:"",
    box:"",
    packSize:"",
    pouchQuantity:"",
    pouchLoss:"",
    leaked:"",
    foreignMatter:"",
  });

  const {userinfo} = useSelector(state=>state.auth);

  const submitHandler = async() =>{

    const toastId = toast.loading("Loading...",{
      position: 'top-center',
    });
    
   try {
    await apiConnector(`${DATA_URL}/Kitchen_${effectiveDate}/${dayArray[+!isDayShift]}`,"POST",initalData[val],{Authorization: `Bearer ${userinfo.token}`});

    dispatch(emptyData(val));

    toast.dismiss(toastId);
    toast("Successfully Submited");
    
    navigate("/");
   } catch (error) {
    toast.dismiss(toastId);
    toast(error.response.data.message)
   }
  }

  const inputHandler = async(e) =>{
    setformData((prevData) => ({
      ...prevData,
      [e.target.name]: e.target.value
    }));
  }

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
        productName: ''
      }));
      return;
    }
    setbuyer(opt.label);
    setformData((prev) => ({
      ...prev,
      buyerName: opt.value,
      productName: ''
    }));
  };

  const handleProductSelect = (opt) => {
    if (!opt) {
      setformData((prev) => ({ ...prev, productName: '' }));
      return;
    }
    let resolvedBuyerValue = formData.buyerName;
    if (!buyer && opt.raw?.buyer) {
      const matchedCat = categories.find((c) => normStr(c.name) === normStr(opt.raw.buyer));
      if (matchedCat) {
        setbuyer(matchedCat.name);
        resolvedBuyerValue = `${matchedCat._id}-${matchedCat.name}`;
      }
    }
    setformData((prev) => ({
      ...prev,
      buyerName: resolvedBuyerValue,
      productName: opt.label
    }));
  };

  const handleCopyPreviousRow = () => {
    const existingRows = initalData[1] || [];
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
      productName: formData.productName
    });
    setbuyer(resolvedBuyerLabel);
    setformData((prev) => ({
      ...prev,
      buyerName: resolvedBuyerValue,
      productName: prevRow.productName || ''
    }));
  };

  const handleRevertCopyPrev = () => {
    if (!copiedPrevSnapshot) return;
    setbuyer(copiedPrevSnapshot.buyer || '');
    setformData((prev) => ({
      ...prev,
      buyerName: copiedPrevSnapshot.buyerName || '',
      productName: copiedPrevSnapshot.productName || ''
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
    setformData((prevData) => ({
      ...prevData,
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

  function deleteRow(index){
    dispatch(deleteData({val,index}));  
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
              <span className="text-zinc-500 text-xs font-mono">• Kitchen Operations</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Kitchen Shift Entry Log
            </h1>
            <p className="text-zinc-400 text-xs sm:text-sm mt-1">
              Log daily batches, expected output yield, and operator headcounts.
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
                isDayShift ? "bg-amber-400/10 text-amber-400 border-amber-400/30" : "bg-indigo-400/10 text-indigo-400 border-indigo-400/30"
              }`}
              onClick={() => setIsDayShift(!isDayShift)}
              title={isDayShift ? "Day Shift Active" : "Night Shift Active"}
            >
              <div
                className={`transform transition-all duration-500 ${
                  isDayShift ? "rotate-0 scale-100" : "rotate-180 scale-0"
                } absolute inset-0 flex items-center justify-center`}
              >
                <Sun className="w-5 h-5 text-amber-400" />
              </div>
              <div
                className={`transform transition-all duration-500 ${
                  !isDayShift ? "rotate-0 scale-100" : "rotate-180 scale-0"
                } absolute inset-0 flex items-center justify-center`}
              >
                <Moon className="w-5 h-5 text-indigo-400" />
              </div>
            </Button>

            <button
              type="button"
              className="px-5 py-2.5 rounded-xl bg-primary hover:bg-amber-400 text-black font-bold text-xs shadow-lg shadow-primary/20 transition-all cursor-pointer"
              onClick={() => submitHandler()}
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
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Batches</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Yield (Kg)</TableHead>
                    <TableHead className="bg-[#141414] text-zinc-400 text-xs font-mono py-3.5">Workers</TableHead>
                    <TableHead className="bg-[#141414] text-center text-xs font-mono py-3.5">Status</TableHead>
                    <TableHead className="bg-[#141414] text-center text-xs font-mono py-3.5">Remove</TableHead>
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {initalData[1]?.map((row, i) => (
                    <TableRow key={row.sNo || i} className="hover:bg-white/[0.03] border-b border-white/5 transition-colors">
                      <TableCell className="font-mono text-xs text-zinc-500 py-3">{i + 1}</TableCell>
                      <TableCell className="text-zinc-300 text-xs py-3">{row.buyerName}</TableCell>
                      <TableCell className="text-white font-semibold text-xs py-3">{row.productName}</TableCell>
                      <TableCell className="font-mono text-xs text-zinc-200 py-3">{row.batchQuantity}</TableCell>
                      <TableCell className="font-mono text-xs text-zinc-300 py-3">{row.yield}</TableCell>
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
                      <Input
                        type="number"
                        placeholder="Batches"
                        name="batchQuantity"
                        value={formData.batchQuantity}
                        onChange={(e) => inputHandler(e)}
                        className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono focus:border-primary"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <Input
                        type="number"
                        placeholder="Yield"
                        value={formData.yield}
                        name="yield"
                        step="any"
                        onChange={(e) => inputHandler(e)}
                        className="w-full px-3 py-1.5 bg-black border border-white/10 rounded-lg text-white text-xs font-mono focus:border-primary"
                      />
                    </TableCell>

                    <TableCell className="py-3">
                      <Input
                        type="number"
                        placeholder="Workers"
                        name="workersQuantity"
                        value={formData.workersQuantity}
                        onChange={(e) => inputHandler(e)}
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
                      {initalData[1]?.length > 0 ? (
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
                            title="Copy Buyer & Product from previous row"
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
    </div>
  );
};

export default AllDataKitchen;