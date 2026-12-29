#!/bin/sh
set -eu

tls_dir=/run/csg-mysql-tls
public_dir=/run/csg-mysql-ca
install -d -m 0750 -g mysql "$tls_dir"

# Issue a certificate for Docker DNS and the optional loopback-only native workflow.
(
    umask 077
    cd "$tls_dir"
    trap 'rm -f ca-key.pem server.csr server.ext' EXIT
    openssl req -x509 -newkey rsa:2048 -noenc -sha256 -days 1825 \
        -subj '/CN=CSG Studio MySQL CA' \
        -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' \
        -addext 'keyUsage=critical,keyCertSign,cRLSign' \
        -keyout ca-key.pem -out ca.pem
    openssl req -new -newkey rsa:2048 -noenc -subj '/CN=db' \
        -keyout server-key.pem -out server.csr
    cat > server.ext <<'EOF'
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = DNS:db,DNS:localhost,IP:127.0.0.1
EOF
    openssl x509 -req -sha256 -days 1825 -in server.csr \
        -CA ca.pem -CAkey ca-key.pem -set_serial 1 -out server-cert.pem -extfile server.ext
    chgrp mysql server-key.pem server-cert.pem ca.pem
    chmod 0640 server-key.pem server-cert.pem ca.pem
)

# Publish the trust anchor atomically. The backend mounts only this directory.
public_ca=$(mktemp "$public_dir/.ca.XXXXXX")
install -m 0644 "$tls_dir/ca.pem" "$public_ca"
mv -f "$public_ca" "$public_dir/mysql-ca.pem"

if [ -z "${MYSQL_ROOT_PASSWORD:-}" ]; then
    export MYSQL_RANDOM_ROOT_PASSWORD=yes
fi

exec /usr/local/bin/docker-entrypoint.sh "$@" \
    --ssl-ca="$tls_dir/ca.pem" --ssl-cert="$tls_dir/server-cert.pem" \
    --ssl-key="$tls_dir/server-key.pem" --require-secure-transport=ON
