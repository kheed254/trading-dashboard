import { useEffect, useMemo, useRef, useState } from 'react';
import { saveBot, loadBot, formatAgo, saveNamedBot, summarizeBot } from '../lib/storage';
import QuickStrategyModal from '../components/QuickStrategyModal';
import { useAuthWs } from '../lib/auth-ws-context';
import { useMarkets } from '../lib/deriv';
import { useBotStatus } from '../lib/bot-status';

/* Deriv's own indices come live from Deriv (see useMarkets). These two groups are added on top. */
const EXTRA_MARKETS = [
  { group: 'Forex', options: ['EUR/USD', 'GBP/USD', 'USD/JPY'] },
  { group: 'Cryptocurrencies', options: ['BTC/USD', 'ETH/USD'] },
];

const TRADE_TYPES = [
  'Up/Down › Rise/Fall',
  'Up/Down › Higher/Lower',
  'Touch/No Touch',
  'In/Out › Ends Between/Outside',
  'Digits › Matches/Differs',
  'Digits › Even/Odd',
  'Digits › Over/Under',
];

function getContractTypeOptions(tradeType: string): string[] {
  if (tradeType.includes('Rise') || tradeType.includes('Fall')) return ['Both', 'Rise only', 'Fall only'];
  if (tradeType.includes('Higher') || tradeType.includes('Lower')) return ['Both', 'Higher', 'Lower'];
  if (tradeType.includes('Touch')) return ['Both', 'Touch', 'No Touch'];
  if (tradeType.includes('In/Out')) return ['Both', 'Ends Between', 'Ends Outside'];
  if (tradeType.includes('Matches')) return ['Both', 'Matches', 'Differs'];
  if (tradeType.includes('Even')) return ['Both', 'Even', 'Odd'];
  if (tradeType.includes('Over')) return ['Both', 'Over', 'Under'];
  return ['Both'];
}

function needsDigitBarrier(tradeType: string): boolean {
  return tradeType.includes('Matches') || tradeType.includes('Over');
}

const CANDLE_INTERVALS = ['1 minute', '2 minutes', '5 minutes', '15 minutes', '1 hour'];
const RUN_ONCE_SET = ['Initial Amount', 'Win Amount', 'Expected Profit', 'Stop Loss', 'Martingale Level'];
const RUN_ONCE_DEFAULTS: Record<string, string | number> = {
  'Initial Amount': 0.35, 'Win Amount': 0.35, 'Expected Profit': 7, 'Stop Loss': 999, 'Martingale Level': 1.05,
};
const DURATION_TYPES = ['Ticks', 'Seconds', 'Minutes', 'Hours', 'Days'];
const STAKE_TYPES = ['Initial Amount', 'Custom'];

const SYMBOL_MAP: Record<string, string> = {
  'Volatility 10 (1s) Index': '1HZ10V',
  'Volatility 25 (1s) Index': '1HZ25V',
  'Volatility 30 (1s) Index': '1HZ30V',
  'Volatility 50 (1s) Index': '1HZ50V',
  'Volatility 75 (1s) Index': '1HZ75V',
  'Volatility 100 (1s) Index': '1HZ100V',
  'Volatility 15 (1s) Index': '1HZ15V',
  'Volatility 90 (1s) Index': '1HZ90V',
  'Volatility 10 Index': 'R_10',
  'Volatility 25 Index': 'R_25',
  'Volatility 50 Index': 'R_50',
  'Volatility 75 Index': 'R_75',
  'Volatility 100 Index': 'R_100',
  'Jump 10 Index': 'JD10',
  'Jump 25 Index': 'JD25',
  'Jump 50 Index': 'JD50',
  'Jump 75 Index': 'JD75',
  'Jump 100 Index': 'JD100',
  'Bull Market Index': 'BOOM1000',
  'Bear Market Index': 'CRASH1000',
  'EUR/USD': 'frxEURUSD',
  'GBP/USD': 'frxGBPUSD',
  'USD/JPY': 'frxUSDJPY',
  'BTC/USD': 'cryBTCUSD',
  'ETH/USD': 'cryETHUSD',
};

type BlockType = 'trade_params' | 'purchase' | 'sell' | 'restart';
type DirectionType = 'Rise' | 'Fall' | 'Even' | 'Odd' | 'Over' | 'Under' | 'Matches' | 'Differs' | 'Higher' | 'Lower' | 'Touch' | 'No Touch';

type Block = {
  id: string;
  type: BlockType;
  open: boolean;
  market?: string;
  tradeType?: string;
  contractType?: string;
  digitBarrier?: number;
  candleInterval?: string;
  restartBuySell?: boolean;
  restartLastTrade?: boolean;
  runOnceValues?: Record<string, string | number>;
  durationType?: string;
  durationValue?: number;
  stakeType?: string;
  direction?: DirectionType;
};

const BLOCK_LABELS: Record<BlockType, string> = {
  trade_params: 'Trade parameters',
  purchase: 'Purchase conditions',
  sell: 'Sell conditions',
  restart: 'Restart trading conditions',
};

let idCounter = 1;
const nextId = () => `block-${Date.now()}-${idCounter++}`;

const createBlock = (type: BlockType): Block => {
  const base: Block = { id: nextId(), type, open: true };
  if (type === 'trade_params') {
    base.market = 'Volatility 100 (1s) Index';
    base.tradeType = 'Up/Down › Rise/Fall';
    base.contractType = 'Both';
    base.digitBarrier = 5;
    base.candleInterval = '1 minute';
    base.restartBuySell = true;
    base.restartLastTrade = true;
    base.runOnceValues = { ...RUN_ONCE_DEFAULTS };
    base.durationType = 'Ticks';
    base.durationValue = 1;
    base.stakeType = 'Initial Amount';
  }
  if (type === 'purchase') base.direction = 'Rise';
  return base;
};

function resolveContractType(
  tradeType: string,
  contractType: string,
  digitBarrier: number,
  fallbackDirection: string
): { contractType: string; barrier?: string } {
  const t = tradeType.toLowerCase();
  const c = contractType.toLowerCase();

  if (t.includes('rise') || t.includes('fall')) {
    let dir: 'Rise' | 'Fall' = 'Rise';
    if (c.includes('fall')) dir = 'Fall';
    else if (c.includes('rise')) dir = 'Rise';
    else if (fallbackDirection === 'Fall') dir = 'Fall';
    return { contractType: dir === 'Rise' ? 'CALL' : 'PUT' };
  }
  if (t.includes('higher') || t.includes('lower')) {
    if (c.includes('lower')) return { contractType: 'PUTE' };
    return { contractType: 'CALLE' };
  }
  if (t.includes('touch')) {
    if (c.includes('no touch')) return { contractType: 'NOTOUCH' };
    return { contractType: 'ONETOUCH' };
  }
  if (t.includes('in/out')) {
    if (c.includes('outside')) return { contractType: 'EXPIRYRANGE' };
    return { contractType: 'EXPIRYMISS' };
  }
  if (t.includes('matches')) {
    if (c.includes('matches')) return { contractType: 'DIGITMATCH', barrier: String(digitBarrier) };
    if (c.includes('differs')) return { contractType: 'DIGITDIFF', barrier: String(digitBarrier) };
    return { contractType: 'DIGITDIFF', barrier: String(digitBarrier) };
  }
  if (t.includes('even')) {
    if (c.includes('even')) return { contractType: 'DIGITEVEN' };
    if (c.includes('odd')) return { contractType: 'DIGITODD' };
    return { contractType: Math.random() < 0.5 ? 'DIGITEVEN' : 'DIGITODD' };
  }
  if (t.includes('over')) {
    if (c.includes('over')) return { contractType: 'DIGITOVER', barrier: String(digitBarrier) };
    if (c.includes('under')) return { contractType: 'DIGITUNDER', barrier: String(digitBarrier) };
    return { contractType: 'DIGITOVER', barrier: String(digitBarrier) };
  }
  return { contractType: 'CALL' };
}

function resolveDuration(durationType: string, durationValue: number) {
  switch (durationType) {
    case 'Ticks': return { duration: Math.max(1, durationValue), durationUnit: 't' };
    case 'Seconds': return { duration: Math.max(15, durationValue), durationUnit: 's' };
    case 'Minutes': return { duration: Math.max(1, durationValue), durationUnit: 'm' };
    case 'Hours': return { duration: Math.max(1, durationValue), durationUnit: 'h' };
    case 'Days': return { duration: Math.max(1, durationValue), durationUnit: 'd' };
    default: return { duration: Math.max(1, durationValue), durationUnit: 't' };
  }
}

export default function BotBuilder() {
  const [blocks, setBlocks] = useState<Block[]>(() => {
    // Check URL params from Entry Scanner first
    const params = new URLSearchParams(window.location.search);
    const marketParam = params.get('market');
    const tradeTypeParam = params.get('tradeType');
    const digitParam = params.get('digit');

    if (marketParam && tradeTypeParam) {
      console.log('[BotBuilder] Loading preset from URL:', { marketParam, tradeTypeParam, digitParam });

      const tp = createBlock('trade_params');
      tp.market = marketParam;
      tp.tradeType = tradeTypeParam;
      tp.contractType = 'Over';
      tp.digitBarrier = digitParam ? Number(digitParam) : 5;

      const purchase = createBlock('purchase');
      purchase.direction = 'Over';

      // Clear the URL params after reading them
      window.history.replaceState({}, '', '/bot_builder');

      return [tp, purchase, createBlock('sell'), createBlock('restart')];
    }

    const saved = loadBot();
    if (saved && saved.blocks.length > 0) return saved.blocks as Block[];
    return [createBlock('trade_params'), createBlock('purchase'), createBlock('sell'), createBlock('restart')];
  });

  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const firstRun = useRef(true);
  const [showQuickStrategy, setShowQuickStrategy] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileReportOpen, setMobileReportOpen] = useState(false);
  const [showWhatsThis, setShowWhatsThis] = useState(false);

  const { authorized, placeTrade, openTrades } = useAuthWs();
  const { symbolFor } = useMarkets();

  // The report only shows trades made after opening this page (or after Reset)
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
  const { setBotStatus, clearBotStatus } = useBotStatus();

  // FIX: keep the latest status functions in refs so effects do not re-run (and loop)
  // when these functions change identity on every render.
  const setBotStatusRef = useRef(setBotStatus);
  const clearBotStatusRef = useRef(clearBotStatus);
  setBotStatusRef.current = setBotStatus;
  clearBotStatusRef.current = clearBotStatus;

  const [botRunning, setBotRunning] = useState(false);
  const botRunningRef = useRef(false);
  const [activeContractId, setActiveContractId] = useState<number | null>(null);
  const [currentStake, setCurrentStake] = useState<number | null>(null);
  const consecutiveLossesRef = useRef(0);
  const [botJournal, setBotJournal] = useState<{ time: string; text: string; kind: string }[]>([]);
  const [detailTab, setDetailTab] = useState<'summary' | 'transactions' | 'journal'>('summary');

  // Totals come straight from the trade list, so they always match the Transactions tab
  const displayStats = useMemo(() => {
    let wins = 0, losses = 0, totalStake = 0, totalPayout = 0, pl = 0;
    sessionTrades.forEach((t) => {
      totalStake += t.buy_price;
      if (t.is_sold) {
        pl += t.profit;
        if (t.profit > 0) {
          wins++;
          totalPayout += t.buy_price + t.profit;
        } else {
          losses++;
        }
      }
    });
    return {
      runs: sessionTrades.length,
      wins,
      losses,
      totalStake: +totalStake.toFixed(2),
      totalPayout: +totalPayout.toFixed(2),
      pl: +pl.toFixed(2),
    };
  }, [sessionTrades]);

  const addJournal = (text: string, kind = 'info') =>
    setBotJournal((prev) => [{ time: new Date().toLocaleTimeString(), text, kind }, ...prev].slice(0, 100));

  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    saveBot(blocks as any);
    setLastSavedAt(Date.now());
    setSavedFlash(true);
    const t = setTimeout(() => setSavedFlash(false), 800);
    return () => clearTimeout(t);
  }, [blocks]);

  useEffect(() => { botRunningRef.current = botRunning; }, [botRunning]);

  // FIX: only depends on real bot state, not on the status functions
  useEffect(() => {
    setBotStatusRef.current({
      owner: 'bot_builder',
      running: botRunning,
      statusText: botRunning ? `Bot is running — ${displayStats.runs} runs` : 'Bot is not running',
      progress: botRunning ? 65 : 0,
    });
  }, [botRunning, displayStats.runs]);

  // FIX: cleanup runs only when leaving the page
  useEffect(() => () => clearBotStatusRef.current('bot_builder'), []);

  useEffect(() => {
    const handler = () => {
      if (!authorized) { alert('Please log in to run the bot.'); return; }
      const next = !botRunningRef.current;
      if (next) {
        consecutiveLossesRef.current = 0;
        setCurrentStake(getBaseStake());
        setMobileReportOpen(true);
      }
      botRunningRef.current = next;
      setBotRunning(next);
      addJournal(next ? 'Bot started' : 'Bot stopped by user', 'info');
    };
    window.addEventListener('sfx-toggle-run', handler);
    return () => window.removeEventListener('sfx-toggle-run', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorized]);

  // Every finished trade is processed exactly once (stake / martingale / journal / TP-SL)
  const processedRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (!openTrades.length) return;
    let anySettled = false;

    // oldest first, so martingale follows the real order of results
    [...openTrades].reverse().forEach((t) => {
      if (!t.is_sold) return;
      if (processedRef.current.has(t.contract_id)) return;
      if (baselineRef.current!.has(t.contract_id)) return; // from before this page / before Reset
      processedRef.current.add(t.contract_id);
      anySettled = true;

      const won = t.profit > 0;
      const baseStake = getBaseStake();
      const martLevel = getMartingaleLevel();

      if (won) {
        consecutiveLossesRef.current = 0;
        setCurrentStake(baseStake);
        addJournal(`✓ Won +$${t.profit.toFixed(2)} — stake reset to $${baseStake.toFixed(2)}`, 'profit');
      } else {
        consecutiveLossesRef.current += 1;
        const nextStake = +(t.buy_price * martLevel).toFixed(2);
        setCurrentStake(nextStake);
        addJournal(`✗ Lost -$${Math.abs(t.profit).toFixed(2)} — Martingale lvl ${consecutiveLossesRef.current}, next $${nextStake.toFixed(2)}`, 'loss');
      }
    });

    if (!anySettled) return;
    setActiveContractId(null);

    // take profit / stop loss, using the real total of finished trades
    const pl = openTrades
      .filter((t) => t.is_sold && !baselineRef.current!.has(t.contract_id))
      .reduce((sum, t) => sum + t.profit, 0);

    const tp = getTakeProfit();
    if (tp > 0 && pl >= tp && botRunningRef.current) {
      botRunningRef.current = false;
      setBotRunning(false);
      addJournal(`🎯 Take-profit hit (+$${pl.toFixed(2)}) — bot stopped`, 'profit');
    }
    const sl = getStopLoss();
    if (sl > 0 && sl < 900 && pl <= -sl && botRunningRef.current) {
      botRunningRef.current = false;
      setBotRunning(false);
      addJournal(`Stop-loss hit ($${sl}) — bot stopped`, 'loss');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTrades]);

  const getTradeParams = () => blocks.find((b) => b.type === 'trade_params');
  const getPurchaseBlock = () => blocks.find((b) => b.type === 'purchase');
  const getStopLoss = () => { const tp = getTradeParams(); const raw = tp?.runOnceValues?.['Stop Loss']; const v = typeof raw === 'string' ? parseFloat(raw) : Number(raw); return isNaN(v) ? 0 : v; };
  const getTakeProfit = () => { const tp = getTradeParams(); const raw = tp?.runOnceValues?.['Expected Profit']; const v = typeof raw === 'string' ? parseFloat(raw) : Number(raw); return isNaN(v) ? 0 : v; };
  const getMartingaleLevel = () => { const tp = getTradeParams(); const raw = tp?.runOnceValues?.['Martingale Level']; const v = typeof raw === 'string' ? parseFloat(raw) : Number(raw); return isNaN(v) || v <= 1 ? 1 : v; };
  const getBaseStake = () => { const tp = getTradeParams(); const raw = tp?.runOnceValues?.['Initial Amount']; const v = typeof raw === 'string' ? parseFloat(raw) : Number(raw); return isNaN(v) || v <= 0 ? 0.35 : v; };

  const addBlock = (type: BlockType) => { setBlocks((bs) => [...bs, createBlock(type)]); setMobileMenuOpen(false); };
  const removeBlock = (id: string) => setBlocks((bs) => bs.filter((b) => b.id !== id));
  const toggleBlock = (id: string) => setBlocks((bs) => bs.map((b) => (b.id === id ? { ...b, open: !b.open } : b)));
  const updateBlock = (id: string, patch: Partial<Block>) => setBlocks((bs) => bs.map((b) => (b.id === id ? { ...b, ...patch } : b)));

  const handleSave = () => {
    // Legacy save (for auto-load on next visit)
    saveBot(blocks as any);

    // Also save to the multi-bot library with a derived name
    try {
      const summary = summarizeBot(blocks as any);
      const defaultName = `${summary.market.replace(' Index', '')} ${summary.tradeType.split(' › ').pop()}`.trim() || 'Untitled Bot';
      const name = prompt('Save bot as:', defaultName);
      if (name && name.trim()) {
        saveNamedBot(name.trim(), blocks as any);
        console.log('[BotBuilder] Saved to library as:', name);
        addJournal(`Saved to library: "${name.trim()}"`, 'info');
      }
    } catch (err) {
      console.warn('[BotBuilder] Library save failed:', err);
    }

    setLastSavedAt(Date.now());
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 800);
  };

  const handleLoad = () => { const saved = loadBot(); if (!saved || saved.blocks.length === 0) { alert('No saved bot found.'); return; } setBlocks(saved.blocks as Block[]); setLastSavedAt(saved.savedAt); };

  const handleReset = () => {
    // forget every trade made so far, so the lists and totals start clean
    baselineRef.current = new Set(openTrades.map((t) => t.contract_id));
    setResetCount((c) => c + 1);
    setDetailTab('summary');
    setBotJournal([]);
    setActiveContractId(null);
    consecutiveLossesRef.current = 0;
    setCurrentStake(null);
  };

  const applyPreset = (presetId: string) => {
    const trade = createBlock('trade_params');
    const purchase = createBlock('purchase');
    const sell = createBlock('sell');
    const restart = createBlock('restart');
    if (presetId === 'even_odd') trade.tradeType = 'Digits › Even/Odd';
    if (presetId === 'over_under') trade.tradeType = 'Digits › Over/Under';
    if (presetId === 'matches_differs') trade.tradeType = 'Digits › Matches/Differs';
    setBlocks([trade, purchase, sell, restart]);
  };

  const placeOneTrade = () => {
    if (!botRunningRef.current) return; // stopped — never start a new trade
    const tp = getTradeParams();
    const purchase = getPurchaseBlock();
    const market = tp?.market || 'Volatility 100 (1s) Index';
    const symbol = symbolFor(market) ?? SYMBOL_MAP[market];
    if (!symbol) { addJournal(`Unknown market: ${market}`, 'loss'); return; }
    const tradeType = tp?.tradeType || 'Up/Down › Rise/Fall';
    const contractType = tp?.contractType || 'Both';
    const digitBarrier = tp?.digitBarrier ?? 5;
    const fallbackDirection = purchase?.direction || 'Rise';
    const { contractType: derivContractType, barrier } = resolveContractType(tradeType, contractType, digitBarrier, fallbackDirection);
    let { duration, durationUnit } = resolveDuration(tp?.durationType || 'Ticks', tp?.durationValue ?? 1);

    if ((derivContractType === 'CALL' || derivContractType === 'PUT') && durationUnit === 't' && duration < 2) {
      duration = 2;
    }

    const baseStake = getBaseStake();
    const stake = currentStake ?? baseStake;
    addJournal(`Placing ${derivContractType} on ${symbol} — $${stake.toFixed(2)}${consecutiveLossesRef.current > 0 ? ` (Martingale lvl ${consecutiveLossesRef.current})` : ''}`, 'buy');
    placeTrade({ symbol, contractType: derivContractType, stake, duration, durationUnit, barrier });
  };

  // ---- fast run loop: next trade ~0.15s after the last one finishes ----
  // waitingBuyRef: a buy was sent and has not shown up yet (never send a second one meanwhile)
  const waitingBuyRef = useRef(0);
  const knownIdsRef = useRef<Set<number>>(new Set());
  const [loopTick, setLoopTick] = useState(0);

  useEffect(() => {
    if (!botRunning || activeContractId || !authorized) return;

    // our buy was just sent: wait for it to appear (max 8s), then follow it
    if (waitingBuyRef.current) {
      const fresh = openTrades.find((t) => !knownIdsRef.current.has(t.contract_id));
      if (fresh) { waitingBuyRef.current = 0; setActiveContractId(fresh.contract_id); return; }
      if (Date.now() - waitingBuyRef.current < 8000) return;
      waitingBuyRef.current = 0; // no answer from Deriv: allow a retry
    }

    // a trade is still open: just follow it
    const newestOpen = openTrades.find((t) => !t.is_sold);
    if (newestOpen) { setActiveContractId(newestOpen.contract_id); return; }

    const delay = setTimeout(() => {
      if (!botRunningRef.current) return; // stopped while waiting
      knownIdsRef.current = new Set(openTrades.map((t) => t.contract_id));
      waitingBuyRef.current = Date.now();
      placeOneTrade();
      setTimeout(() => {
        if (waitingBuyRef.current && Date.now() - waitingBuyRef.current >= 7900) {
          waitingBuyRef.current = 0;
          setLoopTick((x) => x + 1); // wake the loop so it can retry
        }
      }, 8000);
    }, 150);
    return () => clearTimeout(delay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botRunning, activeContractId, authorized, openTrades, loopTick]);

  const toggleRun = () => {
    if (!authorized) { alert('Please log in to run the bot.'); return; }
    const next = !botRunning;
    if (next) {
      consecutiveLossesRef.current = 0;
      setCurrentStake(getBaseStake());
      setMobileReportOpen(true);
    }
    botRunningRef.current = next;
    waitingBuyRef.current = 0;
    setBotRunning(next);
    const stillOpen = sessionTrades.some((t) => !t.is_sold);
    addJournal(
      next
        ? 'Bot started'
        : stillOpen
        ? 'Bot stopped — the trade already placed will still finish'
        : 'Bot stopped by user',
      'info'
    );
  };

  const renderSidebar = () => (
    <>
      <button onClick={() => { setShowQuickStrategy(true); setMobileMenuOpen(false); }} className="m-3 py-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm">Quick strategy</button>
      <div className="px-4 py-2 text-sm font-semibold text-navy flex items-center justify-between border-b border-gray-100">Blocks menu<span className="text-gray-400">▲</span></div>
      <div className="p-3 border-b border-gray-100"><input type="text" placeholder="🔍  Search" className="w-full text-sm px-3 py-2 border border-gray-200 rounded-md outline-none focus:border-blue-500" /></div>
      <nav className="flex-1 overflow-y-auto text-sm">
        {([['trade_params', 'Trade parameters'], ['purchase', 'Purchase conditions'], ['sell', 'Sell conditions (optional)'], ['restart', 'Restart trading conditions']] as [BlockType, string][]).map(([type, label]) => (
          <button key={type} onClick={() => addBlock(type)} className="w-full text-left px-4 py-3 border-b border-gray-100 hover:bg-blue-50 text-gray-700 flex items-center justify-between group"><span>{label}</span><span className="text-blue-500 opacity-0 group-hover:opacity-100 transition text-lg leading-none">+</span></button>
        ))}
        <button className="w-full text-left px-4 py-3 border-b border-gray-100 hover:bg-gray-50 text-gray-700 flex justify-between items-center">Analysis <span className="text-gray-400">∨</span></button>
        <button className="w-full text-left px-4 py-3 border-b border-gray-100 hover:bg-gray-50 text-gray-700 flex justify-between items-center">Utility <span className="text-gray-400">∨</span></button>
      </nav>
      <div className="p-3 text-xs text-gray-400 border-t border-gray-100">Click a block to add it to the canvas</div>
    </>
  );

  const reportProps = {
    botRunning,
    botStats: displayStats,
    openTrades: sessionTrades,
    activeContractId,
    botJournal,
    detailTab,
    setDetailTab,
    consecutiveLosses: consecutiveLossesRef.current,
    currentStake,
    onWhatsThisClick: () => setShowWhatsThis(true),
  };

  const renderRightPanel = () => (
    <>
      <div className="flex items-center gap-2 px-3 py-3 border-b border-gray-200">
        <button onClick={toggleRun} className={`${botRunning ? 'bg-red-500 hover:bg-red-600' : 'bg-teal-500 hover:bg-teal-600'} text-white text-sm font-semibold px-4 py-1.5 rounded transition shrink-0 flex items-center gap-1.5`}>
          {botRunning ? (<><span className="w-3 h-3 bg-white/40 rounded-sm" />Stop</>) : (<>▶ Run</>)}
        </button>
        <div className="flex-1 text-xs text-gray-500">
          {botRunning ? (
            <><div className="flex justify-between mb-1"><span>Bot is running…</span><span>{displayStats.runs} runs</span></div><div className="h-1 bg-gray-100 rounded overflow-hidden"><div className="h-full bg-teal-500 transition-all" style={{ width: '72%' }} /></div></>
          ) : (
            <div className="flex justify-between"><span>Bot is not running</span><span>{displayStats.runs} runs</span></div>
          )}
        </div>
      </div>
      <ReportBody {...reportProps} onReset={handleReset} />
    </>
  );

  return (
    <div className="flex h-[calc(100vh-56px-48px)] md:h-[calc(100vh-56px)] overflow-hidden md:overflow-visible relative">

      {mobileReportOpen && (
        <div
          className="md:hidden fixed inset-0 bg-black/30 z-20"
          onClick={() => setMobileReportOpen(false)}
        />
      )}

      <div
        className={`md:hidden fixed left-0 right-0 bottom-[64px] bg-white flex flex-col shadow-[0_-2px_6px_rgba(0,0,0,0.08)] ${
          mobileReportOpen ? 'top-14 z-[45]' : 'h-[56px] z-30'
        }`}
      >
        <div className="relative flex items-center justify-between px-3 py-2.5 border-b border-gray-100 bg-white flex-shrink-0">
          <div className="text-xs text-gray-500 font-medium min-w-[60px]">
            {botRunning ? `${displayStats.runs} runs` : ''}
          </div>

          <button
            onClick={() => setMobileReportOpen(!mobileReportOpen)}
            className="absolute left-1/2 -translate-x-1/2 w-10 h-10 flex items-center justify-center text-gray-700"
            title={mobileReportOpen ? 'Collapse report' : 'Expand report'}
          >
            <svg
              viewBox="0 0 24 24"
              className={`w-6 h-6 transition-transform ${mobileReportOpen ? 'rotate-180' : ''}`}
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
            onClick={handleReset}
            className="text-sm px-4 py-1.5 border border-gray-400 rounded-md font-bold text-gray-900 bg-white"
          >
            Reset
          </button>
        </div>

        {mobileReportOpen && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <ReportBody {...reportProps} />
          </div>
        )}
      </div>

      <div className="md:hidden fixed left-0 right-0 bottom-0 bg-white border-t border-gray-200 z-40 shadow-[0_-2px_8px_rgba(0,0,0,0.08)]">
        <div className="flex items-stretch px-3 py-2">
          <button
            onClick={toggleRun}
            className={`${
              botRunning ? 'bg-red-500 hover:bg-red-600' : 'bg-[#4db3b0] hover:bg-[#3f9f9c]'
            } text-white font-bold text-lg px-5 py-2.5 rounded-l-md flex items-center gap-2.5 shrink-0 transition`}
          >
            {botRunning ? (
              <span className="w-4 h-4 bg-white rounded-sm" />
            ) : (
              <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor">
                <path d="M6 4l14 8-14 8V4z" />
              </svg>
            )}
            {botRunning ? 'Stop' : 'Run'}
          </button>
          <div className="flex-1 min-w-0 border border-gray-200 border-l-0 rounded-r-md bg-white px-3 py-1.5 flex flex-col justify-center">
            <div className="text-[13px] font-bold text-gray-900 text-center truncate mb-2">
              {botRunning ? `Bot is running — ${displayStats.runs} runs` : 'Bot is not running'}
            </div>
            <div className="relative h-1 bg-gray-200 rounded-full">
              <div
                className="absolute inset-y-0 left-0 bg-[#4db3b0] rounded-full transition-all"
                style={{ width: botRunning ? '65%' : '0%' }}
              />
              <span className="absolute top-0 left-0 w-1 h-1 bg-gray-700 rounded-full" />
              <span className="absolute top-0 left-1/2 w-1 h-1 bg-gray-700 rounded-full" />
              <span className="absolute top-0 right-0 w-1 h-1 bg-gray-700 rounded-full" />
            </div>
          </div>
        </div>
      </div>

      <aside className="hidden md:flex w-64 shrink-0 border-r border-gray-200 bg-white flex-col">
        {renderSidebar()}
      </aside>

      <main className="flex-1 flex flex-col bg-gray-100 overflow-hidden pb-[128px] md:pb-0 relative">
        <div className="h-12 bg-white border-b border-gray-200 flex items-center gap-1 px-3 text-gray-500 flex-shrink-0">
          <button className="md:hidden w-8 h-8 rounded hover:bg-gray-100 flex items-center justify-center text-sm" title="Blocks menu" onClick={() => setMobileMenuOpen(true)}>☰</button>
          <button className="w-8 h-8 rounded hover:bg-gray-100 flex items-center justify-center text-sm" title="Reset blocks" onClick={() => setBlocks([createBlock('trade_params'), createBlock('purchase'), createBlock('sell'), createBlock('restart')])}>↻</button>
          <button className="w-8 h-8 rounded hover:bg-gray-100 flex items-center justify-center text-sm" title="Load" onClick={handleLoad}>📁</button>
          <button className="w-8 h-8 rounded hover:bg-gray-100 flex items-center justify-center text-sm" title="Save" onClick={handleSave}>💾</button>
          <div className="hidden md:flex gap-1">
            {['📋', '↶', '↷', '⊞', '⊟', '🔍', '🔎'].map((icon, i) => (
              <button key={i} className="w-8 h-8 rounded hover:bg-gray-100 flex items-center justify-center text-sm">{icon}</button>
            ))}
          </div>
          <div className="hidden md:block ml-auto text-xs">
            {savedFlash ? <span className="text-green-600 font-medium">✓ saved</span> : lastSavedAt ? <span className="text-gray-400">{formatAgo(lastSavedAt)}</span> : <span className="text-gray-300">auto-save on</span>}
          </div>
        </div>

        <div className="flex-1 overflow-auto p-3 md:p-6 relative">
          {blocks.map((b, i) => (
            <BlockRenderer key={b.id} block={b} index={i + 1} onToggle={() => toggleBlock(b.id)} onDelete={() => removeBlock(b.id)} onUpdate={(patch) => updateBlock(b.id, patch)} />
          ))}
        </div>
      </main>

      <aside className="hidden md:flex w-80 shrink-0 border-l border-gray-200 bg-white flex-col">
        {renderRightPanel()}
      </aside>

      {mobileMenuOpen && (
        <>
          <div className="fixed inset-0 top-14 bg-black/50 z-20 md:hidden" onClick={() => setMobileMenuOpen(false)} />
          <aside className="fixed top-14 left-0 bottom-0 w-[85%] max-w-[340px] bg-white z-30 flex flex-col shadow-2xl md:hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
              <span className="font-semibold text-navy">Blocks menu</span>
              <button onClick={() => setMobileMenuOpen(false)} className="text-gray-400 text-2xl leading-none">×</button>
            </div>
            <div className="flex-1 overflow-y-auto flex flex-col">{renderSidebar()}</div>
          </aside>
        </>
      )}

      {showWhatsThis && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={() => setShowWhatsThis(false)}>
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-navy mb-3">About these statistics</h3>
            <ul className="text-sm text-gray-600 space-y-2 mb-4">
              <li><strong>No. of runs:</strong> The total number of trades attempted by this bot.</li>
              <li><strong>Contracts won/lost:</strong> The win/loss count of settled trades.</li>
              <li><strong>Total stake:</strong> The sum of all stakes placed.</li>
              <li><strong>Total payout:</strong> The sum of payouts received from winning trades.</li>
              <li><strong>Total profit/loss:</strong> Your net P/L for this session.</li>
            </ul>
            <button
              onClick={() => setShowWhatsThis(false)}
              className="w-full bg-teal-500 hover:bg-teal-600 text-white font-semibold py-2.5 rounded-lg transition"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      <QuickStrategyModal open={showQuickStrategy} onClose={() => setShowQuickStrategy(false)} onSelect={applyPreset} />
    </div>
  );
}

/* ---------- ReportBody ---------- */
function ReportBody({ botRunning, botStats, openTrades, activeContractId, botJournal, detailTab, setDetailTab, consecutiveLosses, currentStake, onWhatsThisClick, onReset }: {
  botRunning: boolean;
  botStats: { runs: number; wins: number; losses: number; totalStake: number; totalPayout: number; pl: number };
  openTrades: any[];
  activeContractId: number | null;
  botJournal: { time: string; text: string; kind: string }[];
  detailTab: 'summary' | 'transactions' | 'journal';
  setDetailTab: (k: 'summary' | 'transactions' | 'journal') => void;
  consecutiveLosses: number;
  currentStake: number | null;
  onWhatsThisClick: () => void;
  onReset?: () => void;
}) {
  const active = openTrades.find((t) => t.contract_id === activeContractId && !t.is_sold);
  const last = openTrades[0];
  const show = active || last;

  return (
    <>
      <div className="flex border-b border-gray-200 text-sm bg-white flex-shrink-0">
        {(['summary', 'transactions', 'journal'] as const).map((k) => (
          <button key={k} onClick={() => setDetailTab(k)} className={`flex-1 py-3 capitalize text-center text-sm ${detailTab === k ? 'border-b-2 border-blue-500 text-gray-900 font-bold' : 'text-gray-600 hover:text-gray-900'}`}>
            {k === 'summary' ? 'Summary' : k === 'transactions' ? 'Transactions' : 'Journal'}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto">
        {detailTab === 'summary' && (
          <div className="p-4">
            {!show ? (
              <div className="flex flex-col items-center justify-center text-center text-gray-400 text-xs py-5">
                {botRunning ? (<><div className="text-navy text-sm font-semibold mb-2">Placing first trade…</div><div>Waiting for market data</div></>) : (<span className="text-sm text-gray-800 leading-snug">When you’re ready to trade, hit <strong>Run</strong>. You’ll be able to track your bot’s performance here.</span>)}
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-xs text-gray-500">{show.symbol}</div>
                  <div className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${show.is_sold ? (show.profit > 0 ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700') : 'bg-teal-50 text-teal-700'}`}>
                    {show.is_sold ? (show.profit > 0 ? 'WON' : 'LOST') : 'LIVE'}
                  </div>
                </div>
                <div className="text-sm font-semibold text-navy mb-3">{show.contract_type}</div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden mb-4">
                  <div className={`h-full transition-all ${show.is_sold ? (show.profit > 0 ? 'bg-green-500' : 'bg-red-500') : 'bg-teal-500 animate-pulse'}`} style={{ width: show.is_sold ? '100%' : '45%' }} />
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs mb-4">
                  <div><div className="text-gray-500">Stake</div><div className="font-mono font-semibold text-navy mt-0.5">{show.buy_price.toFixed(2)} USD</div></div>
                  <div className="text-right"><div className="text-gray-500">{show.is_sold ? 'Profit' : 'Payout'}</div><div className={`font-mono font-semibold mt-0.5 ${show.is_sold ? (show.profit >= 0 ? 'text-green-600' : 'text-red-600') : 'text-navy'}`}>{show.is_sold ? `${show.profit >= 0 ? '+' : ''}${show.profit.toFixed(2)}` : show.payout.toFixed(2)} USD</div></div>
                </div>
                {consecutiveLosses > 0 && (
                  <div className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1.5 mb-2">Martingale level {consecutiveLosses} — next stake ${currentStake?.toFixed(2) ?? '—'}</div>
                )}
              </>
            )}
          </div>
        )}

        {detailTab === 'transactions' && (
          <div>
            <div className="flex gap-2 px-4 py-3 border-b border-gray-100">
              <button className="text-xs px-4 py-2 border border-gray-300 rounded font-medium text-gray-700">Download</button>
              <button className="text-xs px-4 py-2 border border-gray-300 rounded font-medium text-gray-700">View Detail</button>
            </div>
            <div className="grid grid-cols-[80px_1fr_1fr] gap-2 px-4 py-3 text-[11px] text-gray-700 font-semibold border-b border-gray-100">
              <div>Type</div><div>Entry/Exit spot</div><div className="text-right">Buy price and P/L</div>
            </div>
            {openTrades.length === 0 ? (
              <div className="text-center text-gray-400 text-xs py-10">No transactions yet</div>
            ) : (
              openTrades.map((t) => {
                const won = t.is_sold && t.profit > 0;
                const lost = t.is_sold && t.profit <= 0;
                return (
                  <div key={t.contract_id} className="border-b border-gray-100 py-3">
                    <div className="grid grid-cols-[80px_1fr_1fr] gap-2 px-4 items-center">
                      <div className="flex items-center gap-1.5">
                        <span className="text-base leading-none">{t.contract_type.includes('DIGIT') ? '🔢' : t.contract_type.includes('CALL') || t.contract_type.includes('PUT') ? '↗️' : '📊'}</span>
                        <span className="text-[11px] font-medium text-gray-700">{t.contract_type}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px]"><span className="text-red-500 text-base leading-none">◉</span><span className="font-mono text-gray-700">{t.entry_display ?? (t.entry_spot || '—')}</span></div>
                      <div className="text-right text-[11px] font-mono text-gray-700">{t.buy_price.toFixed(2)} USD</div>
                    </div>
                    <div className="grid grid-cols-[80px_1fr_1fr] gap-2 px-4 items-center mt-1">
                      <div />
                      <div className="flex items-center gap-1.5 text-[11px]"><span className="text-gray-400 text-base leading-none">◯</span><span className="font-mono text-gray-700">{t.is_sold ? (t.exit_display ?? (t.current_spot || '—')) : '…'}</span></div>
                      <div className={`text-right text-[11px] font-mono font-semibold ${won ? 'text-green-600' : lost ? 'text-red-600' : 'text-gray-400'}`}>{t.is_sold ? `${t.profit >= 0 ? '+' : ''}${t.profit.toFixed(2)} USD` : 'open'}</div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {detailTab === 'journal' && (
          <div className="p-3 text-xs">
            {botJournal.length === 0 ? (
              <div className="text-center text-gray-400 py-8">Journal empty</div>
            ) : (
              botJournal.map((j, i) => (
                <div key={i} className="border-b border-gray-50 py-2 last:border-0">
                  <div className="text-[9px] text-gray-400 font-mono">{j.time}</div>
                  <div className={`mt-0.5 ${j.kind === 'profit' ? 'text-green-600' : j.kind === 'loss' ? 'text-red-600' : j.kind === 'buy' ? 'text-navy' : 'text-gray-500'}`}>{j.text}</div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      <div className="border-t border-gray-200 pt-3 pb-2 px-4 bg-gray-100 flex-shrink-0">
        <div className="flex items-center justify-between mb-2">
          <div className="flex-1" />
          <button
            onClick={onWhatsThisClick}
            className="text-[11px] text-gray-700 underline decoration-dotted font-medium"
          >
            What's this?
          </button>
        </div>
        <div className="grid grid-cols-3 gap-3 text-center mb-3">
          <Stat label="Total stake" value={`${botStats.totalStake.toFixed(2)} USD`} />
          <Stat label="Total payout" value={`${botStats.totalPayout.toFixed(2)} USD`} />
          <Stat label="No. of runs" value={String(botStats.runs)} />
        </div>
        <div className="grid grid-cols-3 gap-3 text-center">
          <Stat label="Contracts lost" value={String(botStats.losses)} />
          <Stat label="Contracts won" value={String(botStats.wins)} />
          <Stat label="Total profit/loss" value={`${botStats.pl.toFixed(2)} USD`} highlight={botStats.pl > 0 ? 'green' : botStats.pl < 0 ? 'red' : 'none'} />
        </div>
        {onReset && (
          <button
            onClick={onReset}
            className="mt-3 w-full text-sm font-bold text-gray-900 bg-white border border-gray-300 rounded-md py-2 hover:bg-gray-50"
          >
            Reset
          </button>
        )}
      </div>
    </>
  );
}

/* ---------- BlockRenderer ---------- */
function BlockRenderer({ block, index, onToggle, onDelete, onUpdate }: { block: Block; index: number; onToggle: () => void; onDelete: () => void; onUpdate: (patch: Partial<Block>) => void }) {
  const label = BLOCK_LABELS[block.type];
  const { groups: liveGroups } = useMarkets();
  const marketGroups = [
    ...liveGroups.map((g) => ({ group: g.group, options: g.options.map((o) => o.name) })),
    ...EXTRA_MARKETS,
  ];
  const contractTypeOptions = getContractTypeOptions(block.tradeType || '');
  const showDigitInput = needsDigitBarrier(block.tradeType || '') && block.contractType !== 'Both' && (block.contractType === 'Matches' || block.contractType === 'Differs' || block.contractType === 'Over' || block.contractType === 'Under');

  return (
    <div className="group relative w-fit">
      <button onClick={onToggle} className="bg-[#0b3d91] hover:bg-[#0a357f] text-white rounded-t-md px-3 py-2 text-sm font-semibold w-fit flex items-center gap-2 transition">
        <span>📋 {index}. {label}</span>
        <span className="text-xs opacity-80">{block.open ? '▾' : '▸'}</span>
      </button>
      {block.open && (
        <div className="bg-white border-l-4 border-[#0b3d91] rounded-b-md rounded-tr-md p-3 md:p-4 mb-4 w-fit max-w-full shadow-sm text-xs md:text-sm">
          {block.type === 'trade_params' && (
            <div className="space-y-2">
              <SelectField label="Market" value={block.market ?? ''} onChange={(v) => onUpdate({ market: v })} groups={marketGroups} />
              <SelectField
                label="Trade Type"
                value={block.tradeType ?? ''}
                onChange={(v) => {
                  const newOptions = getContractTypeOptions(v);
                  const current = block.contractType || 'Both';
                  const valid = newOptions.includes(current) ? current : 'Both';
                  onUpdate({ tradeType: v, contractType: valid });
                }}
                options={TRADE_TYPES}
              />
              <SelectField
                label="Contract Type"
                value={block.contractType ?? 'Both'}
                onChange={(v) => onUpdate({ contractType: v })}
                options={contractTypeOptions}
              />
              {showDigitInput && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-gray-500 w-36 md:w-44 shrink-0">Digit (0-9):</span>
                  <input
                    type="number"
                    min={0}
                    max={9}
                    value={block.digitBarrier ?? 5}
                    onChange={(e) => onUpdate({ digitBarrier: Math.max(0, Math.min(9, Number(e.target.value))) })}
                    className="bg-gray-100 px-2 py-1 rounded text-gray-700 outline-none w-16"
                  />
                </div>
              )}
              <SelectField label="Default Candle Interval" value={block.candleInterval ?? ''} onChange={(v) => onUpdate({ candleInterval: v })} options={CANDLE_INTERVALS} />
              <CheckboxRow label="Restart buy/sell on error:" checked={block.restartBuySell ?? true} onChange={(c) => onUpdate({ restartBuySell: c })} />
              <CheckboxRow label="Restart last trade on error:" checked={block.restartLastTrade ?? true} onChange={(c) => onUpdate({ restartLastTrade: c })} />
              <SectionHeader label="Run once at start:" />
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs text-gray-500"><span className="bg-gray-100 px-2 py-1 rounded">Notify blue with sound: Sil…</span></div>
                {RUN_ONCE_SET.map((name) => {
                  const raw = block.runOnceValues?.[name];
                  const value = raw !== undefined && raw !== '' ? raw : RUN_ONCE_DEFAULTS[name] ?? '';
                  return (
                    <div key={name} className="flex items-center gap-2">
                      <span className="text-gray-500 w-6">set</span>
                      <span className="bg-gray-100 px-2 py-1 rounded text-gray-700 w-32 md:w-40 truncate">{name}</span>
                      <span className="text-gray-500">to</span>
                      <input type="text" value={String(value)} onChange={(e) => onUpdate({ runOnceValues: { ...(block.runOnceValues ?? RUN_ONCE_DEFAULTS), [name]: e.target.value } })} className="bg-gray-100 px-2 py-1 rounded text-gray-700 outline-none w-20 md:w-24" />
                    </div>
                  );
                })}
              </div>
              <SectionHeader label="Trade options:" />
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-gray-500 w-16 md:w-20">Duration:</span>
                <select value={block.durationType ?? 'Ticks'} onChange={(e) => onUpdate({ durationType: e.target.value })} className="bg-gray-100 hover:bg-gray-200 px-2 py-1 rounded text-gray-700 outline-none cursor-pointer">
                  {DURATION_TYPES.map((d) => (<option key={d} value={d}>{d}</option>))}
                </select>
                <input type="number" value={block.durationValue ?? 1} onChange={(e) => onUpdate({ durationValue: Number(e.target.value) })} className="bg-gray-100 px-2 py-1 rounded text-gray-700 outline-none w-16 md:w-20" />
                <span className="text-gray-500 ml-2 md:ml-3 w-14">Stake:</span>
                <span className="bg-gray-100 px-2 py-1 rounded text-gray-700">USD</span>
                <select value={block.stakeType ?? 'Initial Amount'} onChange={(e) => onUpdate({ stakeType: e.target.value })} className="bg-gray-100 hover:bg-gray-200 px-2 py-1 rounded text-gray-700 outline-none cursor-pointer">
                  {STAKE_TYPES.map((s) => (<option key={s} value={s}>{s}</option>))}
                </select>
              </div>
            </div>
          )}
          {block.type === 'purchase' && (
            <div className="flex items-center gap-2">
              <span className="text-gray-500">Purchase</span>
              <select value={block.direction ?? 'Rise'} onChange={(e) => onUpdate({ direction: e.target.value as DirectionType })} className="bg-gray-100 hover:bg-gray-200 px-2 py-1 rounded text-gray-700 outline-none cursor-pointer">
                {(() => {
                  const tp = block.tradeType || '';
                  if (tp.includes('Even')) return (<><option value="Even">Even</option><option value="Odd">Odd</option></>);
                  if (tp.includes('Over')) return (<><option value="Over">Over</option><option value="Under">Under</option></>);
                  if (tp.includes('Matches')) return (<><option value="Matches">Matches</option><option value="Differs">Differs</option></>);
                  if (tp.includes('Higher')) return (<><option value="Higher">Higher</option><option value="Lower">Lower</option></>);
                  if (tp.includes('Touch')) return (<><option value="Touch">Touch</option><option value="No Touch">No Touch</option></>);
                  return (<><option value="Rise">Rise</option><option value="Fall">Fall</option></>);
                })()}
              </select>
            </div>
          )}
          {block.type === 'sell' && (
            <div className="flex items-center gap-2">
              <span className="text-gray-500">if</span>
              <span className="bg-gray-100 px-2 py-1 rounded text-gray-700">Sell is available</span>
              <span className="text-gray-500">then</span>
              <button className="w-6 h-6 rounded-full bg-blue-500 text-white text-xs flex items-center justify-center">+</button>
            </div>
          )}
          {block.type === 'restart' && (<span className="bg-gray-100 px-2 py-1 rounded text-gray-700">Trade again</span>)}
        </div>
      )}
      <button onClick={onDelete} title="Delete block" className="absolute top-1 -right-8 md:-right-10 opacity-0 group-hover:opacity-100 transition text-gray-400 hover:text-red-500 text-lg">🗑</button>
    </div>
  );
}

/* ---------- Small helpers ---------- */
function Stat({ label, value, highlight = 'none' }: { label: string; value: string; highlight?: 'none' | 'green' | 'red' }) {
  const color = highlight === 'green' ? 'text-green-600' : highlight === 'red' ? 'text-red-600' : 'text-gray-600';
  return (<div><div className="text-gray-900 font-bold text-[11px]">{label}</div><div className={`font-medium mt-1.5 text-xs ${color}`}>{value}</div></div>);
}

function SectionHeader({ label }: { label: string }) {
  return (<div className="bg-[#0b3d91] text-white text-xs font-semibold px-3 py-1.5 rounded-sm -mx-3 md:-mx-4 mt-3 mb-2 w-[calc(100%+1.5rem)] md:w-[calc(100%+2rem)]">{label}</div>);
}

function CheckboxRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (c: boolean) => void }) {
  return (<div className="flex items-center justify-between gap-2 py-1"><span className="text-gray-500 text-[10px] md:text-xs">{label}</span><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="w-4 h-4 accent-blue-600 cursor-pointer" /></div>);
}

type OptionGroup = { group: string; options: string[] };

function SelectField({ label, value, onChange, options, groups }: { label: string; value: string; onChange: (v: string) => void; options?: string[]; groups?: OptionGroup[] }) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-gray-500 w-36 md:w-44 shrink-0">{label}:</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="bg-gray-100 hover:bg-gray-200 transition px-2 py-1 rounded text-gray-700 outline-none cursor-pointer max-w-full">
        {groups ? (
          groups.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.options.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </optgroup>
          ))
        ) : (
          options?.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))
        )}
      </select>
    </div>
  );
}