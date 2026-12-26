# One image for the API and the worker; docker-compose.yml picks the command.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

# Keep the installer and development tools out of the API and worker image.
COPY requirements-runtime.txt .
RUN --mount=type=tmpfs,target=/tools \
    pip install --no-cache-dir --target=/tools uv==0.12.7 && \
    /tools/bin/uv pip install --system --compile-bytecode --no-cache -r requirements-runtime.txt

COPY . .
# Uploaded files live here, in the `uploads` volume that the API and worker share.
RUN useradd --create-home careloop && mkdir -p /data/uploads && chown careloop /data/uploads
USER careloop

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
