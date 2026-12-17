#!/usr/bin/env bash
# Makes a private certificate authority (once) and a certificate for this computer, so your sister's phone or
# laptop can open the app over an encrypted connection on your home Wi-Fi.
#
#   npm run cert                       # uses this Mac's name and Wi-Fi address
#   npm run cert -- budget.local 192.168.1.20   # or choose the names / addresses yourself
#
# Files go in web/data/certs (override with CERT_DIR). Nothing is installed on this Mac or opened to the network.
# Your sister installs ONE file, rootCA.pem, on each of her devices (see README: "Open it to your sister").
set -euo pipefail

DIR="${CERT_DIR:-$(cd "$(dirname "$0")/.." && pwd)/data/certs}"
OPENSSL="$(command -v /opt/homebrew/bin/openssl || command -v openssl)"
mkdir -p "$DIR"
chmod 700 "$DIR"

names=("$@")
if [ ${#names[@]} -eq 0 ]; then
  host="$(scutil --get LocalHostName 2>/dev/null || hostname -s)"
  names=("${host}.local" "localhost" "127.0.0.1")
  for iface in en0 en1 en2; do
    ip="$(ipconfig getifaddr "$iface" 2>/dev/null || true)"
    [ -n "$ip" ] && names+=("$ip")
  done
fi

# the certificate authority, made only once
if [ ! -f "$DIR/rootCA.key" ]; then
  "$OPENSSL" genrsa -out "$DIR/rootCA.key" 4096 2>/dev/null
  "$OPENSSL" req -x509 -new -nodes -key "$DIR/rootCA.key" -sha256 -days 3650 \
    -subj "/CN=Budget home CA" -out "$DIR/rootCA.pem"
  chmod 600 "$DIR/rootCA.key"
  echo "Made a new certificate authority: $DIR/rootCA.pem"
fi

# the certificate for this computer (phones require a name list and a validity under about a year)
san=""
i=1
for n in "${names[@]}"; do
  if [[ "$n" =~ ^[0-9.]+$ ]]; then san+="IP.$i = $n"$'\n'; else san+="DNS.$i = $n"$'\n'; fi
  i=$((i + 1))
done
cat > "$DIR/server.cnf" <<EOF
[req]
distinguished_name = dn
prompt = no
[dn]
CN = ${names[0]}
[ext]
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = @alt
[alt]
$san
EOF
"$OPENSSL" genrsa -out "$DIR/server.key" 2048 2>/dev/null
"$OPENSSL" req -new -key "$DIR/server.key" -config "$DIR/server.cnf" -out "$DIR/server.csr"
"$OPENSSL" x509 -req -in "$DIR/server.csr" -CA "$DIR/rootCA.pem" -CAkey "$DIR/rootCA.key" -CAcreateserial \
  -out "$DIR/server.pem" -days 397 -sha256 -extfile "$DIR/server.cnf" -extensions ext 2>/dev/null
chmod 600 "$DIR/server.key"
rm -f "$DIR/server.csr"

echo "Certificate made for: ${names[*]}"
echo "  Server certificate: $DIR/server.pem (valid 397 days: run this again before it expires)"
echo "  To install on your sister's devices: $DIR/rootCA.pem"
