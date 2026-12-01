-- Keep per-date removals separate from income and expense history so recurring
-- schedules and actual bank transactions remain unchanged.
CREATE TABLE timeline_exclusions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    kind VARCHAR(16) NOT NULL,
    source_id INT NOT NULL DEFAULT 0,
    occurred_on DATE NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_timeline_exclusion (user_id, kind, source_id, occurred_on),
    CONSTRAINT fk_timeline_exclusion_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;