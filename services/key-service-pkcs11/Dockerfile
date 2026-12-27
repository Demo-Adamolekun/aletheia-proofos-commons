# PKCS#11 Key Service (Python / PyKCS11) image.
#
# The image carries SoftHSMv2 so the demonstration environment has a real
# PKCS#11 token in the container; the entrypoint initialises that token
# (demo PINs, see entrypoint.sh) before the service starts. Point
# KEY_SERVICE_LIBRARY at a production token's PKCS#11 module and this
# same image talks to it — the service neither knows nor cares whether
# the token is software or hardware.
#
# The test stage runs the software-backend suite as part of the build.
# The SoftHSM round-trip suite needs a live token, so it runs in the
# started container instead (see README "Verification").
FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a AS test
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY tests ./tests
COPY conftest.py .
RUN KEY_SERVICE_BACKEND=software python -m pytest -q tests/test_software_backend.py

FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a
RUN apt-get update \
 && apt-get install -y --no-install-recommends softhsm2 opensc \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY tests ./tests
COPY conftest.py .
COPY entrypoint.sh .
RUN chmod +x entrypoint.sh
EXPOSE 8080
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080"]
