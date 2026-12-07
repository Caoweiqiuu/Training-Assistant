FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends gosu python3 python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/materials \
    && /opt/materials/bin/pip install --no-cache-dir pypdf python-docx python-pptx openpyxl
WORKDIR /app
COPY --chown=node:node server.mjs ai-services.mjs emergency.mjs training.mjs library.mjs extract-material.py ./
COPY --chown=node:node public ./public
RUN mkdir -p /app/data && chown node:node /app/data
ENV HOST=0.0.0.0 PORT=4173 DB_PATH=/app/data/app.sqlite MATERIAL_PYTHON=/opt/materials/bin/python DEMO_MODE=0 SECURE_COOKIE=1
VOLUME ["/app/data"]
EXPOSE 4173
ENTRYPOINT ["/bin/sh", "-ec", "chown node:node /app/data; exec gosu node \"$@\"", "--"]
CMD ["node", "server.mjs"]
