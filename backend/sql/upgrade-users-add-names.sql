-- Run once on an existing users table created before names were introduced.
-- Older accounts can keep NULL until their owners provide their names.
ALTER TABLE users
  ADD COLUMN first_name VARCHAR(100) CHARACTER SET utf8mb4 NULL,
  ADD COLUMN last_name VARCHAR(100) CHARACTER SET utf8mb4 NULL;
