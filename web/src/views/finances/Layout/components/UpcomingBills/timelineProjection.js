// Project cash from the current balance through the already-sorted monthly timelines.
// Older unpaid bills are still owed now; historical income and paid bills are already
// reflected in the balance. Unknown balances produce no projections.
export function projectTimelineShortfalls(months, balance, today) {
  let cash = Number.isFinite(balance) ? Math.round(balance * 100) : null;
  let reserved = 0;
  const currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);

  return months.map(({ start, items }) => {
    // Money set aside in a prior month becomes available for later bills.
    if (cash !== null && start > currentMonth) cash += reserved;
    reserved = 0;

    return items.map((item) => {
      if (cash === null) return { ...item, short: false, balanceAfter: null };
      if (item.type === "income") {
        // Today's income may already be included in the current bank balance.
        if (item.date > today) cash += Math.round(item.income.amount * 100);
        return { ...item, short: false, balanceAfter: null };
      }
      if (item.paid) return { ...item, short: false, balanceAfter: null };

      const amount = Math.round(item.amount * 100);
      const short = cash < amount;
      if (item.bill.expense.category === "put away") {
        // Only transfer money actually available; a failed reservation isn't debt.
        const transfer = Math.max(0, Math.min(amount, cash));
        cash -= transfer;
        reserved += transfer;
      } else {
        // Continue projecting as if each bill is paid, even when it causes a deficit.
        cash -= amount;
      }
      return { ...item, short, balanceAfter: cash / 100 };
    });
  });
}

// Add a display-only divider before every item on today's date, including when
// there are no items today. Other months and the projected items stay unchanged.
export function insertTodayMarker(items, start, end, today) {
  if (today < start || today >= end) return items;

  const index = items.findIndex((item) => item.date >= today);
  const position = index === -1 ? items.length : index;
  return [
    ...items.slice(0, position),
    { type: "today", date: today },
    ...items.slice(position),
  ];
}

// A jump target is visible even on a date without any income or bills.
export function insertJumpMarker(items, start, end, date) {
  if (!date || date < start || date >= end) return items;
  const index = items.findIndex((item) => item.date >= date);
  const position = index === -1 ? items.length : index;
  return [
    ...items.slice(0, position),
    { type: "jump", date },
    ...items.slice(position),
  ];
}

// Filter only bill rows after projection; income and date markers remain visible.
export function filterUnpaidBills(items, unpaidOnly) {
  return unpaidOnly ? items.filter((item) => item.type !== "bill" || !item.paid) : items;
}