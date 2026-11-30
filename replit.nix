{ pkgs }: {
  deps = [
    pkgs.nodejs_22        # repo engines: node >= 22.13.0
    pkgs.softhsm          # softhsm2-util + libsofthsm2.so (key service)
    pkgs.opensc           # pkcs11-tool (token provisioning / keypairgen)
    pkgs.postgresql_16    # psql (roles.sql) — client tools
  ];
}
