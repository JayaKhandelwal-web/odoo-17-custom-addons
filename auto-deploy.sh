#!/bin/bash
# Odoo Auto-Deploy Script
# Runs every 5 minutes via LaunchAgent
# Pulls new changes from GitHub base branch and updates localhost Odoo

REPO_DIR="/Users/naman/Desktop/Odoo-17-Docker"
LOG_FILE="$REPO_DIR/auto-deploy.log"
DB_NAME="anchal"
CONTAINER="odoo-17-docker-web-1"

cd "$REPO_DIR" || exit 1

# Always switch to base branch (handles case where you're on a feature branch after pushing)
CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD)
if [ "$CURRENT_BRANCH" != "base" ]; then
    git stash --quiet 2>/dev/null
    git checkout base --quiet 2>/dev/null
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Switched from '$CURRENT_BRANCH' to 'base'." >> "$LOG_FILE"
fi

# Get current local commit
LOCAL_COMMIT=$(git rev-parse HEAD)

# Fetch latest from remote silently
git fetch origin base --quiet 2>/dev/null

# Get remote commit
REMOTE_COMMIT=$(git rev-parse origin/base)

# Only deploy if there are new commits
if [ "$LOCAL_COMMIT" != "$REMOTE_COMMIT" ]; then
    TIMESTAMP=$(date '+%Y-%m-%d %H:%M:%S')

    # Who pushed what
    SUMMARY=$(git log HEAD..origin/base --pretty=format:"• %an: %s" | head -10)

    echo "" >> "$LOG_FILE"
    echo "[$TIMESTAMP] New changes detected on base branch." >> "$LOG_FILE"
    echo "$SUMMARY" >> "$LOG_FILE"

    # Detect which addon folders changed
    CHANGED_ADDONS=$(git diff --name-only HEAD origin/base | grep '^addons/' | cut -d'/' -f2 | sort -u | tr '\n' ',')

    # Pull latest changes
    git pull origin base --quiet 2>/dev/null
    echo "[$TIMESTAMP] Pulled latest from GitHub." >> "$LOG_FILE"

    # Check if simply_fleet or dark_mode_knk changed — upgrade if so
    MODULES_TO_UPGRADE=""
    if echo "$CHANGED_ADDONS" | grep -q "simply_fleet"; then
        MODULES_TO_UPGRADE="simply_fleet"
    fi
    if echo "$CHANGED_ADDONS" | grep -q "dark_mode_knk"; then
        MODULES_TO_UPGRADE="${MODULES_TO_UPGRADE:+$MODULES_TO_UPGRADE,}dark_mode_knk"
    fi

    if [ -n "$MODULES_TO_UPGRADE" ]; then
        echo "[$TIMESTAMP] Upgrading modules: $MODULES_TO_UPGRADE" >> "$LOG_FILE"
        docker exec "$CONTAINER" odoo -u "$MODULES_TO_UPGRADE" -d "$DB_NAME" --stop-after-init >> "$LOG_FILE" 2>&1
        docker start "$CONTAINER" >> "$LOG_FILE" 2>&1
        echo "[$TIMESTAMP] Module upgrade complete. Odoo restarted." >> "$LOG_FILE"
    else
        # Just restart for non-model changes (CSS, JS, etc.)
        docker restart "$CONTAINER" >> "$LOG_FILE" 2>&1
        echo "[$TIMESTAMP] Odoo restarted (no model changes)." >> "$LOG_FILE"
    fi

    echo "────────────────────────────────" >> "$LOG_FILE"

    # macOS desktop notification
    osascript -e "display notification \"$SUMMARY\" with title \"✅ Odoo Auto-Updated\" subtitle \"localhost:8069 is up to date\""
else
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] No new changes." >> "$LOG_FILE"
fi
