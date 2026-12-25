# One image for the API and the worker; docker-compose.yml picks the command.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .
# Uploaded files live here, in the `uploads` volume that the API and worker share.
RUN useradd --create-home careloop && mkdir -p /data/uploads && chown careloop /data/uploads
USER careloop

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
