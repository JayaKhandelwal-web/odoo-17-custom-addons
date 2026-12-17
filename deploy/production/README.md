# Production server image (odoo-clean:17)

`Dockerfile` here is the exact file used on the live VM (`/opt/odoo/Dockerfile`).
The repo-root `Dockerfile` is a different image for local development.

It adds, on top of `odoo:17.0`:
- `tesseract-ocr` + `tesseract-ocr-eng` and `poppler-utils`: used by Simply Fleet to read
  uploaded document scans/photos and refuse a file that is not what its document name says
  (e.g. an RC card saved as "Insurance"). Without them only text PDFs are checked; scans pass.
- the Python packages listed in the second `RUN` line.

Rebuild and restart on the VM (after taking a backup):

    cd /opt/odoo
    sudo docker build -t odoo-clean:17 .
    sudo docker compose up -d --no-build --no-deps --force-recreate web
