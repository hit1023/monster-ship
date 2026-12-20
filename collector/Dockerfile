FROM python:3.12-slim
RUN pip install --no-cache-dir fastapi "uvicorn[standard]" "psycopg[binary]"
WORKDIR /app
COPY app.py dash.html ./
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000"]
