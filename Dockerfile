FROM odoo:17.0
USER root
RUN apt-get update && apt-get install -y \
    python3-pip \
    python3-pandas \
    python3-numpy \
    python3-sklearn \
    python3-pil \
    libopencv-dev \
    python3-opencv \
    && rm -rf /var/lib/apt/lists/*
RUN pip3 install --no-deps \
    google-auth==2.22.0 \
    google-auth-oauthlib==1.0.0 \
    google-auth-httplib2==0.1.1 \
    google-api-python-client==2.97.0 \
    google-api-core==2.11.1 \
    httplib2==0.22.0 \
    oauthlib==3.2.2 \
    requests-oauthlib==1.3.1 \
    uritemplate==4.1.1
USER odoo
