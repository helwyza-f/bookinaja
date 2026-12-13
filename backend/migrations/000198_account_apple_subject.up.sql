-- Sign in with Apple: subject (sub) dari identity token Apple per akun.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS apple_subject TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS accounts_apple_subject_key
  ON accounts (apple_subject) WHERE apple_subject IS NOT NULL;
