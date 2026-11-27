import { useAppContext } from "../../../../context/appContextProvider";
import { API_GET_PLAID_ACCOUNTS, API_POST_PLAID_SYNC } from "@constants";
import { useGet, usePost } from "@utils";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@ds";
import { splitAccounts, totalBalance } from "./accounts";

// styles
import "./BankBalance.css";

const formatUSD = (value) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(value);

/*********************************************************************************************************
 * Replaces the manual "In the bank" card once a bank is connected. Lists every connected checking
 * account and other non-credit accounts in horizontal tabs. Also hosts the Sync button,
 * since the bank connection card is hidden while connected.
 * ******************************************************************************************************
 */
export const BankBalance = (props) => {
  const { refreshKey, onSynced } = props;
  const { showToast } = useAppContext();
  const [activeTab, setActiveTab] = useState("checking");
  const tabId = useId();
  const checkingTab = useRef(null);
  const otherTab = useRef(null);

  const accounts = useGet({
    url: API_GET_PLAID_ACCOUNTS,
    dependencies: [refreshKey],
  });

  const sync = usePost({
    url: API_POST_PLAID_SYNC,
    callback: (data) => {
      if (!data) return;

      const failed = data.failed || 0;
      showToast({
        message:
          `Bank synced — ${data.added} new, ${data.modified} updated, ${data.removed} removed` +
          (failed > 0
            ? ` — ${failed} source${failed > 1 ? "s" : ""} failed`
            : ""),
        type: failed > 0 ? "warning" : "success",
      });
      if (onSynced) onSynced();
    },
  });

  // surface sync errors as toasts
  useEffect(() => {
    if (sync.error) showToast({ message: String(sync.error), type: "danger" });
  }, [sync.error]);

  const { checkingAccounts, otherAccounts } = splitAccounts(accounts.data);
  const status = accounts.loading && !accounts.data
    ? "Loading accounts…"
    : accounts.error
      ? "Could not load accounts."
      : null;
  const handleTabKeyDown = (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "checking" : event.key === "End" ? "other" :
      activeTab === "checking" ? "other" : "checking";
    setActiveTab(next);
    (next === "checking" ? checkingTab : otherTab).current?.focus();
  };

  return (
    <section className='bank-balance-6pw1'>
      <div
        className='bank-balance-6pw1__tabs'
        role='tablist'
        aria-label='Account summaries'
        aria-orientation='horizontal'
        onKeyDown={handleTabKeyDown}
      >
        <button
          ref={checkingTab}
          id={`${tabId}-checking-tab`}
          className={`bank-balance-6pw1__tab ${activeTab === "checking" ? "active" : ""}`}
          role='tab'
          type='button'
          aria-selected={activeTab === "checking"}
          aria-controls={`${tabId}-checking-panel`}
          tabIndex={activeTab === "checking" ? 0 : -1}
          onClick={() => setActiveTab("checking")}
        >
          Checking
        </button>
        <button
          ref={otherTab}
          id={`${tabId}-other-tab`}
          className={`bank-balance-6pw1__tab ${activeTab === "other" ? "active" : ""}`}
          role='tab'
          type='button'
          aria-selected={activeTab === "other"}
          aria-controls={`${tabId}-other-panel`}
          tabIndex={activeTab === "other" ? 0 : -1}
          onClick={() => setActiveTab("other")}
        >
          Other accounts
        </button>
      </div>
      <div className='bank-balance-6pw1__card'>
        <div className='bank-balance-6pw1__header'>
          <p className='bank-balance-6pw1__label'>
            {activeTab === "checking" ? "Available" : "Other accounts"}
          </p>
          <Button
            secondary
            onClick={() => sync.post({})}
            isLoading={sync.loading}
            disabled={sync.loading}
            type='button'
          >
            Sync
          </Button>
        </div>
        <div className='bank-balance-6pw1__content'>
          <div
            id={`${tabId}-checking-panel`}
            role='tabpanel'
            aria-labelledby={`${tabId}-checking-tab`}
            hidden={activeTab !== "checking"}
            tabIndex={0}
          >
            {activeTab === "checking" && renderBalanceSummary(checkingAccounts, status, "No checking accounts connected.")}
          </div>
          <div
            id={`${tabId}-other-panel`}
            role='tabpanel'
            aria-labelledby={`${tabId}-other-tab`}
            hidden={activeTab !== "other"}
            tabIndex={0}
          >
            {activeTab === "other" && renderBalanceSummary(otherAccounts, status, "No other non-credit accounts connected.")}
          </div>
        </div>
      </div>
    </section>
  );
};

const renderBalanceSummary = (accounts, status, emptyMessage) => (
  <>
    {status ? (
      <p className='bank-balance-6pw1__hint'>{status}</p>
    ) : (
      <>
        {accounts.length > 0 ? (
          <ul className='bank-balance-6pw1__accounts'>
            {accounts.map((account) => (
              <li key={account.account_id} className='bank-balance-6pw1__account'>
                <span className='bank-balance-6pw1__account-name'>
                  {account.name}
                  {account.mask ? ` ••${account.mask}` : ""}
                </span>
                <span className='bank-balance-6pw1__account-amount'>
                  {formatUSD(account.current_balance || 0)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className='bank-balance-6pw1__hint'>{emptyMessage}</p>
        )}

        <p className='bank-balance-6pw1__total'>{formatUSD(totalBalance(accounts))}</p>
      </>
    )}
  </>
);
