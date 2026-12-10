import { useEffect, useRef, useState } from 'react';
import { useAuthWs, type OpenTrade } from '../lib/auth-ws-context';
import { useMarkets } from '../lib/deriv';
import { useBotStatus } from '../lib/bot-status';

/* ------------------------------------------------------------------ */
/* Strategies                                                          */
/* ------------------------------------------------------------------ */
type StrategyId = 'martingale' | 'dalembert' | 'oscars' | 'rev_martingale' | 'rev_dalembert' | 'one_three_two_six';

type StrategyInfo = {
  id: StrategyId;
  name: string;
  blurb: string;
  param: 'size' | 'unit' | 'none';
  paramLabel?: string;
  paramDefault?: number;
};

const STRATEGIES: StrategyInfo[] = [
  { id: 'martingale', name: 'Martingale', blurb: 'Multiply the stake after a loss, go back to the first stake after a win.', param: 'size', paramLabel: 'Size (multiplier)', paramDefault: 2 },
  { id: 'dalembert', name: "D'Alembert", blurb: 'Add units after a loss, remove units after a win.', param: 'unit', paramLabel: 'Unit (x first stake)', paramDefault: 1 },
  { id: 'oscars', name: "Oscar's Grind", blurb: 'Aim for one unit of profit per session; stake only grows after a win.', param: 'none' },
  { id: 'rev_martingale', name: 'Reverse Martingale', blurb: 'Multiply the stake after a win, go back to the first stake after a loss.', param: 'size', paramLabel: 'Size (multiplier)', paramDefault: 2 },
  { id: 'rev_dalembert', name: "Reverse D'Alembert", blurb: 'Add units after a win, remove units after a loss.', param: 'unit', paramLabel: 'Unit (x first stake)', paramDefault: 1 },
  { id: 'one_three_two_six', name: '1-3-2-6', blurb: 'Win streak plan: stake 1, 3, 2, 6 times the first stake. Any loss restarts.', param: 'none' },
];

const SEQ_1326 = [1, 3, 2, 6];
const MIN_STAKE = 0.35;
const r2 = (n: number) => Math.round(n * 100) / 100;

/* ------------------------------------------------------------------ */
/* Trade types                                                         */
/* ------------------------------------------------------------------ */
type TradeKind = 'evenodd' | 'risefall' | 'overunder' | 'matchesdiffers';

const TRADE_KINDS: { id: TradeKind; label: string; options: { value: string; label: string; contract: string }[]; needsDigit: boolean }[] = [
  { id: 'evenodd', label: 'Digits: Even/Odd', needsDigit: false, options: [{ value: 'even', label: 'Even', contract: 'DIGITEVEN' }, { value: 'odd', label: 'Odd', contract: 'DIGITODD' }] },
  { id: 'overunder', label: 'Digits: Over/Under', needsDigit: true, options: [{ value: 'over', label: 'Over', contract: 'DIGITOVER' }, { value: 'under', label: 'Under', contract: 'DIGITUNDER' }] },
  { id: 'matchesdiffers', label: 'Digits: Matches/Differs', needsDigit: true, options: [{ value: 'matches', label: 'Matches', contract: 'DIGITMATCH' }, { value: 'differs', label: 'Differs', contract: 'DIGITDIFF' }] },
  { id: 'risefall', label: 'Up/Down: Rise/Fall', needsDigit: false, options: [{ value: 'rise', label: 'Rise', contract: 'CALL' }, { value: 'fall', label: 'Fall', contract: 'PUT' }] },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
type JournalLine = { time: string; text: string; kind: 'info' | 'buy' | 'profit' | 'loss' };

type Stats = { runs: number; wins: number; losses: number; totalStake: number; totalPayout: number; pl: number };
const EMPTY_STATS: Stats = { runs: 0, wins: 0, losses: 0, totalStake: 0, totalPayout: 0, pl: 0 };

function num(v: string, fallback: number) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */
export default function QuickStrategy() {
  const { authorized, placeTrade, openTrades } = useAuthWs();
  const { groups, items } = useMarkets();
  const { setBotStatus, clearBotStatus } = useBotStatus();

  /* ---- form ---- */
  const [strategyId, setStrategyId] = useState<StrategyId>('martingale');
  const [symbol, setSymbol] = useState('1HZ100V');
  const [kindId, setKindId] = useState<TradeKind>('evenodd');
  const [purchase, setPurchase] = useState('even');
  const [digit, setDigit] = useState('5');
  const [duration, setDuration] = useState('1');
  const [stake, setStake] = useState('1');
  const [param, setParam] = useState('2');
  const [profitLimit, setProfitLimit] = useState('10');
  const [lossLimit, setLossLimit] = useState('20');
  const [useMax, setUseMax] = useState(false);
  const [maxStake, setMaxStake] = useState('50');

  /* ---- run state ---- */
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const [stats, setStats] = useState<Stats>(EMPTY_STATS);
  const [journal, setJournal] = useState<JournalLine[]>([]);
  const [sessionIds, setSessionIds] = useState<number[]>([]);
  const [nextStakeShown, setNextStakeShown] = useState<number | null>(null);

  const strategy = STRATEGIES.find((s) => s.id === strategyId)!;
  const kind = TRADE_KINDS.find((k) => k.id === kindId)!;

  /* refs the loop uses so it never reads stale values */
  const stakeRef = useRef(1);
  const baseRef = useRef(1);
  const sessionPlRef = useRef(0); // whole-run profit
  const grindPlRef = useRef(0); // Oscar's Grind session profit
  const seqIdxRef = useRef(0); // 1-3-2-6 position
  const knownRef = useRef<Set<number>>(new Set());
  const activeRef = useRef<number | null>(null);
  const waitingRef = useRef(false);
  const processedRef = useRef<Set<number>>(new Set());
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openTradesRef = useRef<OpenTrade[]>(openTrades);
  openTradesRef.current = openTrades;

  /* current form values, always fresh inside timers */
  const cfg = useRef({ strategyId, symbol, kindId, purchase, digit, duration, stake, param, profitLimit, lossLimit, useMax, maxStake });
  cfg.current = { strategyId, symbol, kindId, purchase, digit, duration, stake, param, profitLimit, lossLimit, useMax, maxStake };

  const log = (text: string, kindOfLine: JournalLine['kind'] = 'info') =>
    setJournal((prev) => [{ time: new Date().toLocaleTimeString(), text, kind: kindOfLine }, ...prev].slice(0, 120));

  /* keep the symbol valid once the live market list arrives */
  useEffect(() => {
    if (items.length && !items.some((i) => i.symbol === symbol)) setSymbol(items[0].symbol);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  /* keep purchase option valid when trade type changes */
  useEffect(() => {
    if (!kind.options.some((o) => o.value === purchase)) setPurchase(kind.options[0].value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kindId]);

  /* default parameter when the strategy changes */
  useEffect(() => {
    if (strategy.param !== 'none' && strategy.paramDefault) setParam(String(strategy.paramDefault));
  }, [strategyId, strategy.param, strategy.paramDefault]);

  /* ---- status bar at the bottom of phones (shared with the Layout dock) ---- */
  const setBotStatusRef = useRef(setBotStatus);
  const clearBotStatusRef = useRef(clearBotStatus);
  setBotStatusRef.current = setBotStatus;
  clearBotStatusRef.current = clearBotStatus;

  useEffect(() => {
    setBotStatusRef.current({
      owner: 'bot_builder',
      running,
      statusText: running ? `Quick strategy running — ${stats.runs} runs` : 'Bot is not running',
      progress: running ? 65 : 0,
    });
  }, [running, stats.runs]);

  useEffect(
    () => () => {
      runningRef.current = false;
      if (watchdogRef.current) clearTimeout(watchdogRef.current);
      if (nextTimerRef.current) clearTimeout(nextTimerRef.current);
      clearBotStatusRef.current('bot_builder');
    },
    []
  );

  /* ---------------------------------------------------------------- */
  /* Stake maths for each strategy                                     */
  /* ---------------------------------------------------------------- */
  const computeNextStake = (won: boolean, profit: number): number => {
    const c = cfg.current;
    const base = baseRef.current;
    const cur = stakeRef.current;
    const p = Math.max(0, num(c.param, 1));
    let next = cur;

    switch (c.strategyId) {
      case 'martingale':
        next = won ? base : cur * Math.max(1, p);
        break;
      case 'rev_martingale':
        next = won ? cur * Math.max(1, p) : base;
        break;
      case 'dalembert':
        next = won ? Math.max(base, cur - base * p) : cur + base * p;
        break;
      case 'rev_dalembert':
        next = won ? cur + base * p : Math.max(base, cur - base * p);
        break;
      case 'oscars': {
        grindPlRef.current = r2(grindPlRef.current + profit);
        if (grindPlRef.current >= base) {
          grindPlRef.current = 0; // session target reached: start a new session
          next = base;
        } else if (won) {
          next = Math.min(cur + base, base - grindPlRef.current); // never risk more than needed to reach the target
        } else {
          next = cur; // stake stays the same after a loss
        }
        break;
      }
      case 'one_three_two_six':
        seqIdxRef.current = won ? (seqIdxRef.current + 1) % SEQ_1326.length : 0;
        next = base * SEQ_1326[seqIdxRef.current];
        break;
    }

    if (c.useMax && next > num(c.maxStake, Infinity)) next = base; // over the max: back to the first stake
    return Math.max(MIN_STAKE, r2(next));
  };

  /* ---------------------------------------------------------------- */
  /* Placing one trade                                                 */
  /* ---------------------------------------------------------------- */
  const stopRun = (why: string, kindOfLine: JournalLine['kind'] = 'info') => {
    runningRef.current = false;
    waitingRef.current = false;
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    if (nextTimerRef.current) clearTimeout(nextTimerRef.current);
    setRunning(false);
    log(why, kindOfLine);
  };

  const tradeNow = () => {
    if (!runningRef.current) return; // stopped: never start a new trade
    const c = cfg.current;
    const k = TRADE_KINDS.find((x) => x.id === c.kindId)!;
    const opt = k.options.find((o) => o.value === c.purchase) ?? k.options[0];

    let barrier: string | undefined;
    if (k.needsDigit) {
      let d = Math.round(num(c.digit, 5));
      if (opt.contract === 'DIGITOVER') d = Math.min(8, Math.max(0, d));
      else if (opt.contract === 'DIGITUNDER') d = Math.min(9, Math.max(1, d));
      else d = Math.min(9, Math.max(0, d));
      barrier = String(d);
    }

    let dur = Math.max(1, Math.round(num(c.duration, 1)));
    if (c.kindId === 'risefall' && dur < 2) dur = 2; // Rise/Fall needs at least 2 ticks

    const stakeNow = stakeRef.current;
    knownRef.current = new Set(openTradesRef.current.map((t) => t.contract_id));
    activeRef.current = null;
    waitingRef.current = true;

    log(`Placing ${opt.contract}${barrier ? ` (digit ${barrier})` : ''} on ${c.symbol} — $${stakeNow.toFixed(2)}`, 'buy');
    placeTrade({ symbol: c.symbol, contractType: opt.contract, stake: stakeNow, duration: dur, durationUnit: 't', barrier });

    // If Deriv never answers, say so and stop instead of silently doing nothing or double-trading
    if (watchdogRef.current) clearTimeout(watchdogRef.current);
    watchdogRef.current = setTimeout(() => {
      if (runningRef.current && waitingRef.current && activeRef.current === null) {
        stopRun('No answer from Deriv for this trade — bot stopped. Check your connection and balance, then Run again.', 'loss');
      }
    }, 15000);
  };

  /* ---------------------------------------------------------------- */
  /* Watch the open trades: find our new contract, then its result      */
  /* ---------------------------------------------------------------- */
  useEffect(() => {
    if (!runningRef.current) return;

    // 1) our trade just appeared
    if (waitingRef.current && activeRef.current === null) {
      const fresh = openTrades.find((t) => !knownRef.current.has(t.contract_id));
      if (fresh) {
        activeRef.current = fresh.contract_id;
        waitingRef.current = false;
        if (watchdogRef.current) clearTimeout(watchdogRef.current);
        setSessionIds((prev) => [fresh.contract_id, ...prev]);
        setStats((prev) => ({ ...prev, runs: prev.runs + 1 }));
      }
    }

    // 2) our trade finished
    const id = activeRef.current;
    if (id === null) return;
    const t = openTrades.find((x) => x.contract_id === id);
    if (!t || !t.is_sold || processedRef.current.has(id)) return;
    processedRef.current.add(id);
    activeRef.current = null;

    const won = t.profit > 0;
    sessionPlRef.current = r2(sessionPlRef.current + t.profit);
    setStats((prev) => ({
      runs: prev.runs,
      wins: prev.wins + (won ? 1 : 0),
      losses: prev.losses + (won ? 0 : 1),
      totalStake: r2(prev.totalStake + t.buy_price),
      totalPayout: won ? r2(prev.totalPayout + t.buy_price + t.profit) : prev.totalPayout,
      pl: r2(prev.pl + t.profit),
    }));

    const next = computeNextStake(won, t.profit);
    stakeRef.current = next;
    setNextStakeShown(next);
    log(
      won ? `✓ Won +$${t.profit.toFixed(2)} — next stake $${next.toFixed(2)}` : `✗ Lost -$${Math.abs(t.profit).toFixed(2)} — next stake $${next.toFixed(2)}`,
      won ? 'profit' : 'loss'
    );

    const c = cfg.current;
    const tp = num(c.profitLimit, 0);
    const sl = num(c.lossLimit, 0);
    if (tp > 0 && sessionPlRef.current >= tp) return stopRun(`🎯 Profit threshold reached (+$${sessionPlRef.current.toFixed(2)}) — bot stopped`, 'profit');
    if (sl > 0 && sessionPlRef.current <= -sl) return stopRun(`Loss threshold reached (-$${Math.abs(sessionPlRef.current).toFixed(2)}) — bot stopped`, 'loss');

    if (nextTimerRef.current) clearTimeout(nextTimerRef.current);
    nextTimerRef.current = setTimeout(tradeNow, 150);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTrades]);

  /* ---------------------------------------------------------------- */
  /* Run / Stop                                                        */
  /* ---------------------------------------------------------------- */
  const startRun = () => {
    if (!authorized) {
      alert('Please log in to run the bot.');
      return;
    }
    const base = num(stake, 0);
    if (base < MIN_STAKE) {
      alert(`Initial stake must be at least $${MIN_STAKE}.`);
      return;
    }
    baseRef.current = r2(base);
    stakeRef.current = r2(base);
    sessionPlRef.current = 0;
    grindPlRef.current = 0;
    seqIdxRef.current = 0;
    activeRef.current = null;
    waitingRef.current = false;
    processedRef.current = new Set(openTradesRef.current.map((t) => t.contract_id));
    knownRef.current = new Set(openTradesRef.current.map((t) => t.contract_id));
    setStats(EMPTY_STATS);
    setSessionIds([]);
    setNextStakeShown(r2(base));
    runningRef.current = true;
    setRunning(true);
    log(`Bot started — ${strategy.name}, first stake $${base.toFixed(2)}`, 'info');
    tradeNow();
  };

  const stopByUser = () => {
    const stillOpen = activeRef.current !== null || waitingRef.current;
    stopRun(stillOpen ? 'Bot stopped — the trade already placed will still finish' : 'Bot stopped by user');
  };

  const toggleRun = () => (runningRef.current ? stopByUser() : startRun());

  // the Run bar at the bottom of phones sends this event
  useEffect(() => {
    const handler = () => toggleRun();
    window.addEventListener('sfx-toggle-run', handler);
    return () => window.removeEventListener('sfx-toggle-run', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorized]);

  const resetReport = () => {
    setStats(EMPTY_STATS);
    setJournal([]);
    setSessionIds([]);
    setNextStakeShown(null);
  };

  const sessionTrades = openTrades.filter((t) => sessionIds.includes(t.contract_id));

  /* ---------------------------------------------------------------- */
  /* UI                                                                */
  /* ---------------------------------------------------------------- */
  const field = 'w-full bg-white border border-gray-300 rounded-md px-3 py-2 text-sm text-gray-800 outline-none focus:border-blue-500 disabled:bg-gray-100';
  const label = 'block text-[11px] font-semibold text-gray-500 mb-1';

  return (
    <div className="min-h-[calc(100vh-56px)] bg-gray-100 pb-40 md:pb-8">
      <div className="max-w-6xl mx-auto p-3 md:p-6 grid lg:grid-cols-[1fr_380px] gap-4">
        {/* ---------- left: strategy + settings ---------- */}
        <div className="space-y-4">
          <div className="bg-white rounded-xl shadow-sm p-4">
            <h1 className="text-lg font-bold text-[#0b1c3f]">Quick strategy</h1>
            <p className="text-xs text-gray-500 mb-3">Pick a money-management plan, set your trade, press Run.</p>
            <div className="grid sm:grid-cols-2 gap-2">
              {STRATEGIES.map((s) => (
                <button
                  key={s.id}
                  disabled={running}
                  onClick={() => setStrategyId(s.id)}
                  className={`text-left rounded-lg border p-3 transition disabled:opacity-60 ${
                    strategyId === s.id ? 'border-blue-600 bg-blue-50' : 'border-gray-200 hover:border-gray-300 bg-white'
                  }`}
                >
                  <div className={`text-sm font-semibold ${strategyId === s.id ? 'text-blue-700' : 'text-gray-800'}`}>{s.name}</div>
                  <div className="text-[11px] text-gray-500 mt-0.5 leading-snug">{s.blurb}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl shadow-sm p-4">
            <div className="text-sm font-semibold text-[#0b1c3f] mb-3">Trade settings</div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className={label}>Market</label>
                <select className={field} disabled={running} value={symbol} onChange={(e) => setSymbol(e.target.value)}>
                  {groups.map((g) => (
                    <optgroup key={g.group} label={g.group}>
                      {g.options.map((o) => (
                        <option key={o.symbol} value={o.symbol}>
                          {o.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div>
                <label className={label}>Trade type</label>
                <select className={field} disabled={running} value={kindId} onChange={(e) => setKindId(e.target.value as TradeKind)}>
                  {TRADE_KINDS.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={label}>Purchase</label>
                <select className={field} disabled={running} value={purchase} onChange={(e) => setPurchase(e.target.value)}>
                  {kind.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              {kind.needsDigit && (
                <div>
                  <label className={label}>Last digit prediction (0-9)</label>
                  <input className={field} disabled={running} type="number" min={0} max={9} value={digit} onChange={(e) => setDigit(e.target.value)} />
                </div>
              )}
              <div>
                <label className={label}>Duration (ticks)</label>
                <input className={field} disabled={running} type="number" min={1} max={10} value={duration} onChange={(e) => setDuration(e.target.value)} />
              </div>
              <div>
                <label className={label}>Initial stake (USD)</label>
                <input className={field} disabled={running} type="number" min={MIN_STAKE} step="0.01" value={stake} onChange={(e) => setStake(e.target.value)} />
              </div>
              {strategy.param !== 'none' && (
                <div>
                  <label className={label}>{strategy.paramLabel}</label>
                  <input className={field} disabled={running} type="number" min={1} step="0.1" value={param} onChange={(e) => setParam(e.target.value)} />
                </div>
              )}
              <div>
                <label className={label}>Profit threshold (USD, stops the bot)</label>
                <input className={field} disabled={running} type="number" min={0} step="0.01" value={profitLimit} onChange={(e) => setProfitLimit(e.target.value)} />
              </div>
              <div>
                <label className={label}>Loss threshold (USD, stops the bot)</label>
                <input className={field} disabled={running} type="number" min={0} step="0.01" value={lossLimit} onChange={(e) => setLossLimit(e.target.value)} />
              </div>
              <div className="sm:col-span-2 flex items-center gap-3 flex-wrap">
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="checkbox" className="w-4 h-4 accent-blue-600" disabled={running} checked={useMax} onChange={(e) => setUseMax(e.target.checked)} />
                  Max stake (go back to the first stake if the next stake is higher)
                </label>
                {useMax && (
                  <input className={`${field} !w-28`} disabled={running} type="number" min={MIN_STAKE} step="0.01" value={maxStake} onChange={(e) => setMaxStake(e.target.value)} />
                )}
              </div>
            </div>

            <div className="mt-4 flex items-center gap-3">
              <button
                onClick={toggleRun}
                className={`${running ? 'bg-red-500 hover:bg-red-600' : 'bg-teal-500 hover:bg-teal-600'} text-white font-semibold text-sm px-6 py-2.5 rounded-md transition`}
              >
                {running ? '■ Stop' : '▶ Run'}
              </button>
              <div className="text-xs text-gray-500">
                {running ? `Running — ${stats.runs} runs${nextStakeShown ? `, next stake $${nextStakeShown.toFixed(2)}` : ''}` : authorized ? 'Not running' : 'Log in to run'}
              </div>
            </div>
            <p className="mt-3 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">
              Staking plans do not change your odds. A losing streak can use up your balance fast, so test on your demo account first and set a loss threshold.
            </p>
          </div>
        </div>

        {/* ---------- right: report ---------- */}
        <div className="bg-white rounded-xl shadow-sm overflow-hidden h-fit">
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
            <div className="text-sm font-semibold text-[#0b1c3f]">Report</div>
            <button onClick={resetReport} className="text-xs px-3 py-1.5 border border-gray-300 rounded font-medium text-gray-700 hover:bg-gray-50">
              Reset
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center px-4 py-3 border-b border-gray-100">
            <Stat label="Total stake" value={`${stats.totalStake.toFixed(2)} USD`} />
            <Stat label="Total payout" value={`${stats.totalPayout.toFixed(2)} USD`} />
            <Stat label="No. of runs" value={String(stats.runs)} />
            <Stat label="Contracts lost" value={String(stats.losses)} />
            <Stat label="Contracts won" value={String(stats.wins)} />
            <Stat label="Total profit/loss" value={`${stats.pl.toFixed(2)} USD`} tone={stats.pl > 0 ? 'green' : stats.pl < 0 ? 'red' : 'none'} />
          </div>

          <div className="px-4 pt-3 text-[11px] font-semibold text-gray-500">Transactions</div>
          <div className="max-h-56 overflow-y-auto">
            {sessionTrades.length === 0 ? (
              <div className="text-center text-gray-400 text-xs py-6">No transactions yet</div>
            ) : (
              sessionTrades.map((t) => {
                const won = t.is_sold && t.profit > 0;
                const lost = t.is_sold && t.profit <= 0;
                return (
                  <div key={t.contract_id} className="px-4 py-2 border-b border-gray-50 flex items-center justify-between text-[11px]">
                    <div>
                      <div className="font-medium text-gray-700">{t.contract_type}</div>
                      <div className="font-mono text-gray-400">
                        {t.entry_display ?? t.entry_spot ?? '—'} → {t.is_sold ? t.exit_display ?? t.current_spot ?? '—' : '…'}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-gray-700">{t.buy_price.toFixed(2)} USD</div>
                      <div className={`font-mono font-semibold ${won ? 'text-green-600' : lost ? 'text-red-600' : 'text-gray-400'}`}>
                        {t.is_sold ? `${t.profit >= 0 ? '+' : ''}${t.profit.toFixed(2)}` : 'open'}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="px-4 pt-3 text-[11px] font-semibold text-gray-500">Journal</div>
          <div className="max-h-56 overflow-y-auto px-4 pb-3">
            {journal.length === 0 ? (
              <div className="text-center text-gray-400 text-xs py-6">Journal empty</div>
            ) : (
              journal.map((j, i) => (
                <div key={i} className="border-b border-gray-50 py-1.5 text-xs">
                  <span className="text-[9px] text-gray-400 font-mono mr-2">{j.time}</span>
                  <span className={j.kind === 'profit' ? 'text-green-600' : j.kind === 'loss' ? 'text-red-600' : j.kind === 'buy' ? 'text-[#0b1c3f]' : 'text-gray-500'}>{j.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, tone = 'none' }: { label: string; value: string; tone?: 'none' | 'green' | 'red' }) {
  const color = tone === 'green' ? 'text-green-600' : tone === 'red' ? 'text-red-600' : 'text-[#0b1c3f]';
  return (
    <div>
      <div className="text-gray-500 font-medium text-[10px]">{label}</div>
      <div className={`font-semibold mt-1 text-xs ${color}`}>{value}</div>
    </div>
  );
}