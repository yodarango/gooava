package models

import (
	"database/sql"
	"fmt"
	"strings"
	"time"
)

// ExpenseOccurrence is one concrete bill (a row in expense_occurrences) for an expense.
// The `expenses` row is the "type"/schedule; this is a single payable instance of it.
type ExpenseOccurrence struct {
	Id                int64   `json:"id"`
	UserID            uint    `json:"user_id"`
	ExpenseID         int64   `json:"expense_id"`
	DueOn             string  `json:"due_on"` // YYYY-MM-DD
	Amount            float64 `json:"amount"`
	AmountCustom      bool    `json:"amount_custom"` // hand-edited — expense updates stop cascading onto this row
	Paid              bool    `json:"paid"`
	PaidSource        string  `json:"paid_source"` // "", "auto", "manual"
	PaidTransactionID string  `json:"paid_transaction_id"`
	PaidAt            string  `json:"paid_at"`
}

// OccurrenceTransactionMatch is the Plaid transaction proposed (or recorded) as the
// payment for an expense occurrence.
type OccurrenceTransactionMatch struct {
	TransactionID string  `json:"transaction_id"`
	Name          string  `json:"name"`
	MerchantName  string  `json:"merchant_name"`
	Amount        float64 `json:"amount"`
	Date          string  `json:"date"`
}

// PastDueOccurrence is an unpaid past-due occurrence joined with its expense's labels and
// the transaction it string-matches (nil when nothing matched — those need manual handling).
type PastDueOccurrence struct {
	ExpenseOccurrence
	ExpenseLabel string                      `json:"expense_label"`
	LinkedLabel  string                      `json:"linked_label"`
	Match        *OccurrenceTransactionMatch `json:"match"`
}

// OccurrencePayment confirms one occurrence as paid by a specific transaction.
type OccurrencePayment struct {
	Id            int64  `json:"id"`
	TransactionID string `json:"transaction_id"`
}

// PaidExpenseOccurrence is a paid occurrence joined with its expense's label — one row
// of the billing history.
type PaidExpenseOccurrence struct {
	ExpenseOccurrence
	ExpenseLabel string `json:"expense_label"`
}

/**************************************************************************************
* EnsureExpenseOccurrences inserts any missing occurrence rows for the given
* (expense_id, due_on) pairs, then returns every occurrence for the user in the range.
* Existing rows are left untouched (a paid row is never overwritten).
**************************************************************************************/
func EnsureExpenseOccurrences(userID uint, items []struct {
	ExpenseID int64
	DueOn     string
	Amount    float64
}) error {
	for _, item := range items {
		if item.Amount > 0 {
			// plan-materialized rows (the "put away" expense): the plan computes the
			// amount per occurrence, so refresh it — unless the row is paid (done)
			// or hand-edited (amount_custom). The amount is passed twice because the
			// table names alone would make the update clause ambiguous with the
			// SELECT's expenses columns.
			_, err := ModelsRepo.DB.Conn.Exec(
				`INSERT INTO expense_occurrences(user_id, expense_id, due_on, amount)
				 SELECT ?, e.id, ?, ?
				 FROM expenses e
				 WHERE e.id = ? AND e.user_id = ?
				 ON DUPLICATE KEY UPDATE
				   expense_occurrences.amount = IF(expense_occurrences.paid = 0 AND expense_occurrences.amount_custom = 0, ?, expense_occurrences.amount)`,
				userID, item.DueOn, item.Amount, item.ExpenseID, userID, item.Amount,
			)
			if err != nil {
				return fmt.Errorf("could not ensure expense occurrence (%v on %v): %w", item.ExpenseID, item.DueOn, err)
			}
			continue
		}

		_, err := ModelsRepo.DB.Conn.Exec(
			`INSERT IGNORE INTO expense_occurrences(user_id, expense_id, due_on, amount)
			 SELECT ?, e.id, ?, e.amount
			 FROM expenses e
			 WHERE e.id = ? AND e.user_id = ?`,
			userID, item.DueOn, item.ExpenseID, userID,
		)
		if err != nil {
			return fmt.Errorf("could not ensure expense occurrence (%v on %v): %w", item.ExpenseID, item.DueOn, err)
		}
	}
	return nil
}

/**************************************************************************************
* GetPutAwayExpenseID returns the id of the user's plan-owned "put away" expense
* (category 'put away'), or 0 when it does not exist yet.
**************************************************************************************/
func GetPutAwayExpenseID(userID uint) (int64, error) {
	var id int64
	err := ModelsRepo.DB.Conn.QueryRow(
		"SELECT id FROM expenses WHERE user_id = ? AND category = 'put away' ORDER BY id LIMIT 1",
		userID,
	).Scan(&id)
	if err == sql.ErrNoRows {
		return 0, nil
	}
	if err != nil {
		return 0, fmt.Errorf("could not look up put away expense: %w", err)
	}
	return id, nil
}

/**************************************************************************************
* PruneExpenseOccurrences deletes the expense's unpaid, non-custom occurrences in
* [fromDate, toDate] whose due_on is not in keepDates — the plan's materialized
* put-away rows must exactly match what the current plan computed.
**************************************************************************************/
func PruneExpenseOccurrences(userID uint, expenseID int64, fromDate, toDate string, keepDates []string) error {
	query := `
		DELETE FROM expense_occurrences
		WHERE user_id = ? AND expense_id = ? AND paid = 0 AND amount_custom = 0
		  AND due_on >= ? AND due_on <= ?
	`
	args := []interface{}{userID, expenseID, fromDate, toDate}

	if len(keepDates) > 0 {
		placeholders := make([]string, len(keepDates))
		for i, date := range keepDates {
			placeholders[i] = "?"
			args = append(args, date)
		}
		query += fmt.Sprintf(" AND due_on NOT IN (%s)", strings.Join(placeholders, ","))
	}

	if _, err := ModelsRepo.DB.Conn.Exec(query, args...); err != nil {
		return fmt.Errorf("could not prune expense occurrences: %w", err)
	}
	return nil
}

/**************************************************************************************
* ListExpenseOccurrences returns every occurrence for the user with due_on in
* [fromDate, toDate] (inclusive), joined with the expense label for display.
* Ordered by due date.
**************************************************************************************/
func ListExpenseOccurrences(userID uint, fromDate, toDate string) ([]ExpenseOccurrence, error) {
	query := `
		SELECT id, expense_id, DATE_FORMAT(due_on, '%Y-%m-%d'), amount, amount_custom, paid,
		       COALESCE(paid_source, ''), COALESCE(paid_transaction_id, ''),
		       COALESCE(DATE_FORMAT(paid_at, '%Y-%m-%d %H:%i:%s'), '')
		FROM expense_occurrences
		WHERE user_id = ? AND due_on >= ? AND due_on <= ?
		ORDER BY due_on, id
	`

	rows, err := ModelsRepo.DB.Conn.Query(query, userID, fromDate, toDate)
	if err != nil {
		return nil, fmt.Errorf("could not list expense occurrences: %w", err)
	}
	defer rows.Close()

	occurrences := make([]ExpenseOccurrence, 0)
	for rows.Next() {
		var o ExpenseOccurrence
		if err := rows.Scan(&o.Id, &o.ExpenseID, &o.DueOn, &o.Amount, &o.AmountCustom, &o.Paid, &o.PaidSource, &o.PaidTransactionID, &o.PaidAt); err != nil {
			return nil, fmt.Errorf("could not scan expense occurrence: %w", err)
		}
		occurrences = append(occurrences, o)
	}

	return occurrences, nil
}

/**************************************************************************************
* AutoPayLinkedOccurrences marks every unpaid occurrence of an expense the user explicitly
* linked to a transaction (expenses.linked_label) as paid when a synced transaction matches
* that label — the link is the user's standing confirmation, so no review is needed. Each
* settled transaction is matched to its nearest bill date, before or after the due date.
* Returns the ids of the occurrences that were auto-paid.
**************************************************************************************/
func AutoPayLinkedOccurrences(userID uint) ([]int64, error) {
	occurrences, err := listOccurrenceRows(userID, true)
	if err != nil {
		return nil, err
	}
	if len(occurrences) == 0 {
		return []int64{}, nil
	}

	transactions, err := listMatchCandidates(userID)
	if err != nil {
		return nil, err
	}
	used, err := listUsedTransactionIDs(userID)
	if err != nil {
		return nil, err
	}

	matches := matchTransactionsToOccurrences(occurrences, transactions, used, true)

	ids := make([]int64, 0, len(matches))
	for occurrenceID, txn := range matches {
		result, err := ModelsRepo.DB.Conn.Exec(
			`UPDATE expense_occurrences
			 SET paid = 1, paid_source = 'auto', paid_transaction_id = ?, paid_at = NOW()
			 WHERE id = ? AND user_id = ? AND paid = 0`,
			txn.TransactionID, occurrenceID, userID,
		)
		if err != nil {
			return nil, fmt.Errorf("could not auto-pay expense occurrence %v: %w", occurrenceID, err)
		}
		if changed, err := result.RowsAffected(); err == nil && changed > 0 {
			ids = append(ids, occurrenceID)
		}
	}

	return ids, nil
}

/**************************************************************************************
* ListPastDueOccurrences returns the user's unpaid occurrences with due_on in
* [fromDate, toDate] (the past-due review range), each joined with its expense's labels
* and the transaction it string-matches (nil when none). A transaction already recorded
* as paying another occurrence is never proposed twice.
**************************************************************************************/
func ListPastDueOccurrences(userID uint, fromDate, toDate string) ([]PastDueOccurrence, error) {
	rows, err := listOccurrenceRows(userID, false)
	if err != nil {
		return nil, err
	}
	if fromDate != "" || toDate != "" {
		found := false
		for i := range rows {
			if !rows[i].Paid && (fromDate == "" || rows[i].DueOn >= fromDate) && (toDate == "" || rows[i].DueOn <= toDate) {
				found = true
				break
			}
		}
		if !found {
			return []PastDueOccurrence{}, nil
		}
	}

	transactions, err := listMatchCandidates(userID)
	if err != nil {
		return nil, err
	}
	used, err := listUsedTransactionIDs(userID)
	if err != nil {
		return nil, err
	}

	matches := matchTransactionsToOccurrences(rows, transactions, used, false)

	occurrences := make([]PastDueOccurrence, 0, len(rows))
	for _, row := range rows {
		if row.Paid || (fromDate != "" && row.DueOn < fromDate) || (toDate != "" && row.DueOn > toDate) {
			continue
		}
		occurrence := PastDueOccurrence{
			ExpenseOccurrence: ExpenseOccurrence{
				Id:        row.Id,
				ExpenseID: row.ExpenseID,
				DueOn:     row.DueOn,
				Amount:    row.Amount,
			},
			ExpenseLabel: row.ExpenseLabel,
			LinkedLabel:  row.LinkedLabel,
		}
		if txn, ok := matches[row.Id]; ok {
			matched := *txn
			occurrence.Match = &matched
		}
		occurrences = append(occurrences, occurrence)
	}

	return occurrences, nil
}

/**************************************************************************************
* SetExpenseOccurrencesPaidWithTransactions marks the user's occurrences paid (source
* 'auto') with the transaction that paid each one — the batch behind the review card's
* "mark them paid" confirmation. Each transaction must be one of the user's own synced
* transactions. Returns how many occurrences were marked.
**************************************************************************************/
func SetExpenseOccurrencesPaidWithTransactions(userID uint, payments []OccurrencePayment) (int, error) {
	marked := 0

	for _, payment := range payments {
		var exists int
		err := ModelsRepo.DB.Conn.QueryRow(
			"SELECT 1 FROM plaid_transactions WHERE user_id = ? AND transaction_id = ?",
			userID, payment.TransactionID,
		).Scan(&exists)
		if err != nil {
			return marked, fmt.Errorf("transaction %s is not one of the user's synced transactions", payment.TransactionID)
		}

		result, err := ModelsRepo.DB.Conn.Exec(
			`UPDATE expense_occurrences
			 SET paid = 1, paid_source = 'auto', paid_transaction_id = ?, paid_at = NOW()
			 WHERE id = ? AND user_id = ?`,
			payment.TransactionID, payment.Id, userID,
		)
		if err != nil {
			return marked, fmt.Errorf("could not mark occurrence %v paid: %w", payment.Id, err)
		}
		if changed, err := result.RowsAffected(); err == nil {
			marked += int(changed)
		}
	}

	return marked, nil
}

/**************************************************************************************
* ListPaidExpenseOccurrences returns the user's paid occurrences with due_on in
* [fromDate, toDate), newest due date first, joined with the expense label — one page
* (one month) of the billing history.
**************************************************************************************/
func ListPaidExpenseOccurrences(userID uint, fromDate, toDate string) ([]PaidExpenseOccurrence, error) {
	rows, err := ModelsRepo.DB.Conn.Query(
		`SELECT eo.id, eo.expense_id, DATE_FORMAT(eo.due_on, '%Y-%m-%d'), eo.amount,
		        COALESCE(eo.paid_source, ''), COALESCE(eo.paid_transaction_id, ''),
		        COALESCE(DATE_FORMAT(eo.paid_at, '%Y-%m-%d %H:%i:%s'), ''),
		        e.label
		 FROM expense_occurrences eo
		 JOIN expenses e ON e.id = eo.expense_id
		 WHERE eo.user_id = ? AND eo.paid = 1 AND eo.due_on >= ? AND eo.due_on < ?
		 ORDER BY eo.due_on DESC, eo.id DESC`,
		userID, fromDate, toDate,
	)
	if err != nil {
		return nil, fmt.Errorf("could not list paid expense occurrences: %w", err)
	}
	defer rows.Close()

	occurrences := make([]PaidExpenseOccurrence, 0)
	for rows.Next() {
		var o PaidExpenseOccurrence
		if err := rows.Scan(
			&o.Id, &o.ExpenseID, &o.DueOn, &o.Amount,
			&o.PaidSource, &o.PaidTransactionID, &o.PaidAt,
			&o.ExpenseLabel,
		); err != nil {
			return nil, fmt.Errorf("could not scan paid expense occurrence: %w", err)
		}
		occurrences = append(occurrences, o)
	}

	return occurrences, nil
}

/**************************************************************************************
* HasPaidExpenseOccurrencesBefore reports whether the user has any paid occurrence with
* a due date before the given one — i.e. whether the billing history has earlier pages.
**************************************************************************************/
func HasPaidExpenseOccurrencesBefore(userID uint, beforeDate string) (bool, error) {
	var exists int
	err := ModelsRepo.DB.Conn.QueryRow(
		`SELECT 1 FROM expense_occurrences
		 WHERE user_id = ? AND paid = 1 AND due_on < ? LIMIT 1`,
		userID, beforeDate,
	).Scan(&exists)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("could not check earlier paid occurrences: %w", err)
	}

	return true, nil
}

// occurrenceMatchRow includes paid dates so old transactions cannot pay later bills.
type occurrenceMatchRow struct {
	Id           int64
	ExpenseID    int64
	DueOn        string
	Amount       float64
	Paid         bool
	ExpenseLabel string
	LinkedLabel  string
}

/**************************************************************************************
* listOccurrenceRows loads the user's occurrences, including paid ones, with matching
* labels. linkedOnly keeps only occurrences of explicitly linked expenses.
**************************************************************************************/
func listOccurrenceRows(userID uint, linkedOnly bool) ([]occurrenceMatchRow, error) {
	query := `
		SELECT eo.id, eo.expense_id, DATE_FORMAT(eo.due_on, '%Y-%m-%d'), eo.amount, eo.paid,
		       e.label, COALESCE(e.linked_label, '')
		FROM expense_occurrences eo
		JOIN expenses e ON e.id = eo.expense_id
		WHERE eo.user_id = ?
		  AND NOT EXISTS (SELECT 1 FROM timeline_exclusions tx
		      WHERE tx.user_id = eo.user_id AND tx.kind = 'expense'
		        AND tx.source_id = eo.expense_id AND tx.occurred_on = eo.due_on)
	`
	args := []interface{}{userID}
	if linkedOnly {
		query += " AND e.linked_label IS NOT NULL AND e.linked_label <> ''"
	}
	query += " ORDER BY eo.due_on, eo.id"

	rows, err := ModelsRepo.DB.Conn.Query(query, args...)
	if err != nil {
		return nil, fmt.Errorf("could not list expense occurrences for matching: %w", err)
	}
	defer rows.Close()

	occurrences := make([]occurrenceMatchRow, 0)
	for rows.Next() {
		var row occurrenceMatchRow
		if err := rows.Scan(&row.Id, &row.ExpenseID, &row.DueOn, &row.Amount, &row.Paid, &row.ExpenseLabel, &row.LinkedLabel); err != nil {
			return nil, fmt.Errorf("could not scan expense occurrence for matching: %w", err)
		}
		occurrences = append(occurrences, row)
	}

	return occurrences, nil
}

/**************************************************************************************
* listMatchCandidates loads the user's settled transactions, oldest first, for matching.
* Pending transactions are excluded — they can still change or disappear.
**************************************************************************************/
func listMatchCandidates(userID uint) ([]OccurrenceTransactionMatch, error) {
	rows, err := ModelsRepo.DB.Conn.Query(
		`SELECT transaction_id, name, COALESCE(merchant_name, ''), amount, DATE_FORMAT(date, '%Y-%m-%d')
		 FROM plaid_transactions
		 WHERE user_id = ? AND pending = 0
		 ORDER BY date, id`,
		userID,
	)
	if err != nil {
		return nil, fmt.Errorf("could not list match candidate transactions: %w", err)
	}
	defer rows.Close()

	transactions := make([]OccurrenceTransactionMatch, 0)
	for rows.Next() {
		var txn OccurrenceTransactionMatch
		if err := rows.Scan(&txn.TransactionID, &txn.Name, &txn.MerchantName, &txn.Amount, &txn.Date); err != nil {
			return nil, fmt.Errorf("could not scan match candidate transaction: %w", err)
		}
		transactions = append(transactions, txn)
	}

	return transactions, nil
}

/**************************************************************************************
* listUsedTransactionIDs returns the ids of the transactions already recorded as paying
* one of the user's occurrences — a transaction must never pay two bills.
**************************************************************************************/
func listUsedTransactionIDs(userID uint) (map[string]bool, error) {
	rows, err := ModelsRepo.DB.Conn.Query(
		`SELECT DISTINCT paid_transaction_id FROM expense_occurrences
		 WHERE user_id = ? AND paid_transaction_id IS NOT NULL AND paid_transaction_id <> ''`,
		userID,
	)
	if err != nil {
		return nil, fmt.Errorf("could not list used transaction ids: %w", err)
	}
	defer rows.Close()

	used := make(map[string]bool)
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, fmt.Errorf("could not scan used transaction id: %w", err)
		}
		used[id] = true
	}

	return used, nil
}

/**************************************************************************************
* matchTransactionsToOccurrences considers each unused transaction and its closest
* matching bill date, regardless of whether the payment was early or late. Paid or
* already-matched dates block reassignment to a more distant bill. Equidistant dates
* prefer an available bill, then the earlier due date and lower occurrence id.
* linkedOnly restricts matching to the user-linked label — the only pairing allowed
* to happen without the user's confirmation.
**************************************************************************************/
func matchTransactionsToOccurrences(occurrences []occurrenceMatchRow, transactions []OccurrenceTransactionMatch, used map[string]bool, linkedOnly bool) map[int64]*OccurrenceTransactionMatch {
	dueDates := make([]time.Time, len(occurrences))
	validDates := make([]bool, len(occurrences))
	for i := range occurrences {
		date, err := time.Parse("2006-01-02", occurrences[i].DueOn)
		if err == nil {
			dueDates[i], validDates[i] = date, true
		}
	}
	taken := make(map[string]bool, len(used))
	for id := range used {
		taken[id] = true
	}
	matches := make(map[int64]*OccurrenceTransactionMatch)
	for i := range transactions {
		txn := &transactions[i]
		if txn.TransactionID == "" || taken[txn.TransactionID] {
			continue
		}
		txnDate, err := time.Parse("2006-01-02", txn.Date)
		if err != nil {
			continue
		}
		name, merchant := normalizeLabel(txn.Name), normalizeLabel(txn.MerchantName)
		best := -1
		var bestDistance time.Duration
		for j, occurrence := range occurrences {
			if !validDates[j] {
				continue
			}
			linked := normalizeLabel(occurrence.LinkedLabel)
			expense := normalizeLabel(occurrence.ExpenseLabel)
			matchesLabel := func(label string) bool {
				return label != "" && (label == name || label == merchant)
			}
			if !matchesLabel(linked) && (linkedOnly || !matchesLabel(expense)) {
				continue
			}
			distance := txnDate.Sub(dueDates[j])
			if distance < 0 {
				distance = -distance
			}
			_, alreadyMatched := matches[occurrence.Id]
			available := !occurrence.Paid && !alreadyMatched
			if best >= 0 {
				bestOccurrence := occurrences[best]
				_, bestMatched := matches[bestOccurrence.Id]
				bestAvailable := !bestOccurrence.Paid && !bestMatched
				if distance > bestDistance || (distance == bestDistance &&
					(available == bestAvailable && (occurrence.DueOn > bestOccurrence.DueOn ||
						(occurrence.DueOn == bestOccurrence.DueOn && occurrence.Id >= bestOccurrence.Id)) ||
						!available && bestAvailable)) {
					continue
				}
			}
			best, bestDistance = j, distance
		}
		if best >= 0 && !occurrences[best].Paid && matches[occurrences[best].Id] == nil {
			matches[occurrences[best].Id] = txn
			taken[txn.TransactionID] = true
		}
	}

	return matches
}

func normalizeLabel(label string) string {
	return strings.ToLower(strings.TrimSpace(label))
}

/**************************************************************************************
* SetExpenseOccurrencePaid marks one of the user's occurrences paid (source 'manual')
* or unpaid, clearing the paid metadata when un-marking. Returns whether a row changed.
**************************************************************************************/
func SetExpenseOccurrencePaid(userID uint, id int64, paid bool) (bool, error) {
	var query string
	if paid {
		query = `
			UPDATE expense_occurrences
			SET paid = 1, paid_source = 'manual', paid_transaction_id = NULL, paid_at = NOW()
			WHERE id = ? AND user_id = ?
		`
	} else {
		query = `
			UPDATE expense_occurrences
			SET paid = 0, paid_source = NULL, paid_transaction_id = NULL, paid_at = NULL
			WHERE id = ? AND user_id = ?
		`
	}

	result, err := ModelsRepo.DB.Conn.Exec(query, id, userID)
	if err != nil {
		return false, fmt.Errorf("could not update expense occurrence: %w", err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return false, fmt.Errorf("could not verify occurrence update: %w", err)
	}

	return rowsAffected > 0, nil
}

/**************************************************************************************
* UpdateExpenseOccurrenceAmount hand-sets one unpaid occurrence's amount and flags it
* custom, so expense-level amount edits stop cascading onto it. Paid rows are billing
* history and stay frozen. Returns whether a row changed.
**************************************************************************************/
func UpdateExpenseOccurrenceAmount(userID uint, id int64, amount float64) (bool, error) {
	result, err := ModelsRepo.DB.Conn.Exec(
		`UPDATE expense_occurrences
		 SET amount = ?, amount_custom = 1
		 WHERE id = ? AND user_id = ? AND paid = 0`,
		amount, id, userID,
	)
	if err != nil {
		return false, fmt.Errorf("could not update occurrence amount: %w", err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return false, fmt.Errorf("could not verify occurrence amount update: %w", err)
	}

	return rowsAffected > 0, nil
}
