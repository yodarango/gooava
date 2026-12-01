-- Preserve existing approved amounts when both decisions exist. A previously
-- rejected recurring paycheck now uses its source's scheduled amount.
INSERT INTO income_entries (user_id, income_id, occurred_on, amount, status)
SELECT e.user_id, e.income_id, e.occurred_on, i.amount, 'approved'
FROM income_entries e
JOIN incomes i ON i.id = e.income_id AND i.user_id = e.user_id
WHERE e.status = 'rejected' AND i.recurring IS NOT NULL AND i.recurring <> ''
ON DUPLICATE KEY UPDATE id = income_entries.id;

DELETE e FROM income_entries e
JOIN incomes i ON i.id = e.income_id AND i.user_id = e.user_id
WHERE e.status = 'rejected' AND i.recurring IS NOT NULL AND i.recurring <> '';