FROM node:22-bookworm-slim AS node
FROM python:3.12-slim-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY . .
RUN pip install --no-index --find-links=vendor -r requirements.txt && node --version && useradd --create-home academy
USER academy
ENV ACADEMY_PUBLIC=1 PYTHONUNBUFFERED=1
CMD ["python", "server.py"]
