FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 VERIFIER_MODEL_DIR=/opt/models VERIFIER_CAMPUS_ONLY=1
WORKDIR /srv/verifier
COPY requirements.txt .
RUN pip install --no-cache-dir "torch>=2.6,<3" --index-url https://download.pytorch.org/whl/cpu && pip install --no-cache-dir -r requirements.txt
COPY models.py models.json ./
RUN python -c "from models import download; download(('e5', 'rank', 'nli'))"
COPY app.py campus.py corpus.py engine.py language.py settings.py thresholds.json text_reference.json ./
USER 1000:1000
EXPOSE 7860
CMD ["sh", "-c", "exec python -m uvicorn app:app --host 0.0.0.0 --port ${PORT:-7860} --no-access-log"]
