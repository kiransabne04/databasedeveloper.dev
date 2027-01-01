-- Runs the Advisor SQL and prints findings that mention :tbl. unused_index is hidden: the lab is new.
begin;
set local pgrst.db_schemas = 'public';
\o /tmp/lint.txt
\i /lab/splinter.sql
;
\o
commit;
\echo Advisor findings for :tbl
\setenv TBL :tbl
\! grep -v '^unused_index' /tmp/lint.txt | grep -E "public\.$TBL" | cut -d'|' -f1,3,7 | cut -c1-230 || true
\! grep -v '^unused_index' /tmp/lint.txt | grep -qE "public\.$TBL" || echo '(none)'
