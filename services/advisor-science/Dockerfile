# Advisor Science Service image. The test stage runs the pytest suite as
# part of the build: if the science is wrong, the image does not build.
# torch comes from the CPU-only wheel index named in requirements.txt —
# the service is CPU-only by design (the recorded comparison runs on
# CPU), and the CUDA wheel would add gigabytes for no capability.
FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76 AS test
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY tests ./tests
COPY scripts ./scripts
COPY research ./research
RUN python -m pytest -q tests

FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
EXPOSE 8080
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
