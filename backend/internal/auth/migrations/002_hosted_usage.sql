CREATE TABLE runner_daily_global (
    day date PRIMARY KEY,
    attempts integer NOT NULL CHECK (attempts > 0),
    reserved_bytes bigint NOT NULL CHECK (reserved_bytes > 0)
);

CREATE TABLE runner_daily_account (
    day date NOT NULL,
    account_id bigint NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    attempts integer NOT NULL CHECK (attempts > 0),
    PRIMARY KEY (day, account_id)
);
