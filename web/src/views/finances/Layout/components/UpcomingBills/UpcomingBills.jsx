import { useAppContext } from "../../../../context/appContextProvider";
import { TransactionPicker } from "../TransactionPicker/TransactionPicker";
import { filterUnpaidBills, insertJumpMarker, insertTodayMarker, projectTimelineShortfalls } from "./timelineProjection";
import { jumpMonthOffset } from "../../dateJump";
import {
  API_POST_EXPENSE_OCCURRENCES_ENSURE,
  API_POST_EXPENSE_OCCURRENCES_PAID,
  API_POST_EXPENSE_OCCURRENCE_AMOUNT,
  API_TIMELINE_EXCLUSIONS,
  API_GET_FINANCE_PREFERENCES,
  API_POST_FINANCE_PREFERENCES,
  API_GET_EXPENSE_CATEGORIES,
  API_GET_INCOME_ENTRIES,
  API_GET_PLAID_ACCOUNTS,
  API_POST_EXPENSES,
  API_POST_EXPENSES_LINK,
  API_GET_INCOMES,
  API_GET_EXPENSES,
} from "@constants";
import {
  incomeOccurrences,
  upcomingPaydays,
  formatDateKey,
  calendarMonthEnds,
  billWindows,
  stripTime,
  useGet,
  usePost,
} from "@utils";
import { ConfirmDialog, Dropdown, Loading, Switch } from "@ds";
import { Pencil, Check, X, ChevronDown, Link2, Trash2 } from "lucide"; // data, not components
import { MorphIcon } from "morphicons/react";
import { useEffect, useRef, useState } from "react";

// styles
import "./UpcomingBills.css";

const paycheckKeyFor = (userId) => `gooava:paycheck:${userId}`;

// Selectable numbers of calendar months, saved per user on the server.
const WINDOW_COUNT_OPTIONS = [3, 6, 9, 12, 24, 36, 60, 120];

const formatUSD = (value) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(value);

// e.g. "Oct 2"
const formatDay = (date) =>
  date.toLocaleDateString("en-US", { month: "short", day: "numeric" });

const formatMonthRange = (window) => {
  const lastDay = new Date(window.end);
  lastDay.setDate(lastDay.getDate() - 1);
  return `${formatDay(window.start)} → ${formatDay(lastDay)}, ${lastDay.getFullYear()}`;
};

/*********************************************************************************************************
 * Monthly bill plan: each window spans a full calendar month. Coverage starts with
 * the current balance and remaining scheduled income; later months use their income.
 * ******************************************************************************************************
 */
export const UpcomingBills = (props) => {
  // manualBalance comes synced from the Layout (db-backed) — the connected
  // checking total still wins when a bank is linked
  const { refreshKey = 0, manualBalance = null, onPlanComputed, jumpRequest } = props;
  const { state, showToast } = useAppContext();
  const userId = state.user?.id;

  const expenses = useGet({
    url: API_GET_EXPENSES,
    dependencies: [refreshKey],
  });
  const accounts = useGet({ url: API_GET_PLAID_ACCOUNTS });
  const categories = useGet({
    url: API_GET_EXPENSE_CATEGORIES,
    dependencies: [refreshKey],
  });
  const incomes = useGet({ url: API_GET_INCOMES, dependencies: [refreshKey] });
  const entries = useGet({
    url: API_GET_INCOME_ENTRIES,
    dependencies: [refreshKey],
  });
  const exclusions = useGet({ url: API_TIMELINE_EXCLUSIONS, dependencies: [refreshKey] });
  const [deletingItem, setDeletingItem] = useState(null);
  const [linkingFor, setLinkingFor] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [locallyExcluded, setLocallyExcluded] = useState([]);

  const excludeKey = (kind, sourceId, date) => `${kind}:${sourceId}:${formatDateKey(date)}`;
  const excludedKeys = new Set([
    ...(Array.isArray(exclusions.data) ? exclusions.data : []).map(
      (item) => `${item.kind}:${item.source_id}:${item.occurred_on}`,
    ),
    ...locallyExcluded,
  ]);
  const isExcluded = (kind, sourceId, date) => excludedKeys.has(excludeKey(kind, sourceId, date));

  const confirmRemove = async () => {
    if (!deletingItem || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const response = await fetch(API_TIMELINE_EXCLUSIONS, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + localStorage.getItem("auth"),
        },
        body: JSON.stringify({
          kind: deletingItem.kind,
          source_id: deletingItem.sourceId,
          occurred_on: formatDateKey(deletingItem.date),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Could not remove timeline item");
      setLocallyExcluded((previous) => [...previous, excludeKey(deletingItem.kind, deletingItem.sourceId, deletingItem.date)]);
      setDeletingItem(null);
      exclusions.refetch();
      showToast({ message: "Removed from the timeline", type: "success" });
    } catch (error) {
      showToast({ message: error.message || "Could not remove timeline item", type: "danger" });
    } finally {
      setDeleteBusy(false);
    }
  };

  const [paycheck, setPaycheck] = useState(null);
  const [paycheckDraft, setPaycheckDraft] = useState("");
  const [editingPaycheck, setEditingPaycheck] = useState(false);

  // Number of months shown — reuse the existing synced preference (default 6).
  const [windowCount, setWindowCount] = useState(6);

  const savePreferences = usePost({ url: API_POST_FINANCE_PREFERENCES });

  const preferences = useGet({
    url: API_GET_FINANCE_PREFERENCES,
    callback: (data) => {
      if (data && WINDOW_COUNT_OPTIONS.includes(data.paycheck_windows)) {
        setWindowCount(data.paycheck_windows);
      }
    },
  });

  // surface preference save errors as toasts
  useEffect(() => {
    if (savePreferences.error) {
      showToast({ message: String(savePreferences.error), type: "danger" });
    }
  }, [savePreferences.error]);

  // occurrence entries keyed by "expenseId:YYYY-MM-DD" -> { id, paid, ... } from the db
  const [occurrenceMap, setOccurrenceMap] = useState({});
  // a token that re-runs the ensure pass after a manual (un)mark
  const [occurrenceRefresh, setOccurrenceRefresh] = useState(0);
  const [pendingPayment, setPendingPayment] = useState(null);
  const pendingPaymentRef = useRef(null);
  // guards against re-ensuring the same range on every render
  const ensuredRangeRef = useRef("");

  const linkExpense = usePost({
    url: API_POST_EXPENSES_LINK,
    callback: (data) => {
      if (!data) return;
      setLinkingFor(null);
      expenses.refetch();
      ensuredRangeRef.current = "";
      setOccurrenceRefresh((key) => key + 1);
      showToast({
        message: data.linked_label
          ? `Linked to "${data.linked_label}" — matching occurrences are marked paid automatically`
          : "Link removed",
        type: "success",
      });
    },
  });

  useEffect(() => {
    if (linkExpense.error) {
      showToast({ message: String(linkExpense.error), type: "danger" });
    }
  }, [linkExpense.error]);

  // Which month cards are open — all closed by default.
  const [openWindows, setOpenWindows] = useState({});
  const [unpaidOnlyByMonth, setUnpaidOnlyByMonth] = useState({});
  const [jumpDate, setJumpDate] = useState(null);
  const pendingJumpRef = useRef(false);

  // flips true once the first ensure pass returns — past-due months render only
  // after that, so paid history doesn't flash as unpaid on load
  const [occurrencesLoaded, setOccurrencesLoaded] = useState(false);

  // occurrence id being amount-edited (pencil) + its draft value
  const [editingAmountId, setEditingAmountId] = useState(null);
  const [amountDraft, setAmountDraft] = useState("");

  const toggleWindow = (index) =>
    setOpenWindows((prev) => ({ ...prev, [index]: !prev[index] }));

  const monthFilter = (window) => {
    const key = formatDateKey(window.start);
    return (
      <label className='upcoming-bills-5xk3__filter'>
        <Switch
          checked={!!unpaidOnlyByMonth[key]}
          onChange={(checked) => setUnpaidOnlyByMonth((previous) => ({ ...previous, [key]: checked }))}
          ariaLabel={`Unpaid only for ${window.start.toLocaleDateString("en-US", { month: "long", year: "numeric" })}`}
        />
        <span>Unpaid only</span>
      </label>
    );
  };

  const filterTimeline = (timeline, window) =>
    filterUnpaidBills(timeline, unpaidOnlyByMonth[formatDateKey(window.start)]);

  useEffect(() => {
    if (!jumpRequest || preferences.loading) return;
    const date = jumpRequest.date;
    const offset = jumpMonthOffset(date);
    if (offset < -4 || offset >= 120) return;
    const count = WINDOW_COUNT_OPTIONS.find((option) => option > offset);
    if (offset >= windowCount && count) {
      setWindowCount(count);
      savePreferences.post({ paycheck_windows: count });
    }
    const monthKey = offset < 0
      ? `past-${new Date(date.getFullYear(), date.getMonth() + 1, 1).getTime()}`
      : offset;
    setJumpDate(date);
    setOpenWindows((prev) => ({ ...prev, [monthKey]: true }));
    pendingJumpRef.current = true;
    // The request object changes on each submission, even for the same date.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpRequest, preferences.loading]);

  const scrollToJump = (element) => {
    if (!element || !pendingJumpRef.current) return;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    pendingJumpRef.current = false;
  };

  // load the saved paycheck amount once the user is known
  useEffect(() => {
    if (!userId) return;

    try {
      const saved = JSON.parse(localStorage.getItem(paycheckKeyFor(userId)));
      if (saved && typeof saved.amount === "number") setPaycheck(saved.amount);
    } catch {
      // corrupted entry — start fresh
    }
  }, [userId]);

  // money available for the current period: the connected checking total wins,
  // otherwise fall back to the manually entered balance
  const accountList = Array.isArray(accounts.data) ? accounts.data : [];
  const hasBankBalance = accountList.length > 0;
  const checkingTotal = accountList
    .filter((account) => account.subtype === "checking")
    .reduce((sum, account) => sum + (account.current_balance || 0), 0);

  const available = hasBankBalance ? checkingTotal : manualBalance;

  // Fixed incomes provide scheduled income for the monthly projections.
  const incomeList = Array.isArray(incomes.data) ? incomes.data : [];
  const entryList = Array.isArray(entries.data) ? entries.data : [];
  const exclusionsReady = Array.isArray(exclusions.data) && !exclusions.error;

  // Preserve explicit decisions for one-time income; recurring paychecks are automatic.
  const rejectedKeySet = new Set(
    entryList
      .filter((entry) => entry.status === "rejected")
      .map((entry) => `${entry.income_id}:${entry.occurred_on}`),
  );
  // the schedule drives the plan as soon as any fixed income exists — approval only
  // records a *past* occurrence, it never gates whether upcoming ones count
  const fixedIncomes = incomeList.filter((income) => income.recurring);
  const hasIncomeSchedule = fixedIncomes.length > 0;

  const today = stripTime(new Date());
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  // Exclusive end dates make the last day of each month part of that month.
  const windowEnds = calendarMonthEnds(monthStart, windowCount);

  const expenseList = Array.isArray(expenses.data) ? expenses.data : [];
  const categoryColors = new Map(
    (Array.isArray(categories.data) ? categories.data : []).map((category) => [
      category.label,
      category.color,
    ]),
  );

  // The plan owns the "put away" expense: its occurrences are materialized from the
  // plan's math (one per month that owes a reserve), so it's excluded from the
  // schedule expansion — otherwise it would feed back into its own computation.
  // The oldest matching expense is canonical — same pick the server makes.
  const putAwayExpense =
    expenseList
      .filter((expense) => expense.category === "put away")
      .sort((a, b) => a.id - b.id)[0] || null;
  const planExpenses = expenseList.filter(
    (expense) => expense.category !== "put away",
  );

  const windows = billWindows(planExpenses, monthStart, windowEnds);

  // Keep up to four previous calendar months for unpaid bills and one-time items.
  const pastStart = new Date(today.getFullYear(), today.getMonth() - 4, 1);
  const pastEnds = calendarMonthEnds(pastStart, 4);
  const pastWindows = billWindows(planExpenses, pastStart, pastEnds);

  // One-time expenses belong to the month in which they were created.
  for (const expense of planExpenses) {
    if (expense.recurring || !expense.created_at) continue;
    const created = stripTime(new Date(expense.created_at.replace(" ", "T")));
    const window = [...pastWindows, ...windows].find(
      (w) => created >= w.start && created < w.end,
    );
    if (window) window.bills.push({ expense, date: created });
  }
  for (const window of [...pastWindows, ...windows]) {
    window.bills = window.bills.filter((bill) => !isExcluded("expense", bill.expense.id, bill.date));
    window.bills.sort((a, b) => a.date - b.date);
  }

  // every occurrence across the whole rendered range — these become the DB entries.
  // One-time expenses have no recurrence dates, so their single occurrence is their created day;
  // recurring expenses expand into every due date in the window.
  const rangeStart = pastStart;
  // The API's end date is inclusive, unlike the window end boundaries.
  const rangeEnd = new Date(windowEnds[windowEnds.length - 1]);
  rangeEnd.setDate(rangeEnd.getDate() - 1);

  // create the plan-owned "put away" expense once — the reserve rows in each
  // month are its occurrences (the real amounts live on those rows)
  const createPutAway = usePost({
    url: API_POST_EXPENSES,
    callback: () => expenses.refetch(),
  });
  const putAwayCreateAttemptedRef = useRef(false);

  useEffect(() => {
    if (expenses.loading || !Array.isArray(expenses.data)) return;
    if (putAwayExpense || putAwayCreateAttemptedRef.current) return;

    putAwayCreateAttemptedRef.current = true;
    createPutAway.post({
      label: "Put away",
      category: "put away",
      amount: 0.01, // placeholder — each occurrence carries the real reserve amount
      recurring: "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses.loading, expenses.data, putAwayExpense]);

  // merge the DB paid state onto each rendered bill. A bill is paid when its occurrence entry
  // is paid; paid bills are excluded from totals/put-away but still shown (crossed off).
  const occurrenceFor = (expenseId, date) =>
    occurrenceMap[`${expenseId}:${formatDateKey(date)}`] || null;

  const isBillPaid = (expenseId, date) =>
    !!occurrenceFor(expenseId, date)?.paid;

  // Keep the clicked date loading until the saved state has been reloaded.
  const togglePaid = async (expenseId, date) => {
    const occurrence = occurrenceFor(expenseId, date);
    if (!occurrence || pendingPaymentRef.current) return;
    const pending = {
      id: occurrence.id,
      key: `${expenseId}:${formatDateKey(date)}`,
      paid: !occurrence.paid,
      saved: false,
    };
    pendingPaymentRef.current = pending;
    setPendingPayment(pending);
    try {
      const response = await fetch(API_POST_EXPENSE_OCCURRENCES_PAID, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + localStorage.getItem("auth"),
        },
        body: JSON.stringify({ id: pending.id, paid: pending.paid }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.errors || "Could not update bill payment");
      }
      pending.saved = true;
      ensuredRangeRef.current = "";
      setOccurrenceRefresh((key) => key + 1);
    } catch (error) {
      pendingPaymentRef.current = null;
      setPendingPayment(null);
      showToast({ message: error.message || "Could not update bill payment", type: "danger" });
    }
  };

  // the occurrence row's amount wins over the expense default — it carries the
  // snapshot as-ensured plus any pencil edit (planAmount = the put away row's
  // plan-computed amount before its occurrence exists)
  const amountFor = (bill) =>
    occurrenceFor(bill.expense.id, bill.date)?.amount ??
    bill.planAmount ??
    bill.expense.amount;

  // unpaid bills sitting in past windows — they stay in the plan until paid, and the
  // money on hand has to cover them before anything else
  const pastWindowUnpaid = (window) =>
    window.bills.reduce(
      (sum, bill) =>
        sum +
        (isBillPaid(bill.expense.id, bill.date) ||
        bill.expense.category === "milestone"
          ? 0
          : amountFor(bill) || 0),
      0,
    );
  const pastDueTotal = pastWindows.reduce(
    (sum, window) => sum + pastWindowUnpaid(window),
    0,
  );

  const saveAmount = usePost({
    url: API_POST_EXPENSE_OCCURRENCE_AMOUNT,
    callback: (data) => {
      if (!data) return;
      ensuredRangeRef.current = ""; // force a re-ensure so amounts reload
      setOccurrenceRefresh((key) => key + 1);
    },
  });

  // surface amount save errors as toasts
  useEffect(() => {
    if (saveAmount.error) {
      showToast({ message: String(saveAmount.error), type: "danger" });
    }
  }, [saveAmount.error]);

  const startEditingAmount = (occurrence) => {
    setEditingAmountId(occurrence.id);
    setAmountDraft(String(occurrence.amount));
  };

  const saveAmountEdit = () => {
    const parsed = parseFloat(amountDraft);

    if (amountDraft.trim() === "" || isNaN(parsed) || parsed < 0) {
      showToast({
        message: "Please enter a valid amount (0 or more)",
        type: "danger",
      });
      return;
    }

    saveAmount.post({
      id: editingAmountId,
      amount: Math.round(parsed * 100) / 100,
    });
    setEditingAmountId(null);
  };

  const handleAmountKeyDown = (e) => {
    if (e.key === "Enter") saveAmountEdit();
    if (e.key === "Escape") setEditingAmountId(null);
  };

  // Recorded amounts override scheduled amounts; recurring paychecks need no approval.
  const entryAmountByKey = new Map(
    entryList
      .filter((entry) => entry.status === "approved")
      .map((entry) => [
        `${entry.income_id}:${entry.occurred_on}`,
        entry.amount,
      ]),
  );
  const scheduledIncomeItems = (sources, start, end) =>
    sources.flatMap((income) =>
      incomeOccurrences(income, start, end).flatMap((date) => {
        const key = `${income.id}:${formatDateKey(date)}`;
        if (isExcluded("income", income.id, date)) return [];
        if (!income.recurring && rejectedKeySet.has(key)) return [];
        return [{
          key,
          date,
          label: income.label,
          sourceId: income.id,
          kind: "income",
          amount: entryAmountByKey.has(key) ? entryAmountByKey.get(key) : income.amount,
          approved: !!income.recurring || entryAmountByKey.has(key),
        }];
      }),
    );
  const scheduledIncomeTotal = (sources, start, end) =>
    scheduledIncomeItems(sources, start, end).reduce((sum, item) => sum + item.amount, 0);

  const monthlyIncomeItems = (window) => {
    if (incomes.loading || entries.loading) return [];
    const items = scheduledIncomeItems(incomeList, window.start, window.end);
    if (!hasIncomeSchedule && paycheck !== null) {
      items.push(...upcomingPaydays(4, window.start)
        .filter((date) => date < window.end && !isExcluded("manual", 0, date))
        .map((date) => ({
          key: `manual:${formatDateKey(date)}`,
          date,
          label: "Manual paycheck",
          sourceId: 0,
          kind: "manual",
          amount: paycheck,
          approved: true,
        })));
    }
    return items;
  };

  // Display the whole calendar month, including one-time income and income
  // already received. The legacy manual paycheck is used only without fixed incomes.
  const monthlyIncomeFor = (window) => {
    if (incomes.loading || entries.loading) return null;
    if (incomeList.length === 0 && paycheck === null) return null;
    return monthlyIncomeItems(window).reduce((sum, item) => sum + item.amount, 0);
  };

  // Count only future income for the current balance projection: today's
  // income may already be in the bank balance.
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const incomeByWindow = windows.map((window, index) => {
    const start = index === 0 ? tomorrow : window.start;
    return scheduledIncomeTotal(incomeList, start, window.end);
  });

  // each window's UNPAID total — paid bills are crossed off in the UI but no longer owed,
  // so they're removed from the plan's math
  const unpaidTotalByWindow = windows.map((window) =>
    window.bills.reduce(
      (sum, bill) =>
        sum +
        (isBillPaid(bill.expense.id, bill.date) ? 0 : amountFor(bill) || 0),
      0,
    ),
  );
  const unpaidTotalFor = (index) => unpaidTotalByWindow[index] ?? 0;

  // With no income schedule, the legacy manual paycheck repeats on the fallback
  // every-other-Friday schedule, not once per calendar month.
  const incomeForWindow = (index) => {
    if (hasIncomeSchedule) return incomeByWindow[index];
    if (paycheck === null) return incomeList.length > 0 ? incomeByWindow[index] : index === 0 ? 0 : null;
    const window = windows[index];
    const start = index === 0 ? tomorrow : window.start;
    return incomeByWindow[index] + upcomingPaydays(4, start).filter(
      (date) => date < window.end && !isExcluded("manual", 0, date),
    ).length * paycheck;
  };

  // The current balance already includes past income; add only future income.
  const coverageFor = (index) =>
    !exclusionsReady ? null : index === 0
      ? available === null ? null : available + incomeForWindow(index)
      : incomeForWindow(index);

  // The savings plan, per month. Walk the windows from the last one backwards: each
  // period first covers its own bills, then reserves whatever it can spare for the
  // periods after it; whatever it can't cover itself falls to the period before — with
  // the current month as the last resort. putAwayByWindow[i]
  // is how much to set aside from period i's money.
  const putAwayByWindow = windows.map(() => 0);
  let laterNeed = 0;
  windows
    .map((window, index) => index)
    .reverse()
    .forEach((index) => {
      const reserveDate = new Date(windowEnds[index]);
      reserveDate.setDate(reserveDate.getDate() - 1);
      const reserveExcluded = putAwayExpense && isExcluded("expense", putAwayExpense.id, reserveDate);
      if (index === 0) {
        putAwayByWindow[0] = reserveExcluded ? 0 : laterNeed;
        return;
      }
      const coverage = coverageFor(index);
      if (coverage === null) return; // coverage unknown — nothing can be reserved here
      const spare = coverage - unpaidTotalFor(index);
      putAwayByWindow[index] = reserveExcluded ? 0 : Math.min(Math.max(spare, 0), laterNeed);
      laterNeed = laterNeed - putAwayByWindow[index] + Math.max(-spare, 0);
    });
  const putAway = putAwayByWindow.reduce((sum, amount) => sum + amount, 0);

  // Only credit reserves that an earlier month actually set aside.
  const reserveReceivedByWindow = windows.map(() => 0);
  let reserved = 0;
  windows.forEach((window, index) => {
    const coverage = coverageFor(index);
    if (index > 0 && coverage !== null) {
      reserveReceivedByWindow[index] = Math.min(reserved, Math.max(unpaidTotalFor(index) - coverage, 0));
      reserved -= reserveReceivedByWindow[index];
    }
    reserved += putAwayByWindow[index];
  });
  const reserveReceivedFor = (index) => reserveReceivedByWindow[index] || 0;

  // The outstanding reserve a month still owes — exactly like a bill: 0 once its
  // occurrence is paid (money set aside), the hand-edited amount when penciled,
  // otherwise the plan's computed amount.
  const putAwayOutstandingFor = (index) => {
    const planned = putAwayByWindow[index] || 0;
    if (planned <= 0 || !putAwayExpense) return 0;

    const due = new Date(windowEnds[index]);
    due.setDate(due.getDate() - 1);
    const occurrence = occurrenceFor(putAwayExpense.id, due);

    if (occurrence && occurrence.paid) return 0;
    return planned;
  };

  // the items to lazily ensure + the request range, as a stable signature so the effect only
  // re-fires when the actual occurrences change (not on every render). The put away amounts
  // are part of it — a plan change re-materializes those rows server-side.
  const occurrenceSignature = JSON.stringify([
    formatDateKey(rangeStart),
    formatDateKey(rangeEnd),
    planExpenses.map((e) => `${e.id}:${e.linked_label || ""}`),
    [...excludedKeys].sort(),
    putAwayExpense?.id || 0,
    putAwayByWindow.map((amount) => Math.round(amount * 100)),
    exclusions.loading,
    !!exclusions.error,
    occurrenceRefresh,
    refreshKey,
  ]);

  // Lazily create the occurrence entries for the rendered window (the put away expense
  // gets one row per month that owes a reserve, due on the month's last day),
  // auto-pay the ones whose expense the user explicitly linked to a transaction, then
  // load the resulting paid state.
  useEffect(() => {
    if (!userId) return;
    if (exclusions.loading || exclusions.error || !exclusions.data) return;
    if (windowEnds.length === 0) return;
    // skip if we already ensured this exact range + expense set + plan
    if (ensuredRangeRef.current === occurrenceSignature) return;

    // build the occurrence items the interface is about to show
    const items = [];
    for (const expense of planExpenses) {
      if (expense.recurring) {
        for (const window of [...pastWindows, ...windows]) {
          for (const bill of window.bills) {
            if (bill.expense.id === expense.id) {
              items.push({
                expense_id: expense.id,
                due_on: formatDateKey(bill.date),
              });
            }
          }
        }
      } else {
        // one-time expense: a single entry on its created date
        const created = expense.created_at
          ? formatDateKey(new Date(expense.created_at.replace(" ", "T")))
          : formatDateKey(today);
        if (!excludedKeys.has(`expense:${expense.id}:${created}`)) {
          items.push({ expense_id: expense.id, due_on: created });
        }
      }
    }
    // Materialize each month's reserve on its last day.
    if (putAwayExpense) {
      windowEnds.forEach((end, index) => {
        const amount = Math.round(putAwayByWindow[index] * 100) / 100;
        if (amount > 0) {
          const due = new Date(end);
          due.setDate(due.getDate() - 1);
          items.push({
            expense_id: putAwayExpense.id,
            due_on: formatDateKey(due),
            amount,
          });
        }
      });
    }

    // Only a refresh started after the save can complete that payment's loading state.
    const paymentForRefresh = pendingPaymentRef.current?.saved ? pendingPaymentRef.current : null;
    let cancelled = false;
    const ensure = async () => {
      try {
        const response = await fetch(API_POST_EXPENSE_OCCURRENCES_ENSURE, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + localStorage.getItem("auth"),
          },
          body: JSON.stringify({
            from: formatDateKey(rangeStart),
            to: formatDateKey(rangeEnd),
            items,
          }),
        });
        const result = await response.json();
        if (cancelled) return;
        if (!response.ok || !result.success) {
          throw new Error(result.errors || "Could not refresh bill payments");
        }

        const map = {};
        for (const o of result.data || []) {
          map[`${o.expense_id}:${o.due_on}`] = o;
        }
        ensuredRangeRef.current = occurrenceSignature;
        setOccurrenceMap(map);
        setOccurrencesLoaded(true);
        if (paymentForRefresh && pendingPaymentRef.current === paymentForRefresh) {
          pendingPaymentRef.current = null;
          setPendingPayment(null);
        }
      } catch {
        if (cancelled) return;
        const pending = paymentForRefresh;
        if (pending && pendingPaymentRef.current === pending) {
          // The save succeeded even though the subsequent reload failed.
          setOccurrenceMap((previous) => {
            const occurrence = previous[pending.key];
            if (!occurrence || occurrence.id !== pending.id) return previous;
            return {
              ...previous,
              [pending.key]: {
                ...occurrence,
                paid: pending.paid,
                paid_source: pending.paid ? "manual" : "",
                paid_transaction_id: "",
              },
            };
          });
          pendingPaymentRef.current = null;
          setPendingPayment(null);
          showToast({ message: "Payment saved, but bills could not be refreshed", type: "danger" });
        }
      }
    };
    ensure();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [occurrenceSignature, userId]);

  // Cumulative running balance: start from what's in the bank; each window adds its
  // income (+ reserves received from earlier months) and deducts its unpaid bills
  // (+ the reserves it puts away for later ones). Reserves net to zero across the
  // windows, so the final balance still equals balance + income − bills. An unknown
  // input (no balance set, no paycheck amount) makes the rest of the run unknown.
  const runningAfterByWindow = [];
  // past-due unpaid bills are owed out of the money on hand before any window runs
  let runningBalance = available === null || !exclusionsReady ? null : available - pastDueTotal;
  windows.forEach((window, index) => {
    const income = incomeForWindow(index);
    if (runningBalance === null || income === null) {
      runningBalance = null;
      runningAfterByWindow.push(null);
      return;
    }
    runningBalance +=
      income +
      reserveReceivedFor(index) -
      unpaidTotalFor(index) -
      putAwayOutstandingFor(index);
    runningAfterByWindow.push(runningBalance);
  });

  // "final period finances" — where the user stands after the last window
  const finalBalance =
    runningAfterByWindow.length > 0
      ? runningAfterByWindow[runningAfterByWindow.length - 1]
      : null;

  // a future window is short only when we actually know its coverage
  const hasFutureShortfall = windows.slice(1).some((window, i) => {
    const coverage = coverageFor(i + 1);
    return coverage !== null && unpaidTotalFor(i + 1) > coverage;
  });

  // what the money on hand comes to after past-due bills, this window's bills, AND
  // the reserves it must put away for later short windows
  const firstWindowVerdict =
    available === null || !exclusionsReady || windows.length === 0
      ? null
      : coverageFor(0) - pastDueTotal - unpaidTotalFor(0) - putAwayOutstandingFor(0);

  // total still owed across the whole plan — unpaid bills plus outstanding put aways
  const grandTotal = windows.reduce(
    (sum, window, i) => sum + unpaidTotalFor(i) + putAwayOutstandingFor(i),
    0,
  );
  const loading = (expenses.loading && !expenses.data) || (exclusions.loading && !exclusions.data) || !!exclusions.error;

  // Report the current month's projected leftover so the page heading can show it next to
  // the days-till-payday text
  useEffect(() => {
    if (onPlanComputed) onPlanComputed(firstWindowVerdict);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstWindowVerdict]);

  const startEditingPaycheck = () => {
    setPaycheckDraft(paycheck === null ? "" : String(paycheck));
    setEditingPaycheck(true);
  };

  const savePaycheck = () => {
    const parsed = parseFloat(paycheckDraft);

    if (paycheckDraft.trim() === "" || isNaN(parsed) || parsed < 0) {
      showToast({
        message: "Please enter a valid amount (0 or more)",
        type: "danger",
      });
      return;
    }

    const rounded = Math.round(parsed * 100) / 100;
    setPaycheck(rounded);
    setEditingPaycheck(false);
    localStorage.setItem(
      paycheckKeyFor(userId),
      JSON.stringify({ amount: rounded }),
    );
    showToast({ message: "Paycheck updated", type: "success" });
  };

  const changeWindowCount = (count) => {
    if (!WINDOW_COUNT_OPTIONS.includes(count)) return;

    setWindowCount(count);
    savePreferences.post({ paycheck_windows: count });
  };

  const handlePaycheckKeyDown = (e) => {
    if (e.key === "Enter") savePaycheck();
    if (e.key === "Escape") setEditingPaycheck(false);
  };

  const removeButton = (kind, sourceId, date, label) => (
    <button
      className='upcoming-bills-5xk3__delete'
      onClick={() => setDeletingItem({ kind, sourceId, date, label })}
      aria-label={`Remove ${label} on ${formatDay(date)} from the timeline`}
      title='Remove this occurrence from the timeline'
      disabled={exclusions.loading || !!exclusions.error}
      type='button'
    >
      <MorphIcon icon={Trash2} label='Remove' size={16} />
    </button>
  );

  // Shared bill row — current/future windows and past-due months. pastDue turns
  // the row red and adds the badge for bills that went unpaid past their due date.
  // Milestones are personal goals, so they are never flagged as past-due or late.
  const renderBillRow = (bill, pastDue = false, short = false, balanceAfter = null) => {
    const occurrence = occurrenceFor(bill.expense.id, bill.date);
    const paid = !!occurrence?.paid;
    const paymentLoading = !!pendingPayment && occurrence?.id === pendingPayment.id;
    const isMilestone = bill.expense.category === "milestone";
    const showPastDue = pastDue && !paid && !isMilestone;
    const categoryColor = categoryColors.get(bill.expense.category) || "#454243";
    const rgb = /^#[0-9a-f]{6}$/i.test(categoryColor)
      ? [1, 3, 5].map((index) => parseInt(categoryColor.slice(index, index + 2), 16) / 255)
      : [0.27, 0.26, 0.26];
    const luminance = rgb.map((channel) =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    ).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const contrastColor = luminance > 0.179 ? "#000000" : "#ffffff";

    return (
      <li
        key={`${bill.expense.id}-${bill.date.getTime()}`}
        className={`upcoming-bills-5xk3__row ${paid ? "paid" : ""} ${showPastDue ? "past-due" : ""} ${isMilestone ? "milestone" : ""} ${short ? "short" : ""}`}
      >
        <button
          className={`upcoming-bills-5xk3__check ${paid ? "paid" : ""}`}
          style={{ "--category-color": categoryColor, "--category-contrast": contrastColor }}
          onClick={() => togglePaid(bill.expense.id, bill.date)}
          aria-label={
            paymentLoading
              ? `Updating ${bill.expense.label} payment status`
              : paid
              ? `Mark ${bill.expense.label} unpaid`
              : `Mark ${bill.expense.label} paid`
          }
          aria-pressed={paid}
          aria-busy={paymentLoading}
          title={
            paymentLoading
              ? "Updating payment status"
              : paid
              ? occurrence.paid_source === "auto"
                ? "Paid — matched a bank transaction"
                : "Paid — marked manually"
              : "Mark as paid"
          }
          disabled={!occurrence || !!pendingPayment}
          type='button'
        >
          {paymentLoading
            ? <Loading size={22} color='currentColor' aria-hidden='true' />
            : bill.date.getDate()}
        </button>

        <div className='upcoming-bills-5xk3__row-card'>
          <div className='upcoming-bills-5xk3__details'>
            <span className='upcoming-bills-5xk3__name'>
              {bill.expense.label}
            </span>
            <span className='upcoming-bills-5xk3__meta'>
              {bill.expense.category}
              {" · "}
              {bill.date.getTime() === today.getTime()
                ? "today"
                : bill.date.toLocaleDateString("en-US", {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                  })}
              {short && (
                <>
                  {" "}
                  <span className='upcoming-bills-5xk3__short-badge'>short</span>
                </>
              )}
              {bill.expense.linked_label && (
                <>
                  {" "}
                  <span className='upcoming-bills-5xk3__auto-badge'>auto</span>
                </>
              )}
              {showPastDue && (
                <>
                  {" "}
                  <span className='upcoming-bills-5xk3__pastdue-badge'>
                    past due
                  </span>
                </>
              )}
              {isMilestone && (
                <>
                  {" "}
                  <span className='upcoming-bills-5xk3__milestone-badge'>
                    goal
                  </span>
                </>
              )}
            </span>
          </div>
          <div className='upcoming-bills-5xk3__bill-amounts'>
            {occurrence && !paid && editingAmountId === occurrence.id ? (
              <span className='upcoming-bills-5xk3__paycheck-edit'>
                <input
                  onChange={(e) => setAmountDraft(e.target.value)}
                  onKeyDown={handleAmountKeyDown}
                  className='upcoming-bills-5xk3__paycheck-input'
                  placeholder='0.00'
                  inputMode='decimal'
                  value={amountDraft}
                  type='number'
                  min='0'
                  step='0.01'
                  autoFocus
                />
                <button
                  className='upcoming-bills-5xk3__icon-btn save'
                  onClick={saveAmountEdit}
                  aria-label='Save amount'
                  type='button'
                >
                  <MorphIcon icon={Check} label='Save' size={16} />
                </button>
                <button
                  className='upcoming-bills-5xk3__icon-btn cancel'
                  onClick={() => setEditingAmountId(null)}
                  aria-label='Cancel'
                  type='button'
                >
                  <MorphIcon icon={X} label='Cancel' size={16} />
                </button>
              </span>
            ) : (
              <span className='upcoming-bills-5xk3__amount'>
                {formatUSD(amountFor(bill))}
                {occurrence && !paid && (
                  <button
                    className='upcoming-bills-5xk3__amount-edit'
                    onClick={() => startEditingAmount(occurrence)}
                    aria-label={`Edit the amount of ${bill.expense.label}`}
                    title='Edit this bill’s amount'
                    type='button'
                  >
                    <MorphIcon icon={Pencil} label='Edit amount' size={13} />
                  </button>
                )}
              </span>
            )}
            {!paid && balanceAfter !== null && (
              <span
                className='upcoming-bills-5xk3__balance-after'
                aria-label={`Projected balance after paying ${bill.expense.label}: ${formatUSD(balanceAfter)}`}
              >
                {formatUSD(balanceAfter)}
              </span>
            )}
          </div>
          {bill.expense.category !== "put away" && (
            <button
              className={`upcoming-bills-5xk3__link ${bill.expense.linked_label ? "linked" : ""}`}
              onClick={() => setLinkingFor(bill.expense)}
              aria-label={`Link ${bill.expense.label} to a transaction`}
              title={bill.expense.linked_label
                ? `Linked to ${bill.expense.linked_label} — manage transaction link`
                : "Link this expense to a transaction for all occurrences"}
              type='button'
            >
              <MorphIcon icon={Link2} label='Link transaction' size={16} />
            </button>
          )}
          {removeButton("expense", bill.expense.id, bill.date, bill.expense.label)}
        </div>
      </li>
    );
  };

  const renderIncomeRow = (item) => (
    <li key={`income-${item.key}`} className='upcoming-bills-5xk3__row'>
      <span className={`upcoming-bills-5xk3__income-icon ${item.approved ? "approved" : ""}`} aria-hidden='true'>+</span>
      <div className='upcoming-bills-5xk3__row-card'>
        <div className='upcoming-bills-5xk3__details'>
          <span className='upcoming-bills-5xk3__name'>{item.label}</span>
          <span className='upcoming-bills-5xk3__meta'>
            Income · {item.date.toLocaleDateString("en-US", {
              weekday: "short",
              month: "short",
              day: "numeric",
            })}
            {item.approved ? " · approved" : " · scheduled"}
          </span>
        </div>
        <span className='upcoming-bills-5xk3__amount upcoming-bills-5xk3__income-amount'>
          +{formatUSD(item.amount)}
        </span>
        {removeButton(item.kind, item.sourceId, item.date, item.label)}
      </div>
    </li>
  );

  // Income appears before bills on the same date; expense controls remain unchanged.
  const timelineFor = (window, bills) => [
    ...monthlyIncomeItems(window).map((income) => ({ type: "income", date: income.date, income })),
    ...bills.map((bill) => ({
      type: "bill",
      date: bill.date,
      bill,
      amount: amountFor(bill),
      paid: isBillPaid(bill.expense.id, bill.date),
    })),
  ].sort((a, b) => a.date - b.date || (a.type === b.type ? 0 : a.type === "income" ? -1 : 1));

  const renderTimelineItem = (item) =>
    item.type === "jump" ? (
      <li key='jump-marker' ref={scrollToJump} className='upcoming-bills-5xk3__jump-marker'>
        <span className='upcoming-bills-5xk3__today-date' aria-hidden='true'>{item.date.getDate()}</span>
        <span className='upcoming-bills-5xk3__today-label'>
          {item.date.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
        </span>
      </li>
    ) : item.type === "today" ? (
      <li key='today-marker' className='upcoming-bills-5xk3__today-marker'>
        <span className='upcoming-bills-5xk3__today-date' aria-hidden='true'>
          {item.date.getDate()}
        </span>
        <span className='upcoming-bills-5xk3__today-label'>
          You are here · {formatDay(item.date)}
        </span>
      </li>
    ) : item.type === "income"
      ? renderIncomeRow(item.income)
      : renderBillRow(item.bill, item.date < today, item.short, item.balanceAfter);

  const displayBillsFor = (window, index) => {
    if (putAwayByWindow[index] <= 0 || !putAwayExpense) return window.bills;
    const date = new Date(window.end);
    date.setDate(date.getDate() - 1);
    if (isExcluded("expense", putAwayExpense.id, date)) return window.bills;
    return [...window.bills, {
      expense: putAwayExpense,
      date,
      planAmount: putAwayByWindow[index],
    }];
  };

  // Project all months, even closed ones, so opening a later drawer retains every
  // earlier bill and paycheck. Don't infer a shortfall while key data is unknown.
  const projectionReady =
    occurrencesLoaded && !expenses.loading && !expenses.error &&
    !accounts.loading && !accounts.error && !incomes.loading && !incomes.error &&
    !entries.loading && !entries.error && !exclusions.loading && !exclusions.error;
  const timelineMonths = [
    ...pastWindows.map((window) => ({ start: window.start, items: timelineFor(window, window.bills) })),
    ...windows.map((window, index) => ({ start: window.start, items: timelineFor(window, displayBillsFor(window, index)) })),
  ];
  const projectedTimelines = projectTimelineShortfalls(
    timelineMonths,
    projectionReady ? available : null,
    today,
  );

  return (
    <section
      className={`upcoming-bills-5xk3 ${putAway > 0 ? "attention" : ""}`}
    >
      <div className='upcoming-bills-5xk3__head'>
        <p className='upcoming-bills-5xk3__label'>Monthly bill plan</p>

        <div className='upcoming-bills-5xk3__controls'>
          {/* How many months the plan shows — saved per user. */}
          <Dropdown
            secondary
            value={windowCount}
            options={WINDOW_COUNT_OPTIONS.map((count) => ({
              value: count,
              label: `${count}`,
            }))}
            onChange={changeWindowCount}
            ariaLabel='Months to show'
          />

          {/* the manual paycheck editor only applies until an income schedule exists —
              from then on each window is covered by its scheduled income */}
          {!hasIncomeSchedule && editingPaycheck ? (
            <div className='upcoming-bills-5xk3__paycheck-edit'>
              <input
                onChange={(e) => setPaycheckDraft(e.target.value)}
                onKeyDown={handlePaycheckKeyDown}
                className='upcoming-bills-5xk3__paycheck-input'
                placeholder='0.00'
                inputMode='decimal'
                value={paycheckDraft}
                type='number'
                min='0'
                step='0.01'
                autoFocus
              />
              <button
                className='upcoming-bills-5xk3__icon-btn save'
                onClick={savePaycheck}
                aria-label='Save paycheck'
                type='button'
              >
                <MorphIcon icon={Check} label='Save' size={16} />
              </button>
              <button
                className='upcoming-bills-5xk3__icon-btn cancel'
                onClick={() => setEditingPaycheck(false)}
                aria-label='Cancel'
                type='button'
              >
                <MorphIcon icon={X} label='Cancel' size={16} />
              </button>
            </div>
          ) : !hasIncomeSchedule ? (
            <button
              className='upcoming-bills-5xk3__paycheck'
              onClick={startEditingPaycheck}
              title='Click to edit'
              type='button'
            >
              <span>
                Paycheck:{" "}
                {paycheck === null ? "— set amount —" : formatUSD(paycheck)}
              </span>
              <MorphIcon icon={Pencil} label='Edit paycheck' size={14} />
            </button>
          ) : null}
        </div>
      </div>

      {exclusions.error && (
        <p className='upcoming-bills-5xk3__warning' role='alert'>
          Could not load removed timeline items. Refresh the page to retry.
        </p>
      )}

      {/* headline: total still owed across the whole plan (put away rows included) */}
      {loading ? (
        <p className='upcoming-bills-5xk3__hint'>Loading…</p>
      ) : (
        <>
          <p className='upcoming-bills-5xk3__total'>{formatUSD(grandTotal)}</p>
          <p className='upcoming-bills-5xk3__hint'>
            due across {windowCount} months, including this month
            {!hasIncomeSchedule && paycheck === null
              ? " — add income in settings to see if you're covered"
              : hasFutureShortfall
                ? " — a later period comes up short (see its put away rows)"
                : " — every period is covered ✓"}
          </p>
        </>
      )}

      {/* Keep past months visible for unpaid bills or one-time items. */}
      {!loading &&
        occurrencesLoaded &&
        pastWindows.map((window, pastIndex) => {
          const unpaidBills = window.bills.filter(
            (bill) => !isBillPaid(bill.expense.id, bill.date),
          );
          const hasOneTimeIncome = scheduledIncomeItems(
            incomeList.filter((income) => !income.recurring), window.start, window.end,
          ).length > 0;
          const hasOneTimeExpense = window.bills.some((bill) => !bill.expense.recurring);
          const isJumpMonth = jumpDate && jumpDate >= window.start && jumpDate < window.end;
          if (unpaidBills.length === 0 && !hasOneTimeIncome && !hasOneTimeExpense && !isJumpMonth) return null;

          const pastKey = `past-${window.end.getTime()}`;
          const isOpen = !!openWindows[pastKey];
          const unpaidTotal = pastWindowUnpaid(window);
          const monthlyIncome = monthlyIncomeFor(window);
          const timeline = isOpen
            ? insertJumpMarker(projectedTimelines[pastIndex], window.start, window.end, jumpDate)
            : [];
          const visibleTimeline = filterTimeline(timeline, window);

          return (
            <div
              className={`upcoming-bills-5xk3__window ${unpaidBills.length > 0 ? "past-due" : ""} ${isOpen ? "open" : ""}`}
              key={pastKey}
            >
              <button
                className='upcoming-bills-5xk3__window-toggle'
                onClick={() => toggleWindow(pastKey)}
                aria-expanded={isOpen}
                type='button'
              >
                <div className='upcoming-bills-5xk3__window-title'>
                  <span className='upcoming-bills-5xk3__window-range'>
                    {formatMonthRange(window)}
                  </span>
                  <span className='upcoming-bills-5xk3__window-source'>
                    previous month
                  </span>
                </div>

                <div className='upcoming-bills-5xk3__window-summary'>
                  {unpaidBills.length > 0 && (
                    <span className='upcoming-bills-5xk3__verdict short'>
                      past due
                    </span>
                  )}
                  <span className='upcoming-bills-5xk3__window-due'>
                    {formatUSD(unpaidTotal)} · {unpaidBills.length} bill
                    {unpaidBills.length === 1 ? "" : "s"}
                  </span>
                  <span
                    className={`upcoming-bills-5xk3__chevron ${isOpen ? "open" : ""}`}
                  >
                    <MorphIcon
                      icon={ChevronDown}
                      label={isOpen ? "Collapse" : "Expand"}
                      size={18}
                    />
                  </span>
                </div>
              </button>

              {isOpen && (
                <div className='upcoming-bills-5xk3__window-body'>
                  <div className='upcoming-bills-5xk3__window-stats'>
                    <div className='upcoming-bills-5xk3__stat'>
                      <span>Income this month</span>
                      <span>{monthlyIncome === null ? "—" : formatUSD(monthlyIncome)}</span>
                    </div>
                  </div>
                  {monthFilter(window)}
                  {unpaidOnlyByMonth[formatDateKey(window.start)] && unpaidBills.length === 0 && (
                    <p className='upcoming-bills-5xk3__none'>No unpaid bills this month</p>
                  )}
                  <ul className='upcoming-bills-5xk3__list'>
                    {visibleTimeline.map(renderTimelineItem)}
                  </ul>
                </div>
              )}
            </div>
          );
        })}

      {/* per-window breakdown */}
      {!loading &&
        windows.map((window, index) => {
          const coverage = coverageFor(index);
          const unpaidTotal = unpaidTotalFor(index);
          const reserveReceived = reserveReceivedFor(index);
          const putAwayOutstanding = putAwayOutstandingFor(index);

          const displayBills = displayBillsFor(window, index);

          // reserves fold into the verdict: putting money away lowers what this window
          // keeps; a short window is covered by what earlier months reserved for it
          const verdict =
            coverage === null
              ? null
              : coverage + reserveReceived - unpaidTotal - putAwayOutstanding;
          const runningAfter = runningAfterByWindow[index] ?? null;

          const displayedDue = unpaidTotal + putAwayOutstanding;
          const billCount = displayBills.length;
          // open-body stat lines
          const scheduledTotal = displayBills.reduce(
            (sum, bill) => sum + (amountFor(bill) || 0),
            0,
          );
          const leftHere = index === 0 ? firstWindowVerdict : verdict;
          const monthlyIncome = monthlyIncomeFor(window);
          const isOpen = !!openWindows[index];
          const timeline = isOpen
            ? insertJumpMarker(
              insertTodayMarker(projectedTimelines[pastWindows.length + index], window.start, window.end, today),
              window.start, window.end, jumpDate,
            )
            : [];
          const visibleTimeline = filterTimeline(timeline, window);

          return (
            <div
              className={`upcoming-bills-5xk3__window ${isOpen ? "open" : ""}`}
              key={window.end.getTime()}
            >
              {/* collapsed header — always visible: range, verdict, bills total + count */}
              <button
                className='upcoming-bills-5xk3__window-toggle'
                onClick={() => toggleWindow(index)}
                aria-expanded={isOpen}
                type='button'
              >
                <div className='upcoming-bills-5xk3__window-title'>
                  <span className='upcoming-bills-5xk3__window-range'>
                    {formatMonthRange(window)}
                  </span>
                </div>

                <div className='upcoming-bills-5xk3__window-summary'>
                  {/* one badge: this window's left-over combined with the running
                      total accumulated across all months */}
                  {runningAfter !== null && (
                    <span
                      className={`upcoming-bills-5xk3__verdict ${runningAfter >= 0 ? "left" : "short"}`}
                      title='Accumulated balance after this month'
                    >
                      {formatUSD(runningAfter)}
                    </span>
                  )}
                  <span className='upcoming-bills-5xk3__window-due'>
                    {formatUSD(displayedDue)} · {billCount} bill
                    {billCount === 1 ? "" : "s"}
                  </span>
                  <span
                    className={`upcoming-bills-5xk3__chevron ${isOpen ? "open" : ""}`}
                  >
                    <MorphIcon
                      icon={ChevronDown}
                      label={isOpen ? "Collapse" : "Expand"}
                      size={18}
                    />
                  </span>
                </div>
              </button>

              {/* expanded body — the bill list, only when open */}
              {isOpen && (
                <div className='upcoming-bills-5xk3__window-body'>
                  {/* Full-month income and expenses, followed by projected balances. */}
                  <div className='upcoming-bills-5xk3__window-stats'>
                    <div className='upcoming-bills-5xk3__stat'>
                      <span>Income this month</span>
                      <span>{monthlyIncome === null ? "—" : formatUSD(monthlyIncome)}</span>
                    </div>
                    <div className='upcoming-bills-5xk3__stat'>
                      <span>Scheduled expenses</span>
                      <span>{formatUSD(scheduledTotal)}</span>
                    </div>
                    <div className='upcoming-bills-5xk3__stat'>
                      <span>Projected left this month</span>
                      <span
                        className={
                          leftHere !== null && leftHere < 0 ? "short" : ""
                        }
                      >
                        {leftHere === null
                          ? index === 0
                            ? "— balance unknown"
                            : "— no income schedule"
                          : formatUSD(leftHere)}
                      </span>
                    </div>
                    <div className='upcoming-bills-5xk3__stat'>
                      <span>Accumulated balance</span>
                      <span
                        className={
                          runningAfter !== null && runningAfter < 0
                            ? "short"
                            : ""
                        }
                      >
                        {runningAfter === null ? "—" : formatUSD(runningAfter)}
                      </span>
                    </div>
                  </div>

                  {monthFilter(window)}
                  {unpaidOnlyByMonth[formatDateKey(window.start)] &&
                    !visibleTimeline.some((item) => item.type === "bill") && (
                    <p className='upcoming-bills-5xk3__none'>No unpaid bills this month</p>
                  )}
                  {!unpaidOnlyByMonth[formatDateKey(window.start)] && displayBills.length === 0 && monthlyIncomeItems(window).length === 0 && (
                    <p className='upcoming-bills-5xk3__none'>No income or bills scheduled</p>
                  )}
                  {visibleTimeline.length > 0 && (
                    <ul className='upcoming-bills-5xk3__list'>
                      {visibleTimeline.map(renderTimelineItem)}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })}

      {/* current-period shortfall warning */}
      {firstWindowVerdict !== null && firstWindowVerdict < 0 && (
        <p className='upcoming-bills-5xk3__warning'>
          You&apos;re projected to be short {formatUSD(-firstWindowVerdict)} by the end of this month.
        </p>
      )}

      {/* final cumulative standing across the whole plan */}
      {!loading && (
        <div className='upcoming-bills-5xk3__final'>
          <p className='upcoming-bills-5xk3__label'>Final month finances</p>
          {finalBalance === null ? (
            <p className='upcoming-bills-5xk3__hint'>
              — set your balance{!hasIncomeSchedule ? " and paycheck" : ""} to
              see where you end up
            </p>
          ) : (
            <>
              <p
                className={`upcoming-bills-5xk3__total ${finalBalance < 0 ? "negative" : "positive"}`}
              >
                {formatUSD(finalBalance)}
              </p>
              <p className='upcoming-bills-5xk3__hint'>
                balance + future income − unpaid bills across {windowCount} months
              </p>
            </>
          )}
        </div>
      )}
      {linkingFor && (
        <TransactionPicker
          open
          title={`Link "${linkingFor.label}" to a transaction`}
          description={linkingFor.recurring
            ? "This link applies to every occurrence of this expense, including future months. Matching settled transactions can mark bills paid automatically."
            : "Matching settled transactions can mark this expense paid automatically."}
          initialQuery={linkingFor.linked_label || ""}
          onClose={() => setLinkingFor(null)}
          onSelect={(txn) =>
            linkExpense.post({ id: linkingFor.id, transaction_id: txn.transaction_id })
          }
          onUnlink={linkingFor.linked_label
            ? () => linkExpense.post({ id: linkingFor.id, transaction_id: "" })
            : undefined}
          busy={linkExpense.loading}
        />
      )}
      <ConfirmDialog
        open={!!deletingItem}
        title='Remove from timeline?'
        confirmLabel='Remove'
        busy={deleteBusy}
        onCancel={() => setDeletingItem(null)}
        onConfirm={confirmRemove}
      >
        Remove “{deletingItem?.label}” on {deletingItem ? formatDay(deletingItem.date) : ""} from the plan?
        This removes only this occurrence. Recurring schedules, recorded history, and the actual bank balance stay unchanged.
      </ConfirmDialog>
    </section>
  );
};
