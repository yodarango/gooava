package constants

const ROUTE_API_BASE = "/api"

const ROUTE_POST_LOGIN = ROUTE_API_BASE + "/login"
const ROUTE_POST_SIGNUP = ROUTE_API_BASE + "/signup"
const ROUTE_POST_VERIFY_EMAIL = ROUTE_API_BASE + "/verify-email"
const ROUTE_POST_FORGOT_PASSWORD = ROUTE_API_BASE + "/forgot-password"
const ROUTE_POST_CHANGE_PASSWORD = ROUTE_API_BASE + "/change-password"
const ROUTE_POST_UPDATE_PROFILE = ROUTE_API_BASE + "/update-profile"
const ROUTE_POST_TWO_FA = ROUTE_API_BASE + "/2fa"
const ROUTE_POST_VERIFY_TWO_FA = ROUTE_API_BASE + "/verify-2fa"

// sample
const ROUTE_GET_AUTH_SAMPLE = ROUTE_API_BASE + "/auth-sample"
const ROUTE_GET_PUBLIC_SAMPLE = ROUTE_API_BASE + "/public-sample"

// expenses
const ROUTE_POST_EXPENSES = ROUTE_API_BASE + "/expenses"
const ROUTE_GET_EXPENSES = ROUTE_API_BASE + "/expenses"
const ROUTE_POST_EXPENSES_UPDATE = ROUTE_API_BASE + "/expenses/update"
const ROUTE_POST_EXPENSES_DELETE = ROUTE_API_BASE + "/expenses/delete"
const ROUTE_GET_EXPENSE_CATEGORIES = ROUTE_API_BASE + "/expenses/categories"
const ROUTE_POST_EXPENSE_CATEGORIES = ROUTE_API_BASE + "/expenses/categories"
const ROUTE_POST_EXPENSE_CATEGORIES_UPDATE = ROUTE_API_BASE + "/expenses/categories/update"
const ROUTE_POST_EXPENSE_CATEGORIES_DELETE = ROUTE_API_BASE + "/expenses/categories/delete"
const ROUTE_POST_EXPENSE_OCCURRENCES_ENSURE = ROUTE_API_BASE + "/expenses/occurrences/ensure"
const ROUTE_POST_EXPENSE_OCCURRENCES_PAID = ROUTE_API_BASE + "/expenses/occurrences/paid"
const ROUTE_POST_EXPENSE_OCCURRENCES_AMOUNT = ROUTE_API_BASE + "/expenses/occurrences/amount"
const ROUTE_POST_EXPENSE_OCCURRENCES_REVIEW = ROUTE_API_BASE + "/expenses/occurrences/review"
const ROUTE_POST_EXPENSE_OCCURRENCES_CONFIRM = ROUTE_API_BASE + "/expenses/occurrences/confirm"
const ROUTE_GET_EXPENSE_OCCURRENCES_HISTORY = ROUTE_API_BASE + "/expenses/occurrences/history"
const ROUTE_POST_EXPENSES_LINK = ROUTE_API_BASE + "/expenses/link"

// incomes
const ROUTE_GET_INCOMES = ROUTE_API_BASE + "/incomes"
const ROUTE_POST_INCOMES = ROUTE_API_BASE + "/incomes"
const ROUTE_POST_INCOMES_UPDATE = ROUTE_API_BASE + "/incomes/update"
const ROUTE_POST_INCOMES_DELETE = ROUTE_API_BASE + "/incomes/delete"
const ROUTE_GET_INCOME_ENTRIES = ROUTE_API_BASE + "/incomes/entries"
const ROUTE_POST_INCOME_ENTRIES_APPROVE = ROUTE_API_BASE + "/incomes/entries/approve"
const ROUTE_POST_INCOME_ENTRIES_REJECT = ROUTE_API_BASE + "/incomes/entries/reject"

// finances
const ROUTE_GET_BANK_BALANCE = ROUTE_API_BASE + "/finances/bank-balance"
const ROUTE_POST_BANK_BALANCE = ROUTE_API_BASE + "/finances/bank-balance"
const ROUTE_GET_FINANCE_PREFERENCES = ROUTE_API_BASE + "/finances/preferences"
const ROUTE_TIMELINE_EXCLUSIONS = ROUTE_API_BASE + "/finances/timeline-exclusions"
const ROUTE_POST_FINANCE_PREFERENCES = ROUTE_API_BASE + "/finances/preferences"
const ROUTE_GET_SPENDING_BREAKDOWN = ROUTE_API_BASE + "/finances/spending-breakdown"

// milestones
const ROUTE_GET_MILESTONES = ROUTE_API_BASE + "/milestones"
const ROUTE_POST_MILESTONES = ROUTE_API_BASE + "/milestones"
const ROUTE_POST_MILESTONES_UPDATE = ROUTE_API_BASE + "/milestones/update"
const ROUTE_POST_MILESTONES_DELETE = ROUTE_API_BASE + "/milestones/delete"

// plaid
const ROUTE_POST_PLAID_LINK_TOKEN = ROUTE_API_BASE + "/plaid/link-token/create"
const ROUTE_POST_PLAID_EXCHANGE = ROUTE_API_BASE + "/plaid/exchange"
const ROUTE_POST_PLAID_SYNC = ROUTE_API_BASE + "/plaid/sync"
const ROUTE_GET_PLAID_TRANSACTIONS = ROUTE_API_BASE + "/plaid/transactions"
const ROUTE_GET_PLAID_ACCOUNTS = ROUTE_API_BASE + "/plaid/accounts"
const ROUTE_GET_PLAID_ITEMS = ROUTE_API_BASE + "/plaid/items"
const ROUTE_GET_PLAID_STATUS = ROUTE_API_BASE + "/plaid/status"

// chat
const ROUTE_GET_CHAT_CONVERSATIONS = ROUTE_API_BASE + "/chat/conversations"
const ROUTE_POST_CHAT_CONVERSATIONS = ROUTE_API_BASE + "/chat/conversations"
const ROUTE_POST_CHAT_CONVERSATIONS_DELETE = ROUTE_API_BASE + "/chat/conversations/delete"
const ROUTE_GET_CHAT_MESSAGES = ROUTE_API_BASE + "/chat/messages"
const ROUTE_POST_CHAT_MESSAGES = ROUTE_API_BASE + "/chat/messages"
const ROUTE_GET_CHAT_TOKEN_USAGE = ROUTE_API_BASE + "/chat/token-usage"

// context must have a predefined custom context key type
type contextKey string

const USER_CONTEXT_AUTH_KEY contextKey = "currentUser"
