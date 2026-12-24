import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useSelector, useDispatch } from 'react-redux';
import ProfileMenu from './ProfileMenu';
import { Settings, Home, SquareSigma, Bot, CalendarCog, Lock, X, ShieldCheck, ListChecks } from "lucide-react";
import { format } from "date-fns";
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Calculator } from './Calculator';
import { AiAssistant } from './AiAssistant';
import DailyMeetingDock from './DailyMeetingDock';
import { BASE_URL, DATA_URL } from '../redux/Utils/constants';
import { apiConnector } from '../redux/Utils/apiConnector';
import { setYear } from '../redux/Slices/dateSlice';
import { toast } from 'react-toastify';
import { canSwitchYear, getRoleMeta, getUserRole } from '../utils/roles';

const Header = () => {

  const [showCalculator, setShowCalculator] = useState(0);
  const [showAiAssistant, setShowAiAssistant] = useState(false);
  const [meetingMode, setMeetingMode] = useState('closed'); // 'closed' | 'prompt' | 'minimized' | 'expanded'
  const [meetingStatus, setMeetingStatus] = useState({ status: 'in_progress', exists: false });
  const [showYearModal, setShowYearModal] = useState(false);
  const [yearInput, setYearInput] = useState(2026);
  const [yearPassword, setYearPassword] = useState('');
  const [savingYear, setSavingYear] = useState(false);
  const [profileOpen, setProfileOpen] = useState(0);
  const [backendActive, setBackendActive] = useState(null);
  const [isPinging, setIsPinging] = useState(false);
  const profileMenuRef = useRef(null);

  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();

  const isSignUpPage = location.pathname.toLowerCase() === '/signup';

  const {userinfo} = useSelector(state=>state.auth);
  const activeYear = useSelector(state => state.data?.year) || 2026;
  const isAdmin = canSwitchYear(userinfo);
  const userRoleMeta = getRoleMeta(userinfo);
  const canRunDailyMeeting = ['Admin', 'Manager'].includes(getUserRole(userinfo));

  useEffect(() => {
    let cancelled = false;
    async function syncActiveYear() {
      try {
        const res = await apiConnector(`${DATA_URL}/app-year`, 'GET');
        const serverYear = Number(res?.data?.year);
        if (!cancelled && Number.isInteger(serverYear) && serverYear >= 2000 && serverYear <= 2100) {
          dispatch(setYear(serverYear));
        }
      } catch (err) {
        // Keep cached year if backend is waking up
      }
    }
    syncActiveYear();
    return () => {
      cancelled = true;
    };
  }, [dispatch, userinfo?.token]);

  const handleOpenYearModal = () => {
    if (!isAdmin) return;
    setYearInput(activeYear);
    setYearPassword('');
    setShowYearModal(true);
    setShowAiAssistant(false);
    setShowCalculator(0);
    setProfileOpen(0);
  };

  const handleSaveYear = async (e) => {
    e.preventDefault();
    if (!isAdmin) {
      toast.error('Admin access required');
      return;
    }
    const parsedYear = Number(yearInput);
    if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
      toast.error('Please enter a valid 4-digit year (2000 - 2100)');
      return;
    }
    if (String(yearPassword).trim() !== '6767') {
      toast.error('Incorrect admin password');
      return;
    }
    try {
      setSavingYear(true);
      const res = await apiConnector(
        `${DATA_URL}/app-year`,
        'PUT',
        { year: parsedYear, password: String(yearPassword).trim() },
        { Authorization: `Bearer ${userinfo?.token}` }
      );
      if (res?.data?.success) {
        const confirmedYear = Number(res.data.year) || parsedYear;
        dispatch(setYear(confirmedYear));
        toast.success(`Global ERP year switched to ${confirmedYear}`);
        setShowYearModal(false);
        setYearPassword('');
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update year');
    } finally {
      setSavingYear(false);
    }
  };

  const checkBackendHealth = async () => {
    try {
      setIsPinging(true);
      const res = await apiConnector(`${BASE_URL}/api/health`, 'GET');
      if (res.status === 200 || res.data?.success) {
        setBackendActive(true);
      } else {
        setBackendActive(false);
      }
    } catch (err) {
      try {
        const rootRes = await apiConnector(`${BASE_URL}/`, 'GET');
        if (rootRes.status === 200 || rootRes.data?.success) {
          setBackendActive(true);
          return;
        }
      } catch (e) {
        // Fallback also failed
      }
      setBackendActive(false);
    } finally {
      setIsPinging(false);
    }
  };

  useEffect(() => {
    checkBackendHealth();
    const interval = setInterval(checkBackendHealth, 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target)) {
        setProfileOpen(0);
      }
    };

    if (profileOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("touchstart", handleClickOutside);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [profileOpen]);

  return (
        <>
        <header className="w-full px-3 sm:px-8 py-2.5 sm:py-3.5 bg-black/90 backdrop-blur-xl border-b border-white/10 sticky top-0 z-50">
          <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-4 items-center justify-between max-w-full">
            <div className="flex items-center space-x-3 sm:space-x-4 cursor-pointer group min-w-0 max-w-full" onClick={() => navigate("/")}>
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center font-black text-black text-base sm:text-lg shadow-lg shadow-amber-500/20 group-hover:scale-105 transition-transform shrink-0">
                AG
              </div>
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-white font-bold tracking-wide text-sm sm:text-lg truncate group-hover:text-primary transition-colors">
                    Aliments Global Private Limited
                  </h1>
                  <span className="hidden md:inline-flex px-2 py-0.5 rounded-full text-[12px] font-semibold uppercase tracking-wider bg-primary/10 text-primary border border-primary/20">
                    ERP
                  </span>
                </div>
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    checkBackendHealth();
                  }}
                  className="flex items-center gap-1.5 text-xs text-zinc-400 font-mono cursor-pointer hover:text-zinc-200 transition-colors group/status w-fit"
                  title={
                    backendActive === true
                      ? "Backend Online & Active (Click to ping)"
                      : backendActive === false
                      ? "Backend Idle / Sleeping (Click to ping/wake up)"
                      : "Checking backend status..."
                  }
                >
                  <span
                    className={`w-2 h-2 rounded-full transition-all ${
                      backendActive === true
                        ? "bg-emerald-500 shadow-sm shadow-emerald-500/50 animate-pulse"
                        : backendActive === false
                        ? "bg-rose-500 shadow-sm shadow-rose-500/50 animate-ping"
                        : "bg-amber-400 animate-pulse"
                    }`}
                  ></span>
                  <span>{format(new Date(), "MMMM d, yyyy")}</span>
                  {backendActive === false && (
                    <span className="text-[10px] text-rose-400 bg-rose-500/10 border border-rose-500/25 px-1.5 py-0.5 rounded font-sans font-semibold group-hover/status:bg-rose-500/20">
                      {isPinging ? "Waking..." : "Idle (Click to wake)"}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <nav>
              <div>
                {userinfo ? (
                  <div className="flex items-center space-x-3 sm:space-x-4">
                    <div
                      title={`${userRoleMeta.label}: ${userRoleMeta.description}`}
                      className="hidden sm:flex items-center gap-2 px-3.5 py-1.5 bg-white/5 border border-white/10 rounded-xl text-zinc-200 font-medium text-sm"
                    >
                      <div className="w-6 h-6 rounded-lg bg-primary/20 border border-primary/30 text-primary text-xs font-bold flex items-center justify-center uppercase">
                        {userinfo?.fname?.charAt(0) || "U"}
                      </div>
                      <span>{userinfo?.fname}</span>
                      <span className={`hidden lg:inline-flex px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold border ${userRoleMeta.badgeClass}`}>
                        {userRoleMeta.label}
                      </span>
                    </div>

                    {canRunDailyMeeting && (
                      <button
                        title="Daily Production Meeting"
                        className={`p-2.5 rounded-xl border transition-all relative group cursor-pointer ${
                          meetingMode === 'expanded' || meetingMode === 'prompt'
                            ? "bg-primary text-black border-primary shadow-lg shadow-primary/20"
                            : "bg-white/5 border-white/10 text-zinc-300 hover:text-white hover:bg-white/10 hover:border-primary/40"
                        }`}
                        onClick={() => {
                          setMeetingMode((curr) => (curr === 'expanded' ? 'closed' : 'expanded'));
                          setShowAiAssistant(false);
                          setShowCalculator(0);
                          setShowYearModal(false);
                          setProfileOpen(0);
                        }}
                      >
                        <ListChecks
                          className={`w-5 h-5 ${
                            meetingMode === 'expanded' || meetingMode === 'prompt'
                              ? "text-black"
                              : "text-emerald-400 group-hover:scale-110 transition-transform"
                          }`}
                        />
                        {meetingStatus.status === 'completed' ? (
                          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-black" />
                        ) : meetingStatus.exists ? (
                          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-black" />
                        ) : null}
                      </button>
                    )}

                    <button
                      title="AI Factory Copilot"
                      className={`p-2.5 rounded-xl border transition-all relative group ${
                        showAiAssistant
                          ? "bg-primary text-black border-primary shadow-lg shadow-primary/20"
                          : "bg-white/5 border-white/10 text-zinc-300 hover:text-white hover:bg-white/10 hover:border-primary/40"
                      }`}
                      onClick={() => {
                        setShowAiAssistant(!showAiAssistant);
                        setShowCalculator(0);
                        setShowYearModal(false);
                        setProfileOpen(0);
                      }}
                    >
                      <Bot className={`w-5 h-5 ${showAiAssistant ? "text-black" : "text-primary group-hover:scale-110 transition-transform"}`} />
                      <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-primary"></span>
                      </span>
                    </button>

                    {isAdmin && (
                      <button
                        title={`Set Active Year (Current: ${activeYear}) • Admin Only`}
                        className={`px-2.5 py-2 rounded-xl border transition-all flex items-center gap-1.5 group ${
                          showYearModal
                            ? "bg-primary text-black border-primary shadow-lg shadow-primary/20"
                            : "bg-white/5 border-white/10 text-zinc-300 hover:text-white hover:bg-white/10 hover:border-amber-400/50"
                        }`}
                        onClick={handleOpenYearModal}
                      >
                        <CalendarCog
                          className={`w-4 h-4 ${
                            showYearModal ? "text-black" : "text-amber-400 group-hover:scale-110 transition-transform"
                          }`}
                        />
                        <span
                          className={`text-xs font-mono font-bold ${
                            showYearModal ? "text-black" : "text-amber-300"
                          }`}
                        >
                          {activeYear}
                        </span>
                      </button>
                    )}

                    <button
                      title="Calculator"
                      className={`p-2.5 rounded-xl border transition-all ${
                        showCalculator
                          ? "bg-primary text-black border-primary shadow-lg shadow-primary/20"
                          : "bg-white/5 border-white/10 text-zinc-300 hover:text-white hover:bg-white/10 hover:border-white/20"
                      }`}
                      onClick={() => {
                        setShowCalculator(!showCalculator);
                        setShowAiAssistant(false);
                        setShowYearModal(false);
                        setProfileOpen(0);
                      }}
                    >
                      <SquareSigma className="w-5 h-5" />
                    </button>

                    <button
                      title="Home Dashboard"
                      className="p-2.5 rounded-xl bg-white/5 border border-white/10 text-zinc-300 hover:text-white hover:bg-white/10 hover:border-white/20 transition-all"
                      onClick={() => navigate("/")}
                    >
                      <Home className="w-5 h-5" />
                    </button>

                    <div ref={profileMenuRef} className="relative">
                      <button
                        title="User Settings"
                        className={`p-2.5 rounded-xl border transition-all ${
                          profileOpen
                            ? "bg-primary text-black border-primary shadow-lg shadow-primary/20"
                            : "bg-white/5 border-white/10 text-zinc-300 hover:text-white hover:bg-white/10 hover:border-white/20"
                        }`}
                        onClick={() => {
                          setProfileOpen(!profileOpen);
                        }}
                      >
                        <Settings className="w-5 h-5" />
                      </button>
                      {profileOpen ? <ProfileMenu onClose={() => setProfileOpen(0)} /> : null}
                    </div>
                  </div>
                ) : (
                  <div className="flex gap-3 items-center">
                    <Link
                      to="/Login"
                      className={`px-5 py-2 text-sm font-semibold rounded-xl transition-all ${
                        !isSignUpPage
                          ? "text-black bg-primary hover:bg-amber-400 shadow-lg shadow-primary/20"
                          : "text-primary border border-primary/50 hover:bg-primary hover:text-black shadow-sm"
                      }`}
                    >
                      Login
                    </Link>
                    <Link
                      to="/SignUp"
                      className={`px-5 py-2 text-sm font-semibold rounded-xl transition-all ${
                        isSignUpPage
                          ? "text-black bg-primary hover:bg-amber-400 shadow-lg shadow-primary/20"
                          : "text-primary border border-primary/50 hover:bg-primary hover:text-black shadow-sm"
                      }`}
                    >
                      Sign Up
                    </Link>
                  </div>
                )}
              </div>
            </nav>
          </div>

          {showCalculator ? <Calculator /> : null}
          <AiAssistant isOpen={showAiAssistant} onClose={() => setShowAiAssistant(false)} />
          <DailyMeetingDock
            mode={meetingMode}
            setMode={setMeetingMode}
            onStatusChange={(status, exists) => setMeetingStatus({ status, exists })}
          />
        </header>

        {/* Admin-Only Global Year Switcher Modal (Portaled to document.body for true viewport centering) */}
        {showYearModal && isAdmin && typeof document !== 'undefined' &&
          createPortal(
            <div
              className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
              onClick={() => setShowYearModal(false)}
            >
              <div
                className="bg-[#0e0e11] border border-white/15 rounded-2xl w-full max-w-sm p-6 shadow-2xl space-y-5 text-white"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between border-b border-white/10 pb-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <CalendarCog className="w-5 h-5 text-primary" />
                      <h3 className="text-base font-bold text-white">Set Global ERP Year</h3>
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-1 flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      Admin Access Only &bull; Active: <span className="text-primary font-mono font-bold">{activeYear}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowYearModal(false)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveYear} className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                      Quick Select Year
                    </label>
                    <div className="grid grid-cols-5 gap-1.5 mb-3">
                      {[2024, 2025, 2026, 2027, 2028].map((yr) => (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => setYearInput(yr)}
                          className={`py-1.5 rounded-lg text-xs font-mono font-bold border transition-all ${
                            Number(yearInput) === yr
                              ? "bg-primary text-black border-primary shadow-md shadow-primary/20"
                              : "bg-white/5 text-zinc-300 border-white/10 hover:bg-white/10 hover:text-white"
                          }`}
                        >
                          {yr}
                        </button>
                      ))}
                    </div>

                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                      Target Year
                    </label>
                    <input
                      type="number"
                      min="2000"
                      max="2100"
                      required
                      value={yearInput}
                      onChange={(e) => setYearInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black border border-white/15 text-white font-mono text-sm font-bold focus:outline-none focus:border-primary"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-amber-400" />
                      Admin Confirmation Password
                    </label>
                    <input
                      type="password"
                      required
                      autoFocus
                      placeholder="Enter confirmation password"
                      value={yearPassword}
                      onChange={(e) => setYearPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-black border border-white/15 text-white font-mono text-sm tracking-widest focus:outline-none focus:border-primary placeholder:tracking-normal placeholder:text-zinc-600"
                    />
                    <p className="text-[10px] text-zinc-500 mt-1.5">
                      Applies across Monthly Data, Daily Logs, Pouch Stock, Graphs, and AI Copilot.
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => setShowYearModal(false)}
                      className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 text-xs font-semibold transition-all"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingYear}
                      className="px-5 py-2 rounded-xl bg-primary hover:bg-amber-400 text-black text-xs font-bold shadow-lg shadow-primary/20 transition-all disabled:opacity-50"
                    >
                      {savingYear ? 'Updating...' : 'Confirm & Set Year'}
                    </button>
                  </div>
                </form>
              </div>
            </div>,
            document.body
          )}
        </>
      );
    };

export default Header
