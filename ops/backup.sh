#!/bin/sh
# Backups of the database and the uploaded papers. Runs in its own container.
#
#   docker compose run --rm backup now            make one now
#   docker compose run --rm backup list           show what there is
#   docker compose run --rm backup restore NAME   go back to one (stop the backend first)
#
# Left running (daily), it makes one a day, and tests each one by restoring it into a spare database.
# Papers that haven't changed are shared between backups, so keeping two weeks costs little space.
set -u
umask 077

BACKUPS=${BACKUPS:-/backups}
UPLOADS=${UPLOADS:-/uploads}
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
HOUR=${BACKUP_HOUR_UTC:-1}   # 1 is 2 am in Nigeria
SPARE=backup_test

say() { echo "$(date -u '+%F %H:%M') UTC  $*"; }
fail() { say "FAILED: $*" >&2; return 1; }
names() { ls -1 "$BACKUPS" 2>/dev/null | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{6}$' | sort; }
# One at a time, also between the daily run and one started by hand
only_one() { exec 9>"$BACKUPS/.lock" && flock 9; }
older() { [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort | head -1)" = "$1" ]; }
ago() { date -u -d "@$(($(date +%s) - $1))" +%F_%H%M%S; }
ask() { psql -XAtq -v ON_ERROR_STOP=1 "$@"; }

# Turn a saved database into SQL that replaces everything, in one transaction: all of it, or nothing.
load() { # DUMP DATABASE
    sql=$(mktemp) || return 1
    if pg_restore --no-owner --no-privileges -f "$sql.body" "$1"; then
        { echo 'DROP SCHEMA IF EXISTS public CASCADE;'
          grep -q '^CREATE SCHEMA public;' "$sql.body" || echo 'CREATE SCHEMA public;'
          cat "$sql.body"; } > "$sql"
        PGOPTIONS='-c client_min_messages=warning' psql -Xq -1 -v ON_ERROR_STOP=1 -d "$2" -f "$sql" >/dev/null
        result=$?
    else
        result=1
    fi
    rm -f "$sql" "$sql.body"
    return $result
}

# A backup only counts once it has been restored and every paper on record is in it.
test_backup() { # DIRECTORY
    ask -d postgres -c "DROP DATABASE IF EXISTS $SPARE" 2>/dev/null
    ask -d postgres -c "CREATE DATABASE $SPARE" || return 1
    load "$1/database.dump" "$SPARE" && counts=$(ask -d "$SPARE" -F ' ' -c \
        "SELECT (SELECT count(*) FROM organisations), (SELECT count(*) FROM shipments), (SELECT count(*) FROM documents)")
    ok=$?
    missing=0
    if [ $ok -eq 0 ]; then
        ask -d "$SPARE" -c "SELECT file_path FROM documents" > "$1/.papers"
        while read -r path; do
            [ -f "$1/papers/${path#/app/uploads/}" ] || missing=$((missing + 1))
        done < "$1/.papers"
        rm -f "$1/.papers"
    fi
    ask -d postgres -c "DROP DATABASE IF EXISTS $SPARE"
    return $ok
}

make_backup() { # [PREFIX]
    name=$(date -u +%F_%H%M%S)
    part="$BACKUPS/.part"
    last=$(names | tail -1)
    rm -rf "$part" && mkdir -p "$part/papers" || { fail "can't write to the backup folder"; return 1; }
    pg_dump -Fc -f "$part/database.dump" || { fail "the database could not be saved"; return 1; }
    # The database comes first, so every paper it lists is already on the disk
    if [ -n "$last" ]; then set -- --link-dest="$BACKUPS/$last/papers"; else set --; fi
    rsync -a --numeric-ids "$@" "$UPLOADS/" "$part/papers/" || { fail "the papers could not be saved"; return 1; }
    test_backup "$part" || { fail "the backup could not be restored in the test"; return 1; }
    mv "$part" "$BACKUPS/$name" || { fail "can't write to the backup folder"; return 1; }
    say "Backup $name saved and tested: $(echo "$counts" | awk '{print $1" organisations, "$2" jobs, "$3" papers"}')"
    [ "$missing" -eq 0 ] || say "WARNING: $missing papers are on record but their files are not on the server"
}

# Old ones go only after a new one has succeeded, and the newest 3 always stay.
remove_old() {
    cutoff=$(ago $((KEEP_DAYS * 86400)))
    names | sort -r | tail -n +4 | while read -r name; do
        older "$name" "$cutoff" && rm -rf "${BACKUPS:?}/$name" && say "Removed old backup $name"
    done
}

list() {
    [ -n "$(names)" ] || { echo "No backups yet"; return; }
    names | while read -r name; do echo "$name  $(du -h "$BACKUPS/$name/database.dump" | cut -f1) database, $(find "$BACKUPS/$name/papers" -type f | wc -l | tr -d ' ') papers"; done
}

restore() { # NAME
    names | grep -qx -- "${1:-}" || { echo "Which one? Give one of these names:"; list; return 1; }
    others=$(ask -d postgres -c "SELECT count(*) FROM pg_stat_activity WHERE datname = '$PGDATABASE'") || return 1
    [ "$others" -eq 0 ] || { echo "The app is still running. First run: docker compose stop backend"; return 1; }
    echo "This replaces all records and papers with the backup from $1."
    echo "Anything entered since then will only exist in the safety backup made first."
    printf 'Type the name again to go ahead: '
    read -r answer
    [ "$answer" = "$1" ] || { echo "Nothing was changed"; return 1; }
    make_backup || { echo "The safety backup failed, so nothing was changed"; return 1; }
    load "$BACKUPS/$1/database.dump" "$PGDATABASE" || { fail "nothing was changed in the database"; return 1; }
    rsync -a --numeric-ids --delete "$BACKUPS/$1/papers/" "$UPLOADS/" || { fail "the records are back but the papers are not. Run it again"; return 1; }
    say "Restored $1. Now run: docker compose up -d"
}

daily() {
    say "Backups run once a day and are kept for $KEEP_DAYS days"
    while true; do
        today=$(date -u +%F)
        if [ "$(date -u +%H | sed 's/^0//')" -ge "$HOUR" ] && ! names | grep -q "^$today"; then
            if (only_one && make_backup && remove_old); then :; else say "Trying again in 10 minutes"; fi
        fi
        sleep 600 & wait $!
    done
}

# Unhealthy when there is no backup from the last 26 hours
healthy() { [ -n "$(names)" ] && older "$(ago 93600)" "$(names | tail -1)"; }

case "${1:-}" in
    daily) trap 'exit 0' TERM INT; daily ;;
    now) only_one && make_backup && remove_old ;;
    list) list ;;
    restore) only_one && restore "${2:-}" ;;
    healthy) healthy ;;
    *) sed -n '2,9s/^# \{0,1\}//p' "$0"; exit 2 ;;
esac
