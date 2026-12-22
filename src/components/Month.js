import { useState, useEffect, useMemo } from "react";
import { motion } from "framer-motion";
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { setDate, setMonth, setDays } from '../redux/Slices/dateSlice';
import { Calendar, ChevronLeft, ChevronRight, Check } from "lucide-react";
import { apiConnector } from '../redux/Utils/apiConnector';
import { DATA_URL } from '../redux/Utils/constants';

const days = Array.from({ length: 31 }, (_, i) => i + 1);

const months = [
  { month: "January", days: 31 },
  { month: "February", days: 28 },
  { month: "March", days: 31 },
  { month: "April", days: 30 },
  { month: "May", days: 31 },
  { month: "June", days: 30 },
  { month: "July", days: 31 },
  { month: "August", days: 31 },
  { month: "September", days: 30 },
  { month: "October", days: 31 },
  { month: "November", days: 30 },
  { month: "December", days: 31 },
];

const Month = () => {
  const data = useSelector((state) => state.data);
  const val = data.section;
  const activeYear = Number(data?.year) || 2026;
  const febDays = new Date(activeYear, 2, 0).getDate();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const dynamicMonths = months.map((m) =>
    m.month === "February" ? { ...m, days: febDays } : m
  );

  const [selectedMonthIdx, setSelectedMonthIdx] = useState(new Date().getMonth());
  const selectedMonth = dynamicMonths[selectedMonthIdx] || dynamicMonths[0];
  const [verificationDays, setVerificationDays] = useState([]);

  useEffect(() => {
    dispatch(setMonth(new Date().getMonth() + 1));
  }, [dispatch]);

  useEffect(() => {
    let cancelled = false;
    async function loadVerification() {
      try {
        const res = await apiConnector(
          `${DATA_URL}/verification/${activeYear}/${selectedMonthIdx + 1}?_t=${Date.now()}`,
          'GET'
        );
        if (!cancelled && res.data?.success) {
          setVerificationDays(Array.isArray(res.data.data) ? res.data.data : []);
        }
      } catch (err) {
        if (!cancelled) setVerificationDays([]);
      }
    }
    loadVerification();
    return () => {
      cancelled = true;
    };
  }, [activeYear, selectedMonthIdx]);

  const verifiedDaySet = useMemo(() => {
    const set = new Set();
    if (val !== 'Filling' && val !== 'Kitchen') return set;
    verificationDays.forEach((d) => {
      if (d?.bothVerified?.[val]) {
        set.add(Number(d.day));
      }
    });
    return set;
  }, [verificationDays, val]);

  return (
    <div className="w-full min-h-screen bg-black text-white py-6 px-4 sm:px-6 lg:px-8">
      <div className="w-full space-y-6 text-start">
        {/* Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full text-[13px] font-semibold tracking-wider uppercase bg-primary/10 text-primary border border-primary/20">
                Department Archive
              </span>
              <span className="text-zinc-500 text-xs font-mono">• {val || "Section"} Date Selector</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-3">
              <Calendar className="w-7 h-7 text-primary" />
              Daily Log Explorer: <span className="text-primary">{selectedMonth.month} {activeYear}</span>
            </h1>
            <p className="text-zinc-400 text-xs sm:text-sm mt-1">
              Select a date to open the shift ledger for {val || "the department"}.
            </p>
          </div>

          {/* Month Selector Carousel */}
          <div className="flex items-center gap-2 bg-black p-1.5 rounded-xl border border-white/10">
            <button
              type="button"
              onClick={() => {
                const startIndex = Math.max(0, Math.min(dynamicMonths.length - 3, selectedMonthIdx - 1));
                setSelectedMonthIdx(startIndex);
              }}
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {dynamicMonths.map((month, index) => {
              const startIndex = Math.max(0, Math.min(dynamicMonths.length - 3, selectedMonthIdx - 1));
              const visibleMonths = dynamicMonths.slice(startIndex, startIndex + 3);

              if (!visibleMonths.includes(month)) return null;

              return (
                <button
                  type="button"
                  key={month.month}
                  onClick={() => {
                    setSelectedMonthIdx(index);
                    dispatch(setMonth(index + 1));
                    dispatch(setDays(val?.days || month.days));
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    selectedMonth.month === month.month
                      ? "bg-primary text-black font-bold shadow-md shadow-primary/20"
                      : "text-zinc-400 hover:text-white hover:bg-white/5"
                  }`}
                >
                  {month.month.slice(0, 3)}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                const startIndex = Math.max(0, Math.min(dynamicMonths.length - 3, selectedMonthIdx - 1));
                setSelectedMonthIdx(startIndex + 2);
              }}
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Calendar Grid */}
        <div className="rounded-2xl border border-white/10 bg-black p-6 backdrop-blur-xl shadow-2xl">
          <div className="grid grid-cols-4 sm:grid-cols-7 md:grid-cols-10 lg:grid-cols-11 gap-3 sm:gap-4">
            {days.slice(0, selectedMonth.days).map((day, i) => {
              const isBothVerified = verifiedDaySet.has(day);
              return (
                <motion.button
                  key={day}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => {
                    dispatch(setDate(i + 1));
                    navigate(`/admin/${val}/${data.month}`);
                  }}
                  className="relative aspect-square rounded-xl flex flex-col items-center justify-center border border-white/10 bg-white/[0.02] hover:bg-primary hover:text-black hover:border-primary text-white text-base font-bold transition-all duration-200 cursor-pointer shadow-sm group"
                >
                  {isBothVerified && (
                    <span
                      title="Both shifts verified"
                      className="absolute top-1.5 right-1.5 w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-emerald-500 text-black flex items-center justify-center shadow-md shadow-emerald-500/30"
                    >
                      <Check className="w-2.5 h-2.5 sm:w-3 sm:h-3 stroke-[3.5]" />
                    </span>
                  )}
                  <span className="text-xs font-mono opacity-40 group-hover:opacity-100">Day</span>
                  <span>{day}</span>
                </motion.button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Month;