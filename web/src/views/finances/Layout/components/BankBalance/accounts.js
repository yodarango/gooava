export const splitAccounts = (data) => {
  const accounts = Array.isArray(data) ? data : [];

  return {
    checkingAccounts: accounts.filter((account) => account.subtype === "checking"),
    otherAccounts: accounts.filter(
      (account) =>
        account.subtype !== "checking" &&
        account.type !== "credit" &&
        account.subtype !== "credit card",
    ),
  };
};

export const totalBalance = (accounts) =>
  accounts.reduce((sum, account) => sum + (account.current_balance || 0), 0);