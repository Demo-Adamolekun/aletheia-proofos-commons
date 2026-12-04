{ pkgs }: {
  deps = [
    pkgs.nodejs_22        # repo engines: node >= 22.13.0
    pkgs.python3          # scripts/pkcs11-sign-helper.py — the PKCS#11 sign helper (stdlib only) shells out to python3; without this the deployment VM has no python3 on PATH and signing fails closed at key-service startup
    pkgs.softhsm          # softhsm2-util + libsofthsm2.so (key service)
    pkgs.opensc           # pkcs11-tool (token provisioning / keypairgen)
    pkgs.postgresql_16    # psql (roles.sql) — client tools
  ];
}
