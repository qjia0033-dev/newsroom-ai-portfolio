FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
WORKDIR /app
COPY retrieval/requirements.txt retrieval/requirements.txt
RUN python -m pip install --no-cache-dir -r retrieval/requirements.txt
COPY retrieval/*.py retrieval/
COPY data/*.json data/
USER 10001:10001
EXPOSE 8001
HEALTHCHECK --interval=15s --timeout=3s --start-period=15s --retries=4 CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=2)"]
CMD ["python", "-m", "uvicorn", "retrieval.app:app", "--host", "0.0.0.0", "--port", "8001"]
