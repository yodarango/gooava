import { strict as assert } from "node:assert";
import { test } from "node:test";
import { splitAccounts, totalBalance } from "../src/views/finances/Layout/components/BankBalance/accounts.js";

test("separates checking from other accounts and excludes credit cards", () => {
  const checking = { type: "depository", subtype: "checking", current_balance: 100 };
  const savings = { type: "depository", subtype: "savings", current_balance: 125.5 };
  const hsa = { type: "investment", subtype: "hsa", current_balance: 300 };
  const investment = { type: "investment", subtype: "brokerage", current_balance: 500 };
  const credit = { type: "credit", subtype: "credit card", current_balance: 75 };
  const creditWithoutType = { subtype: "credit card", current_balance: 25 };

  const result = splitAccounts([checking, savings, hsa, investment, credit, creditWithoutType]);
  assert.deepEqual(result.checkingAccounts, [checking]);
  assert.deepEqual(result.otherAccounts, [savings, hsa, investment]);
  assert.equal(totalBalance(result.checkingAccounts), 100);
  assert.equal(totalBalance(result.otherAccounts), 925.5);
});

test("handles empty data and missing balances", () => {
  assert.deepEqual(splitAccounts(null), { checkingAccounts: [], otherAccounts: [] });
  assert.equal(totalBalance([{ current_balance: null }, { current_balance: -10 }]), -10);
  assert.equal(totalBalance([]), 0);
});