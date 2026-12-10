package models

import (
	"database/sql"
	"encoding/json"
	"fmt"
)

type Expense struct {
	Id          int64           `json:"id"`
	UserID      uint            `json:"user_id"`
	Category    string          `json:"category"`
	Amount      float64         `json:"amount"`
	Label       string          `json:"label"`
	LinkedLabel string          `json:"linked_label"` // merchant/name of the user-linked Plaid transaction; occurrences auto-pay on match
	Recurring   string          `json:"recurring"`    // "" (one-time), daily, weekly, biweekly, monthly, quarterly, yearly
	RecurRule   json.RawMessage `json:"recur_rule"`   // JSON blob with the recurrence details, NULL when not recurring/daily
	Notes       string          `json:"notes"`        // free-text (e.g. payment method); read-only via the API for now
	IsReminderOn  bool          `json:"is_reminder_on"`  // email reminders: 3 days out, 1 day out, daily when past due
	ReminderEmails string       `json:"reminder_emails"` // comma-separated recipients
	CreatedAt   string          `json:"created_at"`
}

/**************************************************************************************
* Creates a manually entered expense for the user. The category defaults to "misc"
* until a categories section exists. The label is stored as a plain string so it can
* later be matched to Plaid transaction names by string equivalence.
*
* status: ✅
**************************************************************************************/
func (e *Expense) Create() error {
	if e.Category == "" {
		e.Category = "misc"
	}

	query := `
		INSERT INTO expenses(user_id, category, amount, label, recurring, recur_rule, is_reminder_on, reminder_emails)
		VALUES(?,?,?,?,?,?,?,?)
	`

	// store NULLs instead of empty values for one-time expenses
	var recurring interface{}
	if e.Recurring != "" {
		recurring = e.Recurring
	}
	var recurRule interface{}
	if len(e.RecurRule) > 0 {
		recurRule = []byte(e.RecurRule)
	}

	var reminderEmails interface{}
	if e.ReminderEmails != "" {
		reminderEmails = e.ReminderEmails
	}

	result, err := ModelsRepo.DB.Conn.Exec(query, e.UserID, e.Category, e.Amount, e.Label, recurring, recurRule, e.IsReminderOn, reminderEmails)
	if err != nil {
		return fmt.Errorf("could not create expense: %w", err)
	}

	id, err := result.LastInsertId()
	if err != nil {
		return fmt.Errorf("could not get last expense id: %w", err)
	}

	e.Id = id

	return nil
}

/**************************************************************************************
* ListExpenses returns the user's expenses, newest first. recur_rule comes back as
* raw JSON (nil when NULL).
**************************************************************************************/
func ListExpenses(userID uint) ([]Expense, error) {
	query := `
		SELECT id, category, amount, label, COALESCE(linked_label, ''), COALESCE(recurring, ''),
		       recur_rule, COALESCE(notes, ''), is_reminder_on, COALESCE(reminder_emails, ''),
		       DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s')
		FROM expenses
		WHERE user_id = ?
		ORDER BY id DESC
	`

	rows, err := ModelsRepo.DB.Conn.Query(query, userID)
	if err != nil {
		return nil, fmt.Errorf("could not list expenses: %w", err)
	}
	defer rows.Close()

	expenses := make([]Expense, 0)
	for rows.Next() {
		var expense Expense
		var recurRule []byte
		err := rows.Scan(&expense.Id, &expense.Category, &expense.Amount, &expense.Label, &expense.LinkedLabel, &expense.Recurring, &recurRule, &expense.Notes, &expense.IsReminderOn, &expense.ReminderEmails, &expense.CreatedAt)
		if err != nil {
			return nil, fmt.Errorf("could not scan expense: %w", err)
		}
		expense.RecurRule = json.RawMessage(recurRule)
		expenses = append(expenses, expense)
	}

	return expenses, nil
}

/**************************************************************************************
* Update overwrites every editable field of one of the user's expenses.
**************************************************************************************/
func (e *Expense) Update() error {
	if e.Category == "" {
		e.Category = "misc"
	}

	var recurring interface{}
	if e.Recurring != "" {
		recurring = e.Recurring
	}
	var recurRule interface{}
	if len(e.RecurRule) > 0 {
		recurRule = []byte(e.RecurRule)
	}

	var reminderEmails interface{}
	if e.ReminderEmails != "" {
		reminderEmails = e.ReminderEmails
	}

	query := `
		UPDATE expenses
		SET category = ?, amount = ?, label = ?, recurring = ?, recur_rule = ?,
		    is_reminder_on = ?, reminder_emails = ?
		WHERE id = ? AND user_id = ?
	`

	result, err := ModelsRepo.DB.Conn.Exec(query, e.Category, e.Amount, e.Label, recurring, recurRule, e.IsReminderOn, reminderEmails, e.Id, e.UserID)
	if err != nil {
		return fmt.Errorf("could not update expense: %w", err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("could not verify expense update: %w", err)
	}
	if rowsAffected == 0 {
		return fmt.Errorf("expense not found")
	}

	// cascade the new amount onto unpaid occurrences the user hasn't hand-edited —
	// paid rows (history) and pencil-edited amounts (amount_custom) stay untouched
	if _, err := ModelsRepo.DB.Conn.Exec(
		`UPDATE expense_occurrences
		 SET amount = ?
		 WHERE expense_id = ? AND user_id = ? AND paid = 0 AND amount_custom = 0`,
		e.Amount, e.Id, e.UserID,
	); err != nil {
		return fmt.Errorf("could not cascade amount to unpaid occurrences: %w", err)
	}

	return nil
}

/**************************************************************************************
* DeleteExpense removes one of the user's expenses by id.
**************************************************************************************/
func DeleteExpense(userID uint, id int64) error {
	result, err := ModelsRepo.DB.Conn.Exec("DELETE FROM expenses WHERE id = ? AND user_id = ?", id, userID)
	if err != nil {
		return fmt.Errorf("could not delete expense: %w", err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("could not verify expense deletion: %w", err)
	}
	if rowsAffected == 0 {
		return fmt.Errorf("expense not found")
	}

	return nil
}

/**************************************************************************************
* SetExpenseLinkedLabel stores the merchant/name of the Plaid transaction the user
* linked to the expense ("" clears the link). A linked expense's occurrences are
* auto-marked paid whenever a synced transaction matches that label. Returns whether
* the expense row was found.
**************************************************************************************/
func SetExpenseLinkedLabel(userID uint, expenseID int64, linkedLabel string) (bool, error) {
	result, err := ModelsRepo.DB.Conn.Exec(
		"UPDATE expenses SET linked_label = NULLIF(?, '') WHERE id = ? AND user_id = ?",
		linkedLabel, expenseID, userID,
	)
	if err != nil {
		return false, fmt.Errorf("could not update expense link: %w", err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return false, fmt.Errorf("could not verify expense link update: %w", err)
	}

	if rowsAffected > 0 {
		return true, nil
	}
	// MySQL reports zero changed rows when the requested link is already saved.
	var id int64
	err = ModelsRepo.DB.Conn.QueryRow("SELECT id FROM expenses WHERE id = ? AND user_id = ?", expenseID, userID).Scan(&id)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("could not verify expense link: %w", err)
	}
	return true, nil
}
