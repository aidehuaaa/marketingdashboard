import { useEffect, useState } from "react";
import { AlertTriangle, Check, Eye, EyeOff, Loader2, Settings, Sparkles, X } from "lucide-react";
import {
  analyzeStock, clearAiSettings, collectStockAnalysisData, DEFAULT_AI_SETTINGS,
  loadAiSettings, saveAiSettings, testAiConnection, type AiAnalysisResult, type AiSettings,
} from "@/lib/ai";

interface Props { code: string; name: string; onClose: () => void; }

const sections: { key: keyof AiAnalysisResult; label: string }[] = [
  { key: "summary", label: "摘要" }, { key: "fundamentals", label: "基本面" },
  { key: "technical", label: "技术面" }, { key: "capital", label: "资金面" },
  { key: "news", label: "新闻影响" }, { key: "buyPoint", label: "参考买点" },
  { key: "sellPoint", label: "参考卖点" }, { key: "riskControl", label: "止盈止损 / 失效条件" },
  { key: "risks", label: "风险因素" }, { key: "conclusion", label: "综合结论" },
];

export function StockAiAnalysis({ code, name, onClose }: Props) {
  const [settings, setSettings] = useState<AiSettings>(loadAiSettings);
  const [showKey, setShowKey] = useState(false);
  const [showSettings, setShowSettings] = useState(!loadAiSettings().apiKey);
  const [busy, setBusy] = useState<"test" | "analyze" | null>(null);
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<AiAnalysisResult | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const update = (patch: Partial<AiSettings>) => setSettings((current) => ({ ...current, ...patch }));
  const persist = () => { saveAiSettings(settings); setMessage("设置已保存在当前浏览器"); };

  const test = async () => {
    setBusy("test"); setMessage("");
    try { saveAiSettings(settings); setMessage(`连接测试：${await testAiConnection(settings)}`); }
    catch (error) { setMessage(error instanceof Error ? error.message : "连接测试失败"); }
    finally { setBusy(null); }
  };

  const analyze = async () => {
    setBusy("analyze"); setMessage(""); setResult(null);
    try { saveAiSettings(settings); setResult(await analyzeStock(settings, await collectStockAnalysisData(code))); }
    catch (error) { setMessage(error instanceof Error ? error.message : "分析失败"); }
    finally { setBusy(null); }
  };

  const clear = () => { clearAiSettings(); setSettings(DEFAULT_AI_SETTINGS); setMessage("已清除本浏览器中的 AI 设置"); };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-3" role="dialog" aria-modal="true" aria-label="AI 个股分析">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-cyan-500/30 bg-db-panel shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-db-border/50 px-3 py-2">
          <div className="flex items-center gap-2"><Sparkles size={15} className="text-cyan-300" /><span className="text-body font-semibold text-db-primary">AI 个股分析</span><span className="text-meta text-db-muted">{name} · {code}</span></div>
          <div className="flex items-center gap-1"><button onClick={() => setShowSettings((v) => !v)} className="rounded p-1 text-db-muted hover:bg-db-subtle hover:text-cyan-300" title="AI 设置"><Settings size={15} /></button><button onClick={onClose} className="rounded p-1 text-db-muted hover:bg-db-subtle hover:text-db-primary" title="关闭"><X size={16} /></button></div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {showSettings && <div className="mb-3 rounded border border-db-border/50 bg-db-subtle/30 p-2.5">
            <div className="mb-2 flex items-center justify-between"><span className="text-meta font-semibold text-db-secondary">浏览器 AI 设置</span><span className="text-micro text-emerald-300">仅保存在本机 localStorage</span></div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="text-caption text-db-muted">Provider<input value={settings.provider} onChange={(e) => update({ provider: e.target.value })} className="mt-1 h-7 w-full rounded border border-db-border/60 bg-db-panel px-2 text-body text-db-primary outline-none focus:border-cyan-500/60" placeholder="OpenAI-compatible" /></label>
              <label className="text-caption text-db-muted">Model<input value={settings.model} onChange={(e) => update({ model: e.target.value })} className="mt-1 h-7 w-full rounded border border-db-border/60 bg-db-panel px-2 text-body text-db-primary outline-none focus:border-cyan-500/60" placeholder="例如 deepseek-chat" /></label>
            </div>
            <label className="mt-2 block text-caption text-db-muted">Base URL<input value={settings.baseUrl} onChange={(e) => update({ baseUrl: e.target.value })} className="mt-1 h-7 w-full rounded border border-db-border/60 bg-db-panel px-2 text-body text-db-primary outline-none focus:border-cyan-500/60" placeholder="https://api.example.com/v1" /></label>
            <label className="mt-2 block text-caption text-db-muted">API Key<div className="relative mt-1"><input type={showKey ? "text" : "password"} value={settings.apiKey} onChange={(e) => update({ apiKey: e.target.value })} className="h-7 w-full rounded border border-db-border/60 bg-db-panel px-2 pr-8 text-body text-db-primary outline-none focus:border-cyan-500/60" placeholder="sk-…" autoComplete="off" /><button type="button" onClick={() => setShowKey((v) => !v)} className="absolute right-1 top-1 p-1 text-db-muted" title={showKey ? "隐藏 Key" : "显示 Key"}>{showKey ? <EyeOff size={14} /> : <Eye size={14} />}</button></div></label>
            <div className="mt-2 flex flex-wrap gap-1.5"><button onClick={persist} className="inline-flex items-center gap-1 rounded bg-cyan-500/15 px-2 py-1 text-caption text-cyan-200 hover:bg-cyan-500/25"><Check size={13} />保存设置</button><button onClick={test} disabled={busy !== null} className="rounded border border-db-border/60 px-2 py-1 text-caption text-db-secondary hover:border-cyan-500/50 disabled:opacity-50">{busy === "test" ? "测试中…" : "测试连接"}</button><button onClick={clear} className="rounded border border-rose-500/30 px-2 py-1 text-caption text-rose-300 hover:bg-rose-500/10">清除 Key</button></div>
            <p className="mt-2 text-micro leading-relaxed text-db-faint">Key 会直接从浏览器发送到你填写的 AI 服务商，不经过本项目服务器。浏览器扩展、共享电脑或恶意脚本仍可能读取本地 Key，请只使用你信任的环境。</p>
          </div>}
          <div className="mb-3 flex items-center justify-between gap-2 rounded border border-amber-500/25 bg-amber-500/5 px-2.5 py-2"><div className="flex min-w-0 items-start gap-1.5 text-caption leading-relaxed text-amber-200/80"><AlertTriangle size={14} className="mt-0.5 shrink-0" /><span>分析仅基于当前取得的数据，不构成投资建议，也不保证收益。</span></div><button onClick={analyze} disabled={busy !== null} className="inline-flex shrink-0 items-center gap-1 rounded bg-cyan-500/15 px-2 py-1 text-caption text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50">{busy === "analyze" ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}{busy === "analyze" ? "分析中…" : "开始分析"}</button></div>
          {message && <div className="mb-3 rounded border border-db-border/50 bg-db-subtle/30 px-2.5 py-2 text-caption text-db-secondary">{message}</div>}
          {!result && !busy && <div className="py-12 text-center text-meta text-db-faint">填写并测试 AI 设置后，点击“开始分析”</div>}
          {busy === "analyze" && <div className="py-12 text-center text-meta text-cyan-200/70">正在汇总分时、日K、周K、均线、财报、资金流和新闻…</div>}
          {result && <div className="space-y-2">{sections.map(({ key, label }) => result[key] && <section key={key} className="rounded border border-db-border/40 bg-db-subtle/20 p-2.5"><h3 className="mb-1 text-meta font-semibold text-cyan-200">{label}</h3><p className="whitespace-pre-wrap text-body leading-relaxed text-db-secondary">{result[key]}</p></section>)}</div>}
        </div>
      </div>
    </div>
  );
}


