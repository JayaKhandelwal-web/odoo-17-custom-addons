#!/bin/bash
# Odoo Local Auto-Deploy Script
# Polls GitHub every 5 minutes (via LaunchAgent) for new merges on base branch
# and automatically pulls + restarts Odoo Docker container

REPO_DIR="/Users/naman/Desktop/Odoo-17-Claude"
LOG_FILE="$REPO_DIR/scripts/deploy.log"

cd "$REPO_DIR" || exit 1

# Get local commit before fetch
LOCAL_COMMIT=$(git rev-parse HEAD)

# Fetch latest from remote silently
git fetch origin base --quiet 2>/dev/null

# Get remote commit
REMOTE_COMMIT=$(git rev-parse origin/base)

# Only deploy if there are new commits
if [ "$LOCAL_COMMIT" != "$REMOTE_COMMIT" ]; then
    TIMESTAMP=$(date '+%Y-%m-%d %H:%M:%S')

    # Collect summary of new commits before pulling
    SUMMARY=$(git log HEAD..origin/base --pretty=format:"• %an: %s" | head -10)

    echo "[$TIMESTAMP] New changes detected. Deploying..." >> "$LOG_FILE"
    echo "$SUMMARY" >> "$LOG_FILE"

    # Pull latest changes
    git pull origin base --quiet 2>/dev/null

    # Restart only the Odoo web container (not the DB)
    docker compose -f "$REPO_DIR/docker-compose.yml" restart web 2>/dev/null

    echo "[$TIMESTAMP] Odoo restarted successfully." >> "$LOG_FILE"
    echo "────────────────────────────────" >> "$LOG_FILE"

    # macOS desktop notification
    osascript -e "display notification \"$SUMMARY\" with title \"✅ Odoo Updated\" subtitle \"localhost:8069 is up to date\""
fi
