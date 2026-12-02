FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends wireguard-tools iproute2 iptables ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ENV PYTHONUNBUFFERED=1
COPY gw.py /app/gw.py
CMD ["python", "/app/gw.py"]
