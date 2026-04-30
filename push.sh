#!/bin/bash
cd /Users/naman/Desktop/Odoo-17-Claude

echo '=== Staging all changes ==='
git add .

# Use provided message or auto-generate with timestamp
MSG="${1:-update: $(date '+%Y-%m-%d %H:%M')}"
echo "=== Committing: $MSG ==="
git commit -m "$MSG"

echo '=== Pushing to GitHub ==='
git push origin base

echo '=== Done! Changes pushed to GitHub ==='
