import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import { AuthWsProvider } from './lib/auth-ws-context';
import Landing from './pages/Landing';
import Dashboard from './pages/Dashboard';
import BotBuilder from './pages/BotBuilder';
import QuickStrategy from './pages/QuickStrategy';
import TradingBots from './pages/TradingBots';
import BulkTrader from './pages/BulkTrader';
import AnalysisTool from './pages/AnalysisTool';
import Charts from './pages/Charts';
import TradingView from './pages/TradingView';
import Reports from './pages/Reports';
import ManualTrader from './pages/ManualTrader';
import CopyTrading from './pages/CopyTrading';
import Cashier from './pages/Cashier';

export default function App() {
  return (
    <AuthWsProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Landing />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/bot_builder" element={<BotBuilder />} />
            <Route path="/quick_strategy" element={<QuickStrategy />} />
            <Route path="/trading_bots" element={<TradingBots />} />
            <Route path="/bulk_trader" element={<BulkTrader />} />
            <Route path="/analysis_tool" element={<AnalysisTool />} />
            <Route path="/charts" element={<Charts />} />
            <Route path="/tradingview" element={<TradingView />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/manual_trader" element={<ManualTrader />} />
            <Route path="/copy_trading" element={<CopyTrading />} />
            <Route path="/cashier" element={<Cashier />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthWsProvider>
  );
}