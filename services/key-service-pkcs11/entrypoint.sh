#!/bin/sh
# Entrypoint for the demonstration container: initialise the SoftHSMv2
# token (first run only), then start the service.
#
# DEMO ONLY. The PINs come from the environment; docker-compose.pkcs11.yml
# sets demonstration defaults (user PIN 1234, SO PIN 12345678) that are
# printed in the README. A deployment holding real data provisions its
# token and PINs by its own runbook and never uses these defaults.
set -eu

export SOFTHSM2_CONF="${SOFTHSM2_CONF:-/etc/softhsm2.conf}"
TOKEN_LABEL="${KEY_SERVICE_TOKEN_LABEL:-demo-key-token}"
PIN="${KEY_SERVICE_PIN:-1234}"
SO_PIN="${KEY_SERVICE_SO_PIN:-12345678}"

mkdir -p /var/lib/softhsm/tokens
if [ ! -f "$SOFTHSM2_CONF" ]; then
  cat > "$SOFTHSM2_CONF" <<EOF
directories.tokendir = /var/lib/softhsm/tokens
objectstore.backend = file
log.level = ERROR
slots.phantom = false
slots.removable = false
EOF
fi

if ! softhsm2-util --show-slots | grep -q "Label:.*${TOKEN_LABEL}"; then
  echo "provisioning SoftHSM token \"${TOKEN_LABEL}\" (demo PINs) ..."
  softhsm2-util --init-token --slot 0 --label "$TOKEN_LABEL" --pin "$PIN" --so-pin "$SO_PIN"
fi

exec "$@"
