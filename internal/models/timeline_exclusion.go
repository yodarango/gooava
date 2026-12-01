package models

import (
	"fmt"
)

type TimelineExclusion struct {
	Kind       string `json:"kind"`
	SourceID   int64  `json:"source_id"`
	OccurredOn string `json:"occurred_on"`
}

func ListTimelineExclusions(userID uint) ([]TimelineExclusion, error) {
	rows, err := ModelsRepo.DB.Conn.Query(`SELECT kind, source_id, DATE_FORMAT(occurred_on, '%Y-%m-%d')
  FROM timeline_exclusions WHERE user_id = ?`, userID)
	if err != nil {
		return nil, fmt.Errorf("could not list timeline exclusions: %w", err)
	}
	defer rows.Close()
	exclusions := []TimelineExclusion{}
	for rows.Next() {
		var exclusion TimelineExclusion
		if err := rows.Scan(&exclusion.Kind, &exclusion.SourceID, &exclusion.OccurredOn); err != nil {
			return nil, fmt.Errorf("could not read timeline exclusion: %w", err)
		}
		exclusions = append(exclusions, exclusion)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("could not read timeline exclusions: %w", err)
	}
	return exclusions, nil
}

// The SELECT enforces ownership on the write itself, including concurrent deletes.
func ExcludeTimelineOccurrence(userID uint, exclusion TimelineExclusion) error {
	var query string
	var args []interface{}
	switch exclusion.Kind {
	case "income":
		query = `INSERT INTO timeline_exclusions (user_id, kind, source_id, occurred_on)
   SELECT ?, 'income', id, ? FROM incomes WHERE id = ? AND user_id = ?
   ON DUPLICATE KEY UPDATE id = timeline_exclusions.id`
		args = []interface{}{userID, exclusion.OccurredOn, exclusion.SourceID, userID}
	case "expense":
		query = `INSERT INTO timeline_exclusions (user_id, kind, source_id, occurred_on)
   SELECT ?, 'expense', id, ? FROM expenses WHERE id = ? AND user_id = ?
   ON DUPLICATE KEY UPDATE id = timeline_exclusions.id`
		args = []interface{}{userID, exclusion.OccurredOn, exclusion.SourceID, userID}
	case "manual":
		query = `INSERT INTO timeline_exclusions (user_id, kind, source_id, occurred_on)
   VALUES (?, 'manual', 0, ?) ON DUPLICATE KEY UPDATE id = timeline_exclusions.id`
		args = []interface{}{userID, exclusion.OccurredOn}
	default:
		return fmt.Errorf("invalid timeline item type")
	}
	result, err := ModelsRepo.DB.Conn.Exec(query, args...)
	if err != nil {
		return fmt.Errorf("could not remove timeline item: %w", err)
	}
	// With MySQL's default client flags, 0 affected rows can mean a duplicate or
	// missing source. Verify the exclusion exists without exposing other users' data.
	if changed, err := result.RowsAffected(); err != nil {
		return err
	} else if changed == 0 {
		var exists int
		err = ModelsRepo.DB.Conn.QueryRow(`SELECT 1 FROM timeline_exclusions WHERE user_id = ? AND kind = ? AND source_id = ? AND occurred_on = ?`, userID, exclusion.Kind, exclusion.SourceID, exclusion.OccurredOn).Scan(&exists)
		if err != nil {
			return fmt.Errorf("timeline item not found")
		}
	}
	return nil
}
