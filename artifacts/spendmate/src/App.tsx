import { useState, useEffect, useCallback, createContext, useContext, useRef, useMemo } from "react";
import "./index.css";

// ─── PWA Install Hook ─────────────────────────────────────────────────────────

function useInstallPrompt() {
  const promptRef = useRef<any>(null);
  const [canInstall, setCanInstall] = useState(false);
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); promptRef.current = e; setCanInstall(true); };
    const onInstalled = () => { promptRef.current = null; setCanInstall(false); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  const install = useCallback(async () => {
    if (!promptRef.current) return;
    promptRef.current.prompt();
    const { outcome } = await promptRef.current.userChoice;
    if (outcome === "accepted") { promptRef.current = null; setCanInstall(false); }
  }, []);
  return { canInstall, install };
}

// ─── Constants ────────────────────────────────────────────────────────────────

const CATEGORIES = ["Food", "Travel", "Shopping", "Bills", "Others"] as const;
type Category = (typeof CATEGORIES)[number];

const CAT_ICONS: Record<Category, string> = { Food: "🍽️", Travel: "✈️", Shopping: "🛍️", Bills: "📄", Others: "📦" };
const CAT_COLORS: Record<Category, string> = { Food: "#3b82f6", Travel: "#8b5cf6", Shopping: "#ec4899", Bills: "#f59e0b", Others: "#6b7280" };

const INCOME_CATEGORIES = ["Salary", "Tuition", "Business", "Freelance", "Gift", "Other"] as const;
type IncomeCategory = (typeof INCOME_CATEGORIES)[number];
const INCOME_ICONS: Record<IncomeCategory, string> = { Salary: "💼", Tuition: "📚", Business: "🏢", Freelance: "💻", Gift: "🎁", Other: "💵" };
const INCOME_COLORS: Record<IncomeCategory, string> = { Salary: "#16a34a", Tuition: "#3b82f6", Business: "#8b5cf6", Freelance: "#f59e0b", Gift: "#ec4899", Other: "#6b7280" };

const CURRENCIES = [
  { label: "₹ INR", symbol: "₹", code: "INR" },
  { label: "$ USD", symbol: "$", code: "USD" },
  { label: "€ EUR", symbol: "€", code: "EUR" },
  { label: "£ GBP", symbol: "£", code: "GBP" },
] as const;
type CurrencyCode = "INR" | "USD" | "EUR" | "GBP";

const APP_VERSION = "2.1.0";
const SOUND_ENABLED_KEY = "spendmate_sound_enabled";

// ─── Types ────────────────────────────────────────────────────────────────────

interface Expense { id: string; amount: number; category: Category; note: string; date: string; }
interface Income { id: string; amount: number; category: IncomeCategory; source: string; note: string; date: string; }
interface Profile { name: string; currency: CurrencyCode; avatar: string; }

// ─── Storage ──────────────────────────────────────────────────────────────────

const KEYS = { expenses: "spendmate_expenses", income: "spendmate_income", profile: "spendmate_profile", darkMode: "spendmate_dark" };
function load<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
}
function save(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* quota exceeded — ignore */ } }

// ─── Contexts ─────────────────────────────────────────────────────────────────

const ThemeCtx = createContext({ dark: false, toggle: () => {} });
const ProfileCtx = createContext<{ profile: Profile; setProfile: (p: Profile) => void }>({
  profile: { name: "", currency: "INR", avatar: "" }, setProfile: () => {},
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function monthPrefix() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function fmtDate(s: string) {
  return new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
function fmtAmt(n: number, symbol: string) {
  return `${symbol}${n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}
function sym(code: CurrencyCode) { return CURRENCIES.find(c => c.code === code)?.symbol ?? "₹"; }

type View = "income" | "home" | "summary" | "incomeSummary" | "borrowlend" | "profile";

// ─── App Root ─────────────────────────────────────────────────────────────────

export default function App() {
  const [dark, setDark] = useState<boolean>(() => load(KEYS.darkMode, false));
  const [profile, setProfileState] = useState<Profile>(() => load<Profile>(KEYS.profile, { name: "", currency: "INR", avatar: "" }));
  const setProfile = (p: Profile) => { setProfileState(p); save(KEYS.profile, p); };
  const toggleDark = () => setDark(d => { save(KEYS.darkMode, !d); return !d; });
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);
  return (
    <ThemeCtx.Provider value={{ dark, toggle: toggleDark }}>
      <ProfileCtx.Provider value={{ profile, setProfile }}>
        <Main />
      </ProfileCtx.Provider>
    </ThemeCtx.Provider>
  );
}

// ─── Main Shell ───────────────────────────────────────────────────────────────

function Main() {
  const { dark } = useContext(ThemeCtx);
  const [expenses, setExpenses] = useState<Expense[]>(() => load<Expense[]>(KEYS.expenses, []));
  const [income, setIncome] = useState<Income[]>(() => load<Income[]>(KEYS.income, []));
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => load(SOUND_ENABLED_KEY, true));
  const [view, setView] = useState<View>("home");
  const [showAdd, setShowAdd] = useState(false);
  const [editTarget, setEditTarget] = useState<Expense | null>(null);
  const [showAddIncome, setShowAddIncome] = useState(false);
  const [editIncomeTarget, setEditIncomeTarget] = useState<Income | null>(null);
  const [blClearKey, setBlClearKey] = useState(0);
  const { canInstall, install } = useInstallPrompt();
  const audioContextRef = useRef<AudioContext | null>(null);

  useEffect(() => { save(KEYS.expenses, expenses); }, [expenses]);
  useEffect(() => { save(KEYS.income, income); }, [income]);

  const playClickSound = useCallback(() => {
    try {
      if (!audioContextRef.current) audioContextRef.current = new AudioContext();
      const audioContext = audioContextRef.current;
      if (audioContext.state === "suspended") void audioContext.resume();
      const now = audioContext.currentTime;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(660, now);
      oscillator.frequency.exponentialRampToValueAtTime(500, now + 0.055);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.035, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.08);
    } catch {
      // Keep app interactions working if audio is unavailable in the browser.
    }
  }, []);

  const toggleSound = () => {
    const next = !soundEnabled;
    save(SOUND_ENABLED_KEY, next);
    setSoundEnabled(next);
    if (next) playClickSound();
  };

  const addExpense = useCallback((e: Expense) => { setExpenses(prev => [e, ...prev]); setShowAdd(false); }, []);
  const updateExpense = useCallback((updated: Expense) => {
    setExpenses(prev => prev.map(e => e.id === updated.id ? updated : e));
    setEditTarget(null);
  }, []);
  const deleteExpense = useCallback((id: string) => { setExpenses(prev => prev.filter(e => e.id !== id)); }, []);
  const addIncome = useCallback((entry: Income) => { setIncome(prev => [entry, ...prev]); setShowAddIncome(false); }, []);
  const updateIncome = useCallback((updated: Income) => {
    setIncome(prev => prev.map(entry => entry.id === updated.id ? updated : entry));
    setEditIncomeTarget(null);
  }, []);
  const deleteIncome = useCallback((id: string) => { setIncome(prev => prev.filter(entry => entry.id !== id)); }, []);
  const clearAll = useCallback(() => {
    setExpenses([]);
    setIncome([]);
    save(BL_KEY, []);
    save(KEYS.income, []);
    setBlClearKey(k => k + 1);
  }, []);

  const bg = dark ? "#0f172a" : "#f1f5f9";
  const text = dark ? "#f1f5f9" : "#0f172a";

  return (
    <div
      onClickCapture={event => {
        if (!soundEnabled) return;
        const target = event.target;
        if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']")) return;
        playClickSound();
      }}
      style={{ minHeight: "100vh", background: bg, color: text, fontFamily: "'Inter', system-ui, sans-serif", transition: "background 0.2s, color 0.2s" }}
    >
      <div style={{ maxWidth: 480, margin: "0 auto", paddingBottom: 80 }}>
        <div style={{ height: 42, display: "flex", justifyContent: "flex-end", alignItems: "center", padding: "0 16px", boxSizing: "border-box" }}>
          <button
            type="button"
            onClick={toggleSound}
            aria-label={soundEnabled ? "Turn sound off" : "Turn sound on"}
            aria-pressed={soundEnabled}
            title={soundEnabled ? "Sound is on — click to mute" : "Sound is off — click to enable"}
            style={{
              width: 34, height: 34, display: "flex", alignItems: "center", justifyContent: "center",
              border: `1px solid ${dark ? "#475569" : "#dbe3ee"}`, borderRadius: 11,
              background: dark ? "#1e293b" : "#ffffff", color: dark ? "#f1f5f9" : "#334155",
              fontSize: 17, cursor: "pointer", boxShadow: "0 2px 8px rgba(15,23,42,0.08)",
            }}
          >
            {soundEnabled ? "🔊" : "🔇"}
          </button>
        </div>
        {view === "income" && (
          <IncomePage
            income={income}
            expenses={expenses}
            onDelete={deleteIncome}
            onEdit={entry => setEditIncomeTarget(entry)}
            onOpenAdd={() => setShowAddIncome(true)}
            onNavigate={setView}
            dark={dark}
            canInstall={canInstall}
            onInstall={install}
          />
        )}
        {view === "home" && (
          <HomePage
            expenses={expenses}
            onDelete={deleteExpense}
            onEdit={e => setEditTarget(e)}
            onOpenAdd={() => setShowAdd(true)}
            onNavigate={setView}
            dark={dark}
            canInstall={canInstall}
            onInstall={install}
          />
        )}
        {view === "summary" && <SummaryPage expenses={expenses} dark={dark} />}
        {view === "incomeSummary" && <IncomeSummaryPage income={income} dark={dark} />}
        {view === "borrowlend" && <BorrowLendPage key={blClearKey} dark={dark} onNavigate={setView} />}
        {view === "profile" && <ProfilePage dark={dark} onClearAll={clearAll} />}
      </div>

      <BottomNav view={view} onNav={setView} dark={dark} />

      {/* FAB */}
      {(view === "home" || view === "income") && (
        <div style={{ position: "fixed", bottom: 80, right: "max(16px, calc(50vw - 224px))", zIndex: 50 }}>
          <button onClick={() => view === "income" ? setShowAddIncome(true) : setShowAdd(true)} style={{
            width: 52, height: 52, borderRadius: "50%",
            background: "linear-gradient(135deg, #2563eb, #16a34a)",
            color: "#fff", border: "none", fontSize: 24,
            cursor: "pointer", boxShadow: "0 6px 20px rgba(37,99,235,0.45)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>+</button>
        </div>
      )}

      {showAdd && <ExpenseModal dark={dark} onSave={addExpense} onClose={() => setShowAdd(false)} />}
      {editTarget && <ExpenseModal dark={dark} expense={editTarget} onSave={updateExpense} onClose={() => setEditTarget(null)} />}
      {showAddIncome && <IncomeModal dark={dark} onSave={addIncome} onClose={() => setShowAddIncome(false)} />}
      {editIncomeTarget && <IncomeModal dark={dark} income={editIncomeTarget} onSave={updateIncome} onClose={() => setEditIncomeTarget(null)} />}
    </div>
  );
}

// ─── Bottom Nav (3 tabs) ──────────────────────────────────────────────────────

function BottomNav({ view, onNav, dark }: { view: View; onNav: (v: View) => void; dark: boolean }) {
  const navBg = dark ? "#1e293b" : "#ffffff";
  const border = dark ? "1px solid #334155" : "1px solid #e2e8f0";
  const items: { v: View; icon: string; label: string }[] = [
    { v: "income", icon: "💰", label: "Income" },
    { v: "home", icon: "💸", label: "Expense" },
    { v: "borrowlend", icon: "🤝", label: "Lend" },
  ];
  return (
    <nav style={{
      position: "fixed", bottom: 0, left: 0, right: 0, background: navBg,
      borderTop: border, display: "flex", justifyContent: "space-around",
      padding: "8px 0 14px", zIndex: 40, boxShadow: "0 -2px 16px rgba(0,0,0,0.08)",
    }}>
      {items.map(item => {
        const active = view === item.v
          || (item.v === "income" && view === "incomeSummary")
          || (item.v === "home" && view === "summary");
        const activeColor = item.v === "borrowlend" ? "#7c3aed" : item.v === "income" ? "#16a34a" : "#2563eb";
        return (
          <button key={item.v} onClick={() => onNav(item.v)} style={{
            background: "none", border: "none", cursor: "pointer",
            display: "flex", flexDirection: "column", alignItems: "center", gap: 2, padding: "4px 10px",
          }}>
            <span style={{ fontSize: 20 }}>{item.icon}</span>
            <span style={{ fontSize: 9, fontWeight: active ? 700 : 500, color: active ? activeColor : (dark ? "#94a3b8" : "#64748b") }}>
              {item.label}
            </span>
            {active && <div style={{ width: 4, height: 4, borderRadius: "50%", background: activeColor }} />}
          </button>
        );
      })}
    </nav>
  );
}

// ─── Home Page ────────────────────────────────────────────────────────────────

function HomePage({ expenses, onDelete, onEdit, onOpenAdd, onNavigate, dark, canInstall, onInstall }: {
  expenses: Expense[]; onDelete: (id: string) => void; onEdit: (e: Expense) => void;
  onOpenAdd: () => void; onNavigate: (v: View) => void; dark: boolean; canInstall: boolean; onInstall: () => void;
}) {
  const { profile } = useContext(ProfileCtx);
  const currency = sym(profile.currency);
  const today = todayStr();
  const mp = monthPrefix();
  const [selected, setSelected] = useState<Expense | null>(null);
  const [searchTerm, setSearchTerm] = useState("");

  const todayTotal = expenses.filter(e => e.date === today).reduce((s, e) => s + e.amount, 0);
  const monthTotal = expenses.filter(e => e.date.startsWith(mp)).reduce((s, e) => s + e.amount, 0);
  const sorted = [...expenses].sort((a, b) => b.date.localeCompare(a.date));
  const filtered = searchTerm.trim()
    ? sorted.filter(e => {
        const q = searchTerm.toLowerCase();
        return e.note.toLowerCase().includes(q) || e.category.toLowerCase().includes(q) || String(e.amount).includes(q);
      })
    : sorted;

  const cardBg = dark ? "#1e293b" : "#ffffff";
  const muted = dark ? "#94a3b8" : "#64748b";
  const inputBg = dark ? "#0f172a" : "#f8fafc";
  const inputBorder = dark ? "#334155" : "#e2e8f0";

  return (
    <div>
      {/* Hero Header */}
      <div style={{ background: "linear-gradient(135deg, #1d4ed8 0%, #2563eb 55%, #16a34a 100%)", padding: "28px 20px 52px", color: "#fff" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
          <div>
            <p style={{ fontSize: 12, opacity: 0.75, marginBottom: 2 }}>
              {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
            </p>
            <h1 style={{ fontSize: 21, fontWeight: 800, letterSpacing: "-0.4px" }}>
              {profile.name ? `Hi, ${profile.name} 👋` : "💰 SpendMate"}
            </h1>
            {profile.name && <p style={{ fontSize: 12, opacity: 0.7, marginTop: 2 }}>Track every expense, stay in control</p>}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <button
              onClick={() => onNavigate("summary")}
              aria-label="Open Summary"
              style={{
                display: "flex", alignItems: "center", gap: 4, background: "rgba(255,255,255,0.18)",
                border: "1.5px solid rgba(255,255,255,0.4)", borderRadius: 10, padding: "7px 9px",
                color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
              }}
            >
              <span>📊</span> Summary
            </button>
            {canInstall && (
              <button onClick={onInstall} style={{
                display: "flex", alignItems: "center", gap: 5, background: "rgba(255,255,255,0.18)",
                border: "1.5px solid rgba(255,255,255,0.4)", borderRadius: 10, padding: "7px 11px",
                color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
              }}>
                <span>📲</span> Install
              </button>
            )}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          {[["This Month", monthTotal], ["Today", todayTotal]].map(([label, val]) => (
            <div key={label as string} style={{ background: "rgba(255,255,255,0.15)", borderRadius: 14, padding: "14px 16px", border: "1px solid rgba(255,255,255,0.2)" }}>
              <p style={{ fontSize: 10, opacity: 0.8, marginBottom: 5, textTransform: "uppercase", letterSpacing: "0.5px" }}>{label}</p>
              <p style={{ fontSize: 22, fontWeight: 800, lineHeight: 1 }}>{fmtAmt(val as number, currency)}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Expense list card */}
      <div style={{ padding: "0 16px", position: "relative", top: -24 }}>
        <div style={{ background: cardBg, borderRadius: 16, padding: "16px", boxShadow: "0 4px 20px rgba(0,0,0,0.08)", marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h2 style={{ fontSize: 15, fontWeight: 700 }}>All Expenses</h2>
            <span style={{ fontSize: 12, color: muted, fontWeight: 500 }}>
              {filtered.length}{searchTerm ? ` of ${sorted.length}` : ""} total
            </span>
          </div>

          {/* Search */}
          <div style={{ position: "relative", marginBottom: 14 }}>
            <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", fontSize: 14, pointerEvents: "none" }}>🔍</span>
            <input
              type="text" placeholder="Search by note, category or amount…" value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              style={{
                width: "100%", padding: "10px 34px 10px 34px", borderRadius: 10, fontSize: 13,
                border: `1.5px solid ${inputBorder}`, background: inputBg,
                color: dark ? "#f1f5f9" : "#0f172a", outline: "none", boxSizing: "border-box",
              }}
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm("")} style={{
                position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)",
                background: "none", border: "none", cursor: "pointer", fontSize: 13, color: muted, padding: 2,
              }}>✕</button>
            )}
          </div>

          {sorted.length === 0 ? (
            <EmptyState title="No expenses yet" sub="Tap + to add your first one" icon="💸" />
          ) : filtered.length === 0 ? (
            <EmptyState title="No results" sub="Try a different search term" icon="🔍" />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {filtered.map(e => (
                <ExpenseCard key={e.id} expense={e} currency={currency} onSelect={setSelected} dark={dark} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Detail modal */}
      {selected && (
        <DetailModal
          expense={selected} currency={currency} dark={dark}
          onEdit={e => { setSelected(null); onEdit(e); }}
          onDelete={id => { onDelete(id); setSelected(null); }}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

// ─── Income Page ───────────────────────────────────────────────────────────────

function IncomePage({ income, expenses, onDelete, onEdit, onOpenAdd, onNavigate, dark, canInstall, onInstall }: {
  income: Income[]; expenses: Expense[]; onDelete: (id: string) => void; onEdit: (entry: Income) => void;
  onOpenAdd: () => void; onNavigate: (v: View) => void; dark: boolean; canInstall: boolean; onInstall: () => void;
}) {
  const { profile } = useContext(ProfileCtx);
  const currency = sym(profile.currency);
  const today = todayStr();
  const mp = monthPrefix();
  const [selected, setSelected] = useState<Income | null>(null);
  const [searchTerm, setSearchTerm] = useState("");

  const todayTotal = income.filter(e => e.date === today).reduce((s, e) => s + e.amount, 0);
  const monthTotal = income.filter(e => e.date.startsWith(mp)).reduce((s, e) => s + e.amount, 0);
  const totalIncome = income.reduce((s, e) => s + e.amount, 0);
  const totalExpense = expenses.reduce((s, e) => s + e.amount, 0);
  const balance = totalIncome - totalExpense;
  const heroBackground = balance < 0
    ? "linear-gradient(135deg, #b91c1c 0%, #dc2626 55%, #f59e0b 100%)"
    : "linear-gradient(135deg, #166534 0%, #16a34a 55%, #2563eb 100%)";
  const sorted = [...income].sort((a, b) => b.date.localeCompare(a.date));
  const filtered = searchTerm.trim()
    ? sorted.filter(e => {
        const q = searchTerm.toLowerCase();
        return e.source.toLowerCase().includes(q)
          || e.note.toLowerCase().includes(q)
          || e.category.toLowerCase().includes(q)
          || String(e.amount).includes(q);
      })
    : sorted;

  const cardBg = dark ? "#1e293b" : "#ffffff";
  const muted = dark ? "#94a3b8" : "#64748b";
  const inputBg = dark ? "#0f172a" : "#f8fafc";
  const inputBorder = dark ? "#334155" : "#e2e8f0";

  return (
    <div>
      <div style={{ background: heroBackground, padding: "28px 20px 52px", color: "#fff" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 20 }}>
          <div>
            <p style={{ fontSize: 12, opacity: 0.75, marginBottom: 2 }}>
              {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
            </p>
            <h1 style={{ fontSize: 21, fontWeight: 800, letterSpacing: "-0.4px" }}>
              {profile.name ? `Hi, ${profile.name} 👋` : "💰 Income"}
            </h1>
            {profile.name && <p style={{ fontSize: 12, opacity: 0.7, marginTop: 2 }}>Track every income, grow with intention</p>}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <button onClick={() => onNavigate("incomeSummary")} aria-label="Open Income Summary" style={{
              display: "flex", alignItems: "center", gap: 4, background: "rgba(255,255,255,0.18)",
              border: "1.5px solid rgba(255,255,255,0.4)", borderRadius: 10, padding: "7px 9px",
              color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
            }}>
              <span>📊</span> Summary
            </button>
            {canInstall && (
              <button onClick={onInstall} style={{
                display: "flex", alignItems: "center", gap: 5, background: "rgba(255,255,255,0.18)",
                border: "1.5px solid rgba(255,255,255,0.4)", borderRadius: 10, padding: "7px 11px",
                color: "#fff", fontSize: 11, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
              }}>
                <span>📲</span> Install
              </button>
            )}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          {[["This Month", monthTotal], ["Today", todayTotal]].map(([label, val]) => (
            <div key={label as string} style={{ background: "rgba(255,255,255,0.15)", borderRadius: 14, padding: "14px 16px", border: "1px solid rgba(255,255,255,0.2)" }}>
              <p style={{ fontSize: 10, opacity: 0.8, marginBottom: 5, textTransform: "uppercase", letterSpacing: "0.5px" }}>{label}</p>
              <p style={{ fontSize: 22, fontWeight: 800, lineHeight: 1 }}>{fmtAmt(val as number, currency)}</p>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 12, background: "rgba(255,255,255,0.15)", borderRadius: 14, padding: "12px 16px", border: "1px solid rgba(255,255,255,0.2)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <p style={{ fontSize: 10, opacity: 0.8, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.5px" }}>Balance</p>
            <p style={{ fontSize: 20, fontWeight: 800, lineHeight: 1 }}>{fmtAmt(balance, currency)}</p>
          </div>
          <p style={{ fontSize: 11, opacity: 0.75 }}>Income − Expenses</p>
        </div>
      </div>

      <div style={{ padding: "0 16px", position: "relative", top: -24 }}>
        <div style={{ background: cardBg, borderRadius: 16, padding: "16px", boxShadow: "0 4px 20px rgba(0,0,0,0.08)", marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h2 style={{ fontSize: 15, fontWeight: 700 }}>All Income</h2>
            <span style={{ fontSize: 12, color: muted, fontWeight: 500 }}>
              {filtered.length}{searchTerm ? ` of ${sorted.length}` : ""} total
            </span>
          </div>
          <div style={{ position: "relative", marginBottom: 14 }}>
            <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", fontSize: 14, pointerEvents: "none" }}>🔍</span>
            <input
              type="text" placeholder="Search by source, category or amount…" value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              style={{
                width: "100%", padding: "10px 34px 10px 34px", borderRadius: 10, fontSize: 13,
                border: `1.5px solid ${inputBorder}`, background: inputBg,
                color: dark ? "#f1f5f9" : "#0f172a", outline: "none", boxSizing: "border-box",
              }}
            />
            {searchTerm && (
              <button onClick={() => setSearchTerm("")} style={{
                position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)",
                background: "none", border: "none", cursor: "pointer", fontSize: 13, color: muted, padding: 2,
              }}>✕</button>
            )}
          </div>
          {sorted.length === 0 ? (
            <EmptyState title="No income yet" sub="Tap + to add your first income" icon="💰" />
          ) : filtered.length === 0 ? (
            <EmptyState title="No results" sub="Try a different search term" icon="🔍" />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {filtered.map(entry => (
                <IncomeCard key={entry.id} income={entry} currency={currency} onSelect={setSelected} dark={dark} />
              ))}
            </div>
          )}
        </div>
      </div>

      {selected && (
        <IncomeDetailModal
          income={selected} currency={currency} dark={dark}
          onEdit={entry => { setSelected(null); onEdit(entry); }}
          onDelete={id => { onDelete(id); setSelected(null); }}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

function IncomeCard({ income: entry, currency, onSelect, dark }: { income: Income; currency: string; onSelect: (entry: Income) => void; dark: boolean }) {
  const cardBg = dark ? "#0f172a" : "#f8fafc";
  const border = dark ? "1px solid #334155" : "1px solid #e2e8f0";
  const muted = dark ? "#94a3b8" : "#64748b";
  const color = INCOME_COLORS[entry.category];
  return (
    <div onClick={() => onSelect(entry)} style={{ background: cardBg, borderRadius: 12, padding: "12px 14px", border, display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
      <div style={{ width: 42, height: 42, borderRadius: 11, background: `${color}20`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>
        {INCOME_ICONS[entry.category]}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {entry.source || entry.category}
        </p>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3 }}>
          <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 20, color, background: `${color}20` }}>{entry.category}</span>
          <span style={{ fontSize: 11, color: muted }}>{fmtDate(entry.date)}</span>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: 8 }}>
        <p style={{ fontSize: 15, fontWeight: 800, whiteSpace: "nowrap", color: "#16a34a" }}>+{fmtAmt(entry.amount, currency)}</p>
        <span style={{ fontSize: 12, color: muted }}>›</span>
      </div>
    </div>
  );
}

function IncomeDetailModal({ income: entry, currency, dark, onEdit, onDelete, onClose }: {
  income: Income; currency: string; dark: boolean;
  onEdit: (entry: Income) => void; onDelete: (id: string) => void; onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const modalBg = dark ? "#1e293b" : "#ffffff";
  const muted = dark ? "#94a3b8" : "#64748b";
  const rowBg = dark ? "#0f172a" : "#f8fafc";
  const border = dark ? "1px solid #334155" : "1px solid #e2e8f0";
  const color = INCOME_COLORS[entry.category];

  const handleDelete = () => {
    if (confirming) onDelete(entry.id);
    else { setConfirming(true); setTimeout(() => setConfirming(false), 3000); }
  };

  return (
    <div onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }} style={{
      position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.55)",
      backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-end",
    }}>
      <div style={{ background: modalBg, borderRadius: "22px 22px 0 0", width: "100%", maxWidth: 480, margin: "0 auto", overflowY: "auto", maxHeight: "92vh", boxShadow: "0 -8px 40px rgba(0,0,0,0.2)" }}>
        <div style={{ padding: "14px 20px 0", display: "flex", justifyContent: "center" }}>
          <div style={{ width: 36, height: 4, background: dark ? "#334155" : "#e2e8f0", borderRadius: 2 }} />
        </div>
        <div style={{ margin: "16px 20px", background: `${color}12`, border: `1px solid ${color}30`, borderRadius: 16, padding: "18px", display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 56, height: 56, borderRadius: 14, background: `${color}22`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28, flexShrink: 0 }}>
            {INCOME_ICONS[entry.category]}
          </div>
          <div>
            <p style={{ fontSize: 12, color: muted, marginBottom: 2 }}>Amount received</p>
            <p style={{ fontSize: 30, fontWeight: 800, color, lineHeight: 1 }}>+{fmtAmt(entry.amount, currency)}</p>
          </div>
        </div>
        <div style={{ margin: "0 20px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
          {[
            { icon: "🏷️", label: "Category", value: entry.category, color },
            { icon: "💼", label: "Source", value: entry.source },
            { icon: "📅", label: "Date", value: fmtDate(entry.date) },
            { icon: "📝", label: "Note", value: entry.note || "No note added", italic: !entry.note },
          ].map(row => (
            <div key={row.label} style={{ background: rowBg, border, borderRadius: 10, padding: "11px 14px", display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 17 }}>{row.icon}</span>
              <div>
                <p style={{ fontSize: 10, color: muted, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: 1 }}>{row.label}</p>
                <p style={{ fontSize: 14, fontWeight: row.italic ? 400 : 600, color: row.color ?? (dark ? "#f1f5f9" : "#111827"), fontStyle: row.italic ? "italic" : "normal" }}>{row.value}</p>
              </div>
            </div>
          ))}
        </div>
        <div style={{ padding: "0 20px 34px", display: "flex", gap: 8 }}>
          <button onClick={onClose} style={{ flex: 1, padding: "13px", background: dark ? "#334155" : "#f1f5f9", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: "pointer", color: dark ? "#f1f5f9" : "#374151" }}>Close</button>
          <button onClick={() => onEdit(entry)} style={{ flex: 1, padding: "13px", background: dark ? "#14532d20" : "#f0fdf4", border: "1.5px solid #86efac", borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: "pointer", color: "#16a34a" }}>✏️ Edit</button>
          <button onClick={handleDelete} style={{ flex: 1, padding: "13px", background: confirming ? "#dc2626" : "#fee2e2", border: confirming ? "none" : "1.5px solid #fca5a5", borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: "pointer", color: confirming ? "#fff" : "#dc2626", transition: "all 0.15s" }}>
            {confirming ? "Confirm?" : "🗑️ Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Expense Card ─────────────────────────────────────────────────────────────

function ExpenseCard({ expense: e, currency, onSelect, dark }: { expense: Expense; currency: string; onSelect: (e: Expense) => void; dark: boolean }) {
  const cardBg = dark ? "#0f172a" : "#f8fafc";
  const border = dark ? "1px solid #334155" : "1px solid #e2e8f0";
  const muted = dark ? "#94a3b8" : "#64748b";
  return (
    <div onClick={() => onSelect(e)} style={{ background: cardBg, borderRadius: 12, padding: "12px 14px", border, display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
      <div style={{ width: 42, height: 42, borderRadius: 11, background: `${CAT_COLORS[e.category]}20`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>
        {CAT_ICONS[e.category]}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {e.note || e.category}
        </p>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3 }}>
          <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 20, color: CAT_COLORS[e.category], background: `${CAT_COLORS[e.category]}20` }}>{e.category}</span>
          <span style={{ fontSize: 11, color: muted }}>{fmtDate(e.date)}</span>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: 8 }}>
        <p style={{ fontSize: 15, fontWeight: 800, whiteSpace: "nowrap" }}>{fmtAmt(e.amount, currency)}</p>
        <span style={{ fontSize: 12, color: muted }}>›</span>
      </div>
    </div>
  );
}

// ─── Detail Modal ─────────────────────────────────────────────────────────────

function DetailModal({ expense: e, currency, dark, onEdit, onDelete, onClose }: {
  expense: Expense; currency: string; dark: boolean;
  onEdit: (e: Expense) => void; onDelete: (id: string) => void; onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const modalBg = dark ? "#1e293b" : "#ffffff";
  const muted = dark ? "#94a3b8" : "#64748b";
  const rowBg = dark ? "#0f172a" : "#f8fafc";
  const border = dark ? "1px solid #334155" : "1px solid #e2e8f0";

  const handleDelete = () => {
    if (confirming) { onDelete(e.id); }
    else { setConfirming(true); setTimeout(() => setConfirming(false), 3000); }
  };

  return (
    <div onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }} style={{
      position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.55)",
      backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-end",
    }}>
      <div style={{ background: modalBg, borderRadius: "22px 22px 0 0", width: "100%", maxWidth: 480, margin: "0 auto", overflowY: "auto", maxHeight: "92vh", boxShadow: "0 -8px 40px rgba(0,0,0,0.2)" }}>
        <div style={{ padding: "14px 20px 0", display: "flex", justifyContent: "center" }}>
          <div style={{ width: 36, height: 4, background: dark ? "#334155" : "#e2e8f0", borderRadius: 2 }} />
        </div>
        {/* Hero */}
        <div style={{ margin: "16px 20px", background: `${CAT_COLORS[e.category]}12`, border: `1px solid ${CAT_COLORS[e.category]}30`, borderRadius: 16, padding: "18px", display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 56, height: 56, borderRadius: 14, background: `${CAT_COLORS[e.category]}22`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28, flexShrink: 0 }}>
            {CAT_ICONS[e.category]}
          </div>
          <div>
            <p style={{ fontSize: 12, color: muted, marginBottom: 2 }}>Amount spent</p>
            <p style={{ fontSize: 30, fontWeight: 800, color: CAT_COLORS[e.category], lineHeight: 1 }}>{fmtAmt(e.amount, currency)}</p>
          </div>
        </div>
        {/* Details */}
        <div style={{ margin: "0 20px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
          {[
            { icon: "🏷️", label: "Category", value: e.category, color: CAT_COLORS[e.category] },
            { icon: "📅", label: "Date", value: fmtDate(e.date) },
            { icon: "📝", label: "Note", value: e.note || "No note added", italic: !e.note },
          ].map(row => (
            <div key={row.label} style={{ background: rowBg, border, borderRadius: 10, padding: "11px 14px", display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 17 }}>{row.icon}</span>
              <div>
                <p style={{ fontSize: 10, color: muted, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: 1 }}>{row.label}</p>
                <p style={{ fontSize: 14, fontWeight: row.italic ? 400 : 600, color: row.color ?? (dark ? "#f1f5f9" : "#111827"), fontStyle: row.italic ? "italic" : "normal" }}>{row.value}</p>
              </div>
            </div>
          ))}
        </div>
        {/* Actions */}
        <div style={{ padding: "0 20px 34px", display: "flex", gap: 8 }}>
          <button onClick={onClose} style={{ flex: 1, padding: "13px", background: dark ? "#334155" : "#f1f5f9", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: "pointer", color: dark ? "#f1f5f9" : "#374151" }}>Close</button>
          <button onClick={() => onEdit(e)} style={{ flex: 1, padding: "13px", background: dark ? "#1e3a8a20" : "#eff6ff", border: "1.5px solid #93c5fd", borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: "pointer", color: "#2563eb" }}>✏️ Edit</button>
          <button onClick={handleDelete} style={{ flex: 1, padding: "13px", background: confirming ? "#dc2626" : "#fee2e2", border: confirming ? "none" : "1.5px solid #fca5a5", borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: "pointer", color: confirming ? "#fff" : "#dc2626", transition: "all 0.15s" }}>
            {confirming ? "Confirm?" : "🗑️ Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Add / Edit Expense Modal ─────────────────────────────────────────────────

function ExpenseModal({ dark, expense, onSave, onClose }: {
  dark: boolean; expense?: Expense; onSave: (e: Expense) => void; onClose: () => void;
}) {
  const isEdit = !!expense;
  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [category, setCategory] = useState<Category>(expense?.category ?? "Food");
  const [note, setNote] = useState(expense?.note ?? "");
  const [date, setDate] = useState(expense?.date ?? todayStr());
  const [error, setError] = useState("");

  const inputBg = dark ? "#0f172a" : "#f8fafc";
  const inputBorder = dark ? "#334155" : "#e2e8f0";
  const modalBg = dark ? "#1e293b" : "#ffffff";
  const muted = dark ? "#94a3b8" : "#64748b";

  const handleSave = () => {
    const n = parseFloat(amount);
    if (!amount || isNaN(n) || n <= 0) { setError("Please enter a valid amount greater than 0."); return; }
    onSave({ id: expense?.id ?? crypto.randomUUID(), amount: n, category, note: note.trim(), date });
  };

  return (
    <div onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }} style={{
      position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.5)",
      backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-end",
    }}>
      <div style={{ background: modalBg, borderRadius: "20px 20px 0 0", padding: "20px 20px 38px", width: "100%", maxWidth: 480, margin: "0 auto", boxShadow: "0 -8px 40px rgba(0,0,0,0.2)", overflowY: "auto", maxHeight: "92vh" }}>
        <div style={{ width: 36, height: 4, background: dark ? "#334155" : "#e2e8f0", borderRadius: 2, margin: "0 auto 18px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800 }}>{isEdit ? "Edit Expense" : "Add Expense"}</h2>
          <button onClick={onClose} style={{ background: dark ? "#334155" : "#f1f5f9", border: "none", borderRadius: "50%", width: 30, height: 30, cursor: "pointer", fontSize: 13, color: muted, display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Amount */}
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Amount *</label>
            <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={amount} autoFocus
              onChange={e => { setAmount(e.target.value); setError(""); }}
              style={{ width: "100%", padding: "13px 16px", border: error ? "2px solid #ef4444" : `2px solid ${inputBorder}`, borderRadius: 12, fontSize: 20, fontWeight: 700, outline: "none", background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", boxSizing: "border-box" }}
            />
            {error && <p style={{ fontSize: 12, color: "#ef4444", marginTop: 4 }}>{error}</p>}
          </div>
          {/* Category */}
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>Category</label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5,1fr)", gap: 6 }}>
              {CATEGORIES.map(cat => (
                <button key={cat} onClick={() => setCategory(cat)} style={{
                  padding: "9px 4px", border: category === cat ? `2px solid ${CAT_COLORS[cat]}` : `2px solid ${inputBorder}`,
                  borderRadius: 10, background: category === cat ? `${CAT_COLORS[cat]}18` : inputBg,
                  cursor: "pointer", fontSize: 10, fontWeight: 700,
                  color: category === cat ? CAT_COLORS[cat] : muted,
                  display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                }}>
                  <span style={{ fontSize: 20 }}>{CAT_ICONS[cat]}</span>{cat}
                </button>
              ))}
            </div>
          </div>
          {/* Note */}
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Note <span style={{ fontWeight: 400, textTransform: "none" }}>(optional)</span></label>
            <input type="text" placeholder="What did you spend on?" value={note} onChange={e => setNote(e.target.value)}
              style={{ width: "100%", padding: "11px 14px", border: `2px solid ${inputBorder}`, borderRadius: 12, fontSize: 14, outline: "none", background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", boxSizing: "border-box" }}
            />
          </div>
          {/* Date */}
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Date</label>
            <input type="date" value={date} onChange={e => setDate(e.target.value)}
              style={{ width: "100%", padding: "11px 14px", border: `2px solid ${inputBorder}`, borderRadius: 12, fontSize: 14, outline: "none", background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", boxSizing: "border-box", colorScheme: dark ? "dark" : "light" }}
            />
          </div>
          <button onClick={handleSave} style={{ padding: "14px", background: "linear-gradient(135deg, #2563eb, #16a34a)", color: "#fff", border: "none", borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: "pointer" }}>
            {isEdit ? "Save Changes" : "Save Expense"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Add / Edit Income Modal ───────────────────────────────────────────────────

function IncomeModal({ dark, income, onSave, onClose }: {
  dark: boolean; income?: Income; onSave: (entry: Income) => void; onClose: () => void;
}) {
  const isEdit = !!income;
  const [amount, setAmount] = useState(income ? String(income.amount) : "");
  const [category, setCategory] = useState<IncomeCategory>(income?.category ?? "Salary");
  const [source, setSource] = useState(income?.source ?? "");
  const [note, setNote] = useState(income?.note ?? "");
  const [date, setDate] = useState(income?.date ?? todayStr());
  const [error, setError] = useState("");

  const inputBg = dark ? "#0f172a" : "#f8fafc";
  const inputBorder = dark ? "#334155" : "#e2e8f0";
  const modalBg = dark ? "#1e293b" : "#ffffff";
  const muted = dark ? "#94a3b8" : "#64748b";

  const handleSave = () => {
    const n = parseFloat(amount);
    if (!amount || isNaN(n) || n <= 0) { setError("Please enter a valid amount greater than 0."); return; }
    if (!source.trim()) { setError("Please enter an income source."); return; }
    onSave({ id: income?.id ?? crypto.randomUUID(), amount: n, category, source: source.trim(), note: note.trim(), date });
  };

  return (
    <div onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }} style={{
      position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.5)",
      backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-end",
    }}>
      <div style={{ background: modalBg, borderRadius: "20px 20px 0 0", padding: "20px 20px 38px", width: "100%", maxWidth: 480, margin: "0 auto", boxShadow: "0 -8px 40px rgba(0,0,0,0.2)", overflowY: "auto", maxHeight: "92vh" }}>
        <div style={{ width: 36, height: 4, background: dark ? "#334155" : "#e2e8f0", borderRadius: 2, margin: "0 auto 18px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800 }}>{isEdit ? "Edit Income" : "Add Income"}</h2>
          <button onClick={onClose} style={{ background: dark ? "#334155" : "#f1f5f9", border: "none", borderRadius: "50%", width: 30, height: 30, cursor: "pointer", fontSize: 13, color: muted, display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Amount *</label>
            <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={amount} autoFocus
              onChange={e => { setAmount(e.target.value); setError(""); }}
              style={{ width: "100%", padding: "13px 16px", border: error ? "2px solid #ef4444" : `2px solid ${inputBorder}`, borderRadius: 12, fontSize: 20, fontWeight: 700, outline: "none", background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>Category</label>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 6 }}>
              {INCOME_CATEGORIES.map(cat => (
                <button key={cat} onClick={() => setCategory(cat)} style={{
                  padding: "9px 4px", border: category === cat ? `2px solid ${INCOME_COLORS[cat]}` : `2px solid ${inputBorder}`,
                  borderRadius: 10, background: category === cat ? `${INCOME_COLORS[cat]}18` : inputBg,
                  cursor: "pointer", fontSize: 10, fontWeight: 700,
                  color: category === cat ? INCOME_COLORS[cat] : muted,
                  display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                }}>
                  <span style={{ fontSize: 20 }}>{INCOME_ICONS[cat]}</span>{cat}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Source *</label>
            <input type="text" placeholder="e.g. Acme Corp or client name" value={source} onChange={e => { setSource(e.target.value); setError(""); }}
              style={{ width: "100%", padding: "11px 14px", border: `2px solid ${inputBorder}`, borderRadius: 12, fontSize: 14, outline: "none", background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Note <span style={{ fontWeight: 400, textTransform: "none" }}>(optional)</span></label>
            <input type="text" placeholder="Add a note" value={note} onChange={e => setNote(e.target.value)}
              style={{ width: "100%", padding: "11px 14px", border: `2px solid ${inputBorder}`, borderRadius: 12, fontSize: 14, outline: "none", background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", boxSizing: "border-box" }}
            />
          </div>
          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Date</label>
            <input type="date" value={date} onChange={e => setDate(e.target.value)}
              style={{ width: "100%", padding: "11px 14px", border: `2px solid ${inputBorder}`, borderRadius: 12, fontSize: 14, outline: "none", background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", boxSizing: "border-box", colorScheme: dark ? "dark" : "light" }}
            />
          </div>
          {error && <p style={{ fontSize: 12, color: "#ef4444", marginTop: -8 }}>{error}</p>}
          <button onClick={handleSave} style={{ padding: "14px", background: "linear-gradient(135deg, #16a34a, #2563eb)", color: "#fff", border: "none", borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: "pointer" }}>
            {isEdit ? "Save Changes" : "Save Income"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Summary Page ─────────────────────────────────────────────────────────────

type SummaryFilter = "this_month" | "last_month" | "select_month" | "select_year" | "all_time" | "custom";

function SummaryPage({ expenses, dark }: { expenses: Expense[]; dark: boolean }) {
  const { profile } = useContext(ProfileCtx);
  const currency = sym(profile.currency);
  const cardBg     = dark ? "#1e293b" : "#ffffff";
  const muted      = dark ? "#94a3b8" : "#64748b";
  const border     = dark ? "1px solid #334155" : "1px solid #f1f5f9";
  const inputBg    = dark ? "#0f172a" : "#f8fafc";
  const inputBorder = dark ? "#334155" : "#e2e8f0";

  // ── Filter state ──────────────────────────────────────────────────────────
  const [filterType, setFilterType] = useState<SummaryFilter>("this_month");
  const [selMonth, setSelMonth]     = useState(() => monthPrefix());        // "YYYY-MM"
  const [selYear, setSelYear]       = useState(() => String(new Date().getFullYear()));
  const [customStart, setCustomStart] = useState(() => `${monthPrefix()}-01`);
  const [customEnd, setCustomEnd]     = useState(todayStr);

  // ── Derive filtered expenses + period labels ───────────────────────────────
  const { filteredExpenses, periodLabel, periodSub } = useMemo(() => {
    const now = new Date();

    const pad = (n: number) => String(n).padStart(2, "0");
    const lastDayOf = (y: number, m: number) => new Date(y, m, 0).getDate(); // m is 1-based

    let start = "", end = "", label = "", sub = "";

    if (filterType === "this_month") {
      const y = now.getFullYear(), m = now.getMonth() + 1;
      start = `${y}-${pad(m)}-01`;
      end   = `${y}-${pad(m)}-${pad(lastDayOf(y, m))}`;
      label = "This Month";
      sub   = now.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

    } else if (filterType === "last_month") {
      const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const y = d.getFullYear(), m = d.getMonth() + 1;
      start = `${y}-${pad(m)}-01`;
      end   = `${y}-${pad(m)}-${pad(lastDayOf(y, m))}`;
      label = "Last Month";
      sub   = d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

    } else if (filterType === "select_month") {
      const [y, m] = selMonth.split("-").map(Number);
      start = `${y}-${pad(m)}-01`;
      end   = `${y}-${pad(m)}-${pad(lastDayOf(y, m))}`;
      label = new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
      sub   = "Selected month";

    } else if (filterType === "select_year") {
      const y = parseInt(selYear);
      start = `${y}-01-01`;
      end   = `${y}-12-31`;
      label = `Year ${y}`;
      sub   = "Full year";

    } else if (filterType === "all_time") {
      label = "All Time";
      sub   = "Since the beginning";
      return { filteredExpenses: expenses, periodLabel: label, periodSub: sub };

    } else {
      start = customStart; end = customEnd;
      label = "Custom Range";
      sub   = `${fmtDate(customStart)} – ${fmtDate(customEnd)}`;
    }

    return {
      filteredExpenses: expenses.filter(e => e.date >= start && e.date <= end),
      periodLabel: label,
      periodSub: sub,
    };
  }, [filterType, selMonth, selYear, customStart, customEnd, expenses]);

  const periodTotal = filteredExpenses.reduce((s, e) => s + e.amount, 0);

  const catTotals = useMemo(() =>
    CATEGORIES.map(cat => ({
      cat, total: filteredExpenses.filter(e => e.category === cat).reduce((s, e) => s + e.amount, 0),
    })).sort((a, b) => b.total - a.total),
  [filteredExpenses]);

  // ── Bar chart (adapts to filter type) ────────────────────────────────────
  const { barData, barTitle, barSub } = useMemo(() => {
    const pad = (n: number) => String(n).padStart(2, "0");

    if (filterType === "select_year") {
      const y = parseInt(selYear);
      const data = Array.from({ length: 12 }, (_, i) => {
        const prefix = `${y}-${pad(i + 1)}`;
        const total = expenses.filter(e => e.date.startsWith(prefix)).reduce((s, e) => s + e.amount, 0);
        return { label: new Date(y, i, 1).toLocaleDateString("en-IN", { month: "short" }).slice(0, 3), total, key: prefix };
      });
      return { barData: data, barTitle: "Monthly Breakdown", barSub: `All months of ${selYear}` };
    }

    if (filterType === "all_time") {
      const data = Array.from({ length: 12 }, (_, i) => {
        const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (11 - i));
        const prefix = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
        const total = expenses.filter(e => e.date.startsWith(prefix)).reduce((s, e) => s + e.amount, 0);
        return { label: d.toLocaleDateString("en-IN", { month: "short" }).slice(0, 3), total, key: prefix };
      });
      return { barData: data, barTitle: "Last 12 Months", barSub: "Monthly spending trend" };
    }

    if (filterType === "this_month") {
      const data = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(); d.setDate(d.getDate() - (6 - i));
        const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        const total = expenses.filter(e => e.date === dateStr).reduce((s, e) => s + e.amount, 0);
        return { label: d.toLocaleDateString("en-IN", { weekday: "short" }).slice(0, 2), total, key: dateStr };
      });
      return { barData: data, barTitle: "Last 7 Days", barSub: "Daily spending trend" };
    }

    // last_month / select_month / custom → daily bars
    let start: string, end: string;
    if (filterType === "last_month") {
      const now = new Date();
      const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const y = d.getFullYear(), m = d.getMonth() + 1;
      start = `${y}-${pad(m)}-01`;
      end   = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
    } else if (filterType === "select_month") {
      const [y, m] = selMonth.split("-").map(Number);
      start = `${y}-${pad(m)}-01`;
      end   = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
    } else {
      start = customStart; end = customEnd;
    }
    const s = new Date(start + "T00:00:00"), e2 = new Date(end + "T00:00:00");
    const days = Math.min(31, Math.round((e2.getTime() - s.getTime()) / 86400000) + 1);
    const data = Array.from({ length: days }, (_, i) => {
      const d = new Date(s); d.setDate(d.getDate() + i);
      const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const total = filteredExpenses.filter(e => e.date === dateStr).reduce((s, e) => s + e.amount, 0);
      return { label: String(d.getDate()), total, key: dateStr };
    });
    const title = filterType === "select_month" ? "Days in Month"
      : filterType === "last_month" ? "Days in Last Month"
      : "Daily Breakdown";
    return { barData: data, barTitle: title, barSub: "Daily spending" };
  }, [filterType, selMonth, selYear, customStart, customEnd, expenses, filteredExpenses]);

  const maxBar      = Math.max(...barData.map(d => d.total), 1);
  const donutData   = catTotals.filter(c => c.total > 0);
  const totalForDonut = donutData.reduce((s, c) => s + c.total, 0);
  const isEmpty     = filteredExpenses.length === 0;

  const FILTER_OPTIONS: { v: SummaryFilter; label: string }[] = [
    { v: "this_month",   label: "This Month" },
    { v: "last_month",   label: "Last Month" },
    { v: "select_month", label: "Select Month" },
    { v: "select_year",  label: "Select Year" },
    { v: "all_time",     label: "All Time" },
    { v: "custom",       label: "Custom Range" },
  ];

  return (
    <div style={{ padding: "24px 16px 0" }}>
      <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-0.5px", marginBottom: 4 }}>Summary</h1>
      <p style={{ fontSize: 13, color: muted, marginBottom: 14 }}>Your spending overview</p>

      {/* ── Date filter row ── */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2, marginBottom: 10, scrollbarWidth: "none" }}>
          {FILTER_OPTIONS.map(f => (
            <button key={f.v} onClick={() => setFilterType(f.v)} style={{
              padding: "7px 14px", borderRadius: 20,
              border: filterType === f.v ? "none" : `1.5px solid ${inputBorder}`,
              background: filterType === f.v ? "#2563eb" : inputBg,
              color: filterType === f.v ? "#fff" : muted,
              fontSize: 12, fontWeight: filterType === f.v ? 700 : 500,
              cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0,
            }}>{f.label}</button>
          ))}
        </div>

        {/* Secondary pickers */}
        {filterType === "select_month" && (
          <div style={{ background: cardBg, borderRadius: 12, padding: "12px 14px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)" }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Select Month</label>
            <input type="month" value={selMonth} onChange={e => setSelMonth(e.target.value)}
              style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${inputBorder}`, background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", fontSize: 14, outline: "none", boxSizing: "border-box", colorScheme: dark ? "dark" : "light" }} />
          </div>
        )}

        {filterType === "select_year" && (
          <div style={{ background: cardBg, borderRadius: 12, padding: "12px 14px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)" }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Select Year</label>
            <select value={selYear} onChange={e => setSelYear(e.target.value)}
              style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${inputBorder}`, background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", fontSize: 14, outline: "none", boxSizing: "border-box" }}>
              {Array.from({ length: 10 }, (_, i) => String(new Date().getFullYear() - i)).map(y => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        )}

        {filterType === "custom" && (
          <div style={{ background: cardBg, borderRadius: 12, padding: "12px 14px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Start Date</label>
              <input type="date" value={customStart} onChange={e => setCustomStart(e.target.value)}
                style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${inputBorder}`, background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", fontSize: 14, outline: "none", boxSizing: "border-box", colorScheme: dark ? "dark" : "light" }} />
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>End Date</label>
              <input type="date" value={customEnd} onChange={e => setCustomEnd(e.target.value)}
                style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${inputBorder}`, background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", fontSize: 14, outline: "none", boxSizing: "border-box", colorScheme: dark ? "dark" : "light" }} />
            </div>
          </div>
        )}
      </div>

      {/* ── Period highlight card (always shown) ── */}
      <div style={{ background: "linear-gradient(135deg, #2563eb, #16a34a)", borderRadius: 16, padding: "20px", marginBottom: 16, color: "#fff" }}>
        <p style={{ fontSize: 11, opacity: 0.8, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.5px" }}>{periodLabel}</p>
        <p style={{ fontSize: 34, fontWeight: 800, lineHeight: 1 }}>{fmtAmt(periodTotal, currency)}</p>
        <p style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>
          {isEmpty ? "No expenses" : `${filteredExpenses.length} expense${filteredExpenses.length !== 1 ? "s" : ""}`} · {periodSub}
        </p>
      </div>

      {/* ── No-data state ── */}
      {isEmpty ? (
        <div style={{ background: cardBg, borderRadius: 16, padding: "40px 20px", textAlign: "center", boxShadow: "0 2px 12px rgba(0,0,0,0.06)", marginBottom: 16 }}>
          <div style={{ fontSize: 44, marginBottom: 12 }}>📭</div>
          <p style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>No data for this period</p>
          <p style={{ fontSize: 13, color: muted, lineHeight: 1.5 }}>Try a different date range or add some expenses.</p>
        </div>
      ) : (
        <>
          {/* ── Bar chart ── */}
          <div style={{ background: cardBg, borderRadius: 16, padding: "18px", marginBottom: 16, boxShadow: "0 2px 12px rgba(0,0,0,0.06)" }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{barTitle}</h3>
            <p style={{ fontSize: 11, color: muted, marginBottom: 16 }}>{barSub}</p>
            <div style={{ display: "flex", alignItems: "flex-end", gap: barData.length > 15 ? 2 : 6, height: 100 }}>
              {barData.map(({ label, total, key }) => {
                const isToday = key === todayStr();
                const pct = total === 0 ? 0 : Math.max(4, (total / maxBar) * 100);
                return (
                  <div key={key} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                    {total > 0 && (
                      <p style={{ fontSize: 7, color: muted, textAlign: "center", lineHeight: 1.2, whiteSpace: "nowrap" }}>
                        {currency}{total >= 1000 ? `${(total / 1000).toFixed(1)}k` : total}
                      </p>
                    )}
                    <div style={{ width: "100%", display: "flex", alignItems: "flex-end", height: 70 }}>
                      <div style={{
                        width: "100%", height: `${pct}%`, minHeight: total > 0 ? 4 : 0,
                        background: isToday ? "linear-gradient(180deg,#2563eb,#16a34a)" : (dark ? "#334155" : "#e2e8f0"),
                        borderRadius: "4px 4px 0 0", transition: "height 0.4s ease",
                      }} />
                    </div>
                    <p style={{ fontSize: barData.length > 15 ? 7 : 10, color: isToday ? "#2563eb" : muted, fontWeight: isToday ? 700 : 500 }}>{label}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ── Donut + category breakdown ── */}
          <div style={{ background: cardBg, borderRadius: 16, overflow: "hidden", boxShadow: "0 2px 12px rgba(0,0,0,0.06)", marginBottom: 16 }}>
            <div style={{ padding: "16px 20px", borderBottom: border }}>
              <h3 style={{ fontSize: 14, fontWeight: 700 }}>By Category</h3>
              <p style={{ fontSize: 11, color: muted, marginTop: 2 }}>{periodLabel} totals</p>
            </div>

            {totalForDonut > 0 && (
              <div style={{ padding: "20px", display: "flex", justifyContent: "center" }}>
                <DonutChart data={donutData.map(d => ({ label: d.cat, value: d.total, color: CAT_COLORS[d.cat] }))} />
              </div>
            )}

            {catTotals.map(({ cat, total }) => {
              const pct = periodTotal > 0 && total > 0 ? Math.round((total / periodTotal) * 100) : 0;
              return (
                <div key={cat} style={{ padding: "13px 20px", borderBottom: border }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: total > 0 ? 6 : 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ width: 34, height: 34, borderRadius: 9, background: `${CAT_COLORS[cat]}18`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17 }}>
                        {CAT_ICONS[cat]}
                      </span>
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 600 }}>{cat}</p>
                        {pct > 0 && <p style={{ fontSize: 10, color: muted }}>{pct}% of period</p>}
                      </div>
                    </div>
                    <p style={{ fontSize: 15, fontWeight: 800, color: total > 0 ? undefined : muted }}>{fmtAmt(total, currency)}</p>
                  </div>
                  {total > 0 && (
                    <div style={{ height: 4, background: dark ? "#334155" : "#f1f5f9", borderRadius: 4, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${pct}%`, background: CAT_COLORS[cat], borderRadius: 4 }} />
                    </div>
                  )}
                </div>
              );
            })}

            <div style={{ padding: "16px 20px" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <p style={{ fontSize: 14, fontWeight: 700 }}>Period Total</p>
                <p style={{ fontSize: 16, fontWeight: 800, color: "#2563eb" }}>{fmtAmt(periodTotal, currency)}</p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Income Summary Page ───────────────────────────────────────────────────────

function IncomeSummaryPage({ income, dark }: { income: Income[]; dark: boolean }) {
  const { profile } = useContext(ProfileCtx);
  const currency = sym(profile.currency);
  const cardBg = dark ? "#1e293b" : "#ffffff";
  const muted = dark ? "#94a3b8" : "#64748b";
  const border = dark ? "1px solid #334155" : "1px solid #f1f5f9";
  const inputBg = dark ? "#0f172a" : "#f8fafc";
  const inputBorder = dark ? "#334155" : "#e2e8f0";
  const [filterType, setFilterType] = useState<SummaryFilter>("this_month");
  const [selMonth, setSelMonth] = useState(() => monthPrefix());
  const [selYear, setSelYear] = useState(() => String(new Date().getFullYear()));
  const [customStart, setCustomStart] = useState(() => `${monthPrefix()}-01`);
  const [customEnd, setCustomEnd] = useState(todayStr);

  const { filteredIncome, periodLabel, periodSub } = useMemo(() => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const lastDayOf = (y: number, m: number) => new Date(y, m, 0).getDate();
    let start = "", end = "", label = "", sub = "";

    if (filterType === "this_month") {
      const y = now.getFullYear(), m = now.getMonth() + 1;
      start = `${y}-${pad(m)}-01`; end = `${y}-${pad(m)}-${pad(lastDayOf(y, m))}`;
      label = "This Month"; sub = now.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
    } else if (filterType === "last_month") {
      const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const y = d.getFullYear(), m = d.getMonth() + 1;
      start = `${y}-${pad(m)}-01`; end = `${y}-${pad(m)}-${pad(lastDayOf(y, m))}`;
      label = "Last Month"; sub = d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
    } else if (filterType === "select_month") {
      const [y, m] = selMonth.split("-").map(Number);
      start = `${y}-${pad(m)}-01`; end = `${y}-${pad(m)}-${pad(lastDayOf(y, m))}`;
      label = new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
      sub = "Selected month";
    } else if (filterType === "select_year") {
      const y = parseInt(selYear);
      start = `${y}-01-01`; end = `${y}-12-31`;
      label = `Year ${y}`; sub = "Full year";
    } else if (filterType === "all_time") {
      return { filteredIncome: income, periodLabel: "All Time", periodSub: "Since the beginning" };
    } else {
      start = customStart; end = customEnd;
      label = "Custom Range"; sub = `${fmtDate(customStart)} – ${fmtDate(customEnd)}`;
    }

    return {
      filteredIncome: income.filter(entry => entry.date >= start && entry.date <= end),
      periodLabel: label,
      periodSub: sub,
    };
  }, [filterType, selMonth, selYear, customStart, customEnd, income]);

  const periodTotal = filteredIncome.reduce((s, entry) => s + entry.amount, 0);
  const catTotals = useMemo(() => INCOME_CATEGORIES.map(cat => ({
    cat,
    total: filteredIncome.filter(entry => entry.category === cat).reduce((s, entry) => s + entry.amount, 0),
  })).sort((a, b) => b.total - a.total), [filteredIncome]);

  const { barData, barTitle, barSub } = useMemo(() => {
    const pad = (n: number) => String(n).padStart(2, "0");
    if (filterType === "select_year") {
      const y = parseInt(selYear);
      const data = Array.from({ length: 12 }, (_, i) => {
        const prefix = `${y}-${pad(i + 1)}`;
        const total = income.filter(entry => entry.date.startsWith(prefix)).reduce((s, entry) => s + entry.amount, 0);
        return { label: new Date(y, i, 1).toLocaleDateString("en-IN", { month: "short" }).slice(0, 3), total, key: prefix };
      });
      return { barData: data, barTitle: "Monthly Breakdown", barSub: `All months of ${selYear}` };
    }
    if (filterType === "all_time") {
      const data = Array.from({ length: 12 }, (_, i) => {
        const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (11 - i));
        const prefix = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
        const total = income.filter(entry => entry.date.startsWith(prefix)).reduce((s, entry) => s + entry.amount, 0);
        return { label: d.toLocaleDateString("en-IN", { month: "short" }).slice(0, 3), total, key: prefix };
      });
      return { barData: data, barTitle: "Last 12 Months", barSub: "Monthly income trend" };
    }
    if (filterType === "this_month") {
      const data = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(); d.setDate(d.getDate() - (6 - i));
        const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        const total = income.filter(entry => entry.date === dateStr).reduce((s, entry) => s + entry.amount, 0);
        return { label: d.toLocaleDateString("en-IN", { weekday: "short" }).slice(0, 2), total, key: dateStr };
      });
      return { barData: data, barTitle: "Last 7 Days", barSub: "Daily income trend" };
    }

    let start = customStart, end = customEnd;
    if (filterType === "last_month") {
      const now = new Date(), d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const y = d.getFullYear(), m = d.getMonth() + 1;
      start = `${y}-${pad(m)}-01`; end = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
    } else if (filterType === "select_month") {
      const [y, m] = selMonth.split("-").map(Number);
      start = `${y}-${pad(m)}-01`; end = `${y}-${pad(m)}-${pad(new Date(y, m, 0).getDate())}`;
    }
    const s = new Date(start + "T00:00:00"), e = new Date(end + "T00:00:00");
    const days = Math.max(0, Math.min(31, Math.round((e.getTime() - s.getTime()) / 86400000) + 1));
    const data = Array.from({ length: days }, (_, i) => {
      const d = new Date(s); d.setDate(d.getDate() + i);
      const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const total = filteredIncome.filter(entry => entry.date === dateStr).reduce((sum, entry) => sum + entry.amount, 0);
      return { label: String(d.getDate()), total, key: dateStr };
    });
    const title = filterType === "select_month" ? "Days in Month" : filterType === "last_month" ? "Days in Last Month" : "Daily Breakdown";
    return { barData: data, barTitle: title, barSub: "Daily income" };
  }, [filterType, selMonth, selYear, customStart, customEnd, income, filteredIncome]);

  const maxBar = Math.max(...barData.map(d => d.total), 1);
  const donutData = catTotals.filter(c => c.total > 0);
  const totalForDonut = donutData.reduce((s, c) => s + c.total, 0);
  const isEmpty = filteredIncome.length === 0;
  const FILTER_OPTIONS: { v: SummaryFilter; label: string }[] = [
    { v: "this_month", label: "This Month" },
    { v: "last_month", label: "Last Month" },
    { v: "select_month", label: "Select Month" },
    { v: "select_year", label: "Select Year" },
    { v: "all_time", label: "All Time" },
    { v: "custom", label: "Custom Range" },
  ];

  return (
    <div style={{ padding: "24px 16px 0" }}>
      <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-0.5px", marginBottom: 4 }}>Income Summary</h1>
      <p style={{ fontSize: 13, color: muted, marginBottom: 14 }}>Your income overview</p>

      <div style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2, marginBottom: 10, scrollbarWidth: "none" }}>
          {FILTER_OPTIONS.map(f => (
            <button key={f.v} onClick={() => setFilterType(f.v)} style={{
              padding: "7px 14px", borderRadius: 20, border: filterType === f.v ? "none" : `1.5px solid ${inputBorder}`,
              background: filterType === f.v ? "#16a34a" : inputBg, color: filterType === f.v ? "#fff" : muted,
              fontSize: 12, fontWeight: filterType === f.v ? 700 : 500, cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0,
            }}>{f.label}</button>
          ))}
        </div>
        {filterType === "select_month" && (
          <div style={{ background: cardBg, borderRadius: 12, padding: "12px 14px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)" }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Select Month</label>
            <input type="month" value={selMonth} onChange={e => setSelMonth(e.target.value)}
              style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${inputBorder}`, background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", fontSize: 14, outline: "none", boxSizing: "border-box", colorScheme: dark ? "dark" : "light" }} />
          </div>
        )}
        {filterType === "select_year" && (
          <div style={{ background: cardBg, borderRadius: 12, padding: "12px 14px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)" }}>
            <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Select Year</label>
            <select value={selYear} onChange={e => setSelYear(e.target.value)}
              style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${inputBorder}`, background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", fontSize: 14, outline: "none", boxSizing: "border-box" }}>
              {Array.from({ length: 10 }, (_, i) => String(new Date().getFullYear() - i)).map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
        )}
        {filterType === "custom" && (
          <div style={{ background: cardBg, borderRadius: 12, padding: "12px 14px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Start Date</label>
              <input type="date" value={customStart} onChange={e => setCustomStart(e.target.value)}
                style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${inputBorder}`, background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", fontSize: 14, outline: "none", boxSizing: "border-box", colorScheme: dark ? "dark" : "light" }} />
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>End Date</label>
              <input type="date" value={customEnd} onChange={e => setCustomEnd(e.target.value)}
                style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: `1.5px solid ${inputBorder}`, background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", fontSize: 14, outline: "none", boxSizing: "border-box", colorScheme: dark ? "dark" : "light" }} />
            </div>
          </div>
        )}
      </div>

      <div style={{ background: "linear-gradient(135deg, #16a34a, #2563eb)", borderRadius: 16, padding: "20px", marginBottom: 16, color: "#fff" }}>
        <p style={{ fontSize: 11, opacity: 0.8, marginBottom: 4, textTransform: "uppercase", letterSpacing: "0.5px" }}>{periodLabel}</p>
        <p style={{ fontSize: 34, fontWeight: 800, lineHeight: 1 }}>{fmtAmt(periodTotal, currency)}</p>
        <p style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>
          {isEmpty ? "No income" : `${filteredIncome.length} income entr${filteredIncome.length !== 1 ? "ies" : "y"}`} · {periodSub}
        </p>
      </div>

      {isEmpty ? (
        <div style={{ background: cardBg, borderRadius: 16, padding: "40px 20px", textAlign: "center", boxShadow: "0 2px 12px rgba(0,0,0,0.06)", marginBottom: 16 }}>
          <div style={{ fontSize: 44, marginBottom: 12 }}>📭</div>
          <p style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>No income for this period</p>
          <p style={{ fontSize: 13, color: muted, lineHeight: 1.5 }}>Try a different date range or add some income.</p>
        </div>
      ) : (
        <>
          <div style={{ background: cardBg, borderRadius: 16, padding: "18px", marginBottom: 16, boxShadow: "0 2px 12px rgba(0,0,0,0.06)" }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{barTitle}</h3>
            <p style={{ fontSize: 11, color: muted, marginBottom: 16 }}>{barSub}</p>
            <div style={{ display: "flex", alignItems: "flex-end", gap: barData.length > 15 ? 2 : 6, height: 100 }}>
              {barData.map(({ label, total, key }) => {
                const isToday = key === todayStr();
                const pct = total === 0 ? 0 : Math.max(4, (total / maxBar) * 100);
                return (
                  <div key={key} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                    {total > 0 && <p style={{ fontSize: 7, color: muted, textAlign: "center", lineHeight: 1.2, whiteSpace: "nowrap" }}>{currency}{total >= 1000 ? `${(total / 1000).toFixed(1)}k` : total}</p>}
                    <div style={{ width: "100%", display: "flex", alignItems: "flex-end", height: 70 }}>
                      <div style={{ width: "100%", height: `${pct}%`, minHeight: total > 0 ? 4 : 0, background: isToday ? "linear-gradient(180deg,#16a34a,#2563eb)" : (dark ? "#334155" : "#e2e8f0"), borderRadius: "4px 4px 0 0", transition: "height 0.4s ease" }} />
                    </div>
                    <p style={{ fontSize: barData.length > 15 ? 7 : 10, color: isToday ? "#16a34a" : muted, fontWeight: isToday ? 700 : 500 }}>{label}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div style={{ background: cardBg, borderRadius: 16, overflow: "hidden", boxShadow: "0 2px 12px rgba(0,0,0,0.06)", marginBottom: 16 }}>
            <div style={{ padding: "16px 20px", borderBottom: border }}>
              <h3 style={{ fontSize: 14, fontWeight: 700 }}>By Category</h3>
              <p style={{ fontSize: 11, color: muted, marginTop: 2 }}>{periodLabel} totals</p>
            </div>
            {totalForDonut > 0 && (
              <div style={{ padding: "20px", display: "flex", justifyContent: "center" }}>
                <DonutChart data={donutData.map(d => ({ label: d.cat, value: d.total, color: INCOME_COLORS[d.cat] }))} />
              </div>
            )}
            {catTotals.map(({ cat, total }) => {
              const pct = periodTotal > 0 && total > 0 ? Math.round((total / periodTotal) * 100) : 0;
              return (
                <div key={cat} style={{ padding: "13px 20px", borderBottom: border }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: total > 0 ? 6 : 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ width: 34, height: 34, borderRadius: 9, background: `${INCOME_COLORS[cat]}18`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17 }}>{INCOME_ICONS[cat]}</span>
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 600 }}>{cat}</p>
                        {pct > 0 && <p style={{ fontSize: 10, color: muted }}>{pct}% of period</p>}
                      </div>
                    </div>
                    <p style={{ fontSize: 15, fontWeight: 800, color: total > 0 ? "#16a34a" : muted }}>{fmtAmt(total, currency)}</p>
                  </div>
                  {total > 0 && (
                    <div style={{ height: 4, background: dark ? "#334155" : "#f1f5f9", borderRadius: 4, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${pct}%`, background: INCOME_COLORS[cat], borderRadius: 4 }} />
                    </div>
                  )}
                </div>
              );
            })}
            <div style={{ padding: "16px 20px" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <p style={{ fontSize: 14, fontWeight: 700 }}>Period Total</p>
                <p style={{ fontSize: 16, fontWeight: 800, color: "#16a34a" }}>{fmtAmt(periodTotal, currency)}</p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// SVG Donut chart
function DonutChart({ data }: { data: { label: string; value: number; color: string }[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const size = 140;
  const r = 52;
  const cx = size / 2;
  const cy = size / 2;
  const stroke = 20;

  let cumAngle = -90;
  const arcs = data.map(d => {
    const angle = (d.value / total) * 360;
    const startAngle = cumAngle;
    cumAngle += angle;
    return { ...d, startAngle, angle };
  });

  function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
    const rad = (angleDeg * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  }

  function arcPath(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
    const s = polarToCartesian(cx, cy, r, startAngle);
    const e = polarToCartesian(cx, cy, r, endAngle - 0.01);
    const large = endAngle - startAngle > 180 ? 1 : 0;
    return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`;
  }

  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {arcs.map(arc => (
          <path key={arc.label} d={arcPath(cx, cy, r, arc.startAngle, arc.startAngle + arc.angle)}
            fill="none" stroke={arc.color} strokeWidth={stroke} strokeLinecap="butt" />
        ))}
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <p style={{ fontSize: 10, color: "#94a3b8", marginBottom: 2 }}>Total</p>
        <p style={{ fontSize: 13, fontWeight: 800 }}>{data.length} cats</p>
      </div>
    </div>
  );
}

// ─── Profile Page ─────────────────────────────────────────────────────────────

function ProfilePage({ dark, onClearAll }: { dark: boolean; onClearAll: () => void }) {
  const { profile, setProfile } = useContext(ProfileCtx);
  const { toggle } = useContext(ThemeCtx);
  const [showSettings, setShowSettings] = useState(false);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const cardBg = dark ? "#1e293b" : "#ffffff";
  const muted = dark ? "#94a3b8" : "#64748b";
  const border = dark ? "1px solid #334155" : "1px solid #f1f5f9";
  const currency = sym(profile.currency);

  return (
    <div style={{ padding: "24px 16px 0" }}>
      {/* Header row */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>Profile</h1>
        <button onClick={() => setShowSettings(true)} style={{
          background: dark ? "#1e293b" : "#fff", border: dark ? "1px solid #334155" : "1px solid #e2e8f0",
          borderRadius: 10, padding: "8px 10px", cursor: "pointer", fontSize: 18,
          boxShadow: "0 1px 6px rgba(0,0,0,0.07)",
        }}>⋮</button>
      </div>

      {/* Avatar + name card */}
      <div style={{ background: cardBg, borderRadius: 20, padding: "28px 20px", boxShadow: "0 4px 20px rgba(0,0,0,0.07)", marginBottom: 16, textAlign: "center" }}>
        <div style={{
          width: 80, height: 80, borderRadius: "50%", margin: "0 auto 14px",
          background: "linear-gradient(135deg, #2563eb, #16a34a)",
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: profile.avatar ? 44 : 32, color: "#fff", fontWeight: 800,
          boxShadow: "0 6px 20px rgba(37,99,235,0.3)",
        }}>
          {profile.avatar || (profile.name ? profile.name[0].toUpperCase() : "👤")}
        </div>
        <p style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>{profile.name || "SpendMate User"}</p>
        <p style={{ fontSize: 13, color: muted }}>
          {CURRENCIES.find(c => c.code === profile.currency)?.label ?? "₹ INR"}
        </p>
        <button onClick={() => { setShowSettings(false); setShowEditProfile(true); }} style={{
          marginTop: 16, padding: "9px 20px",
          background: dark ? "#334155" : "#f1f5f9",
          border: "none", borderRadius: 10, fontSize: 13,
          fontWeight: 600, cursor: "pointer", color: dark ? "#f1f5f9" : "#374151",
        }}>
          ✏️ Edit Profile
        </button>
      </div>

      {/* Settings bottom sheet */}
      {showSettings && (
        <BottomSheet title="Settings" dark={dark} onClose={() => setShowSettings(false)}>
          <SettingsItem icon="🔗" label="Share App" sub="Invite friends to use SpendMate" onTap={() => {
            const shareUrl = window.location.href;
            if (navigator.share) {
              navigator.share({ title: "SpendMate", text: "Track your expenses effortlessly with SpendMate!", url: shareUrl }).catch(() => {});
            } else {
              navigator.clipboard.writeText(shareUrl).then(() => alert("App link copied to clipboard!")).catch(() => alert("Share link: " + shareUrl));
            }
          }} />
          <SettingsItem icon="🌙" label="Dark Mode" sub={dark ? "Currently enabled" : "Currently disabled"} onTap={toggle} right={<Toggle on={dark} onToggle={toggle} />} />
          <SettingsItem icon="🗑️" label="Clear All Data" sub="Delete all saved records" danger onTap={() => { setShowSettings(false); setShowClearConfirm(true); }} />
          <SettingsItem icon="ℹ️" label="About App" sub="Version & storage info" onTap={() => { setShowSettings(false); setShowAbout(true); }} last />
        </BottomSheet>
      )}

      {/* Edit profile modal */}
      {showEditProfile && (
        <EditProfileModal dark={dark} profile={profile} onSave={p => { setProfile(p); setShowEditProfile(false); }} onClose={() => setShowEditProfile(false)} />
      )}

      {/* About modal */}
      {showAbout && (
        <BottomSheet title="About SpendMate" dark={dark} onClose={() => setShowAbout(false)}>
          <div style={{ padding: "0 4px 8px" }}>
            <div style={{ textAlign: "center", marginBottom: 20 }}>
              <div style={{ fontSize: 56, marginBottom: 8 }}>💰</div>
              <p style={{ fontSize: 18, fontWeight: 800 }}>SpendMate</p>
              <p style={{ fontSize: 13, color: dark ? "#94a3b8" : "#64748b", marginTop: 4 }}>Version {APP_VERSION}</p>
            </div>
            {[
              { icon: "📱", label: "App Version", value: `v${APP_VERSION}` },
              { icon: "💾", label: "Data Storage", value: "Stored locally on your device" },
              { icon: "🔒", label: "Privacy", value: "No data sent to any server" },
              { icon: "📡", label: "Works Offline", value: "Fully offline capable" },
            ].map(row => (
              <div key={row.label} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 0", borderBottom: dark ? "1px solid #334155" : "1px solid #f1f5f9" }}>
                <span style={{ fontSize: 20 }}>{row.icon}</span>
                <div>
                  <p style={{ fontSize: 12, color: dark ? "#94a3b8" : "#64748b", marginBottom: 2 }}>{row.label}</p>
                  <p style={{ fontSize: 14, fontWeight: 600 }}>{row.value}</p>
                </div>
              </div>
            ))}
          </div>
        </BottomSheet>
      )}

      {/* Clear data confirm */}
      {showClearConfirm && (
        <div style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ background: dark ? "#1e293b" : "#fff", borderRadius: 20, padding: "28px 24px", maxWidth: 340, width: "100%", textAlign: "center" }}>
            <div style={{ fontSize: 48, marginBottom: 16 }}>🗑️</div>
            <h3 style={{ fontSize: 18, fontWeight: 800, marginBottom: 10 }}>Clear All Data?</h3>
            <p style={{ fontSize: 14, color: muted, marginBottom: 24, lineHeight: 1.5 }}>This will permanently delete all your expense, income, and lend records. This cannot be undone.</p>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setShowClearConfirm(false)} style={{ flex: 1, padding: "12px", background: dark ? "#334155" : "#f1f5f9", border: "none", borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: "pointer", color: dark ? "#f1f5f9" : "#374151" }}>Cancel</button>
              <button onClick={() => { onClearAll(); setShowClearConfirm(false); }} style={{ flex: 1, padding: "12px", background: "#dc2626", border: "none", borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: "pointer", color: "#fff" }}>Delete All</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Edit Profile Modal ───────────────────────────────────────────────────────

const AVATARS = ["😊", "😎", "🤑", "💪", "🧑‍💼", "👩‍💼", "🦸", "🧑‍🚀"];

function EditProfileModal({ dark, profile, onSave, onClose }: {
  dark: boolean; profile: Profile; onSave: (p: Profile) => void; onClose: () => void;
}) {
  const [name, setName] = useState(profile.name);
  const [currency, setCurrency] = useState<CurrencyCode>(profile.currency);
  const [avatar, setAvatar] = useState(profile.avatar || "😊");
  const [saved, setSaved] = useState(false);

  const inputBg = dark ? "#0f172a" : "#f8fafc";
  const inputBorder = dark ? "#334155" : "#e2e8f0";
  const modalBg = dark ? "#1e293b" : "#ffffff";
  const muted = dark ? "#94a3b8" : "#64748b";

  const handleSave = () => {
    onSave({ name: name.trim(), currency, avatar });
    setSaved(true);
    setTimeout(() => { setSaved(false); onClose(); }, 800);
  };

  return (
    <div onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }} style={{ position: "fixed", inset: 0, zIndex: 150, background: "rgba(0,0,0,0.5)", backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-end" }}>
      <div style={{ background: modalBg, borderRadius: "20px 20px 0 0", padding: "20px 20px 40px", width: "100%", maxWidth: 480, margin: "0 auto", boxShadow: "0 -8px 40px rgba(0,0,0,0.2)" }}>
        <div style={{ width: 36, height: 4, background: dark ? "#334155" : "#e2e8f0", borderRadius: 2, margin: "0 auto 18px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800 }}>Edit Profile</h2>
          <button onClick={onClose} style={{ background: dark ? "#334155" : "#f1f5f9", border: "none", borderRadius: "50%", width: 30, height: 30, cursor: "pointer", fontSize: 13, color: muted, display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>
        </div>

        {/* Avatar picker */}
        <div style={{ marginBottom: 16 }}>
          <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>Avatar</label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {AVATARS.map(a => (
              <button key={a} onClick={() => setAvatar(a)} style={{
                width: 44, height: 44, borderRadius: 12, fontSize: 24, border: avatar === a ? "2.5px solid #2563eb" : `2px solid ${inputBorder}`,
                background: avatar === a ? (dark ? "#1e3a8a20" : "#eff6ff") : inputBg, cursor: "pointer",
              }}>{a}</button>
            ))}
          </div>
        </div>

        {/* Name */}
        <div style={{ marginBottom: 14 }}>
          <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>Your Name</label>
          <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Enter your name"
            style={{ width: "100%", padding: "12px 14px", background: inputBg, border: `1.5px solid ${inputBorder}`, borderRadius: 10, fontSize: 14, outline: "none", color: dark ? "#f1f5f9" : "#0f172a", boxSizing: "border-box" }}
          />
        </div>

        {/* Currency */}
        <div style={{ marginBottom: 20 }}>
          <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 8, textTransform: "uppercase", letterSpacing: "0.5px" }}>Preferred Currency</label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {CURRENCIES.map(c => (
              <button key={c.code} onClick={() => setCurrency(c.code)} style={{
                padding: "11px 14px", border: currency === c.code ? "2px solid #2563eb" : `2px solid ${inputBorder}`,
                borderRadius: 10, cursor: "pointer",
                background: currency === c.code ? (dark ? "#1e3a8a20" : "#eff6ff") : inputBg,
                color: currency === c.code ? "#2563eb" : muted,
                fontSize: 14, fontWeight: currency === c.code ? 700 : 500, textAlign: "left",
              }}>{c.label}</button>
            ))}
          </div>
        </div>

        <button onClick={handleSave} style={{ width: "100%", padding: "14px", background: saved ? "#16a34a" : "linear-gradient(135deg, #2563eb, #16a34a)", color: "#fff", border: "none", borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: "pointer", transition: "background 0.2s" }}>
          {saved ? "✓ Saved!" : "Save Profile"}
        </button>
      </div>
    </div>
  );
}

// ─── Reusable Shared Components ───────────────────────────────────────────────

function BottomSheet({ title, dark, onClose, children }: { title: string; dark: boolean; onClose: () => void; children: React.ReactNode }) {
  const modalBg = dark ? "#1e293b" : "#ffffff";
  const muted = dark ? "#94a3b8" : "#64748b";
  return (
    <div onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }} style={{ position: "fixed", inset: 0, zIndex: 150, background: "rgba(0,0,0,0.5)", backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-end" }}>
      <div style={{ background: modalBg, borderRadius: "20px 20px 0 0", padding: "20px 20px 40px", width: "100%", maxWidth: 480, margin: "0 auto", boxShadow: "0 -8px 40px rgba(0,0,0,0.2)" }}>
        <div style={{ width: 36, height: 4, background: dark ? "#334155" : "#e2e8f0", borderRadius: 2, margin: "0 auto 18px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800 }}>{title}</h2>
          <button onClick={onClose} style={{ background: dark ? "#334155" : "#f1f5f9", border: "none", borderRadius: "50%", width: 30, height: 30, cursor: "pointer", fontSize: 13, color: muted, display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function SettingsItem({ icon, label, sub, onTap, danger, right, last }: { icon: string; label: string; sub: string; onTap: () => void; danger?: boolean; right?: React.ReactNode; last?: boolean }) {
  return (
    <div onClick={onTap} style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 0", borderBottom: last ? "none" : "1px solid #f1f5f930", cursor: "pointer" }}>
      <span style={{ fontSize: 22 }}>{icon}</span>
      <div style={{ flex: 1 }}>
        <p style={{ fontSize: 15, fontWeight: 600, color: danger ? "#dc2626" : undefined }}>{label}</p>
        <p style={{ fontSize: 12, color: "#94a3b8", marginTop: 1 }}>{sub}</p>
      </div>
      {right ?? <span style={{ fontSize: 16, color: "#94a3b8" }}>›</span>}
    </div>
  );
}

function Toggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button onClick={e => { e.stopPropagation(); onToggle(); }} style={{
      width: 46, height: 26, borderRadius: 13, background: on ? "#2563eb" : "#e2e8f0",
      border: "none", cursor: "pointer", padding: 0, position: "relative", transition: "background 0.2s", flexShrink: 0,
    }}>
      <div style={{ width: 20, height: 20, borderRadius: "50%", background: "#fff", position: "absolute", top: 3, left: on ? 23 : 3, transition: "left 0.2s", boxShadow: "0 1px 4px rgba(0,0,0,0.2)" }} />
    </button>
  );
}

function EmptyState({ title, sub, icon }: { title: string; sub: string; icon: string }) {
  return (
    <div style={{ textAlign: "center", padding: "36px 0" }}>
      <div style={{ fontSize: 44, marginBottom: 12 }}>{icon}</div>
      <p style={{ fontSize: 15, fontWeight: 600 }}>{title}</p>
      <p style={{ fontSize: 13, color: "#94a3b8", marginTop: 4 }}>{sub}</p>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// ─── BORROW & LEND MODULE ────────────────────────────────────────────────────
// ═══════════════════════════════════════════════════════════════════════════════

// ─── BL Types ─────────────────────────────────────────────────────────────────

interface BLRecord {
  id: string;
  type: "lent" | "borrowed";
  personName: string;
  amount: number;
  date: string;
  phone: string;
  note: string;
  status: "unpaid" | "paid";
}

type BLFilter = "all" | "lent" | "borrowed" | "paid" | "unpaid";
const BL_KEY = "spendmate_borrowlend";

// ─── Borrow & Lend Page ───────────────────────────────────────────────────────

function BorrowLendPage({ dark, onNavigate }: { dark: boolean; onNavigate: (v: View) => void }) {
  const { profile } = useContext(ProfileCtx);
  const currency = sym(profile.currency);
  const [records, setRecords] = useState<BLRecord[]>(() => load<BLRecord[]>(BL_KEY, []));
  const [showAdd, setShowAdd] = useState(false);
  const [editTarget, setEditTarget] = useState<BLRecord | null>(null);
  const [selected, setSelected] = useState<BLRecord | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<BLFilter>("all");

  useEffect(() => { save(BL_KEY, records); }, [records]);

  const addRecord = (r: BLRecord) => { setRecords(prev => [r, ...prev]); setShowAdd(false); };
  const updateRecord = (r: BLRecord) => { setRecords(prev => prev.map(x => x.id === r.id ? r : x)); setEditTarget(null); };
  const deleteRecord = (id: string) => { setRecords(prev => prev.filter(x => x.id !== id)); setSelected(null); };
  const toggleStatus = (id: string) => {
    setRecords(prev => prev.map(x => x.id === id ? { ...x, status: x.status === "paid" ? "unpaid" : "paid" } : x));
    setSelected(prev => prev?.id === id ? { ...prev, status: prev.status === "paid" ? "unpaid" : "paid" } : prev);
  };

  const willReceive = records.filter(r => r.type === "lent" && r.status === "unpaid").reduce((s, r) => s + r.amount, 0);
  const needToPay  = records.filter(r => r.type === "borrowed" && r.status === "unpaid").reduce((s, r) => s + r.amount, 0);
  const pendingCount   = records.filter(r => r.status === "unpaid").length;
  const completedCount = records.filter(r => r.status === "paid").length;

  const filtered = records
    .filter(r => {
      if (filter === "lent")     return r.type === "lent";
      if (filter === "borrowed") return r.type === "borrowed";
      if (filter === "paid")     return r.status === "paid";
      if (filter === "unpaid")   return r.status === "unpaid";
      return true;
    })
    .filter(r => !search.trim() || r.personName.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date));

  const cardBg = dark ? "#1e293b" : "#ffffff";
  const muted  = dark ? "#94a3b8" : "#64748b";
  const inputBg     = dark ? "#0f172a" : "#f8fafc";
  const inputBorder = dark ? "#334155" : "#e2e8f0";

  const FILTERS: { v: BLFilter; label: string }[] = [
    { v: "all", label: "All" },
    { v: "lent", label: "Lent" },
    { v: "borrowed", label: "Borrowed" },
    { v: "paid", label: "Paid" },
    { v: "unpaid", label: "Unpaid" },
  ];

  return (
    <div>
      {/* ── Hero header ── */}
      <div style={{ background: "linear-gradient(135deg, #6d28d9 0%, #7c3aed 55%, #a21caf 100%)", padding: "28px 20px 52px", color: "#fff" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 18 }}>
          <div>
            <p style={{ fontSize: 12, opacity: 0.75, marginBottom: 4 }}>
              {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
            </p>
            <h1 style={{ fontSize: 21, fontWeight: 800, letterSpacing: "-0.4px" }}>💸 Borrow &amp; Lend</h1>
          </div>
          <button
            onClick={() => onNavigate("profile")}
            aria-label="Open Settings"
            title="Settings"
            style={{
              width: 36, height: 36, display: "flex", alignItems: "center", justifyContent: "center",
              background: "rgba(255,255,255,0.18)", border: "1.5px solid rgba(255,255,255,0.4)",
              borderRadius: 10, color: "#fff", fontSize: 17, cursor: "pointer",
            }}
          >
            ⚙️
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          {([
            { label: "You Will Receive", value: fmtAmt(willReceive, currency), icon: "📤" },
            { label: "You Need To Pay",  value: fmtAmt(needToPay, currency),  icon: "📥" },
            { label: "Pending",    value: String(pendingCount),   icon: "🟠" },
            { label: "Completed",  value: String(completedCount), icon: "🟢" },
          ] as const).map(card => (
            <div key={card.label} style={{ background: "rgba(255,255,255,0.15)", borderRadius: 14, padding: "12px 14px", border: "1px solid rgba(255,255,255,0.2)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
                <span style={{ fontSize: 14 }}>{card.icon}</span>
                <p style={{ fontSize: 9, opacity: 0.85, textTransform: "uppercase", letterSpacing: "0.5px" }}>{card.label}</p>
              </div>
              <p style={{ fontSize: 20, fontWeight: 800, lineHeight: 1 }}>{card.value}</p>
            </div>
          ))}
        </div>
      </div>

      {/* ── Main card ── */}
      <div style={{ padding: "0 16px", position: "relative", top: -24 }}>
        <div style={{ background: cardBg, borderRadius: 16, padding: "16px", boxShadow: "0 4px 20px rgba(0,0,0,0.08)", marginBottom: 16 }}>
          {/* Search */}
          <div style={{ position: "relative", marginBottom: 12 }}>
            <span style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", fontSize: 14, pointerEvents: "none" }}>🔍</span>
            <input
              type="text" placeholder="Search by person name…" value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ width: "100%", padding: "10px 34px 10px 34px", borderRadius: 10, fontSize: 13, border: `1.5px solid ${inputBorder}`, background: inputBg, color: dark ? "#f1f5f9" : "#0f172a", outline: "none", boxSizing: "border-box" }}
            />
            {search && (
              <button onClick={() => setSearch("")} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", fontSize: 13, color: muted, padding: 2 }}>✕</button>
            )}
          </div>

          {/* Filter chips */}
          <div style={{ display: "flex", gap: 6, overflowX: "auto", marginBottom: 14, paddingBottom: 2 }}>
            {FILTERS.map(f => (
              <button key={f.v} onClick={() => setFilter(f.v)} style={{
                padding: "6px 14px", borderRadius: 20, border: filter === f.v ? "none" : `1.5px solid ${inputBorder}`,
                background: filter === f.v ? "#7c3aed" : inputBg,
                color: filter === f.v ? "#fff" : muted,
                fontSize: 12, fontWeight: filter === f.v ? 700 : 500, cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0,
              }}>{f.label}</button>
            ))}
          </div>

          {/* Count row */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <p style={{ fontSize: 13, fontWeight: 700 }}>Records</p>
            <span style={{ fontSize: 12, color: muted }}>{filtered.length} total</span>
          </div>

          {/* List */}
          {records.length === 0 ? (
            <EmptyState icon="💸" title="No records yet" sub="Tap + to add your first record" />
          ) : filtered.length === 0 ? (
            <EmptyState icon="🔍" title="No results" sub="Try a different name or filter" />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {filtered.map(r => (
                <BLCard key={r.id} record={r} currency={currency} dark={dark} onSelect={setSelected} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── FAB ── */}
      <div style={{ position: "fixed", bottom: 80, right: "max(16px, calc(50vw - 224px))", zIndex: 50 }}>
        <button onClick={() => setShowAdd(true)} style={{
          width: 52, height: 52, borderRadius: "50%",
          background: "linear-gradient(135deg, #7c3aed, #a21caf)",
          color: "#fff", border: "none", fontSize: 24,
          cursor: "pointer", boxShadow: "0 6px 20px rgba(124,58,237,0.45)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>+</button>
      </div>

      {/* ── Modals ── */}
      {showAdd && <BLModal dark={dark} onSave={addRecord} onClose={() => setShowAdd(false)} />}
      {editTarget && <BLModal dark={dark} record={editTarget} onSave={updateRecord} onClose={() => setEditTarget(null)} />}
      {selected && (
        <BLDetailModal
          dark={dark} record={selected} currency={currency}
          onEdit={r => { setSelected(null); setEditTarget(r); }}
          onDelete={deleteRecord}
          onToggleStatus={toggleStatus}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}

// ─── BL Record Card ───────────────────────────────────────────────────────────

function BLCard({ record: r, currency, dark, onSelect }: { record: BLRecord; currency: string; dark: boolean; onSelect: (r: BLRecord) => void }) {
  const rowBg   = dark ? "#0f172a" : "#f8fafc";
  const border  = dark ? "1px solid #334155" : "1px solid #e2e8f0";
  const muted   = dark ? "#94a3b8" : "#64748b";
  const isLent  = r.type === "lent";
  const isPaid  = r.status === "paid";
  const typeColor = isLent ? "#16a34a" : "#dc2626";
  const typeBg   = isLent ? "#dcfce7" : "#fee2e2";
  const statusColor = isPaid ? "#16a34a" : "#f59e0b";
  const statusBg    = isPaid ? "#dcfce7" : "#fef3c7";

  return (
    <div onClick={() => onSelect(r)} style={{ background: rowBg, borderRadius: 12, padding: "12px 14px", border, display: "flex", alignItems: "center", gap: 12, cursor: "pointer" }}>
      <div style={{ width: 42, height: 42, borderRadius: 11, background: `${typeColor}20`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, flexShrink: 0 }}>
        {isLent ? "📤" : "📥"}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 14, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.personName}</p>
        <div style={{ display: "flex", alignItems: "center", gap: 5, marginTop: 4, flexWrap: "wrap" }}>
          <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 20, color: typeColor, background: typeBg }}>{isLent ? "Lent" : "Borrowed"}</span>
          <span style={{ fontSize: 10, fontWeight: 700, padding: "2px 7px", borderRadius: 20, color: statusColor, background: statusBg }}>{isPaid ? "Paid" : "Unpaid"}</span>
          <span style={{ fontSize: 11, color: muted }}>{fmtDate(r.date)}</span>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 6 }}>
        <p style={{ fontSize: 15, fontWeight: 800, whiteSpace: "nowrap", color: typeColor }}>{fmtAmt(r.amount, currency)}</p>
        <span style={{ fontSize: 12, color: muted }}>›</span>
      </div>
    </div>
  );
}

// ─── BL Detail Modal ──────────────────────────────────────────────────────────

function BLDetailModal({ record: r, currency, dark, onEdit, onDelete, onToggleStatus, onClose }: {
  record: BLRecord; currency: string; dark: boolean;
  onEdit: (r: BLRecord) => void; onDelete: (id: string) => void;
  onToggleStatus: (id: string) => void; onClose: () => void;
}) {
  const [confirmDel, setConfirmDel] = useState(false);
  const modalBg = dark ? "#1e293b" : "#ffffff";
  const rowBg   = dark ? "#0f172a" : "#f8fafc";
  const border  = dark ? "1px solid #334155" : "1px solid #e2e8f0";
  const muted   = dark ? "#94a3b8" : "#64748b";
  const isLent  = r.type === "lent";
  const isPaid  = r.status === "paid";
  const typeColor = isLent ? "#16a34a" : "#dc2626";

  const handleDelete = () => {
    if (confirmDel) { onDelete(r.id); }
    else { setConfirmDel(true); setTimeout(() => setConfirmDel(false), 3000); }
  };

  const rows = [
    { icon: "👤", label: "Person",          value: r.personName },
    { icon: isLent ? "📤" : "📥", label: "Transaction", value: isLent ? "You Lent Money" : "You Borrowed Money", color: typeColor },
    { icon: "📅", label: "Date",            value: fmtDate(r.date) },
    { icon: "📞", label: "Phone",           value: r.phone || "Not provided", italic: !r.phone },
    { icon: "📝", label: "Note",            value: r.note  || "No note added",  italic: !r.note },
    { icon: isPaid ? "🟢" : "🟠", label: "Status", value: isPaid ? "Paid" : "Unpaid", color: isPaid ? "#16a34a" : "#f59e0b" },
  ];

  return (
    <div onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }} style={{
      position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.55)",
      backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-end",
    }}>
      <div style={{ background: modalBg, borderRadius: "22px 22px 0 0", width: "100%", maxWidth: 480, margin: "0 auto", overflowY: "auto", maxHeight: "92vh", boxShadow: "0 -8px 40px rgba(0,0,0,0.2)" }}>
        <div style={{ padding: "14px 20px 0", display: "flex", justifyContent: "center" }}>
          <div style={{ width: 36, height: 4, background: dark ? "#334155" : "#e2e8f0", borderRadius: 2 }} />
        </div>
        {/* Amount hero */}
        <div style={{ margin: "16px 20px", background: `${typeColor}12`, border: `1px solid ${typeColor}30`, borderRadius: 16, padding: "16px", display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 54, height: 54, borderRadius: 14, background: `${typeColor}20`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26, flexShrink: 0 }}>
            {isLent ? "📤" : "📥"}
          </div>
          <div>
            <p style={{ fontSize: 12, color: muted, marginBottom: 2 }}>{isLent ? "You lent" : "You borrowed"}</p>
            <p style={{ fontSize: 28, fontWeight: 800, color: typeColor, lineHeight: 1 }}>{fmtAmt(r.amount, currency)}</p>
          </div>
        </div>
        {/* Detail rows */}
        <div style={{ margin: "0 20px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
          {rows.map(row => (
            <div key={row.label} style={{ background: rowBg, border, borderRadius: 10, padding: "11px 14px", display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ fontSize: 17 }}>{row.icon}</span>
              <div>
                <p style={{ fontSize: 10, color: muted, fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.5px", marginBottom: 1 }}>{row.label}</p>
                <p style={{ fontSize: 14, fontWeight: row.italic ? 400 : 600, color: row.color ?? (dark ? "#f1f5f9" : "#111827"), fontStyle: row.italic ? "italic" : "normal" }}>{row.value}</p>
              </div>
            </div>
          ))}
        </div>
        {/* Status toggle */}
        <div style={{ margin: "0 20px 12px" }}>
          <button onClick={() => onToggleStatus(r.id)} style={{
            width: "100%", padding: "12px", borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: "pointer", border: "none",
            background: isPaid ? "#fef3c7" : "#dcfce7", color: isPaid ? "#92400e" : "#166534",
          }}>
            {isPaid ? "🟠 Mark as Unpaid" : "🟢 Mark as Paid"}
          </button>
        </div>
        {/* Actions */}
        <div style={{ padding: "0 20px 34px", display: "flex", gap: 8 }}>
          <button onClick={onClose} style={{ flex: 1, padding: "12px", background: dark ? "#334155" : "#f1f5f9", border: "none", borderRadius: 12, fontSize: 13, fontWeight: 600, cursor: "pointer", color: dark ? "#f1f5f9" : "#374151" }}>Close</button>
          <button onClick={() => onEdit(r)} style={{ flex: 1, padding: "12px", background: dark ? "#1e3a8a20" : "#eff6ff", border: "1.5px solid #93c5fd", borderRadius: 12, fontSize: 13, fontWeight: 700, cursor: "pointer", color: "#2563eb" }}>✏️ Edit</button>
          <button onClick={handleDelete} style={{ flex: 1, padding: "12px", background: confirmDel ? "#dc2626" : "#fee2e2", border: confirmDel ? "none" : "1.5px solid #fca5a5", borderRadius: 12, fontSize: 13, fontWeight: 700, cursor: "pointer", color: confirmDel ? "#fff" : "#dc2626", transition: "all 0.15s" }}>
            {confirmDel ? "Confirm?" : "🗑️ Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── BL Add / Edit Modal ──────────────────────────────────────────────────────

function BLModal({ dark, record, onSave, onClose }: {
  dark: boolean; record?: BLRecord; onSave: (r: BLRecord) => void; onClose: () => void;
}) {
  const isEdit = !!record;
  const [type, setType]         = useState<"lent" | "borrowed">(record?.type ?? "lent");
  const [personName, setName]   = useState(record?.personName ?? "");
  const [amount, setAmount]     = useState(record ? String(record.amount) : "");
  const [date, setDate]         = useState(record?.date ?? todayStr());
  const [phone, setPhone]       = useState(record?.phone ?? "");
  const [note, setNote]         = useState(record?.note ?? "");
  const [status, setStatus]     = useState<"unpaid" | "paid">(record?.status ?? "unpaid");
  const [errors, setErrors]     = useState<{ name?: string; amount?: string }>({});

  const inputBg     = dark ? "#0f172a" : "#f8fafc";
  const inputBorder = dark ? "#334155" : "#e2e8f0";
  const modalBg     = dark ? "#1e293b" : "#ffffff";
  const muted       = dark ? "#94a3b8" : "#64748b";

  const label = (text: string, required = false) => (
    <label style={{ fontSize: 11, fontWeight: 700, color: muted, display: "block", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.5px" }}>
      {text}{required && <span style={{ color: "#ef4444" }}> *</span>}
    </label>
  );

  const inputStyle = (hasErr = false): React.CSSProperties => ({
    width: "100%", padding: "11px 14px", border: `2px solid ${hasErr ? "#ef4444" : inputBorder}`,
    borderRadius: 12, fontSize: 14, outline: "none", background: inputBg,
    color: dark ? "#f1f5f9" : "#0f172a", boxSizing: "border-box",
  });

  const handleSave = () => {
    const errs: typeof errors = {};
    if (!personName.trim()) errs.name = "Person name is required.";
    const n = parseFloat(amount);
    if (!amount || isNaN(n) || n <= 0) errs.amount = "Enter a valid amount greater than 0.";
    if (Object.keys(errs).length) { setErrors(errs); return; }
    onSave({ id: record?.id ?? crypto.randomUUID(), type, personName: personName.trim(), amount: n, date, phone: phone.trim(), note: note.trim(), status });
  };

  return (
    <div onClick={ev => { if (ev.target === ev.currentTarget) onClose(); }} style={{
      position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.5)",
      backdropFilter: "blur(4px)", display: "flex", alignItems: "flex-end",
    }}>
      <div style={{ background: modalBg, borderRadius: "20px 20px 0 0", padding: "20px 20px 38px", width: "100%", maxWidth: 480, margin: "0 auto", boxShadow: "0 -8px 40px rgba(0,0,0,0.2)", overflowY: "auto", maxHeight: "92vh" }}>
        <div style={{ width: 36, height: 4, background: dark ? "#334155" : "#e2e8f0", borderRadius: 2, margin: "0 auto 18px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800 }}>{isEdit ? "Edit Record" : "Add Record"}</h2>
          <button onClick={onClose} style={{ background: dark ? "#334155" : "#f1f5f9", border: "none", borderRadius: "50%", width: 30, height: 30, cursor: "pointer", fontSize: 13, color: muted, display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Transaction type */}
          <div>
            {label("Transaction Type")}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {(["lent", "borrowed"] as const).map(t => (
                <button key={t} onClick={() => setType(t)} style={{
                  padding: "12px 10px", border: type === t ? `2px solid ${t === "lent" ? "#16a34a" : "#dc2626"}` : `2px solid ${inputBorder}`,
                  borderRadius: 12, cursor: "pointer",
                  background: type === t ? (t === "lent" ? "#dcfce7" : "#fee2e2") : inputBg,
                  color: type === t ? (t === "lent" ? "#166534" : "#991b1b") : muted,
                  fontSize: 13, fontWeight: type === t ? 700 : 500, display: "flex", flexDirection: "column", alignItems: "center", gap: 4,
                }}>
                  <span style={{ fontSize: 22 }}>{t === "lent" ? "📤" : "📥"}</span>
                  {t === "lent" ? "I Lent Money" : "I Borrowed Money"}
                </button>
              ))}
            </div>
          </div>

          {/* Person name */}
          <div>
            {label("Person Name", true)}
            <input type="text" placeholder="Who did you lend/borrow from?" value={personName} autoFocus
              onChange={e => { setName(e.target.value); setErrors(p => ({ ...p, name: undefined })); }}
              style={inputStyle(!!errors.name)}
            />
            {errors.name && <p style={{ fontSize: 12, color: "#ef4444", marginTop: 4 }}>{errors.name}</p>}
          </div>

          {/* Amount */}
          <div>
            {label("Amount", true)}
            <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" value={amount}
              onChange={e => { setAmount(e.target.value); setErrors(p => ({ ...p, amount: undefined })); }}
              style={{ ...inputStyle(!!errors.amount), fontSize: 20, fontWeight: 700 }}
            />
            {errors.amount && <p style={{ fontSize: 12, color: "#ef4444", marginTop: 4 }}>{errors.amount}</p>}
          </div>

          {/* Date */}
          <div>
            {label("Date")}
            <input type="date" value={date} onChange={e => setDate(e.target.value)}
              style={{ ...inputStyle(), colorScheme: dark ? "dark" : "light" }}
            />
          </div>

          {/* Phone */}
          <div>
            {label("Phone Number (Optional)")}
            <input type="tel" inputMode="tel" placeholder="+91 98765 43210" value={phone} onChange={e => setPhone(e.target.value)} style={inputStyle()} />
          </div>

          {/* Note */}
          <div>
            {label("Note (Optional)")}
            <input type="text" placeholder="Any additional note…" value={note} onChange={e => setNote(e.target.value)} style={inputStyle()} />
          </div>

          {/* Status */}
          <div>
            {label("Status")}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {(["unpaid", "paid"] as const).map(s => (
                <button key={s} onClick={() => setStatus(s)} style={{
                  padding: "11px 10px", border: status === s ? `2px solid ${s === "paid" ? "#16a34a" : "#f59e0b"}` : `2px solid ${inputBorder}`,
                  borderRadius: 12, cursor: "pointer",
                  background: status === s ? (s === "paid" ? "#dcfce7" : "#fef3c7") : inputBg,
                  color: status === s ? (s === "paid" ? "#166534" : "#92400e") : muted,
                  fontSize: 13, fontWeight: status === s ? 700 : 500, display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
                }}>
                  <span>{s === "paid" ? "🟢" : "🟠"}</span>
                  {s === "paid" ? "Paid" : "Unpaid"}
                </button>
              ))}
            </div>
          </div>

          {/* Save */}
          <button onClick={handleSave} style={{ padding: "14px", background: "linear-gradient(135deg, #7c3aed, #a21caf)", color: "#fff", border: "none", borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: "pointer", marginTop: 4 }}>
            {isEdit ? "Save Changes" : "Save Record"}
          </button>
        </div>
      </div>
    </div>
  );
}
