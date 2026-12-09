import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { startDerivLogin, clearAccessToken } from '../lib/auth';
import { useTicks } from '../lib/deriv';
import { useAuthWs } from '../lib/auth-ws-context';
import { useBotStatus } from '../lib/bot-status';
import { EntryScanner } from './EntryScanner';

/* ---------- Icons ---------- */
const IconDashboard = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M3 3h8v8H3V3zm10 0h8v5h-8V3zM3 13h8v8H3v-8zm10 3h8v5h-8v-5z" />
  </svg>
);
const IconBotBuilder = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M12 2l3 3h-2v3h2V6l3 3-3 3v-2h-2v3h2l-3 3-3-3h2v-3H9v2l-3-3 3-3v2h2V5H9l3-3z" />
  </svg>
);
const IconTradingBots = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M5 3h14v4H5V3zm0 7h14v4H5v-4zm0 7h14v4H5v-4z" />
  </svg>
);
const IconBulkTrader = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M4 18l5-6 4 4 7-9v4l-7 9-4-4-5 6z" />
  </svg>
);
const IconAnalysis = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M4 20V10h3v10H4zm6 0V4h3v16h-3zm6 0v-8h3v8h-3z" />
  </svg>
);
const IconCharts = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M3 17l6-6 4 4 8-9v5l-8 9-4-4-6 6z" />
  </svg>
);
const IconReports = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M6 2h9l5 5v15H6V2zm8 1v5h5" />
  </svg>
);
const IconCashier = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M3 6h18v3H3V6zm0 5h18v8H3v-8zm3 3v2h4v-2H6z" />
  </svg>
);
const IconManualTrader = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M4 6h16v3H4V6zm0 5h10v3H4v-3zm0 5h16v3H4v-3z" />
  </svg>
);
const IconCopyTrading = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M8 8h11v11H8V8zm-3 3V4h11v3H8v4H5z" />
  </svg>
);

const IconQuickStrategy = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" />
  </svg>
);

const IconTradingView = () => (
  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
    <path d="M3 3h2v16h16v2H3V3zm4 11l3.5-5 3 3L18 6l1.6 1.2-6 8-3-3-2.9 4.2L7 14z" />
  </svg>
);

const DemoBadge = ({ size = 28 }: { size?: number }) => (
  <span
    className="rounded-full bg-[#8fb0b8] flex items-center justify-center flex-shrink-0"
    style={{ width: size, height: size }}
  >
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="#ffffff"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ width: size * 0.6, height: size * 0.6 }}
    >
      <path d="M7 5 L7 19" />
      <path d="M7 5 L14 5 Q20 5 20 12 Q20 19 14 19 L7 19" />
      <path d="M11 8 L11 16" />
      <path d="M11 10 L15 10" />
      <path d="M11 14 L15 14" />
    </svg>
  </span>
);

/* ---------- Bee logo ---------- */
const BeeLogo = ({ className = 'w-9 h-9' }: { className?: string }) => (
  <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
    <defs>
      <clipPath id="sfx-bee-body">
        <ellipse cx="24" cy="29" rx="13" ry="10" />
      </clipPath>
    </defs>
    {/* wings */}
    <ellipse cx="19" cy="14" rx="9" ry="5.5" fill="#ffffff" fillOpacity="0.85" transform="rotate(-25 19 14)" />
    <ellipse cx="29" cy="13" rx="9" ry="5.5" fill="#bfe9ff" fillOpacity="0.9" transform="rotate(15 29 13)" />
    {/* stinger */}
    <path d="M12 26 L2 29 L12 32 Z" fill="#f59e0b" />
    {/* body */}
    <ellipse cx="24" cy="29" rx="13" ry="10" fill="#fbbf24" />
    <g clipPath="url(#sfx-bee-body)" fill="#0b1c3f">
      <rect x="17" y="17" width="4.5" height="24" />
      <rect x="26" y="17" width="4.5" height="24" />
    </g>
    {/* head */}
    <circle cx="38" cy="27" r="6" fill="#f59e0b" />
    <circle cx="40" cy="26" r="1.7" fill="#0b1c3f" />
    {/* antennae */}
    <path d="M37 21.5 Q38 16 43 15" fill="none" stroke="#fbbf24" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M40 22.5 Q43 18.5 46 19" fill="none" stroke="#fbbf24" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

const navItems = [
  { label: 'Dashboard', to: '/dashboard', Icon: IconDashboard },
  { label: 'Bot Builder', to: '/bot_builder', Icon: IconBotBuilder },
  { label: 'Trading Bots', to: '/trading_bots', Icon: IconTradingBots },
  { label: 'Bulk Trader', to: '/bulk_trader', Icon: IconBulkTrader },
  { label: 'Analysis Tool', to: '/analysis_tool', Icon: IconAnalysis },
  { label: 'Charts', to: '/charts', Icon: IconCharts },
  { label: 'Reports', to: '/reports', Icon: IconReports },
  { label: 'Cashier', to: '/cashier', Icon: IconCashier },
  { label: 'Manual Trader', to: '/manual_trader', Icon: IconManualTrader },
  { label: 'Copy Trading', to: '/copy_trading', Icon: IconCopyTrading },
  { label: 'TradingView', to: '/tradingview', Icon: IconTradingView },
  { label: 'Quick Strategy', to: '/quick_strategy', Icon: IconQuickStrategy },
];

function fmtMoney(n: number) {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export default function Layout() {
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountsExpanded, setAccountsExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState<'real' | 'demo' | null>(null);
  const location = useLocation();
  const navigate = useNavigate();

  const { price: livePrice, connected: liveConnected } = useTicks('1HZ100V');
  const { authorized, user, switchAccount, openTrades } = useAuthWs();

  // On the public landing page, hide the app tabs for visitors who are not logged in
  const hideNav = location.pathname === '/' && !authorized;

  /* ---- Session report for the collapsible strip above the Run bar ---- */
  const [resetCount, setResetCount] = useState(0);
  const baselineRef = useRef<Set<number> | null>(null);
  if (baselineRef.current === null) {
    baselineRef.current = new Set(openTrades.map((t) => t.contract_id));
  }
  const sessionTrades = useMemo(
    () => openTrades.filter((t) => !baselineRef.current!.has(t.contract_id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openTrades, resetCount]
  );
  const resetReport = () => {
    baselineRef.current = new Set(openTrades.map((t) => t.contract_id));
    setResetCount((c) => c + 1);
  };
  // Bot Builder has its own (bot-specific) strip, so don't show a second one there
  const showReportDock = !hideNav && location.pathname !== '/bot_builder' && location.pathname !== '/quick_strategy';
  const { status: botStatus } = useBotStatus();

  const tab: 'real' | 'demo' = activeTab ?? (user?.isVirtual ? 'demo' : 'real');
  const tabAccount = user?.accounts.find((a) => a.account_type === tab);
  const pillBalance =
    user && (tab === 'demo') === user.isVirtual
      ? user.balance
      : tabAccount?.balance ?? 0;
  const pillCurrency = tabAccount?.currency || user?.currency || 'USD';

  const handleLogout = () => {
    clearAccessToken();
    window.location.href = '/';
  };

  const handleTabClick = (t: 'real' | 'demo') => {
    setActiveTab(t);
    const acct = user?.accounts.find((a) => a.account_type === t);
    if (acct && acct.account_id !== user?.activeAccountId) {
      switchAccount(acct.account_id);
    }
  };

  const handleDockRun = () => {
    if (location.pathname === '/bot_builder' || location.pathname === '/quick_strategy') {
      window.dispatchEvent(new CustomEvent('sfx-toggle-run'));
    } else {
      navigate('/bot_builder');
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-navy text-white sticky top-0 z-40">
        {/* ============ TOP BAR (logo, account) ============ */}
        <div className="max-w-[1600px] mx-auto flex items-center justify-between px-3 sm:px-6 h-14 gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <NavLink to="/" className="flex items-center gap-2 text-lg sm:text-xl font-bold whitespace-nowrap shrink-0">
              <BeeLogo />
              <span>
                Stinger<span className="text-brand-teal">FX</span>
              </span>
            </NavLink>
            <div
              className="hidden lg:flex items-center gap-2 bg-white/10 backdrop-blur px-3 py-1.5 rounded-full text-xs"
              title="Volatility 100 (1s) Index — live"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  liveConnected ? 'bg-green-400 animate-pulse' : 'bg-red-400'
                }`}
              />
              <span className="text-white/70 font-medium">V100</span>
              <span className="text-white font-mono font-semibold tabular-nums">
                {livePrice !== null ? livePrice.toFixed(2) : '—'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {authorized && user ? (
              <div className="relative">
                <button
                  onClick={() => setAccountOpen((o) => !o)}
                  className="flex items-center gap-2 bg-white hover:bg-gray-50 px-2 py-1 rounded-full text-sm transition shadow-sm border border-gray-100"
                >
                  {tab === 'real' ? (
                    <span className="w-7 h-7 rounded-full overflow-hidden flex-shrink-0 border border-gray-200">
                      <img src="https://flagcdn.com/w80/us.png" alt="USD" className="w-full h-full object-cover" />
                    </span>
                  ) : (
                    <DemoBadge size={28} />
                  )}
                  <span className="font-mono font-bold text-brand-teal tabular-nums text-xs sm:text-sm">
                    {fmtMoney(pillBalance)} {pillCurrency}
                  </span>
                  <svg viewBox="0 0 24 24" className={`w-4 h-4 text-navy transition-transform ${accountOpen ? 'rotate-180' : ''}`} fill="currentColor">
                    <path d="M7 10l5 5 5-5z" />
                  </svg>
                </button>

                {accountOpen && (
                  <>
                    <div className="fixed inset-0 z-[45]" onClick={() => setAccountOpen(false)} />
                    <div className="absolute right-0 top-[calc(100%+8px)] bg-white text-navy rounded-xl shadow-2xl w-[300px] sm:w-[340px] z-[50] overflow-hidden">
                      <div className="flex border-b border-gray-200">
                        {(['real', 'demo'] as const).map((t) => (
                          <button
                            key={t}
                            onClick={() => handleTabClick(t)}
                            className={`flex-1 py-3 text-sm font-medium transition ${
                              tab === t
                                ? 'border-b-2 border-red-500 text-navy font-semibold'
                                : 'text-gray-500 hover:bg-gray-50'
                            }`}
                          >
                            {t === 'real' ? 'Real' : 'Demo'}
                          </button>
                        ))}
                      </div>

                      <div>
                        <button
                          onClick={() => setAccountsExpanded((x) => !x)}
                          className="w-full flex items-center justify-between px-4 py-3 text-sm text-gray-700 hover:bg-gray-50"
                        >
                          <span>Deriv account{tab === 'demo' ? '' : 's'}</span>
                          <svg viewBox="0 0 24 24" className={`w-4 h-4 transition-transform ${accountsExpanded ? 'rotate-180' : ''}`} fill="currentColor">
                            <path d="M7 10l5 5 5-5z" />
                          </svg>
                        </button>

                        {accountsExpanded && (
                          <div className="px-3 pb-3">
                            {tabAccount ? (
                              <div className={`w-full flex items-center justify-between px-3 py-3 rounded-lg ${tabAccount.account_id === user.activeAccountId ? 'bg-gray-100' : ''}`}>
                                <div className="flex items-center gap-2.5">
                                  {tabAccount.account_type === 'real' ? (
                                    <span className="w-8 h-8 rounded-full overflow-hidden flex-shrink-0 border border-gray-200">
                                      <img src="https://flagcdn.com/w80/us.png" alt="USD" className="w-full h-full object-cover" />
                                    </span>
                                  ) : (
                                    <DemoBadge size={32} />
                                  )}
                                  <div>
                                    <div className="text-sm font-semibold text-navy">
                                      {tabAccount.account_type === 'real' ? tabAccount.currency : 'Demo'}
                                    </div>
                                    <div className="text-[10px] text-gray-400 font-mono">
                                      {tabAccount.loginid || tabAccount.account_id}
                                    </div>
                                  </div>
                                </div>
                                <div className="text-sm font-mono font-semibold text-navy">
                                  {fmtMoney(tabAccount.account_id === user.activeAccountId ? user.balance : tabAccount.balance)} {tabAccount.currency}
                                </div>
                              </div>
                            ) : (
                              <div className="text-center text-xs text-gray-400 py-4">
                                No {tab} account on this profile.
                              </div>
                            )}

                            {tab === 'demo' && tabAccount && (
                              <button
                                onClick={() => alert('Reset from your Deriv dashboard.')}
                                className="w-full mt-2 border border-gray-300 hover:bg-gray-50 rounded-lg py-2 text-xs font-medium text-gray-600"
                              >
                                Reset balance
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <button
                        onClick={handleLogout}
                        className="w-full text-left px-4 py-3 text-sm text-gray-600 hover:bg-gray-50 border-t border-gray-100 font-medium flex items-center justify-between"
                      >
                        <span>Logout</span>
                        <span className="text-gray-400">→</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  onClick={startDerivLogin}
                  className="text-xs sm:text-sm px-3 sm:px-4 py-1.5 border border-white/40 rounded-full hover:bg-white/10 whitespace-nowrap"
                >
                  Log in
                </button>
                <button
                  onClick={startDerivLogin}
                  className="hidden sm:block text-xs sm:text-sm px-3 sm:px-4 py-1.5 bg-brand-pink text-navy rounded-full font-semibold hover:opacity-90 whitespace-nowrap"
                >
                  Sign up
                </button>
              </div>
            )}
          </div>
        </div>

        {/* ============ BOTTOM NAV BAR ============ */}
        {!hideNav && (
        <nav className="bg-[#1e3a8a] overflow-x-auto tab-scroll shadow-md">
          <div className="max-w-[1600px] mx-auto flex items-center gap-0 px-0">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/dashboard'}
                className={({ isActive }) =>
                  `px-5 py-3.5 whitespace-nowrap flex items-center gap-3 transition cursor-pointer font-bold text-[15px] text-white ${
                    isActive ? 'bg-[#14296b]' : 'hover:bg-white/10'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <span
                      className={`flex items-center justify-center w-8 h-8 rounded-lg text-[#ff6b35] [&>svg]:w-5 [&>svg]:h-5 ${
                        isActive ? 'bg-[#ff6b35]/20' : ''
                      }`}
                    >
                      <item.Icon />
                    </span>
                    {item.label}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>
        )}

        <style>{`
          .tab-scroll::-webkit-scrollbar { display: none; }
          .tab-scroll { -ms-overflow-style: none; scrollbar-width: none; scroll-padding-left: 0; }
        `}</style>
      </header>

      <div className={`flex-1 ${hideNav ? '' : showReportDock ? 'pb-36' : 'pb-20'} md:pb-0`}>
        <Outlet />
      </div>

      {/* ===== COLLAPSIBLE REPORT STRIP (mobile) — same as on the Bot Builder ===== */}
      {showReportDock && <ReportDock trades={sessionTrades} onReset={resetReport} />}

      {/* ===== BOTTOM DOCK (mobile) — same look as the Bot Builder run bar ===== */}
      {!hideNav && (
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 shadow-[0_-2px_8px_rgba(0,0,0,0.08)] md:hidden z-20">
          <div className="flex items-stretch px-3 py-2">
            <button
              onClick={handleDockRun}
              className={`${
                botStatus.running ? 'bg-red-500 hover:bg-red-600' : 'bg-[#4db3b0] hover:bg-[#3f9f9c]'
              } text-white font-bold text-lg px-5 py-2.5 rounded-l-md flex items-center gap-2.5 shrink-0 transition`}
            >
              {botStatus.running ? (
                <span className="w-4 h-4 bg-white rounded-sm" />
              ) : (
                <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
                  <path d="M6 4l14 8-14 8V4z" />
                </svg>
              )}
              {botStatus.running ? 'Stop' : 'Run'}
            </button>
            <div className="flex-1 min-w-0 border border-gray-200 border-l-0 rounded-r-md bg-white px-3 py-1.5 flex flex-col justify-center">
              <div className="text-[13px] font-bold text-gray-900 text-center truncate mb-2">
                {botStatus.statusText}
              </div>
              <div className="relative h-1 bg-gray-200 rounded-full">
                <div
                  className="absolute inset-y-0 left-0 bg-[#4db3b0] rounded-full transition-all"
                  style={{ width: `${botStatus.progress}%` }}
                />
                <span className="absolute top-0 left-0 w-1 h-1 bg-gray-700 rounded-full" />
                <span className="absolute top-0 left-1/2 w-1 h-1 bg-gray-700 rounded-full" />
                <span className="absolute top-0 right-0 w-1 h-1 bg-gray-700 rounded-full" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== GLOBAL AI BUTTON + ENTRY SCANNER (POLISH #2 APPLIED) ===== */}
      <GlobalAiButton />
    </div>
  );
}

/* ================================================================
   GLOBAL AI BUTTON + ENTRY SCANNER
   Draggable: hold and drag it anywhere. Tap/click opens the scanner.
   The position is remembered on this device.
   ================================================================ */
const AI_BTN_SIZE = 56;
const AI_POS_KEY = 'sfx_ai_btn_pos';

function clampAiPos(p: { x: number; y: number }) {
  const maxX = Math.max(8, window.innerWidth - AI_BTN_SIZE - 8);
  const maxY = Math.max(8, window.innerHeight - AI_BTN_SIZE - 8);
  return {
    x: Math.min(Math.max(8, p.x), maxX),
    y: Math.min(Math.max(8, p.y), maxY),
  };
}

function GlobalAiButton() {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const posRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const updatePos = (p: { x: number; y: number } | null) => {
    posRef.current = p;
    setPos(p);
  };

  /* Restore saved position */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(AI_POS_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (typeof saved?.x === 'number' && typeof saved?.y === 'number') {
          updatePos(clampAiPos(saved));
        }
      }
    } catch {
      /* ignore */
    }
  }, []);

  /* Keep the button on screen if the window is resized / rotated */
  useEffect(() => {
    const onResize = () => {
      if (posRef.current) updatePos(clampAiPos(posRef.current));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 6) return; // small movement = still a tap
    d.moved = true;
    setDragging(true);
    updatePos(clampAiPos({ x: d.originX + dx, y: d.originY + dy }));
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!d) return;
    if (d.moved) {
      try {
        if (posRef.current) localStorage.setItem(AI_POS_KEY, JSON.stringify(posRef.current));
      } catch {
        /* ignore */
      }
    } else {
      setOpen((o) => !o);
    }
  };

  const onPointerCancel = () => {
    dragRef.current = null;
    setDragging(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpen((o) => !o);
    }
  };

  const positionClass = pos ? '' : 'bottom-24 md:bottom-6 right-4';

  return (
    <>
      <button
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onKeyDown={onKeyDown}
        style={{
          touchAction: 'none',
          ...(pos ? { left: pos.x, top: pos.y } : {}),
        }}
        className={`fixed ${positionClass} w-14 h-14 rounded-full bg-gradient-to-br from-purple-500 via-blue-500 to-teal-400 text-white font-bold shadow-lg flex items-center justify-center z-[100] select-none ${
          dragging ? 'cursor-grabbing scale-110' : 'cursor-grab hover:scale-105'
        } transition-transform`}
        aria-label="Open Entry Scanner (drag to move)"
        title="Tap to open · drag to move"
      >
        AI
      </button>
      {open && <EntryScanner onClose={() => setOpen(false)} />}
    </>
  );
}

/* ================================================================
   REPORT DOCK — collapsible Summary / Transactions / Journal strip
   (phones only). Shows every trade made since you opened the site,
   from any page, and has a Reset button.
   ================================================================ */
type DockTrade = {
  contract_id: number;
  symbol: string;
  contract_type: string;
  buy_price: number;
  payout: number;
  profit: number;
  current_spot: number;
  entry_spot: number;
  is_sold: boolean;
  entry_time?: number;
  exit_time?: number;
  entry_display?: string;
  exit_display?: string;
};

function DockStat({ label, value, color = 'text-gray-600' }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div className="text-gray-900 font-bold text-[11px]">{label}</div>
      <div className={`font-medium mt-1 text-xs ${color}`}>{value}</div>
    </div>
  );
}

function ReportDock({ trades, onReset }: { trades: DockTrade[]; onReset: () => void }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'summary' | 'transactions' | 'journal'>('summary');

  const stats = useMemo(() => {
    let won = 0, lost = 0, stake = 0, payout = 0, pl = 0;
    trades.forEach((t) => {
      stake += t.buy_price;
      if (t.is_sold) {
        pl += t.profit;
        if (t.profit > 0) {
          won++;
          payout += t.buy_price + t.profit;
        } else {
          lost++;
        }
      }
    });
    return { runs: trades.length, won, lost, stake, payout, pl };
  }, [trades]);

  const journal = useMemo(
    () =>
      trades.map((t) => {
        const ts = t.is_sold ? t.exit_time ?? t.entry_time : t.entry_time;
        return {
          id: t.contract_id,
          time: ts ? new Date(ts * 1000).toLocaleTimeString() : '',
          text: t.is_sold
            ? `${t.profit > 0 ? '✓ Won' : '✗ Lost'} ${t.profit >= 0 ? '+' : ''}$${t.profit.toFixed(2)} — ${t.contract_type} (stake $${t.buy_price.toFixed(2)})`
            : `Placed ${t.contract_type} — $${t.buy_price.toFixed(2)}`,
          kind: t.is_sold ? (t.profit > 0 ? 'profit' : 'loss') : 'buy',
        };
      }),
    [trades]
  );

  const last = trades[0];

  const downloadCsv = () => {
    const rows = [
      ['contract_id', 'symbol', 'type', 'entry_spot', 'exit_spot', 'buy_price', 'profit'],
      ...trades.map((t) => [
        t.contract_id,
        t.symbol,
        t.contract_type,
        t.entry_display ?? (t.entry_spot || ''),
        t.is_sold ? t.exit_display ?? (t.current_spot || '') : '',
        t.buy_price.toFixed(2),
        t.is_sold ? t.profit.toFixed(2) : '',
      ]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'stingerfx-transactions.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      {open && (
        <div className="md:hidden fixed inset-0 bg-black/30 z-20" onClick={() => setOpen(false)} />
      )}

      <div
        className={`md:hidden fixed left-0 right-0 bottom-[64px] bg-white flex flex-col shadow-[0_-2px_6px_rgba(0,0,0,0.08)] ${
          open ? 'top-14 z-[45]' : 'h-[56px] z-30'
        }`}
      >
        {/* strip: runs · collapse arrow · Reset */}
        <div className="relative flex items-center justify-between px-3 py-2.5 border-b border-gray-100 bg-white flex-shrink-0">
          <div className="text-xs text-gray-500 font-medium min-w-[60px]">
            {stats.runs > 0 ? `${stats.runs} run${stats.runs === 1 ? '' : 's'}` : ''}
          </div>

          <button
            onClick={() => setOpen((o) => !o)}
            className="absolute left-1/2 -translate-x-1/2 w-10 h-10 flex items-center justify-center text-gray-700"
            title={open ? 'Collapse report' : 'Expand report'}
          >
            <svg
              viewBox="0 0 24 24"
              className={`w-6 h-6 transition-transform ${open ? 'rotate-180' : ''}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 15l-6-6-6 6" />
            </svg>
          </button>

          <button
            onClick={onReset}
            className="text-sm px-4 py-1.5 border border-gray-400 rounded-md font-bold text-gray-900 bg-white"
          >
            Reset
          </button>
        </div>

        {open && (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* tabs */}
            <div className="flex border-b border-gray-200 text-sm bg-white flex-shrink-0">
              {(['summary', 'transactions', 'journal'] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setTab(k)}
                  className={`flex-1 py-3 capitalize text-center ${
                    tab === k
                      ? 'border-b-2 border-blue-500 text-gray-900 font-bold'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto">
              {tab === 'summary' && (
                <div className="p-4">
                  {!last ? (
                    <div className="text-center text-sm text-gray-800 leading-snug py-6">
                      When you&rsquo;re ready to trade, place a trade. You&rsquo;ll be able to track
                      your performance here.
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between mb-2">
                        <div className="text-xs text-gray-500">{last.symbol}</div>
                        <div
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            last.is_sold
                              ? last.profit > 0
                                ? 'bg-green-50 text-green-700'
                                : 'bg-red-50 text-red-700'
                              : 'bg-teal-50 text-teal-700'
                          }`}
                        >
                          {last.is_sold ? (last.profit > 0 ? 'WON' : 'LOST') : 'LIVE'}
                        </div>
                      </div>
                      <div className="text-sm font-semibold text-navy mb-3">{last.contract_type}</div>
                      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden mb-4">
                        <div
                          className={`h-full transition-all ${
                            last.is_sold
                              ? last.profit > 0
                                ? 'bg-green-500'
                                : 'bg-red-500'
                              : 'bg-teal-500 animate-pulse'
                          }`}
                          style={{ width: last.is_sold ? '100%' : '45%' }}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <div className="text-gray-500">Stake</div>
                          <div className="font-mono font-semibold text-navy mt-0.5">
                            {last.buy_price.toFixed(2)} USD
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-gray-500">{last.is_sold ? 'Profit' : 'Payout'}</div>
                          <div
                            className={`font-mono font-semibold mt-0.5 ${
                              last.is_sold ? (last.profit >= 0 ? 'text-green-600' : 'text-red-600') : 'text-navy'
                            }`}
                          >
                            {last.is_sold
                              ? `${last.profit >= 0 ? '+' : ''}${last.profit.toFixed(2)}`
                              : last.payout.toFixed(2)}{' '}
                            USD
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {tab === 'transactions' && (
                <div>
                  <div className="flex gap-2 px-4 py-3 border-b border-gray-100">
                    <button
                      onClick={downloadCsv}
                      disabled={!trades.length}
                      className="text-xs px-4 py-2 border border-gray-300 rounded font-medium text-gray-700 disabled:opacity-40"
                    >
                      Download
                    </button>
                  </div>
                  <div className="grid grid-cols-[70px_1fr_1fr] gap-2 px-4 py-3 text-[11px] text-gray-700 font-semibold border-b border-gray-100">
                    <div>Type</div>
                    <div>Entry/Exit spot</div>
                    <div className="text-right">Buy price and P/L</div>
                  </div>
                  {trades.length === 0 ? (
                    <div className="text-center text-gray-400 text-xs py-10">No transactions yet</div>
                  ) : (
                    trades.map((t) => {
                      const won = t.is_sold && t.profit > 0;
                      const lost = t.is_sold && t.profit <= 0;
                      return (
                        <div key={t.contract_id} className="border-b border-gray-100 py-2.5">
                          <div className="grid grid-cols-[70px_1fr_1fr] gap-2 px-4 items-center">
                            <div className="text-[10px] font-medium text-gray-700 break-all">{t.contract_type}</div>
                            <div className="flex items-center gap-1.5 text-[11px]">
                              <span className="text-red-500 text-base leading-none">◉</span>
                              <span className="font-mono text-gray-700">
                                {t.entry_display ?? (t.entry_spot || '—')}
                              </span>
                            </div>
                            <div className="text-right text-[11px] font-mono text-gray-700">
                              {t.buy_price.toFixed(2)} USD
                            </div>
                          </div>
                          <div className="grid grid-cols-[70px_1fr_1fr] gap-2 px-4 items-center mt-1">
                            <div />
                            <div className="flex items-center gap-1.5 text-[11px]">
                              <span className="text-gray-400 text-base leading-none">◯</span>
                              <span className="font-mono text-gray-700">
                                {t.is_sold ? t.exit_display ?? (t.current_spot || '—') : '…'}
                              </span>
                            </div>
                            <div
                              className={`text-right text-[11px] font-mono font-semibold ${
                                won ? 'text-green-600' : lost ? 'text-red-600' : 'text-gray-400'
                              }`}
                            >
                              {t.is_sold ? `${t.profit >= 0 ? '+' : ''}${t.profit.toFixed(2)} USD` : 'open'}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {tab === 'journal' && (
                <div className="p-3 text-xs">
                  {journal.length === 0 ? (
                    <div className="text-center text-gray-400 py-8">Journal empty</div>
                  ) : (
                    journal.map((j) => (
                      <div key={j.id} className="border-b border-gray-50 py-2 last:border-0">
                        <div className="text-[9px] text-gray-400 font-mono">{j.time}</div>
                        <div
                          className={`mt-0.5 ${
                            j.kind === 'profit'
                              ? 'text-green-600'
                              : j.kind === 'loss'
                              ? 'text-red-600'
                              : 'text-navy'
                          }`}
                        >
                          {j.text}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* totals */}
            <div className="border-t border-gray-200 bg-gray-100 px-4 pt-3 pb-3 flex-shrink-0">
              <div className="grid grid-cols-3 gap-3 text-center mb-3">
                <DockStat label="Total stake" value={`${stats.stake.toFixed(2)} USD`} />
                <DockStat label="Total payout" value={`${stats.payout.toFixed(2)} USD`} />
                <DockStat label="No. of runs" value={String(stats.runs)} />
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                <DockStat label="Contracts lost" value={String(stats.lost)} />
                <DockStat label="Contracts won" value={String(stats.won)} />
                <DockStat
                  label="Total profit/loss"
                  value={`${stats.pl.toFixed(2)} USD`}
                  color={stats.pl > 0 ? 'text-green-600' : stats.pl < 0 ? 'text-red-600' : 'text-gray-600'}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}