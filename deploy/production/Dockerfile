FROM odoo:17.0
USER root
RUN apt-get update && apt-get install -y python3-pip libmagic1 tesseract-ocr tesseract-ocr-eng poppler-utils && rm -rf /var/lib/apt/lists/*
RUN pip3 install --no-cache-dir --no-deps opencv-python-headless==4.11.0.86 && pip3 install --no-cache-dir 'cryptography==3.4.8' pandas numpy phonenumbers beautifulsoup4 'geoip2==2.9.0' 'google-api-python-client==2.179.0' 'google-auth==2.40.3' 'google-auth-httplib2==0.2.0' 'google-auth-oauthlib==1.2.2' qrcode python-magic python-slugify freezegun watchdog Unidecode tzdata
USER odoo
