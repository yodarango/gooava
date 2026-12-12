export const ROUTE_HOME = "/";
export const ROUTE_AUTH = "/auth";
export const ROUTE_AUTH_VERIFY = "/auth/verify";
export const ROUTE_FINANCES = "/finances";
export const ROUTE_CALENDAR = "/calendar";
export const ROUTE_ME = "/me";

// api base
export const API_BASE = import.meta.env.VITE_API_BASE || "/api";

// api auth routes
export const API_POST_LOGIN = API_BASE + "/login";
export const API_POST_SIGNUP = API_BASE + "/signup";
export const API_GET_VERIFY_EMAIL = API_BASE + "/verify-email";
export const API_POST_FORGOT_PASSWORD = API_BASE + "/forgot-password";
export const API_POST_CHANGE_PASSWORD = API_BASE + "/change-password";
export const API_POST_UPDATE_PROFILE = API_BASE + "/update-profile";
export const API_POST_TWO_FA = API_BASE + "/2fa";
export const API_POST_VERIFY_TWO_FA = API_BASE + "/verify-2fa";

// api expense routes
export const API_POST_EXPENSES = API_BASE + "/expenses";
export const API_GET_EXPENSES = API_BASE + "/expenses";
export const API_POST_EXPENSES_UPDATE = API_BASE + "/expenses/update";
export const API_POST_EXPENSES_DELETE = API_BASE + "/expenses/delete";
export const API_GET_EXPENSE_CATEGORIES = API_BASE + "/expenses/categories";
export const API_POST_EXPENSE_CATEGORIES = API_BASE + "/expenses/categories";
export const API_POST_EXPENSE_CATEGORIES_UPDATE = API_BASE + "/expenses/categories/update";
export const API_POST_EXPENSE_CATEGORIES_DELETE = API_BASE + "/expenses/categories/delete";
export const API_POST_EXPENSE_OCCURRENCES_ENSURE = API_BASE + "/expenses/occurrences/ensure";
export const API_POST_EXPENSE_OCCURRENCES_PAID = API_BASE + "/expenses/occurrences/paid";
export const API_POST_EXPENSE_OCCURRENCE_AMOUNT = API_BASE + "/expenses/occurrences/amount";
export const API_POST_EXPENSE_OCCURRENCES_REVIEW = API_BASE + "/expenses/occurrences/review";
export const API_POST_EXPENSE_OCCURRENCES_CONFIRM = API_BASE + "/expenses/occurrences/confirm";
export const API_GET_EXPENSE_OCCURRENCES_HISTORY = API_BASE + "/expenses/occurrences/history";
export const API_POST_EXPENSES_LINK = API_BASE + "/expenses/link";

// api income routes
export const API_POST_INCOMES = API_BASE + "/incomes";
export const API_GET_INCOMES = API_BASE + "/incomes";
export const API_POST_INCOMES_UPDATE = API_BASE + "/incomes/update";
export const API_POST_INCOMES_DELETE = API_BASE + "/incomes/delete";
export const API_GET_INCOME_ENTRIES = API_BASE + "/incomes/entries";
export const API_POST_INCOME_ENTRIES_APPROVE = API_BASE + "/incomes/entries/approve";
export const API_POST_INCOME_ENTRIES_REJECT = API_BASE + "/incomes/entries/reject";

// api finances routes
export const API_GET_BANK_BALANCE = API_BASE + "/finances/bank-balance";
export const API_POST_BANK_BALANCE = API_BASE + "/finances/bank-balance";
export const API_GET_FINANCE_PREFERENCES = API_BASE + "/finances/preferences";
export const API_POST_FINANCE_PREFERENCES = API_BASE + "/finances/preferences";
export const API_GET_SPENDING_BREAKDOWN = API_BASE + "/finances/spending-breakdown";
export const API_TIMELINE_EXCLUSIONS = API_BASE + "/finances/timeline-exclusions";

// api milestone routes
export const API_GET_MILESTONES = API_BASE + "/milestones";
export const API_POST_MILESTONES = API_BASE + "/milestones";
export const API_POST_MILESTONES_UPDATE = API_BASE + "/milestones/update";
export const API_POST_MILESTONES_DELETE = API_BASE + "/milestones/delete";

// api plaid routes
export const API_POST_PLAID_LINK_TOKEN = API_BASE + "/plaid/link-token/create";
export const API_POST_PLAID_EXCHANGE = API_BASE + "/plaid/exchange";
export const API_POST_PLAID_SYNC = API_BASE + "/plaid/sync";
export const API_GET_PLAID_TRANSACTIONS = API_BASE + "/plaid/transactions";
export const API_GET_PLAID_ACCOUNTS = API_BASE + "/plaid/accounts";
export const API_GET_PLAID_ITEMS = API_BASE + "/plaid/items";
export const API_GET_PLAID_STATUS = API_BASE + "/plaid/status";

// api chat routes
export const API_GET_CHAT_CONVERSATIONS = API_BASE + "/chat/conversations";
export const API_POST_CHAT_CONVERSATIONS = API_BASE + "/chat/conversations";
export const API_POST_CHAT_CONVERSATIONS_DELETE = API_BASE + "/chat/conversations/delete";
export const API_GET_CHAT_MESSAGES = API_BASE + "/chat/messages";
export const API_POST_CHAT_MESSAGES = API_BASE + "/chat/messages";
export const API_GET_CHAT_TOKEN_USAGE = API_BASE + "/chat/token-usage";

// user statuses
export const USER_STATUS_PENDING = "pending";
export const USER_STATUS_ACTIVE = "active";
export const USER_STATUS_DELETED = "deleted";

// expense recurring schedules
// values follow the JS Date convention: 0 = Sunday … 6 = Saturday
export const DAYS_OF_WEEK = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
