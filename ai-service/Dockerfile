FROM node:24-bookworm-slim AS node

FROM python:3.12-slim-bookworm
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app/ai-service HF_HOME=/model-cache
COPY ai-service/requirements.txt ai-service/requirements-model.txt /app/ai-service/
ARG TORCH_INDEX=https://download.pytorch.org/whl/cpu
ARG INSTALL_BITSANDBYTES=false
RUN pip install --no-cache-dir --index-url "$TORCH_INDEX" torch==2.14.1 \
    && pip install --no-cache-dir -r ai-service/requirements.txt -r ai-service/requirements-model.txt \
    && if [ "$INSTALL_BITSANDBYTES" = "true" ]; then pip install --no-cache-dir bitsandbytes==0.51.0; fi
COPY ai-service/csg_inference /app/ai-service/csg_inference
COPY ai-service/validate-plan.mts /app/ai-service/
COPY src/ai/plan.ts /app/src/ai/
COPY src/cad/demos.ts src/cad/settings.ts /app/src/cad/
RUN mkdir /model-cache && chown 10001:10001 /model-cache
USER 10001:10001
EXPOSE 8010
CMD ["python", "-m", "uvicorn", "csg_inference.app:app", "--host", "0.0.0.0", "--port", "8010", "--workers", "1"]
