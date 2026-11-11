FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/* && pip install --no-cache-dir requests
ENV TZ=UTC PYTHONUNBUFFERED=1
COPY recorder.py /app/recorder.py
CMD ["python", "/app/recorder.py"]
